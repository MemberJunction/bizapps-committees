import type { IMetadataProvider, UserInfo } from '@memberjunction/core';
import { IsValidUUID, MJGlobal, RegisterClass } from '@memberjunction/global';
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

/**
 * Who may create committees for an organization and manage a committee's members through the
 * Committees Remote Operations. Every read here runs as the system user, keyed by the caller.
 *
 * The default rule:
 * - Committees staff (users with access to the `Committee Management` application) may act for any
 *   organization;
 * - a user acts for an organization their BizApps Common person belongs to: an Active
 *   person-to-organization `Relationship` (not ended) whose type is one of
 *   {@link MembershipRelationshipTypes};
 * - an active officer of a committee may also manage that committee's members.
 *
 * A host app with its own notion of organization membership registers a subclass, for example:
 * `@RegisterClass(CommitteeOrganizationAccess, COMMITTEE_ORGANIZATION_ACCESS_KEY, 10)`.
 */
@RegisterClass(CommitteeOrganizationAccess, COMMITTEE_ORGANIZATION_ACCESS_KEY)
export class CommitteeOrganizationAccess {
    /** The application whose users are Committees staff. */
    public static readonly StaffApplicationName: string = 'Committee Management';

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

    /** True when the user may create committees for the organization. */
    public async CanActForOrganization(organizationID: string, user: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        if (!IsValidUUID(organizationID)) return false;
        if (await this.IsCommitteesStaff(user, provider)) return true;
        return this.BelongsToOrganization(organizationID, user, provider);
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

    /** True when the user has access to the Committees staff application. */
    public async IsCommitteesStaff(user: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        if (!IsValidUUID(user?.ID)) return false;
        const appName = CommitteeOrganizationAccess.StaffApplicationName.replace(/'/g, "''");
        const [rows] = await CommitteeOperationSupport.Read<IDRow>([{
            EntityName: 'MJ: User Applications',
            ExtraFilter: `UserID = '${user.ID}' AND Application = '${appName}' AND IsActive = 1`,
            Fields: ['ID'],
            MaxRows: 1,
            ResultType: 'simple',
        }], provider, CommitteeOperationSupport.SystemUser(), 'Committees staff access');
        return rows.length > 0;
    }

    /** True when the user's person has a current membership-type relationship to the organization. */
    public async BelongsToOrganization(organizationID: string, user: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        const system = CommitteeOperationSupport.SystemUser();
        const personID = await ResolvePersonIDForUser(user, provider, system);
        if (personID == null || !IsValidUUID(organizationID)) return false;
        const types = this.MembershipRelationshipTypes.map((t) => `'${t.replace(/'/g, "''")}'`).join(', ');
        const today = CommitteeOperationRules.IsoDay(new Date());
        const [rows] = await CommitteeOperationSupport.Read<IDRow>([{
            EntityName: 'MJ_BizApps_Common: Relationships',
            ExtraFilter: `FromPersonID = '${personID}' AND ToOrganizationID = '${organizationID}' AND Status = 'Active' ` +
                `AND (EndDate IS NULL OR EndDate >= '${today}') AND RelationshipType IN (${types})`,
            Fields: ['ID'],
            MaxRows: 1,
            ResultType: 'simple',
        }], provider, system, 'organization membership');
        return rows.length > 0;
    }

    /** True when the user's person holds an Active membership with an officer role on the committee. */
    public async IsCommitteeOfficer(committeeID: string, user: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        const system = CommitteeOperationSupport.SystemUser();
        const personID = await ResolvePersonIDForUser(user, provider, system);
        if (personID == null || !IsValidUUID(committeeID)) return false;
        const termsView = CommitteeOrganizationAccess.viewOf(provider, 'Committees: Terms');
        const rolesView = CommitteeOrganizationAccess.viewOf(provider, 'Committees: Roles');
        const [rows] = await CommitteeOperationSupport.Read<IDRow>([{
            EntityName: 'Committees: Memberships',
            ExtraFilter: `PersonID = '${personID}' AND Status = 'Active' ` +
                `AND TermID IN (SELECT t.ID FROM ${termsView} t WHERE t.CommitteeID = '${committeeID}') ` +
                `AND RoleID IN (SELECT r.ID FROM ${rolesView} r WHERE r.IsOfficer = 1)`,
            Fields: ['ID'],
            MaxRows: 1,
            ResultType: 'simple',
        }], provider, system, 'committee officer membership');
        return rows.length > 0;
    }

    /** The schema-qualified base view of an entity, for a subquery in a filter. */
    private static viewOf(provider: IMetadataProvider, entityName: string): string {
        const entity = provider.EntityByName(entityName);
        if (entity == null) throw new Error(`Entity '${entityName}' is not registered.`);
        return `[${entity.SchemaName}].[${entity.BaseView}]`;
    }
}
