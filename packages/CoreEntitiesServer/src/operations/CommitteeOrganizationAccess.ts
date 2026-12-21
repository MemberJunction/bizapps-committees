import type { IMetadataProvider, UserInfo } from '@memberjunction/core';
import { EscapeSQLString, IsValidUUID, MJGlobal, RegisterClass, UUIDsEqual } from '@memberjunction/global';
import { ResolvePersonIDForUser } from '@mj-biz-apps/common-entities';
import { CommitteeOperationRules } from '@mj-biz-apps/committees-core';
import { CommitteeOperationSupport } from './CommitteeOperationSupport.js';

/** The registration key of the access rule; a host registers its subclass under it with a higher priority. */
export const COMMITTEE_ORGANIZATION_ACCESS_KEY = 'Default';

/** A committee as the access rule reads it. */
export interface CommitteeAccessTarget {
    ID: string;
    OrganizationID: string | null;
}

interface IDRow {
    ID: string;
}

/** A row of the officer check: a membership with its role, or an officer role (no `RoleID`). */
interface OfficerCheckRow {
    ID: string;
    RoleID?: string | null;
}

/**
 * Who may create committees for an organization and manage a committee's members through the
 * Committees Remote Operations. Every read here runs as the system user, keyed by the caller.
 *
 * The default rule:
 * - Committees staff act for any organization: a user who holds the `Committees Staff` role
 *   ({@link StaffRoleName}), or a role the `Committee Management` application grants `CanAdmin`
 *   (`Developer` by default). Installing the application for oneself (`MJ: User Applications`) is
 *   not staff: any UI user can do that;
 * - a user acts for an organization when they hold the `Committees Organization Manager` role
 *   ({@link OrganizationManagerRoleName}) and their BizApps Common person belongs to the organization:
 *   an Active person-to-organization `Relationship` (not ended) whose type is one of
 *   {@link MembershipRelationshipTypes}. Belonging alone grants nothing;
 * - an active officer of a committee may also manage that committee's members, but only staff and
 *   those who act for the committee's organization give a member an officer role
 *   ({@link CanAssignOfficerRoles});
 * - a person seated on an organization's committee must belong to that organization
 *   ({@link MaySeatPerson}).
 *
 * A host app with its own notion of organization membership registers a subclass, for example:
 * `@RegisterClass(CommitteeOrganizationAccess, COMMITTEE_ORGANIZATION_ACCESS_KEY, 10)`, and overrides
 * {@link CanActForOrganization} (who acts for an organization) and, when the people it seats are not
 * BizApps Common members of the organization, {@link MaySeatPerson}.
 */
@RegisterClass(CommitteeOrganizationAccess, COMMITTEE_ORGANIZATION_ACCESS_KEY)
export class CommitteeOrganizationAccess {
    /** The staff application: a role it grants `CanAdmin` makes its holders Committees staff. */
    public static readonly StaffApplicationName: string = 'Committee Management';

    /** The role that makes its holders Committees staff. */
    public static readonly StaffRoleName: string = 'Committees Staff';

    /** The role that, with a membership of an organization, lets a user act for it. */
    public static readonly OrganizationManagerRoleName: string = 'Committees Organization Manager';

    /** True when the user holds the role named `roleName` (trimmed, ignoring case). */
    public static HoldsRole(user: UserInfo | null | undefined, roleName: string): boolean {
        const wanted = roleName.trim().toLowerCase();
        return (user?.UserRoles ?? []).some((r) => (r.Role ?? '').trim().toLowerCase() === wanted);
    }

    /** The access rule in force: the highest-priority registration. */
    public static get Current(): CommitteeOrganizationAccess {
        const access = MJGlobal.Instance.ClassFactory.CreateInstance<CommitteeOrganizationAccess>(
            CommitteeOrganizationAccess,
            COMMITTEE_ORGANIZATION_ACCESS_KEY,
        );
        return access ?? new CommitteeOrganizationAccess();
    }

    /** The BizApps Common relationship types that make a person part of an organization. */
    public get MembershipRelationshipTypes(): readonly string[] {
        return ['Member', 'Employee', 'Board Member', 'Volunteer'];
    }

    /**
     * True when the user may create committees for the organization, seat officers on its committees and
     * manage their members: Committees staff, or a holder of {@link OrganizationManagerRoleName} who
     * belongs to the organization. The hook a host overrides.
     */
    public async CanActForOrganization(organizationID: string, user: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        if (!IsValidUUID(organizationID)) return false;
        if (await this.IsCommitteesStaff(user, provider)) return true;
        if (!CommitteeOrganizationAccess.HoldsRole(user, CommitteeOrganizationAccess.OrganizationManagerRoleName)) return false;
        return this.BelongsToOrganization(organizationID, user, provider);
    }

    /**
     * True when the user may give a member of the committee an officer role (a `Committees: Roles` row with
     * `IsOfficer`): whoever acts for the committee's organization, or staff for a committee with none. A
     * committee's own officers, who may manage its members, may not seat officers.
     */
    public async CanAssignOfficerRoles(committee: CommitteeAccessTarget, user: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        if (committee.OrganizationID != null) return this.CanActForOrganization(committee.OrganizationID, user, provider);
        return this.IsCommitteesStaff(user, provider);
    }

    /**
     * True when the person may be seated on the committee: on an organization's committee, the person
     * belongs to that organization ({@link PersonBelongsToOrganization}); a committee with no
     * organization takes anyone. A host whose people join organizations some other way overrides this.
     */
    public async MaySeatPerson(personID: string, committee: CommitteeAccessTarget, _user: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        if (committee.OrganizationID == null) return true;
        return this.PersonBelongsToOrganization(personID, committee.OrganizationID, provider);
    }

