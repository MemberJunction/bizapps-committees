import { UUIDsEqual } from '@memberjunction/global';
import { LogError, Metadata, RunView, type UserInfo } from '@memberjunction/core';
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

export interface CommitteeUserIdentityLike {
    readonly ID?: string | null;
    readonly Type?: string | null;
    readonly UserRoles?: readonly { readonly Role?: string | null }[];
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

const INTERNAL_COMMAND_CENTER_ROLES = new Set([
    'administrator',
    'developer',
    'owner',
    'committee admin',
    // The role this app ships for its staff (metadata/security-roles), the one the server's staff rule reads.
    'committees staff',
]);

/**
 * Synchronous identity check for internal staff / admin roles (`Owner`, `Administrator`,
 * `Developer`, `Committees Staff`, and `Committee Admin` where a host defines it). Explicitly returns `false` when the user is solely an
 * external `Space Participant` without elevated internal roles.
 */
export function IsInternalCommandCenterRole(user: CommitteeUserIdentityLike | null | undefined): boolean {
    if (!user) return false;
    if ((user.Type ?? '').trim().toLowerCase() === 'owner') {
        return true;
    }
    const roles = (user.UserRoles ?? [])
        .map((r) => (r.Role ?? '').trim().toLowerCase())
        .filter(Boolean);
    if (roles.some((r) => INTERNAL_COMMAND_CENTER_ROLES.has(r))) {
        return true;
    }
    return false;
}

/**
 * True when the user holds the `Space Participant` external role without any
 * internal admin role (`Owner`, `Administrator`, `Developer`, `Committee Admin`).
 */
export function IsExternalSpaceParticipant(user: CommitteeUserIdentityLike | null | undefined): boolean {
    if (!user || IsInternalCommandCenterRole(user)) return false;
    const roles = (user.UserRoles ?? [])
        .map((r) => (r.Role ?? '').trim().toLowerCase())
        .filter(Boolean);
    return roles.includes('space participant');
}

/**
 * Client-side permission helper for committee role-based access control.
 * Resolves: User -> Person (BizApps Common's ResolvePersonIDForUser) -> Membership (active) -> Term (ParentID)
 * -> Committee -> Role
 *
 * Caches results per user session to avoid redundant queries, resets automatically
 * on user/impersonation changes, and deduplicates concurrent in-flight promises.
 */
export class CommitteePermissionHelper {
    private static personID: string | null | undefined = undefined;
    private static membershipCache: MembershipRoleRow[] | null = null;
    private static lastUserID: string | null = null;
    private static staffCache: boolean | undefined = undefined;
    private static commandCenterCache: boolean | undefined = undefined;
    private static managedOrganizationsCache: Set<string> | null = null;
    private static committeeOrganizationCache = new Map<string, string | null>();

    private static personIDInFlight: Promise<string | null> | null = null;
    private static membershipInFlight: Promise<MembershipRoleRow[]> | null = null;
    private static staffInFlight: Promise<boolean> | null = null;
    private static commandCenterInFlight: Promise<boolean> | null = null;
    private static managedOrganizationsInFlight: Promise<Set<string>> | null = null;

    /** The BizApps Common relationship types that make a person part of an organization (as the server's rule). */
    private static readonly membershipRelationshipTypes: readonly string[] = ['Member', 'Employee', 'Board Member', 'Volunteer'];

    /** Ensures session caches reset immediately whenever the active user changes (e.g. impersonation). */
    private static syncCurrentUser(): string | null {
        const md = new Metadata();
        const userID = md.CurrentUser?.ID ?? null;
        if (userID !== this.lastUserID) {
            this.ClearCache();
            this.lastUserID = userID;
        }
        return userID;
    }

