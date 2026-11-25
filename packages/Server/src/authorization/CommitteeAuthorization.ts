import { RunView, LogError, type IMetadataProvider, type UserInfo } from '@memberjunction/core';
import { ResolvePersonIDForUser } from '@mj-biz-apps/common-entities';
import { GetReadWriteProvider, type AppContext } from '@memberjunction/server';
import { CommitteeOrganizationAccess } from '@mj-biz-apps/committees-core-entities-server/access';

/** Read-only shape for a single-column ID lookup. */
interface IdRow {
    ID: string;
}

/** Read-only shape for a CommitteeID lookup on an owning record. */
interface CommitteeIdRow {
    CommitteeID: string;
}

/** Read-only shape for an active-membership role lookup. */
interface MembershipRoleRow {
    RoleID: string;
}

/** Read-only shape for a committee role's officer flag. */
interface RoleOfficerRow {
    ID: string;
    IsOfficer: boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Committee-scoped authorization for privileged GraphQL mutations.
 *
 * SECURITY (broken access control / IDOR): the privileged mutations in this
 * package previously authorized only that a session resolved to *some* user —
 * any authenticated user could act on ANY meeting / ballot / committee. Every
 * such mutation must now confirm the caller is either Committees staff (decided by
 * role, `CommitteeOrganizationAccess.IsCommitteesStaff`, never by the user's own
 * install of the Committee Management application) or an active officer of the
 * specific committee the target record belongs to. All checks FAIL CLOSED: any
 * lookup error, a missing record, or an unresolved person yields "not authorized".
 *
 * Every read runs on the provider the resolver hands in (the request's), never the
 * process-global one.
 *
 * The officer path mirrors the client-side CommitteePermissionHelper:
 * User -> Person (BizApps Common's ResolvePersonIDForUser: the user's own People link, else the
 * deprecated Person.LinkedUserID) -> active Membership -> Term -> Committee, with
 * the membership Role's IsOfficer flag granting officer authority.
 */
export class CommitteeAuthorization {
    private constructor() { /* static-only utility */ }

    /**
     * The provider of the request (its read-write provider, else its read-only one), which every check
     * below reads through. Throws when the request carries none.
     */
    public static RequestProvider(providers: AppContext['providers']): IMetadataProvider {
        const provider = GetReadWriteProvider(providers, { allowFallbackToReadOnly: true });
        if (provider == null) throw new Error('No database provider is available for this request.');
        return provider;
    }

    /** True if the user is Committees staff, by the access rule in force (role-based; a host may replace it). */
    public static async IsStaffUser(contextUser: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        return CommitteeOrganizationAccess.Current.IsCommitteesStaff(contextUser, provider);
    }

    /**
     * True if the user may perform officer/management-level actions on the committee:
     * staff, or an active officer of that specific committee. Fails closed.
     */
    public static async CanActOnCommittee(committeeID: string | null, contextUser: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        if (!committeeID || !UUID_RE.test(committeeID)) return false;
        try {
            if (await this.IsStaffUser(contextUser, provider)) return true;
            return await this.isActiveOfficer(committeeID, contextUser, provider);
        } catch (error) {
            LogError(`[CommitteeAuthorization] CanActOnCommittee failed for committee ${committeeID}: ${errorMessage(error)}`);
            return false;
        }
    }

    /**
     * True if the user may look at the committee's ballots: staff, or an active member (any role) of that committee.
     * Participation on a ballot is visible to the whole committee; the choices never are. Fails closed.
     */
    public static async CanViewCommittee(committeeID: string | null, contextUser: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        if (!committeeID || !UUID_RE.test(committeeID)) return false;
        try {
            if (await this.IsStaffUser(contextUser, provider)) return true;
            return await this.isActiveMember(committeeID, contextUser, provider);
        } catch (error) {
            LogError(`[CommitteeAuthorization] CanViewCommittee failed for committee ${committeeID}: ${errorMessage(error)}`);
            return false;
        }
    }

    /** Resolves the owning CommitteeID for a meeting, or null if not found. */
    public static async GetMeetingCommitteeID(meetingID: string, contextUser: UserInfo, provider: IMetadataProvider): Promise<string | null> {
        return this.lookupCommitteeID('Committees: Meetings', meetingID, contextUser, provider);
    }

    /** Resolves the owning CommitteeID for a ballot, or null if not found. */
    public static async GetBallotCommitteeID(ballotID: string, contextUser: UserInfo, provider: IMetadataProvider): Promise<string | null> {
        return this.lookupCommitteeID('Committees: Ballots', ballotID, contextUser, provider);
    }

    /** Single-record CommitteeID lookup by primary key; null if missing or invalid. */
    private static async lookupCommitteeID(entityName: string, id: string, contextUser: UserInfo, provider: IMetadataProvider): Promise<string | null> {
        if (!UUID_RE.test(id)) return null;
        const rv = RunView.FromMetadataProvider(provider);
        const result = await rv.RunView<CommitteeIdRow>({
            EntityName: entityName,
            ExtraFilter: `ID = '${id}'`,
            Fields: ['CommitteeID'],
            MaxRows: 1,
            ResultType: 'simple',
        }, contextUser);
        if (result.Success && result.Results && result.Results.length > 0) {
            return result.Results[0].CommitteeID ?? null;
        }
        return null;
    }

    /** True if the user is an active officer of the committee. */
    private static async isActiveOfficer(committeeID: string, contextUser: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        const personID = await this.resolvePersonID(contextUser, provider);
        if (!personID) return false;

        const termIDs = await this.committeeTermIDs(committeeID, contextUser, provider);
        if (termIDs.length === 0) return false;

        const roleIDs = await this.activeMembershipRoleIDs(personID, termIDs, contextUser, provider);
        if (roleIDs.length === 0) return false;

        return this.anyRoleIsOfficer(roleIDs, contextUser, provider);
    }

    /** True if the user holds an active membership, in any role, in one of the committee's terms. */
    private static async isActiveMember(committeeID: string, contextUser: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        const personID = await this.resolvePersonID(contextUser, provider);
        if (!personID) return false;
        const termIDs = await this.committeeTermIDs(committeeID, contextUser, provider);
        if (termIDs.length === 0) return false;
        return (await this.activeMembershipRoleIDs(personID, termIDs, contextUser, provider)).length > 0;
    }

    /**
     * The Person the current user is bound to, or null: the user's own People link
     * (`LinkedEntityID` / `LinkedEntityRecordID`) first, then the deprecated `Person.LinkedUserID`.
     * Throws when the lookup fails, which the public checks turn into "not authorized".
     */
    private static async resolvePersonID(contextUser: UserInfo, provider: IMetadataProvider): Promise<string | null> {
        return ResolvePersonIDForUser(contextUser, provider, contextUser);
    }

    /** Returns all Term IDs that belong to the given committee. */
    private static async committeeTermIDs(committeeID: string, contextUser: UserInfo, provider: IMetadataProvider): Promise<string[]> {
        const rv = RunView.FromMetadataProvider(provider);
        const result = await rv.RunView<IdRow>({
            EntityName: 'Committees: Terms',
            ExtraFilter: `CommitteeID = '${committeeID}'`,
            Fields: ['ID'],
            ResultType: 'simple',
        }, contextUser);
        if (result.Success && result.Results) {
            return result.Results.map(r => r.ID);
        }
        return [];
    }

    /** Returns the role IDs of the person's ACTIVE memberships within the given terms. */
    private static async activeMembershipRoleIDs(
        personID: string,
        termIDs: string[],
        contextUser: UserInfo,
        provider: IMetadataProvider,
    ): Promise<string[]> {
        const termList = termIDs.map(id => `'${id}'`).join(',');
        const rv = RunView.FromMetadataProvider(provider);
        const result = await rv.RunView<MembershipRoleRow>({
            EntityName: 'Committees: Memberships',
            ExtraFilter: `PersonID = '${personID}' AND Status = 'Active' AND TermID IN (${termList})`,
            Fields: ['RoleID'],
            ResultType: 'simple',
        }, contextUser);
        if (result.Success && result.Results) {
            return result.Results.map(r => r.RoleID).filter(id => !!id);
        }
        return [];
    }

    /** True if any of the given role IDs is an officer role. */
    private static async anyRoleIsOfficer(roleIDs: string[], contextUser: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        const roleList = [...new Set(roleIDs)].map(id => `'${id}'`).join(',');
        const rv = RunView.FromMetadataProvider(provider);
        const result = await rv.RunView<RoleOfficerRow>({
            EntityName: 'Committees: Roles',
            ExtraFilter: `ID IN (${roleList}) AND IsOfficer = 1`,
            Fields: ['ID', 'IsOfficer'],
            MaxRows: 1,
            ResultType: 'simple',
        }, contextUser);
        return result.Success === true && Array.isArray(result.Results) && result.Results.length > 0;
    }
}

/** Extracts a human-readable message from an unknown error value. */
function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
