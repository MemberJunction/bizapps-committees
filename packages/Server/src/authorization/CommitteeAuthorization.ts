import { Metadata, RunView, LogError, type IMetadataProvider, type UserInfo } from '@memberjunction/core';
import { ResolvePersonIDForUser } from '@mj-biz-apps/common-entities';
import { GetReadWriteProvider, type AppContext } from '@memberjunction/server';
import { CommitteesLookupEngine } from '@mj-biz-apps/committees-core';
import { COMMITTEES_ENTITY_ID } from '@mj-biz-apps/committees-core-entities-server';
import { CommitteeOrganizationAccess } from '@mj-biz-apps/committees-core-entities-server/access';

/** Read-only shape for a single-column ID lookup. */
interface IdRow {
    ID: string;
}

/** Read-only shape for a CommitteeID lookup on an owning record. */
interface CommitteeIdRow {
    CommitteeID: string | null;
}

/** Read-only shape for a Motion Committee/Meeting lookup. */
interface MotionCommitteeRow {
    CommitteeID: string | null;
    MeetingID: string | null;
}

/** Read-only shape for a Tasks Meeting Link record reference. */
interface MeetingLinkRow {
    RecordID: string;
}

/** Read-only shape for an active-membership role lookup. */
interface MembershipRoleRow {
    RoleID: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IN_CHUNK_SIZE = 400;

/**
 * Committee-scoped authorization for privileged GraphQL mutations and Actions.
 *
 * All checks FAIL CLOSED: any lookup error, missing record, or unresolved person
 * yields "not authorized".
 *
 * Staff are decided by role (`CommitteeOrganizationAccess.IsCommitteesStaff`), never by the
 * user's own install of the Committee Management application (`MJ: User Applications`), which
 * any UI user can create for themselves.
 *
 * Every read runs on the provider handed in (a resolver passes the request's, from
 * {@link CommitteeAuthorization.RequestProvider}); callers without a request fall back to
 * `Metadata.Provider`.
 *
 * The officer path mirrors the client-side CommitteePermissionHelper:
 * User -> Person (BizApps Common's ResolvePersonIDForUser: the user's own People link, else the
 * deprecated Person.LinkedUserID) -> active Membership -> Term (ParentID = Committee) -> Committee,
 * with the membership Role's IsOfficer flag granting officer authority.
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
    public static async IsStaffUser(contextUser: UserInfo, provider: IMetadataProvider = Metadata.Provider): Promise<boolean> {
        return CommitteeOrganizationAccess.Current.IsCommitteesStaff(contextUser, provider);
    }

    /**
     * True if the user may perform officer/management-level actions on the committee:
     * staff, or an active officer of that specific committee. Fails closed.
     */
    public static async CanActOnCommittee(
        committeeID: string | null,
        contextUser: UserInfo,
        provider: IMetadataProvider = Metadata.Provider,
    ): Promise<boolean> {
        if (!committeeID || !UUID_RE.test(committeeID)) return false;
        try {
            return await this.checkCommitteeAccess(committeeID, true, contextUser, provider);
        } catch (error) {
            LogError(`[CommitteeAuthorization] CanActOnCommittee failed for committee ${committeeID}: ${errorMessage(error)}`);
            return false;
        }
    }

    /**
     * True if the user may view committee records/ballots/votes: staff, or an active member
     * (any role) of that committee. Fails closed.
     */
    public static async CanViewCommittee(
        committeeID: string | null,
        contextUser: UserInfo,
        provider: IMetadataProvider = Metadata.Provider,
    ): Promise<boolean> {
        if (!committeeID || !UUID_RE.test(committeeID)) return false;
        try {
            return await this.checkCommitteeAccess(committeeID, false, contextUser, provider);
        } catch (error) {
            LogError(`[CommitteeAuthorization] CanViewCommittee failed for committee ${committeeID}: ${errorMessage(error)}`);
            return false;
        }
    }

    /**
     * Resolves the owning CommitteeID for an MJ_BizApps_Tasks: Meetings record via
     * Committees: Meeting Governances or MJ_BizApps_Tasks: Meeting Links.
     */
    public static async GetMeetingCommitteeID(
        meetingID: string,
        contextUser: UserInfo,
        provider: IMetadataProvider = Metadata.Provider,
    ): Promise<string | null> {
        if (!UUID_RE.test(meetingID)) return null;
        const rv = RunView.FromMetadataProvider(provider);
        const [govRes, linkRes] = await rv.RunViews([
            {
                EntityName: 'Committees: Meeting Governances',
                ExtraFilter: `MeetingID = '${meetingID}'`,
                Fields: ['CommitteeID'],
                MaxRows: 1,
                ResultType: 'simple',
            },
            {
                EntityName: 'MJ_BizApps_Tasks: Meeting Links',
                ExtraFilter: `MeetingID = '${meetingID}' AND EntityID = '${COMMITTEES_ENTITY_ID}'`,
                Fields: ['RecordID'],
                MaxRows: 1,
                ResultType: 'simple',
            },
        ], contextUser);

        if (govRes?.Success && govRes.Results && govRes.Results.length > 0) {
            const cid = (govRes.Results as CommitteeIdRow[])[0].CommitteeID;
            if (cid && UUID_RE.test(cid)) return cid;
        }
        if (linkRes?.Success && linkRes.Results && linkRes.Results.length > 0) {
            const rid = (linkRes.Results as MeetingLinkRow[])[0].RecordID;
            if (rid && UUID_RE.test(rid)) return rid;
        }
        return null;
    }

