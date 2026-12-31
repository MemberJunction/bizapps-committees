import {
    type IMetadataProvider,
    Metadata,
    RunView,
    type UserInfo,
} from '@memberjunction/core';
import {
    type VotingAnchor,
    type VotingContestSpec,
    type VotingCreateElectionInput,
    VotingCreateElectionOperation,
    type VotingGetResultsOutput,
    VotingGetResultsOperation,
    type VotingGetRollCallOutput,
    VotingGetRollCallOperation,
    type VotingResultsAudience,
    type VotingResultsTiming,
    type VotingSecrecyMode,
    type VotingThresholdKind,
} from '@mj-biz-apps/voting-entities';
import type { mjBizAppsCommitteesMotionEntity } from '@mj-biz-apps/committees-entities';
import { CommitteesLookupEngine } from '../engines/CommitteesLookupEngine.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMMITTEES_ENTITY_ID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';
const IN_CLAUSE_CHUNK_SIZE = 400;

export type MotionResultValue = mjBizAppsCommitteesMotionEntity['Result'];

export interface MotionVoteTally {
    Yes: number;
    No: number;
    Abstain: number;
    Cast: number;
    Outstanding: number;
}

export interface MotionRow {
    ID: string;
    CommitteeID?: string | null;
    MeetingID: string | null;
    AgendaItemID: string | null;
    VotingElectionID?: string | null;
    Name: string;
    Description: string | null;
    MovedByMembershipID: string | null;
    SecondedByMembershipID: string | null;
    Result: MotionResultValue | string;
    ResultSummary: string | null;
    YesCount: number | null;
    NoCount: number | null;
    AbstainCount: number | null;
    Notes: string | null;
    __mj_CreatedAt: Date | string;
}

export interface MeetingRefRow {
    ID: string;
    CommitteeID: string;
    Committee: string;
    Name: string;
    StartDateTime: Date;
}

export interface MembershipRefRow {
    ID: string;
    PersonID: string;
    Person: string;
    Role: string;
}

export interface VotingElectionSummaryRow {
    ID: string;
    Name: string;
    Status: string;
    SecrecyMode: VotingSecrecyMode;
    ClosesAt: Date | string | null;
}

/** One row of the cross-committee motion register. */
export interface MotionRegisterRow {
    MotionID: string;
    Name: string;
    Description: string | null;
    CommitteeID: string | null;
    CommitteeName: string | null;
    MeetingID: string | null;
    MeetingTitle: string | null;
    /** Null for between-meeting (e-ballot) motions — register renders "Between meetings". */
    MeetingDate: Date | null;
    MovedByName: string | null;
    SecondedByName: string | null;
    Result: string;
    Tally: MotionVoteTally | null;
    /** True when the motion has no meeting (decided by e-ballot). */
    IsBallotMotion: boolean;
    VotingElectionID: string | null;
    ElectionStatus: string | null;
    SecrecyMode: VotingSecrecyMode | null;
    Notes: string | null;
}

export interface MotionRegisterData {
    Rows: MotionRegisterRow[];
    /** Membership lookup shared by roll-call and mover/seconder rendering. */
    MembershipsByID: Map<string, MembershipRefRow>;
    /** Linked BizApps Voting election metadata keyed by lowercased ElectionID. */
    ElectionsByID: Map<string, VotingElectionSummaryRow>;
}

export interface BuildCreateMotionElectionParams {
    MotionID: string;
    CommitteeID: string;
    ActiveTermID: string;
    Name: string;
    Description?: string | null;
    ElectionTypeCode?: 'motion' | 'board-election';
    SecrecyMode?: VotingSecrecyMode;
    Threshold?: VotingThresholdKind;
    ResultsTiming?: VotingResultsTiming;
    ResultsAudience?: VotingResultsAudience;
    ClosesAt?: string;
    VotingRoleIDs?: ReadonlyArray<string>;
    Seats?: number;
    CandidateOptions?: ReadonlyArray<{ Label: string; Description?: string; CandidatePersonID?: string }>;
}

export interface LaunchMotionVoteParams {
    MotionID: string;
    CommitteeID?: string | null;
    TermID?: string | null;
    ElectionTypeCode?: 'motion' | 'board-election';
    SecrecyMode?: VotingSecrecyMode;
    Threshold?: VotingThresholdKind;
    ResultsTiming?: VotingResultsTiming;
    ResultsAudience?: VotingResultsAudience;
    ClosesAt?: string;
    Seats?: number;
    CandidateOptions?: ReadonlyArray<{ Label: string; Description?: string; CandidatePersonID?: string }>;
}

