import { UUIDsEqual } from '@memberjunction/global';
import { LogError, Metadata, RunView } from '@memberjunction/core';
import { UserInfoEngine } from '@memberjunction/core-entities';
import { ResolvePersonIDForUser } from '@mj-biz-apps/common-entities';
import { CommitteesLookupEngine } from '@mj-biz-apps/committees-core/lookup';
import { COMMITTEES_ORGANIZATION_MANAGER_ROLE, HoldsCommitteesRole, IsCommitteesStaffByRole } from './committees-staff-rule';

/**
 * Resolved permissions for a user within a specific committee.
 */
export interface CommitteePermissions {
    IsMember: boolean;
    IsOfficer: boolean;
    IsStaff: boolean;
    CanManageMembers: boolean;
    CanManageMeetings: boolean;
    CanEditCommittee: boolean;
    CanView: boolean;
}

const NO_PERMISSIONS: CommitteePermissions = {
    IsMember: false,
    IsOfficer: false,
    IsStaff: false,
    CanManageMembers: false,
    CanManageMeetings: false,
    CanEditCommittee: false,
    CanView: false,
};

/**
 * Client-side permission helper for committee role-based access control.
 * Resolves: User → Person (BizApps Common's ResolvePersonIDForUser) → Membership (active) → Term → Committee → Role
 *
 * Caches results per user session to avoid redundant queries.
 */
export class CommitteePermissionHelper {
    private static personID: string | null | undefined = undefined;
    private static membershipCache: MembershipRoleRow[] | null = null;
    private static lastUserID: string | null = null;
    private static staffCache: boolean | undefined = undefined;
    private static managedOrganizationsCache: Set<string> | null = null;
    private static committeeOrganizationCache = new Map<string, string | null>();

    /** The BizApps Common relationship types that make a person part of an organization (as the server's rule). */
    private static readonly membershipRelationshipTypes: readonly string[] = ['Member', 'Employee', 'Board Member', 'Volunteer'];

    /**
     * Returns the current user's PersonID, resolved through BizApps Common's `ResolvePersonIDForUser`:
     * the user's own People link (`LinkedEntityID` / `LinkedEntityRecordID`) first, then the
     * deprecated `Person.LinkedUserID`. Null when the user has no Person or the lookup fails.
     * Cached after first call.
     */
    static async GetCurrentPersonID(): Promise<string | null> {
        const md = new Metadata();
        const userID = md.CurrentUser?.ID ?? null;

        if (userID !== this.lastUserID) {
            this.ClearCache();
            this.lastUserID = userID;
        }

        if (this.personID !== undefined) return this.personID;

        if (!userID) {
            this.personID = null;
            return null;
        }

        try {
            this.personID = await ResolvePersonIDForUser(md.CurrentUser, Metadata.Provider);
        } catch (error) {
            LogError(`[CommitteePermissionHelper] Person lookup failed: ${error instanceof Error ? error.message : String(error)}`);
            this.personID = null;
        }

        return this.personID;
    }

    /**
     * Returns all active memberships for the current user with role and committee info.
     * Cached after first call.
     */
    static async GetCurrentUserMemberships(): Promise<MembershipRoleRow[]> {
        if (this.membershipCache !== null) return this.membershipCache;

        const personID = await this.GetCurrentPersonID();
        if (!personID) {
            this.membershipCache = [];
            return [];
        }

        const rv = new RunView();
        const memberResult = await rv.RunView<{ RoleID: string; TermID: string }>({
            EntityName: 'Committees: Memberships',
            ExtraFilter: `PersonID = '${personID}' AND Status = 'Active'`,
            Fields: ['RoleID', 'TermID'],
            ResultType: 'simple'
        });

        if (!memberResult.Success || !memberResult.Results || memberResult.Results.length === 0) {
            this.membershipCache = [];
            return [];
        }

        this.membershipCache = await this.resolveMembershipRoles(rv, memberResult.Results);
        return this.membershipCache;
    }