    /**
     * True when the user may change the committee's members: anyone who may act for its organization
     * (staff only, for a committee with no organization), or an active officer of the committee.
     */
    public async CanManageCommitteeMembers(committee: CommitteeAccessTarget, user: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        if (committee.OrganizationID != null && (await this.CanActForOrganization(committee.OrganizationID, user, provider))) return true;
        if (committee.OrganizationID == null && (await this.IsCommitteesStaff(user, provider))) return true;
        return this.IsCommitteeOfficer(committee.ID, user, provider);
    }

    /**
     * True when the user is Committees staff: they hold {@link StaffRoleName}, or a role to which the
     * {@link StaffApplicationName} application grants `CanAdmin`. Decided by role, never by the user's
     * own install of the application.
     */
    public async IsCommitteesStaff(user: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        if (!IsValidUUID(user?.ID)) return false;
        if (CommitteeOrganizationAccess.HoldsRole(user, CommitteeOrganizationAccess.StaffRoleName)) return true;
        const roleIDs = (user.UserRoles ?? []).map((r) => r.RoleID).filter((id): id is string => IsValidUUID(id));
        if (roleIDs.length === 0) return false;
        const appName = EscapeSQLString(CommitteeOrganizationAccess.StaffApplicationName);
        const [rows] = await CommitteeOperationSupport.Read<IDRow>([{
            EntityName: 'MJ: Application Roles',
            ExtraFilter: `Application = '${appName}' AND CanAdmin = 1 AND RoleID IN (${roleIDs.map((id) => `'${id}'`).join(', ')})`,
            Fields: ['ID'],
            MaxRows: 1,
            ResultType: 'simple',
        }], provider, CommitteeOperationSupport.SystemUser(), 'Committees staff roles');
        return rows.length > 0;
    }

    /** True when the user's person has a current membership-type relationship to the organization. */
    public async BelongsToOrganization(organizationID: string, user: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        const personID = await ResolvePersonIDForUser(user, provider, CommitteeOperationSupport.SystemUser());
        if (personID == null) return false;
        return this.PersonBelongsToOrganization(personID, organizationID, provider);
    }

    /**
     * True when the person has a current relationship to the organization of one of {@link MembershipRelationshipTypes}:
     * Active, started (no start date, or one not after today) and not ended. The rule BizApps Collaboration applies to
     * an organization's spaces (`SpaceOrganizationAccess`), so a host that runs both judges membership one way.
     */
    public async PersonBelongsToOrganization(personID: string, organizationID: string, provider: IMetadataProvider): Promise<boolean> {
        if (!IsValidUUID(personID) || !IsValidUUID(organizationID)) return false;
        const types = this.MembershipRelationshipTypes.map((t) => `'${EscapeSQLString(t)}'`).join(', ');
        const today = CommitteeOperationRules.IsoDay(new Date());
        const [rows] = await CommitteeOperationSupport.Read<IDRow>([{
            EntityName: 'MJ_BizApps_Common: Relationships',
            ExtraFilter: `FromPersonID = '${personID}' AND ToOrganizationID = '${organizationID}' AND Status = 'Active' ` +
                `AND (StartDate IS NULL OR StartDate <= '${today}') AND (EndDate IS NULL OR EndDate >= '${today}') AND RelationshipType IN (${types})`,
            Fields: ['ID'],
            MaxRows: 1,
            ResultType: 'simple',
        }], provider, CommitteeOperationSupport.SystemUser(), 'organization membership');
        return rows.length > 0;
    }

    /**
     * True when the user's person holds an Active membership with an officer role on the committee. The person's
     * memberships on the committee's terms and the officer roles are read as two views and matched here: a
     * comparison on another entity's boolean column inside a subquery is not portable between the two databases.
     */
    public async IsCommitteeOfficer(committeeID: string, user: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        const system = CommitteeOperationSupport.SystemUser();
        const personID = await ResolvePersonIDForUser(user, provider, system);
        if (personID == null || !IsValidUUID(committeeID)) return false;
        const termsView = CommitteeOrganizationAccess.viewOf(provider, 'Committees: Terms');
        const [memberships, officerRoles] = await CommitteeOperationSupport.Read<OfficerCheckRow>([
            {
                EntityName: 'Committees: Memberships',
                ExtraFilter: `PersonID = '${personID}' AND Status = 'Active' ` +
                    `AND TermID IN (SELECT t.ID FROM ${termsView} t WHERE t.ParentID = '${committeeID}')`,
                Fields: ['ID', 'RoleID'],
                IgnoreMaxRows: true,
                ResultType: 'simple',
            },
            { EntityName: 'Committees: Roles', ExtraFilter: 'IsOfficer = 1', Fields: ['ID'], IgnoreMaxRows: true, ResultType: 'simple' },
        ], provider, system, 'committee officer membership');
        const officerRoleIDs = officerRoles.map((r) => r.ID);
        return memberships.some((m) => m.RoleID != null && officerRoleIDs.some((id) => UUIDsEqual(id, m.RoleID)));
    }

    /** The schema-qualified base view of an entity, for a subquery in a filter. */
    private static viewOf(provider: IMetadataProvider, entityName: string): string {
        const entity = provider.EntityByName(entityName);
        if (entity == null) throw new Error(`Entity '${entityName}' is not registered.`);
        return `[${entity.SchemaName}].[${entity.BaseView}]`;
    }
}