export interface LaunchMotionVoteResult {
    Success: boolean;
    MotionID: string;
    CommitteeID: string | null;
    TermID: string | null;
    ElectionID: string | null;
    ElectionInput?: VotingCreateElectionInput;
    ErrorMessage?: string;
}

export interface MappedMotionTally {
    Result: MotionResultValue;
    YesCount: number;
    NoCount: number;
    AbstainCount: number;
    VotesCast: number;
    ResultSummary: string;
    IsFinal: boolean;
}

export interface SyncMotionResultsResult {
    Success: boolean;
    MotionID: string;
    ElectionID: string | null;
    Synced: boolean;
    Visible: boolean;
    IsFinal: boolean;
    Result?: MotionResultValue;
    YesCount?: number;
    NoCount?: number;
    AbstainCount?: number;
    ResultSummary?: string;
    ErrorMessage?: string;
}

export interface VotingOperationExecutors {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    createElection?: (input: VotingCreateElectionInput, contextUser?: UserInfo, provider?: IMetadataProvider) => Promise<{
        Success: boolean;
        ElectionID?: string;
        ErrorMessage?: string;
    }>;
    getResults?: (electionId: string, contextUser?: UserInfo, provider?: IMetadataProvider) => Promise<{
        Success: boolean;
        Output?: VotingGetResultsOutput;
        ErrorMessage?: string;
    }>;
    getRollCall?: (electionId: string, contextUser?: UserInfo, provider?: IMetadataProvider) => Promise<{
        Success: boolean;
        Output?: VotingGetRollCallOutput;
        ErrorMessage?: string;
    }>;
}

interface RawMeetingRow {
    ID: string;
    Name: string;
    StartsAt: string | Date;
}

interface RawMeetingLinkRow {
    MeetingID: string;
    RecordID: string;
}

interface RawCommitteeNameRow {
    ID: string;
    Name: string;
}

interface RawTermIdRow {
    ID: string;
    StartedAt: string | Date | null;
}

interface RawContestOptionRow {
    ID: string;
    Label: string;
    Sequence: number;
}

function assertUuid(value: string | null | undefined, label: string): string {
    const trimmed = value?.trim() ?? '';
    if (!UUID_PATTERN.test(trimmed)) {
        throw new Error(`${label} must be a valid UUID.`);
    }
    return trimmed;
}

function chunkArray<T>(items: ReadonlyArray<T>, size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < items.length; i += size) {
        chunks.push(items.slice(i, i + size));
    }
    return chunks;
}

function resolveRunView(provider?: IMetadataProvider): RunView {
    return provider ? RunView.FromMetadataProvider(provider) : new RunView();
}

function resolveMetadata(provider?: IMetadataProvider): IMetadataProvider {
    return provider ?? Metadata.Provider;
}

/**
 * Motion register and BizApps Voting orchestration service (C4).
 *
 * - Reads motions, Tasks meetings, and linked BizApps Voting elections in batched `RunViews`.
 * - Launches formal motion / board-election votes via `Voting.CreateElection` with
 *   explicit `Committees: Motions` + `Committees: Committees` anchors and `entity-query`
 *   eligibility against active voting memberships in the active term.
 * - Persists `Motion.VotingElectionID` and syncs aggregate tallies (`Result`, `YesCount`,
 *   `NoCount`, `AbstainCount`) from `Voting.GetResults` when tallied/closed.
 */
export class MotionService {
    private readonly executors: VotingOperationExecutors;

    constructor(executors: VotingOperationExecutors = {}) {
        this.executors = executors;
    }