    /** Joins membership rows to officer flags (lookup engine) and committee IDs (terms). */
    private static async resolveMembershipRoles(
        rv: RunView, rows: { RoleID: string; TermID: string }[]
    ): Promise<MembershipRoleRow[]> {
        // Roles come from the process-wide lookup engine — no per-call query.
        await CommitteesLookupEngine.Instance.Config();
        const officerMap = new Map(CommitteesLookupEngine.Instance.Roles.map(r => [r.ID, r.IsOfficer]));

        const termIDs = [...new Set(rows.map(m => m.TermID))];
        const termResult = await rv.RunView<{ ID: string; CommitteeID: string }>({
            EntityName: 'Committees: Terms',
            ExtraFilter: `ID IN (${termIDs.map(id => `'${id}'`).join(',')})`,
            Fields: ['ID', 'CommitteeID'],
            ResultType: 'simple'
        });
        const termToCommittee = new Map<string, string>();
        if (termResult.Success && termResult.Results) {
            for (const t of termResult.Results) {
                termToCommittee.set(t.ID, t.CommitteeID);
            }
        }

        return rows.map(m => ({
            RoleID: m.RoleID,
            TermID: m.TermID,
            CommitteeID: termToCommittee.get(m.TermID) ?? '',
            IsOfficer: officerMap.get(m.RoleID) ?? false,
        }));
    }

    /**
     * Returns whether the current user is Committees staff, by the server's rule: they hold `Committees Staff`,
     * or a role the `Committee Management` application grants `CanAdmin`. Read from the user's roles and the
     * application-role catalog the client already loads (`UserInfoEngine`); a user's own install of the
     * application is never consulted. Cached after first call.
     */
    static async IsStaffUser(): Promise<boolean> {
        if (this.staffCache !== undefined) return this.staffCache;

        const md = new Metadata();
        const user = md.CurrentUser;
        if (!user?.ID) {
            this.staffCache = false;
            return false;
        }

        await UserInfoEngine.Instance.Config(false);
        this.staffCache = IsCommitteesStaffByRole(user.UserRoles, md.Applications, UserInfoEngine.Instance.ApplicationRoles);
        return this.staffCache;
    }

    /**
     * The organizations whose committees the current user manages: none unless they hold
     * `Committees Organization Manager`; then the BizApps Common organizations their person has an Active,
     * unended membership-type relationship to (lower-cased IDs). Cached after first call.
     */
    static async GetManagedOrganizationIDs(): Promise<Set<string>> {
        if (this.managedOrganizationsCache !== null) return this.managedOrganizationsCache;
        const user = new Metadata().CurrentUser;
        const personID = HoldsCommitteesRole(user?.UserRoles, COMMITTEES_ORGANIZATION_MANAGER_ROLE) ? await this.GetCurrentPersonID() : null;
        this.managedOrganizationsCache = personID ? await this.loadOrganizationIDs(personID) : new Set<string>();
        return this.managedOrganizationsCache;
    }

    /** The organizations the person belongs to (an Active, unended membership-type relationship). */
    private static async loadOrganizationIDs(personID: string): Promise<Set<string>> {
        const today = new Date().toISOString().slice(0, 10);
        const types = this.membershipRelationshipTypes.map((t) => `'${t}'`).join(', ');
        const result = await new RunView().RunView<{ ToOrganizationID: string | null }>({
            EntityName: 'MJ_BizApps_Common: Relationships',
            ExtraFilter: `FromPersonID = '${personID}' AND ToOrganizationID IS NOT NULL AND Status = 'Active' ` +
                `AND (EndDate IS NULL OR EndDate >= '${today}') AND RelationshipType IN (${types})`,
            Fields: ['ToOrganizationID'],
            ResultType: 'simple',
        });
        if (!result.Success) {
            LogError(`[CommitteePermissionHelper] Organization lookup failed: ${result.ErrorMessage}`);
            return new Set<string>();
        }
        return new Set((result.Results ?? []).map((r) => (r.ToOrganizationID ?? '').toLowerCase()).filter((id) => id.length > 0));
    }

    /** True when the current user manages the committee's organization (see {@link GetManagedOrganizationIDs}). */
    private static async managesCommitteeOrganization(committeeID: string): Promise<boolean> {
        const managed = await this.GetManagedOrganizationIDs();
        if (managed.size === 0) return false;
        const organizationID = await this.committeeOrganizationID(committeeID);
        return organizationID != null && managed.has(organizationID.toLowerCase());
    }

