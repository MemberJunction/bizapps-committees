import { UUIDsEqual } from '@memberjunction/global';
<<<<<<< HEAD
import { LogError, Metadata, RunView } from '@memberjunction/core';
import { ResolvePersonIDForUser } from '@mj-biz-apps/committees-core';
=======
import { Metadata, RunView, type UserInfo } from '@memberjunction/core';
>>>>>>> origin/next
import { CommitteesLookupEngine } from '@mj-biz-apps/committees-core/lookup';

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
]);

/**
 * Synchronous identity check for internal staff / admin roles (`Owner`, `Administrator`,
 * `Developer`, `Committee Admin`). Explicitly returns `false` when the user is solely an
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
 * Resolves: User → Person (the user's People link, else LinkedUserID) → Membership (active) → Term (ParentID) → Committee → Role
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

    private static personIDInFlight: Promise<string | null> | null = null;
    private static membershipInFlight: Promise<MembershipRoleRow[]> | null = null;
    private static staffInFlight: Promise<boolean> | null = null;
    private static commandCenterInFlight: Promise<boolean> | null = null;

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
     * Returns the current user's PersonID, resolved through the user's People link (see ResolvePersonIDForUser).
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

        const md = new Metadata();
        const request = (async (): Promise<string | null> => {
            let resolved: string | null = null;
            try {
                resolved = await ResolvePersonIDForUser(md.CurrentUser, Metadata.Provider);
            } catch (error) {
                LogError(`Committee permissions: ${error instanceof Error ? error.message : String(error)}`);
                resolved = null;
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
     * Returns whether the current user is a staff member (has access to the
     * "Committee Management" application). Cached after first call with in-flight deduplication.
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
            const rv = new RunView();
            const result = await rv.RunView<{ ID: string }>({
                EntityName: 'MJ: User Applications',
                ExtraFilter: `UserID = '${userID}' AND Application = 'Committee Management'`,
                Fields: ['ID'],
                MaxRows: 1,
                ResultType: 'simple',
            });
            const isStaff = result.Success && result.Results != null && result.Results.length > 0;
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
     * Returns permissions for the current user in a specific committee.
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

        const memberships = await this.GetCurrentUserMemberships();
        const forCommittee = memberships.filter((m) => UUIDsEqual(m.CommitteeID, committeeID));

        if (forCommittee.length === 0) return NO_PERMISSIONS;

        const isOfficer = forCommittee.some((m) => m.IsOfficer);
        return {
            IsMember: true,
            IsOfficer: isOfficer,
            IsStaff: false,
            CanManageMembers: false,
            CanManageMeetings: false,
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
        this.personIDInFlight = null;
        this.membershipInFlight = null;
        this.staffInFlight = null;
        this.commandCenterInFlight = null;
    }
}

interface MembershipRoleRow {
    RoleID: string;
    TermID: string;
    CommitteeID: string;
    IsOfficer: boolean;
}