    /**
     * Load the cross-committee or single-committee motion register in batched `RunViews`
     * calls (never querying dropped `Committees: Meetings` or `Committees: Votes`).
     */
    public async GetRegister(
        committeeID?: string,
        contextUser?: UserInfo,
        provider?: IMetadataProvider
    ): Promise<MotionRegisterData> {
        const rv = resolveRunView(provider);
        const [motions, meetings, links, committees, memberships] = await rv.RunViews([
            {
                EntityName: 'Committees: Motions',
                Fields: [
                    'ID', 'CommitteeID', 'MeetingID', 'AgendaItemID', 'VotingElectionID',
                    'Name', 'Description', 'MovedByMembershipID', 'SecondedByMembershipID',
                    'Result', 'ResultSummary', 'YesCount', 'NoCount', 'AbstainCount',
                    'Notes', '__mj_CreatedAt',
                ],
                OrderBy: '__mj_CreatedAt DESC',
                ResultType: 'simple',
            },
            { EntityName: 'MJ_BizApps_Tasks: Meetings', Fields: ['ID', 'Name', 'StartsAt'], ResultType: 'simple' },
            { EntityName: 'MJ_BizApps_Tasks: Meeting Links', ExtraFilter: `EntityID = '${COMMITTEES_ENTITY_ID}'`, Fields: ['MeetingID', 'RecordID'], ResultType: 'simple' },
            { EntityName: 'Committees: Committees', Fields: ['ID', 'Name'], ResultType: 'simple' },
            { EntityName: 'Committees: Memberships', Fields: ['ID', 'PersonID', 'Person', 'Role'], ResultType: 'simple' },
        ], contextUser);

        const motionRows: MotionRow[] = motions?.Success ? (motions.Results as MotionRow[]) : [];
        const rawMeetings: RawMeetingRow[] = meetings?.Success ? (meetings.Results as RawMeetingRow[]) : [];
        const rawLinks: RawMeetingLinkRow[] = links?.Success ? (links.Results as RawMeetingLinkRow[]) : [];
        const rawCommittees: RawCommitteeNameRow[] = committees?.Success ? (committees.Results as RawCommitteeNameRow[]) : [];

        const committeeNameByID = new Map(rawCommittees.map(c => [c.ID.toLowerCase(), c.Name]));
        const committeeIDByMeeting = new Map(rawLinks.map(l => [l.MeetingID.toLowerCase(), l.RecordID]));

        const meetingRows: MeetingRefRow[] = rawMeetings
            .filter(m => committeeIDByMeeting.has(m.ID.toLowerCase()))
            .map(m => {
                const cid = committeeIDByMeeting.get(m.ID.toLowerCase()) as string;
                return {
                    ID: m.ID,
                    CommitteeID: cid,
                    Committee: committeeNameByID.get(cid.toLowerCase()) ?? '',
                    Name: m.Name,
                    StartDateTime: new Date(m.StartsAt),
                };
            });

        const membershipRows: MembershipRefRow[] = memberships?.Success ? (memberships.Results as MembershipRefRow[]) : [];
        const elections = await this.loadElectionsForMotions(rv, motionRows, contextUser);

        const data = MotionService.BuildRegister(motionRows, meetingRows, membershipRows, elections, committeeNameByID);
        if (committeeID) {
            data.Rows = data.Rows.filter(r => r.CommitteeID != null && r.CommitteeID.toLowerCase() === committeeID.toLowerCase());
        }
        return data;
    }

    /**
     * Pure assembly: joins motions to Tasks meetings, committees, people, and linked
     * BizApps Voting elections.
     */
    public static BuildRegister(
        motions: ReadonlyArray<MotionRow>,
        meetings: ReadonlyArray<MeetingRefRow>,
        memberships: ReadonlyArray<MembershipRefRow>,
        elections: ReadonlyArray<VotingElectionSummaryRow> = [],
        committeeNamesByID: ReadonlyMap<string, string> = new Map()
    ): MotionRegisterData {
        const meetingsByID = new Map(meetings.map(m => [m.ID.toLowerCase(), m]));
        const membershipsByID = new Map(memberships.map(m => [m.ID.toLowerCase(), m]));
        const electionsByID = new Map(elections.map(e => [e.ID.toLowerCase(), e]));

        const rows = motions.map(m =>
            MotionService.buildRow(m, meetingsByID, membershipsByID, electionsByID, committeeNamesByID)
        );
        return { Rows: rows, MembershipsByID: membershipsByID, ElectionsByID: electionsByID };
    }