    /** The committee's organization, cached per committee. */
    private static async committeeOrganizationID(committeeID: string): Promise<string | null> {
        const key = committeeID.toLowerCase();
        if (this.committeeOrganizationCache.has(key)) return this.committeeOrganizationCache.get(key) ?? null;
        const result = await new RunView().RunView<{ OrganizationID: string | null }>({
            EntityName: 'Committees: Committees',
            ExtraFilter: `ID = '${committeeID}'`,
            Fields: ['OrganizationID'],
            MaxRows: 1,
            ResultType: 'simple',
        });
        const organizationID = result.Success ? (result.Results?.[0]?.OrganizationID ?? null) : null;
        this.committeeOrganizationCache.set(key, organizationID);
        return organizationID;
    }

    /**
     * Returns permissions for the current user in a specific committee.
     *
     * Permission model (the same rules the server applies):
     * - Staff (`Committees Staff`, or a role the Committee Management app grants CanAdmin): full management.
     * - Organization manager (`Committees Organization Manager` and a member of the committee's organization):
     *   the Can* management permissions on that committee; IsOfficer only from their own membership.
     * - Officer (Role.IsOfficer in active membership): IsOfficer flag only, used to gate
     *   in-meeting authority (chair live meeting, mark complete, generate minutes).
     *   Officers do NOT get Can* management permissions.
     * - Member: IsMember + CanView only.
     */
    static async GetPermissionsForCommittee(committeeID: string): Promise<CommitteePermissions> {
        const isStaff = await this.IsStaffUser();
        if (isStaff) {
            return {
                IsMember: true,
                IsOfficer: true,
                IsStaff: true,
                CanManageMembers: true,
                CanManageMeetings: true,
                CanEditCommittee: true,
                CanView: true,
            };
        }

        const [memberships, manages] = await Promise.all([this.GetCurrentUserMemberships(), this.managesCommitteeOrganization(committeeID)]);
        const forCommittee = memberships.filter(m => UUIDsEqual(m.CommitteeID, committeeID));

        if (forCommittee.length === 0 && !manages) return NO_PERMISSIONS;

        return {
            IsMember: forCommittee.length > 0,
            IsOfficer: forCommittee.some(m => m.IsOfficer),
            IsStaff: false,
            // Management permissions are for staff and the organization's managers. Officers retain IsOfficer
            // for in-meeting authority (live chairing, mark complete, generate minutes) but cannot manage
            // committee structure (members, terms, meetings, docs).
            CanManageMembers: manages,
            CanManageMeetings: manages,
            CanEditCommittee: manages,
            CanView: true,
        };
    }

    /**
     * Returns the set of committee IDs where the current user is an officer.
     */
    static async GetOfficerCommitteeIDs(): Promise<Set<string>> {
        const memberships = await this.GetCurrentUserMemberships();
        const result = new Set<string>();
        for (const m of memberships) {
            if (m.IsOfficer && m.CommitteeID) result.add(m.CommitteeID);
        }
        return result;
    }

    /**
     * Returns the set of committee IDs where the current user is a member (any role).
     */
    static async GetMemberCommitteeIDs(): Promise<Set<string>> {
        const memberships = await this.GetCurrentUserMemberships();
        const result = new Set<string>();
        for (const m of memberships) {
            if (m.CommitteeID) result.add(m.CommitteeID);
        }
        return result;
    }

    /**
     * Returns whether the current user is an officer in any committee.
     */
    static async IsOfficerInAny(): Promise<boolean> {
        const memberships = await this.GetCurrentUserMemberships();
        return memberships.some(m => m.IsOfficer);
    }

    /**
     * Clears the cache. Call when memberships change (e.g. after adding/removing members).
     */
    static ClearCache(): void {
        this.personID = undefined;
        this.membershipCache = null;
        this.staffCache = undefined;
        this.managedOrganizationsCache = null;
        this.committeeOrganizationCache.clear();
    }
}

interface MembershipRoleRow {
    RoleID: string;
    TermID: string;
    CommitteeID: string;
    IsOfficer: boolean;
}