    /**
     * Returns the current user's PersonID, resolved through BizApps Common's `ResolvePersonIDForUser`:
     * the user's own People link (`LinkedEntityID` / `LinkedEntityRecordID`) first, then the
     * deprecated `Person.LinkedUserID`. Null when the user has no Person or the lookup fails.
     * Cached after first call with in-flight deduplication.
     */
    static async GetCurrentPersonID(): Promise<string | null> {
        const userID = this.syncCurrentUser();
        if (this.personID !== undefined) return this.personID;
        if (!userID) {
            this.personID = null;
            return null;
        }
        if (this.personIDInFlight) return this.personIDInFlight;

        const request = (async (): Promise<string | null> => {
            let resolved: string | null = null;
            try {
                resolved = await ResolvePersonIDForUser(new Metadata().CurrentUser, Metadata.Provider);
            } catch (error) {
                LogError(`[CommitteePermissionHelper] Person lookup failed: ${error instanceof Error ? error.message : String(error)}`);
            }
            if (this.lastUserID === userID) {
                this.personID = resolved;
            }
            return resolved;
        })();

        this.personIDInFlight = request;
        try {
            return await request;
        } finally {
            if (this.personIDInFlight === request) {
                this.personIDInFlight = null;
            }
        }
    }

    /**
     * Returns all active memberships for the current user with role and committee info.
     * Cached after first call with in-flight deduplication.
     */
    static async GetCurrentUserMemberships(): Promise<MembershipRoleRow[]> {
        const userID = this.syncCurrentUser();
        if (this.membershipCache !== null) return this.membershipCache;
        if (this.membershipInFlight) return this.membershipInFlight;

        const request = (async (): Promise<MembershipRoleRow[]> => {
            const personID = await this.GetCurrentPersonID();
            if (!personID) {
                if (this.lastUserID === userID) this.membershipCache = [];
                return [];
            }

            const rv = new RunView();
            const memberResult = await rv.RunView<{ RoleID: string; TermID: string }>({
                EntityName: 'Committees: Memberships',
                ExtraFilter: `PersonID = '${personID}' AND Status = 'Active'`,
                Fields: ['RoleID', 'TermID'],
                ResultType: 'simple',
            });

            if (!memberResult.Success || !memberResult.Results || memberResult.Results.length === 0) {
                if (this.lastUserID === userID) this.membershipCache = [];
                return [];
            }

            const resolved = await this.resolveMembershipRoles(rv, memberResult.Results);
            if (this.lastUserID === userID) {
                this.membershipCache = resolved;
            }
            return resolved;
        })();

        this.membershipInFlight = request;
        try {
            return await request;
        } finally {
            if (this.membershipInFlight === request) {
                this.membershipInFlight = null;
            }
        }
    }

    /** Joins membership rows to officer flags (lookup engine) and committee IDs (terms via ParentID). */
    private static async resolveMembershipRoles(
        rv: RunView,
        rows: { RoleID: string; TermID: string }[]
    ): Promise<MembershipRoleRow[]> {
        await CommitteesLookupEngine.Instance.Config();

        const termIDs = [...new Set(rows.map((m) => m.TermID).filter(Boolean))];
        const termToCommittee = new Map<string, string>();
        if (termIDs.length > 0) {
            const termResult = await rv.RunView<{ ID: string; ParentID: string | null }>({
                EntityName: 'Committees: Terms',
                ExtraFilter: `ID IN (${termIDs.map((id) => `'${id}'`).join(',')})`,
                Fields: ['ID', 'ParentID'],
                ResultType: 'simple',
            });
            if (termResult.Success && termResult.Results) {
                for (const t of termResult.Results) {
                    if (t.ParentID) {
                        termToCommittee.set(t.ID, t.ParentID);
                    }
                }
            }
        }

        return rows.map((m) => ({
            RoleID: m.RoleID,
            TermID: m.TermID,
            CommitteeID: termToCommittee.get(m.TermID) ?? '',
            IsOfficer: CommitteesLookupEngine.Instance.IsOfficerRole(m.RoleID),
        }));
    }