    /**
     * Resolves the owning CommitteeID for a Committees: Motions record (via Motion.CommitteeID
     * or via its MeetingID -> GetMeetingCommitteeID).
     */
    public static async GetMotionCommitteeID(
        motionID: string,
        contextUser: UserInfo,
        provider: IMetadataProvider = Metadata.Provider,
    ): Promise<string | null> {
        if (!UUID_RE.test(motionID)) return null;
        const rv = RunView.FromMetadataProvider(provider);
        const result = await rv.RunView<MotionCommitteeRow>({
            EntityName: 'Committees: Motions',
            ExtraFilter: `ID = '${motionID}'`,
            Fields: ['CommitteeID', 'MeetingID'],
            MaxRows: 1,
            ResultType: 'simple',
        }, contextUser);
        if (!result.Success || !result.Results || result.Results.length === 0) {
            return null;
        }
        const row = result.Results[0];
        if (row.CommitteeID && UUID_RE.test(row.CommitteeID)) {
            return row.CommitteeID;
        }
        if (row.MeetingID && UUID_RE.test(row.MeetingID)) {
            return this.GetMeetingCommitteeID(row.MeetingID, contextUser, provider);
        }
        return null;
    }

    /**
     * Staff (by role) pass outright. Otherwise resolves the caller's Person and the committee's
     * TermIDs (via ParentID), then checks active membership and (when required) officer role via
     * CommitteesLookupEngine. Fails closed.
     */
    private static async checkCommitteeAccess(
        committeeID: string,
        requireOfficer: boolean,
        contextUser: UserInfo,
        provider: IMetadataProvider,
    ): Promise<boolean> {
        if (await this.IsStaffUser(contextUser, provider)) return true;

        const rv = RunView.FromMetadataProvider(provider);
        const [personID, termsRes] = await Promise.all([
            ResolvePersonIDForUser(contextUser, provider, contextUser),
            rv.RunView<IdRow>({
                EntityName: 'Committees: Terms',
                ExtraFilter: `ParentID = '${committeeID}'`,
                Fields: ['ID'],
                ResultType: 'simple',
            }, contextUser),
        ]);
        if (!personID || !UUID_RE.test(personID)) return false;

        if (!termsRes?.Success) return false;
        const termIDs = (termsRes.Results ?? []).map(r => r.ID).filter(id => Boolean(id) && UUID_RE.test(id));
        if (termIDs.length === 0) return false;

        const roleIDs = await this.activeMembershipRoleIDs(rv, personID, termIDs, contextUser);
        if (roleIDs.length === 0) return false;
        if (!requireOfficer) return true;

        await CommitteesLookupEngine.Instance.Config(false, contextUser, provider);
        return roleIDs.some(roleID => CommitteesLookupEngine.Instance.IsOfficerRole(roleID));
    }

    /** Returns the role IDs of the person's ACTIVE memberships within the given terms (chunked safely). */
    private static async activeMembershipRoleIDs(
        rv: RunView,
        personID: string,
        termIDs: string[],
        contextUser: UserInfo
    ): Promise<string[]> {
        const queries = [];
        for (let i = 0; i < termIDs.length; i += IN_CHUNK_SIZE) {
            const chunk = termIDs.slice(i, i + IN_CHUNK_SIZE);
            const termList = chunk.map(id => `'${id}'`).join(',');
            queries.push({
                EntityName: 'Committees: Memberships',
                ExtraFilter: `PersonID = '${personID}' AND Status = 'Active' AND TermID IN (${termList})`,
                Fields: ['RoleID'],
                ResultType: 'simple' as const,
            });
        }

        const results = await rv.RunViews(queries, contextUser);
        const roleIDs: string[] = [];
        for (const result of results) {
            if (!result.Success) {
                return [];
            }
            for (const row of (result.Results ?? []) as MembershipRoleRow[]) {
                if (row.RoleID) {
                    roleIDs.push(row.RoleID);
                }
            }
        }
        return roleIDs;
    }
}

/** Extracts a human-readable message from an unknown error value. */
function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