    /**
     * Builds the typed `Voting.CreateElection` input payload for a committee motion or
     * officer/board election with Motion + Committee anchors and `entity-query` eligibility.
     */
    public static BuildCreateMotionElectionInput(params: BuildCreateMotionElectionParams): VotingCreateElectionInput {
        const motionId = assertUuid(params.MotionID, 'MotionID');
        const committeeId = assertUuid(params.CommitteeID, 'CommitteeID');
        const activeTermId = assertUuid(params.ActiveTermID, 'ActiveTermID');
        const electionTypeCode = params.ElectionTypeCode ?? 'motion';
        const secrecyMode: VotingSecrecyMode = params.SecrecyMode ?? 'Confidential';
        const threshold: VotingThresholdKind = params.Threshold ?? 'Majority';

        const anchors: VotingAnchor[] = [
            { EntityName: 'Committees: Motions', RecordID: motionId, IsPrimary: true },
            { EntityName: 'Committees: Committees', RecordID: committeeId },
        ];

        const validRoleIds = (params.VotingRoleIDs ?? []).filter(id => UUID_PATTERN.test(id.trim()));
        const roleFilter = validRoleIds.length > 0
            ? ` AND RoleID IN (${validRoleIds.map(id => `'${id.trim()}'`).join(',')})`
            : '';

        const extraFilter = `TermID = '${activeTermId}' AND Status = 'Active'${roleFilter}`;

        const contest: VotingContestSpec = electionTypeCode === 'board-election'
            ? {
                Name: params.Name,
                Description: params.Description ?? undefined,
                Kind: 'Office',
                Seats: params.Seats && params.Seats > 0 ? params.Seats : 1,
                TallyMethodCode: 'plurality',
                AllowAbstain: true,
                Options: params.CandidateOptions && params.CandidateOptions.length > 0
                    ? params.CandidateOptions.map(o => ({
                        Label: o.Label,
                        Description: o.Description,
                        CandidatePersonID: o.CandidatePersonID,
                    }))
                    : undefined,
            }
            : {
                Name: params.Name,
                Description: params.Description ?? undefined,
                Kind: 'Motion',
                Seats: 1,
                TallyMethodCode: 'majority',
                Threshold: threshold,
                AllowAbstain: true,
            };

        return {
            ElectionTypeCode: electionTypeCode,
            Name: params.Name,
            Description: params.Description ?? undefined,
            Anchors: anchors,
            EligibilitySource: {
                Code: 'entity-query',
                Settings: {
                    EntityName: 'Committees: Memberships',
                    ExtraFilter: extraFilter,
                    PersonIDField: 'PersonID',
                },
            },
            SecrecyMode: secrecyMode,
            ResultsTiming: params.ResultsTiming ?? (secrecyMode === 'Open' ? 'Live' : 'AfterClose'),
            ResultsAudience: params.ResultsAudience ?? 'Voters',
            ClosesAt: params.ClosesAt,
            Contests: [contest],
        };
    }

    /**
     * Maps `Voting.GetResults` output (plus optional contest option labels) into aggregate
     * `Motion` tally columns (`Result`, `YesCount`, `NoCount`, `AbstainCount`, `ResultSummary`).
     */
    public static MapVotingResultsToMotionTally(
        results: VotingGetResultsOutput,
        optionLabelsById: ReadonlyMap<string, string> = new Map()
    ): MappedMotionTally | null {
        const contest = results.Contests?.[0];
        if (!contest) {
            return null;
        }

        let yesCount = 0;
        let noCount = 0;
        for (const opt of contest.Options) {
            const label = (optionLabelsById.get(opt.OptionID.toLowerCase()) ?? '').trim().toLowerCase();
            if (label === 'yes' || label === 'approve' || label === 'for' || (!label && opt.Position === 1)) {
                yesCount += opt.Votes;
            } else if (label === 'no' || label === 'disapprove' || label === 'against' || (!label && opt.Position === 2)) {
                noCount += opt.Votes;
            }
        }

        const abstainCount = contest.Abstentions ?? 0;
        let mappedResult: MotionResultValue = 'Pending';
        switch (contest.Outcome) {
            case 'Passed':
            case 'Decided':
                mappedResult = 'Passed';
                break;
            case 'Failed':
            case 'NoQuorum':
            case 'Void':
            case 'Tied':
                mappedResult = 'Failed';
                break;
            case 'Running':
                mappedResult = 'Pending';
                break;
        }

        const isFinal = Boolean(results.IsFinal);
        const summary = `Tallied via BizApps Voting (${contest.Outcome}): ${yesCount} Yes, ${noCount} No, ${abstainCount} Abstain (${contest.VotesCast} cast).`;

        return {
            Result: mappedResult,
            YesCount: yesCount,
            NoCount: noCount,
            AbstainCount: abstainCount,
            VotesCast: contest.VotesCast,
            ResultSummary: summary,
            IsFinal: isFinal,
        };
    }