    /**
     * Returns whether the current user is Committees staff, by the server's rule: they hold `Committees Staff`,
     * or a role the `Committee Management` application grants `CanAdmin`. Read from the user's roles and the
     * application-role catalog the client already loads (`UserInfoEngine`); a user's own install of the
     * application (`MJ: User Applications`) is never consulted. Cached after first call with in-flight deduplication.
     */
    static async IsStaffUser(): Promise<boolean> {
        const userID = this.syncCurrentUser();
        if (this.staffCache !== undefined) return this.staffCache;
        if (!userID) {
            this.staffCache = false;
            return false;
        }
        if (this.staffInFlight) return this.staffInFlight;

        const request = (async (): Promise<boolean> => {
            const md = new Metadata();
            await UserInfoEngine.Instance.Config(false);
            const isStaff = IsCommitteesStaffByRole(md.CurrentUser?.UserRoles, md.Applications, UserInfoEngine.Instance.ApplicationRoles);
            if (this.lastUserID === userID) {
                this.staffCache = isStaff;
            }
            return isStaff;
        })();

        this.staffInFlight = request;
        try {
            return await request;
        } finally {
            if (this.staffInFlight === request) {
                this.staffInFlight = null;
            }
        }
    }

    /**
     * Dual-Surface Command Center Gate (Practice Pulse rule):
     * Allows internal staff / `Committee Admin` / `Developer` / `Owner` / `Team`-band
     * staff users; strictly rejects external committee participants (`Space Participant`
     * or `Shared`-only participants without internal staff/admin authority).
     */
    static async CanAccessCommandCenter(explicitUser?: UserInfo | null): Promise<boolean> {
        const userID = this.syncCurrentUser();
        if (!explicitUser && this.commandCenterCache !== undefined) {
            return this.commandCenterCache;
        }
        const effectiveUser = explicitUser ?? new Metadata().CurrentUser ?? null;
        if (!effectiveUser?.ID) {
            if (!explicitUser) this.commandCenterCache = false;
            return false;
        }

        if (IsInternalCommandCenterRole(effectiveUser)) {
            if (!explicitUser) this.commandCenterCache = true;
            return true;
        }

        if (IsExternalSpaceParticipant(effectiveUser)) {
            if (!explicitUser) this.commandCenterCache = false;
            return false;
        }

        if (!explicitUser && this.commandCenterInFlight) {
            return this.commandCenterInFlight;
        }

        const request = (async (): Promise<boolean> => {
            const isStaff = await this.IsStaffUser();
            if (isStaff) {
                if (!explicitUser && this.lastUserID === userID) this.commandCenterCache = true;
                return true;
            }

            const rv = new RunView();
            const teamSeatRes = await rv.RunView<{ ID: string }>({
                EntityName: 'MJ_BizApps_Collaboration: Space Members',
                ExtraFilter: `UserID = '${effectiveUser.ID}' AND Band = 'Team' AND Status = 'Active'`,
                Fields: ['ID'],
                MaxRows: 1,
                ResultType: 'simple',
            });
            const hasTeamBand = teamSeatRes.Success && (teamSeatRes.Results?.length ?? 0) > 0;
            if (!explicitUser && this.lastUserID === userID) {
                this.commandCenterCache = hasTeamBand;
            }
            return hasTeamBand;
        })();

        if (!explicitUser) {
            this.commandCenterInFlight = request;
        }
        try {
            return await request;
        } finally {
            if (!explicitUser && this.commandCenterInFlight === request) {
                this.commandCenterInFlight = null;
            }
        }
    }