    /**
     * Launches a formal `MJ_BizApps_Voting: Elections` vote for a `Committees: Motions` record,
     * persists `Motion.VotingElectionID`, and returns the linked ElectionID.
     */
    public async LaunchMotionVote(
        params: LaunchMotionVoteParams,
        contextUser?: UserInfo,
        provider?: IMetadataProvider
    ): Promise<LaunchMotionVoteResult> {
        let motionId: string;
        try {
            motionId = assertUuid(params.MotionID, 'MotionID');
        } catch (err) {
            return {
                Success: false,
                MotionID: params.MotionID,
                CommitteeID: params.CommitteeID ?? null,
                TermID: params.TermID ?? null,
                ElectionID: null,
                ErrorMessage: err instanceof Error ? err.message : String(err),
            };
        }

        const md = resolveMetadata(provider);
        const motion = await md.GetEntityObject<mjBizAppsCommitteesMotionEntity>('Committees: Motions', contextUser);
        if (!(await motion.Load(motionId))) {
            return {
                Success: false,
                MotionID: motionId,
                CommitteeID: params.CommitteeID ?? null,
                TermID: params.TermID ?? null,
                ElectionID: null,
                ErrorMessage: `Motion '${motionId}' was not found.`,
            };
        }

        if (motion.VotingElectionID && UUID_PATTERN.test(motion.VotingElectionID)) {
            return {
                Success: false,
                MotionID: motionId,
                CommitteeID: motion.CommitteeID ?? params.CommitteeID ?? null,
                TermID: params.TermID ?? null,
                ElectionID: motion.VotingElectionID,
                ErrorMessage: `Motion '${motionId}' is already linked to election '${motion.VotingElectionID}'.`,
            };
        }

        const committeeId = await this.resolveCommitteeIdForMotion(motion, params.CommitteeID, contextUser, md);
        if (!committeeId) {
            return {
                Success: false,
                MotionID: motionId,
                CommitteeID: null,
                TermID: params.TermID ?? null,
                ElectionID: null,
                ErrorMessage: 'Unable to resolve owning CommitteeID for motion.',
            };
        }

        const activeTermId = await this.resolveActiveTermId(committeeId, params.TermID, contextUser, md);
        if (!activeTermId) {
            return {
                Success: false,
                MotionID: motionId,
                CommitteeID: committeeId,
                TermID: null,
                ElectionID: null,
                ErrorMessage: `No active term found for committee '${committeeId}'.`,
            };
        }

        await CommitteesLookupEngine.Instance.Config(false, contextUser, md);
        const votingRoleIDs = CommitteesLookupEngine.Instance.VotingRoles
            .map(r => r.ID)
            .filter(id => UUID_PATTERN.test(id));

        const electionInput = MotionService.BuildCreateMotionElectionInput({
            MotionID: motion.ID,
            CommitteeID: committeeId,
            ActiveTermID: activeTermId,
            Name: motion.Name,
            Description: motion.Description,
            ElectionTypeCode: params.ElectionTypeCode,
            SecrecyMode: params.SecrecyMode,
            Threshold: params.Threshold,
            ResultsTiming: params.ResultsTiming,
            ResultsAudience: params.ResultsAudience,
            ClosesAt: params.ClosesAt,
            VotingRoleIDs: votingRoleIDs,
            Seats: params.Seats,
            CandidateOptions: params.CandidateOptions,
        });

        const execCreate = this.executors.createElection
            ?? (async (input: VotingCreateElectionInput, user?: UserInfo, prov?: IMetadataProvider) => {
                const res = await new VotingCreateElectionOperation().Execute(input, { provider: prov ?? md, user });
                if (!res.Success || !res.Output?.Success || !res.Output.ElectionID) {
                    return {
                        Success: false,
                        ErrorMessage: res.Output?.Message ?? res.ErrorMessage ?? 'Voting.CreateElection failed.',
                    };
                }
                return { Success: true, ElectionID: res.Output.ElectionID };
            });

        const createRes = await execCreate(electionInput, contextUser, md);
        if (!createRes.Success || !createRes.ElectionID) {
            return {
                Success: false,
                MotionID: motion.ID,
                CommitteeID: committeeId,
                TermID: activeTermId,
                ElectionID: null,
                ElectionInput: electionInput,
                ErrorMessage: createRes.ErrorMessage ?? 'Voting.CreateElection did not return an ElectionID.',
            };
        }

        motion.VotingElectionID = createRes.ElectionID;
        if (!motion.CommitteeID) {
            motion.CommitteeID = committeeId;
        }
        const saved = await motion.Save();
        if (!saved) {
            return {
                Success: false,
                MotionID: motion.ID,
                CommitteeID: committeeId,
                TermID: activeTermId,
                ElectionID: createRes.ElectionID,
                ElectionInput: electionInput,
                ErrorMessage: motion.LatestResult?.Message ?? 'Failed to persist Motion.VotingElectionID.',
            };
        }

        return {
            Success: true,
            MotionID: motion.ID,
            CommitteeID: committeeId,
            TermID: activeTermId,
            ElectionID: createRes.ElectionID,
            ElectionInput: electionInput,
        };
    }

    /**
     * Fetches results from `Voting.GetResults` for `motion.VotingElectionID` and updates
     * `Motion.Result`, `YesCount`, `NoCount`, `AbstainCount`, and `ResultSummary`.
     */
    public async SyncMotionResultsFromVoting(
        motionIdInput: string,
        contextUser?: UserInfo,
        provider?: IMetadataProvider,
        options: { syncWhileRunning?: boolean } = {}
    ): Promise<SyncMotionResultsResult> {
        let motionId: string;
        try {
            motionId = assertUuid(motionIdInput, 'MotionID');
        } catch (err) {
            return {
                Success: false,
                MotionID: motionIdInput,
                ElectionID: null,
                Synced: false,
                Visible: false,
                IsFinal: false,
                ErrorMessage: err instanceof Error ? err.message : String(err),
            };
        }

        const md = resolveMetadata(provider);
        const motion = await md.GetEntityObject<mjBizAppsCommitteesMotionEntity>('Committees: Motions', contextUser);
        if (!(await motion.Load(motionId))) {
            return {
                Success: false,
                MotionID: motionId,
                ElectionID: null,
                Synced: false,
                Visible: false,
                IsFinal: false,
                ErrorMessage: `Motion '${motionId}' was not found.`,
            };
        }

        const electionId = motion.VotingElectionID;
        if (!electionId || !UUID_PATTERN.test(electionId)) {
            return {
                Success: false,
                MotionID: motionId,
                ElectionID: null,
                Synced: false,
                Visible: false,
                IsFinal: false,
                ErrorMessage: `Motion '${motionId}' has no linked VotingElectionID.`,
            };
        }

        const execResults = this.executors.getResults
            ?? (async (elId: string, user?: UserInfo, prov?: IMetadataProvider) => {
                const res = await new VotingGetResultsOperation().Execute({ ElectionID: elId }, { provider: prov ?? md, user });
                if (!res.Success || !res.Output?.Success) {
                    return {
                        Success: false,
                        ErrorMessage: res.Output?.Message ?? res.ErrorMessage ?? 'Voting.GetResults failed.',
                    };
                }
                return { Success: true, Output: res.Output };
            });

        const res = await execResults(electionId, contextUser, md);
        if (!res.Success || !res.Output) {
            return {
                Success: false,
                MotionID: motionId,
                ElectionID: electionId,
                Synced: false,
                Visible: false,
                IsFinal: false,
                ErrorMessage: res.ErrorMessage ?? 'Failed to retrieve results from Voting.GetResults.',
            };
        }

        const out = res.Output;
        if (!out.Visible) {
            return {
                Success: true,
                MotionID: motionId,
                ElectionID: electionId,
                Synced: false,
                Visible: false,
                IsFinal: Boolean(out.IsFinal),
                ErrorMessage: out.Reason,
            };
        }

        if (!out.IsFinal && !options.syncWhileRunning) {
            return {
                Success: true,
                MotionID: motionId,
                ElectionID: electionId,
                Synced: false,
                Visible: true,
                IsFinal: false,
            };
        }

        const firstContestId = out.Contests?.[0]?.ContestID;
        const optionLabels = firstContestId && UUID_PATTERN.test(firstContestId)
            ? await this.loadContestOptionLabels(firstContestId, contextUser, md)
            : new Map<string, string>();

        const mapped = MotionService.MapVotingResultsToMotionTally(out, optionLabels);
        if (!mapped) {
            return {
                Success: true,
                MotionID: motionId,
                ElectionID: electionId,
                Synced: false,
                Visible: true,
                IsFinal: Boolean(out.IsFinal),
                ErrorMessage: 'No contest results present in Voting.GetResults output.',
            };
        }

        motion.Result = mapped.Result;
        motion.YesCount = mapped.YesCount;
        motion.NoCount = mapped.NoCount;
        motion.AbstainCount = mapped.AbstainCount;
        motion.ResultSummary = mapped.ResultSummary;

        const saved = await motion.Save();
        if (!saved) {
            return {
                Success: false,
                MotionID: motionId,
                ElectionID: electionId,
                Synced: false,
                Visible: true,
                IsFinal: mapped.IsFinal,
                ErrorMessage: motion.LatestResult?.Message ?? 'Failed to save synced Motion tally.',
            };
        }

        return {
            Success: true,
            MotionID: motionId,
            ElectionID: electionId,
            Synced: true,
            Visible: true,
            IsFinal: mapped.IsFinal,
            Result: mapped.Result,
            YesCount: mapped.YesCount,
            NoCount: mapped.NoCount,
            AbstainCount: mapped.AbstainCount,
            ResultSummary: mapped.ResultSummary,
        };
    }