    /**
     * The organizations whose committees the current user manages: none unless they hold
     * `Committees Organization Manager`; then the BizApps Common organizations their person has an Active,
     * unended membership-type relationship to (lower-cased IDs). Cached after first call with in-flight deduplication.
     */
    static async GetManagedOrganizationIDs(): Promise<Set<string>> {
        const userID = this.syncCurrentUser();
        if (this.managedOrganizationsCache !== null) return this.managedOrganizationsCache;
        if (this.managedOrganizationsInFlight) return this.managedOrganizationsInFlight;

        const request = (async (): Promise<Set<string>> => {
            const user = new Metadata().CurrentUser;
            const personID = HoldsCommitteesRole(user?.UserRoles, COMMITTEES_ORGANIZATION_MANAGER_ROLE) ? await this.GetCurrentPersonID() : null;
            const resolved = personID ? await this.loadOrganizationIDs(personID) : new Set<string>();
            if (this.lastUserID === userID) {
                this.managedOrganizationsCache = resolved;
            }
            return resolved;
        })();

        this.managedOrganizationsInFlight = request;
        try {
            return await request;
        } finally {
            if (this.managedOrganizationsInFlight === request) {
                this.managedOrganizationsInFlight = null;
            }
        }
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

    /** The committee's organization, cached per committee (reset with the other session caches). */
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
     *   CanManageMembers and CanManageMeetings on that committee, not CanEditCommittee (the committee's own
     *   details are its Collaboration space's, which staff edit); IsOfficer only from their own membership.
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

        const [memberships, manages] = await Promise.all([
            this.GetCurrentUserMemberships(),
            this.managesCommitteeOrganization(committeeID),
        ]);
        const forCommittee = memberships.filter((m) => UUIDsEqual(m.CommitteeID, committeeID));

        if (forCommittee.length === 0 && !manages) return NO_PERMISSIONS;

        return {
            IsMember: forCommittee.length > 0,
            IsOfficer: forCommittee.some((m) => m.IsOfficer),
            IsStaff: false,
            // Management permissions are for staff and the organization's managers. Officers retain IsOfficer
            // for in-meeting authority (live chairing, mark complete, generate minutes) but cannot manage
            // committee structure (members, terms, meetings, docs).
            CanManageMembers: manages,
            CanManageMeetings: manages,
            // Editing a committee's own details is an edit of its Collaboration space, which needs 'Configure Spaces'
            // and an owner seat. The organization's manager holds neither, so the server refuses it: staff only.
            CanEditCommittee: false,
            CanView: true,
        };
    }

    /** Returns the set of committee IDs where the current user is an officer. */
    static async GetOfficerCommitteeIDs(): Promise<Set<string>> {
        const memberships = await this.GetCurrentUserMemberships();
        const result = new Set<string>();
        for (const m of memberships) {
            if (m.IsOfficer && m.CommitteeID) result.add(m.CommitteeID);
        }
        return result;
    }

    /** Returns the set of committee IDs where the current user is a member (any role). */
    static async GetMemberCommitteeIDs(): Promise<Set<string>> {
        const memberships = await this.GetCurrentUserMemberships();
        const result = new Set<string>();
        for (const m of memberships) {
            if (m.CommitteeID) result.add(m.CommitteeID);
        }
        return result;
    }

    /** Returns whether the current user is an officer in any committee. */
    static async IsOfficerInAny(): Promise<boolean> {
        const memberships = await this.GetCurrentUserMemberships();
        return memberships.some((m) => m.IsOfficer);
    }

    /** Clears the cache. Call when memberships or active persona change. */
    static ClearCache(): void {
        this.personID = undefined;
        this.membershipCache = null;
        this.staffCache = undefined;
        this.commandCenterCache = undefined;
        this.managedOrganizationsCache = null;
        this.committeeOrganizationCache.clear();
        this.personIDInFlight = null;
        this.membershipInFlight = null;
        this.staffInFlight = null;
        this.commandCenterInFlight = null;
        this.managedOrganizationsInFlight = null;
    }
}

interface MembershipRoleRow {
    RoleID: string;
    TermID: string;
    CommitteeID: string;
    IsOfficer: boolean;
}