    /**
     * Retrieves attributed parliamentary roll call for an `Open` secrecy motion election
     * via `Voting.GetRollCall` (enforcing Voting's `RollCallPolicy`).
     */
    public async GetMotionRollCall(
        motionIdInput: string,
        contextUser?: UserInfo,
        provider?: IMetadataProvider
    ): Promise<VotingGetRollCallOutput> {
        const motionId = assertUuid(motionIdInput, 'MotionID');
        const md = resolveMetadata(provider);
        const motion = await md.GetEntityObject<mjBizAppsCommitteesMotionEntity>('Committees: Motions', contextUser);
        if (!(await motion.Load(motionId))) {
            return { Success: false, Message: `Motion '${motionId}' was not found.` };
        }
        if (!motion.VotingElectionID || !UUID_PATTERN.test(motion.VotingElectionID)) {
            return { Success: false, Message: `Motion '${motionId}' has no linked VotingElectionID.` };
        }
        if (this.executors.getRollCall) {
            const custom = await this.executors.getRollCall(motion.VotingElectionID, contextUser, md);
            return custom.Output ?? { Success: custom.Success, Message: custom.ErrorMessage };
        }
        const res = await new VotingGetRollCallOperation().Execute(
            { ElectionID: motion.VotingElectionID },
            { provider: md, user: contextUser }
        );
        return res.Output ?? { Success: false, Message: res.ErrorMessage ?? 'Voting.GetRollCall failed.' };
    }

    private async loadElectionsForMotions(
        rv: RunView,
        motions: ReadonlyArray<MotionRow>,
        contextUser?: UserInfo
    ): Promise<VotingElectionSummaryRow[]> {
        const electionIds = [...new Set(
            motions
                .map(m => m.VotingElectionID ?? null)
                .filter((id): id is string => id != null && UUID_PATTERN.test(id))
        )];
        if (electionIds.length === 0) {
            return [];
        }
        const chunks = chunkArray(electionIds, IN_CLAUSE_CHUNK_SIZE);
        const results = await rv.RunViews(
            chunks.map(chunk => ({
                EntityName: 'MJ_BizApps_Voting: Elections',
                ExtraFilter: `ID IN (${chunk.map(id => `'${id}'`).join(',')})`,
                Fields: ['ID', 'Name', 'Status', 'SecrecyMode', 'ClosesAt'],
                ResultType: 'simple' as const,
            })),
            contextUser
        );
        const rows: VotingElectionSummaryRow[] = [];
        for (const res of results) {
            if (res?.Success && Array.isArray(res.Results)) {
                rows.push(...(res.Results as VotingElectionSummaryRow[]));
            }
        }
        return rows;
    }

    private async loadContestOptionLabels(
        contestId: string,
        contextUser: UserInfo | undefined,
        provider: IMetadataProvider
    ): Promise<Map<string, string>> {
        const rv = resolveRunView(provider);
        const res = await rv.RunView<RawContestOptionRow>({
            EntityName: 'MJ_BizApps_Voting: Contest Options',
            ExtraFilter: `ContestID = '${contestId}'`,
            Fields: ['ID', 'Label', 'Sequence'],
            ResultType: 'simple',
        }, contextUser);
        const map = new Map<string, string>();
        if (res.Success) {
            for (const row of res.Results) {
                map.set(row.ID.toLowerCase(), row.Label);
            }
        }
        return map;
    }

    private async resolveCommitteeIdForMotion(
        motion: mjBizAppsCommitteesMotionEntity,
        explicitCommitteeId: string | null | undefined,
        contextUser: UserInfo | undefined,
        provider: IMetadataProvider
    ): Promise<string | null> {
        if (explicitCommitteeId && UUID_PATTERN.test(explicitCommitteeId)) {
            return explicitCommitteeId.trim();
        }
        if (motion.CommitteeID && UUID_PATTERN.test(motion.CommitteeID)) {
            return motion.CommitteeID;
        }
        if (motion.MeetingID && UUID_PATTERN.test(motion.MeetingID)) {
            const rv = resolveRunView(provider);
            const linkRes = await rv.RunView<RawMeetingLinkRow>({
                EntityName: 'MJ_BizApps_Tasks: Meeting Links',
                ExtraFilter: `MeetingID = '${motion.MeetingID}' AND EntityID = '${COMMITTEES_ENTITY_ID}'`,
                Fields: ['MeetingID', 'RecordID'],
                MaxRows: 1,
                ResultType: 'simple',
            }, contextUser);
            const recordId = linkRes.Success ? linkRes.Results?.[0]?.RecordID : null;
            if (recordId && UUID_PATTERN.test(recordId)) {
                return recordId;
            }
        }
        return null;
    }

    private async resolveActiveTermId(
        committeeId: string,
        explicitTermId: string | null | undefined,
        contextUser: UserInfo | undefined,
        provider: IMetadataProvider
    ): Promise<string | null> {
        if (explicitTermId && UUID_PATTERN.test(explicitTermId)) {
            return explicitTermId.trim();
        }
        const rv = resolveRunView(provider);
        const res = await rv.RunView<RawTermIdRow>({
            EntityName: 'Committees: Terms',
            ExtraFilter: `ParentID = '${committeeId}' AND ClosedAt IS NULL`,
            Fields: ['ID', 'StartedAt'],
            OrderBy: 'StartedAt DESC',
            MaxRows: 1,
            ResultType: 'simple',
        }, contextUser);
        return res.Success ? (res.Results?.[0]?.ID ?? null) : null;
    }

    private static buildRow(
        m: MotionRow,
        meetingsByID: Map<string, MeetingRefRow>,
        membershipsByID: Map<string, MembershipRefRow>,
        electionsByID: Map<string, VotingElectionSummaryRow>,
        committeeNamesByID: ReadonlyMap<string, string>
    ): MotionRegisterRow {
        const meeting = m.MeetingID ? meetingsByID.get(m.MeetingID.toLowerCase()) ?? null : null;
        const committeeId = m.CommitteeID ?? meeting?.CommitteeID ?? null;
        const committeeName = (committeeId ? committeeNamesByID.get(committeeId.toLowerCase()) : null)
            ?? meeting?.Committee
            ?? null;
        const election = m.VotingElectionID ? electionsByID.get(m.VotingElectionID.toLowerCase()) ?? null : null;
        const tally = MotionService.effectiveTally(m);

        return {
            MotionID: m.ID,
            Name: m.Name,
            Description: m.Description,
            CommitteeID: committeeId,
            CommitteeName: committeeName,
            MeetingID: m.MeetingID,
            MeetingTitle: meeting?.Name ?? null,
            MeetingDate: meeting ? new Date(meeting.StartDateTime) : null,
            MovedByName: m.MovedByMembershipID ? membershipsByID.get(m.MovedByMembershipID.toLowerCase())?.Person ?? null : null,
            SecondedByName: m.SecondedByMembershipID ? membershipsByID.get(m.SecondedByMembershipID.toLowerCase())?.Person ?? null : null,
            Result: m.Result,
            Tally: tally,
            IsBallotMotion: m.MeetingID == null,
            VotingElectionID: m.VotingElectionID ?? null,
            ElectionStatus: election?.Status ?? null,
            SecrecyMode: election?.SecrecyMode ?? null,
            Notes: m.Notes,
        };
    }

    private static effectiveTally(m: MotionRow): MotionVoteTally | null {
        if (m.YesCount != null || m.NoCount != null || m.AbstainCount != null) {
            const yes = m.YesCount ?? 0;
            const no = m.NoCount ?? 0;
            const abstain = m.AbstainCount ?? 0;
            return { Yes: yes, No: no, Abstain: abstain, Cast: yes + no + abstain, Outstanding: 0 };
        }
        return null;
    }
}
