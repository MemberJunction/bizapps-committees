import { Injectable, inject } from '@angular/core';
import { CompositeKey, Metadata, RunView, type RunViewParams } from '@memberjunction/core';
import { GraphQLDataProvider } from '@memberjunction/graphql-dataprovider';
import { NavigationService } from '@memberjunction/ng-shared';
import {
    CommitteeHealthService,
    CommitteeTaskService,
    MinuteArtifactBridgeService,
    MotionService,
    SuccessionService,
    type CommitteeArtifactBridgeInput,
    type CommitteeTaskRow,
    type MinuteDualReadInput,
    type MotionRegisterRow,
    type PipelineSeat,
    type QuorumForecast,
    type ResolvedCommitteeArtifact,
    type ResolvedMinuteDocument,
    type TermHygiene,
} from '@mj-biz-apps/committees-core';
import { CommitteesLookupEngine } from '@mj-biz-apps/committees-core/lookup';
import type { SpaceBand, SpaceMeetingCardItem } from '@mj-biz-apps/collaboration-ng-widgets';
import type { TaskWbsGroup } from '@mj-biz-apps/tasks-ng-widgets';
import { VotingEngineBase } from '@mj-biz-apps/voting-engine-base';
import type { VotingSecrecyMode, VotingThresholdKind } from '@mj-biz-apps/voting-entities';
import { CommitteePermissionHelper } from '../shared/committee-permission-helper';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMMITTEES_ENTITY_ID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';
const COMMITTEE_MGMT_APP_ID = 'B5D2C7A4-3E61-4E8B-9F2A-6C815D9E4A02';
const MAX_CACHE_ENTRIES = 24;

export interface CommitteeSpaceHeaderSummary {
    readonly ID: string;
    readonly Name: string;
    readonly Description: string | null;
    readonly MissionStatement: string | null;
    readonly CharterDocumentURL: string | null;
    readonly Status: string;
    readonly IsPublic: boolean;
    readonly Type: string | null;
    readonly Organization: string | null;
    readonly StartedAt: string | null;
    readonly ClosedAt: string | null;
}

export interface CommitteeTermSummary {
    readonly ID: string;
    readonly ParentID: string;
    readonly Name: string;
    readonly Status: string;
    readonly StartedAt: string | null;
    readonly PlannedCloseAt: string | null;
    readonly ClosedAt: string | null;
}

export interface CommitteeMembershipSummary {
    readonly ID: string;
    readonly TermID: string;
    readonly PersonID: string;
    readonly Person: string;
    readonly RoleID: string;
    readonly Role: string;
    readonly Status: string;
    readonly RenewalIntent: string | null;
    readonly IsOfficer: boolean;
    readonly IsVoting: boolean;
    readonly StartDate: string | null;
    readonly EndDate: string | null;
}

export interface CollaborationSeatSummary {
    readonly ID: string;
    readonly UserID: string;
    readonly User: string | null;
    readonly SpaceRoleType: string | null;
    readonly Band: SpaceBand;
    readonly SyncSource: string | null;
    readonly Status: string;
}

export interface SyncSeatPreviewRow {
    readonly PersonID: string;
    readonly PersonName: string;
    readonly CommitteeRole: string;
    readonly ExpectedSpaceRole: 'Owner' | 'Admin' | 'Member';
    readonly ExpectedBand: SpaceBand;
    readonly SyncStatus: 'Synced' | 'NeedsSync' | 'UnlinkedUser';
}

export interface CommitteeMeetingGovernanceSummary {
    readonly ID: string;
    readonly MeetingID: string;
    readonly QuorumRequired: number | null;
    readonly QuorumMet: boolean | null;
    readonly HasExecutiveSession: boolean;
    readonly PredictedQuorumRiskBand: string | null;
    readonly PredictedQuorumRiskProbability: number | null;
    readonly CallToOrderAt: string | null;
    readonly AdjournedAt: string | null;
}

export interface CommitteeMeetingSummary {
    readonly ID: string;
    readonly Name: string;
    readonly Description: string | null;
    readonly StartsAt: string;
    readonly EndsAt: string | null;
    readonly TimeZone: string | null;
    readonly LocationType: string | null;
    readonly Location: string | null;
    readonly JoinURL: string | null;
    readonly Status: string;
    readonly Governance: CommitteeMeetingGovernanceSummary | null;
    readonly MinuteID: string | null;
    readonly MinuteMJArtifactID: string | null;
    readonly MinuteApprovedVersionNumber: number | null;
}

export interface CommitteeElectionSummary {
    readonly ID: string;
    readonly Name: string;
    readonly Status: string;
    readonly SecrecyMode: VotingSecrecyMode;
    readonly OpensAt: string | null;
    readonly ClosesAt: string | null;
    readonly DistributionSlug: string | null;
}

export interface CommitteeMotionSummary {
    readonly ID: string;
    readonly CommitteeID: string | null;
    readonly MeetingID: string | null;
    readonly Name: string;
    readonly Description: string | null;
    readonly Result: string;
    readonly ResultSummary: string | null;
    readonly YesCount: number | null;
    readonly NoCount: number | null;
    readonly AbstainCount: number | null;
    readonly VotingElectionID: string | null;
    readonly Election: CommitteeElectionSummary | null;
}

export interface CommitteeSpaceBundle {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    readonly spaceId: string;
    readonly resolvedCommitteeId: string;
    readonly spaceTypeCode: 'committee' | 'committee-term';
    readonly viewerBand: SpaceBand;
    readonly canSeeTeamSide: boolean;
    readonly canManageGovernance: boolean;
    readonly committee: CommitteeSpaceHeaderSummary | null;
    readonly terms: readonly CommitteeTermSummary[];
    readonly activeTerm: CommitteeTermSummary | null;
    readonly termHygiene: TermHygiene;
    readonly memberships: readonly CommitteeMembershipSummary[];
    readonly spaceMembers: readonly CollaborationSeatSummary[];
    readonly syncSeatsPreview: readonly SyncSeatPreviewRow[];
    readonly meetings: readonly CommitteeMeetingSummary[];
    readonly meetingCards: SpaceMeetingCardItem[];
    readonly motions: readonly CommitteeMotionSummary[];
    readonly motionRegisterRows: readonly MotionRegisterRow[];
    readonly minutes: readonly ResolvedMinuteDocument[];
    readonly approvedMinutes: readonly ResolvedMinuteDocument[];
    readonly artifacts: readonly ResolvedCommitteeArtifact[];
    readonly tasks: readonly CommitteeTaskRow[];
    readonly taskBands: Readonly<Record<string, SpaceBand>>;
    readonly taskGroups: readonly TaskWbsGroup[];
    readonly quorumForecast: QuorumForecast;
    readonly renewalPipeline: readonly PipelineSeat[];
    readonly openElectionsCount: number;
    readonly executiveSessionCount: number;
}

interface RawTermQueryRow {
    ID: string;
    ParentID: string;
    Name: string;
    Status: string;
    StartedAt: string | null;
    PlannedCloseAt: string | null;
    ClosedAt: string | null;
}

interface RawMembershipQueryRow {
    ID: string;
    TermID: string;
    PersonID: string;
    Person: string;
    RoleID: string;
    Role: string;
    Status: string;
    RenewalIntent: string | null;
    StartDate: string | null;
    EndDate: string | null;
}

interface RawMeetingLinkQueryRow {
    MeetingID: string;
}

interface RawMeetingQueryRow {
    ID: string;
    Name: string;
    Description: string | null;
    StartsAt: string;
    EndsAt: string | null;
    TimeZone: string | null;
    LocationType: string | null;
    Location: string | null;
    VideoJoinURL?: string | null;
    JoinURL?: string | null;
    Status: string;
}

interface RawMotionQueryRow {
    ID: string;
    CommitteeID: string | null;
    MeetingID: string | null;
    Name: string;
    Description: string | null;
    Result: string;
    ResultSummary: string | null;
    YesCount: number | null;
    NoCount: number | null;
    AbstainCount: number | null;
    VotingElectionID: string | null;
}

interface RawElectionQueryRow {
    ID: string;
    Name: string;
    Status: string;
    SecrecyMode: VotingSecrecyMode;
    OpensAt: string | null;
    ClosesAt: string | null;
}

interface RawDistributionQueryRow {
    ElectionID: string;
    DistributionKey: string;
    Status: string;
}

interface RawSpaceItemQueryRow {
    RecordID: string;
    Band: SpaceBand;
}

interface RawPersonUserQueryRow {
    ID: string;
    LinkedUserID: string | null;
}

let activeServiceInstance: CommitteeSpaceDataService | null = null;

export function getActiveCommitteeSpaceDataService(): CommitteeSpaceDataService | null {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return activeServiceInstance;
}

/**
 * Bounded per-space bundle service for Collaboration Space UI drivers & tabs.
 *
 * Follows the 5-Rule BizApps Performance & Caching Standard:
 * - Uses `CommitteesLookupEngine` & `VotingEngineBase` for bounded lookup tables.
 * - Never enables `CacheLocal` on RLS-scoped `Committees` or `Terms`.
 * - Tracks `_loadedForUserId` and flushes cache automatically on user switch.
 * - Uses bounded LRU caching (max 24 space bundles) + in-flight promise deduplication.
 * - Batches queries via `rv.RunViews([...])` with `ResultType: 'simple'`.
 */
@Injectable({ providedIn: 'root' })
export class CommitteeSpaceDataService {
    private readonly navigation = inject(NavigationService, { optional: true });
    private readonly bridgeService = new MinuteArtifactBridgeService();

    private readonly cache = new Map<string, CommitteeSpaceBundle>();
    private readonly inFlight = new Map<string, Promise<CommitteeSpaceBundle>>();
    private loadedForUserId: string | null = null;

    constructor() {
        activeServiceInstance = this;
    }

    public InvalidateCache(spaceId?: string): void {
        if (spaceId) {
            this.cache.delete(spaceId.trim().toLowerCase());
            return;
        }
        this.cache.clear();
    }

    public PeekBundleSync(spaceId: string): CommitteeSpaceBundle | null {
        const key = (spaceId ?? '').trim().toLowerCase();
        return key ? (this.cache.get(key) ?? null) : null;
    }

    public async LoadSpaceBundle(
        spaceIdInput: string,
        spaceTypeCode: 'committee' | 'committee-term' = 'committee',
        forceRefresh = false
    ): Promise<CommitteeSpaceBundle> {
        const spaceId = (spaceIdInput ?? '').trim();
        if (!UUID_PATTERN.test(spaceId)) {
            return this.emptyBundle(spaceId, spaceTypeCode);
        }

        const currentUserId = new Metadata().CurrentUser?.ID?.toLowerCase() ?? null;
        if (this.loadedForUserId !== currentUserId) {
            this.cache.clear();
            this.inFlight.clear();
            this.loadedForUserId = currentUserId;
        }

        const cacheKey = `${spaceTypeCode}:${spaceId.toLowerCase()}`;
        if (!forceRefresh && this.cache.has(cacheKey)) {
            const cached = this.cache.get(cacheKey)!;
            // Refresh LRU order
            this.cache.delete(cacheKey);
            this.cache.set(cacheKey, cached);
            return cached;
        }

        if (!forceRefresh && this.inFlight.has(cacheKey)) {
            return this.inFlight.get(cacheKey)!;
        }

        const loadPromise = this.fetchSpaceBundle(spaceId, spaceTypeCode).then((bundle) => {
            if (this.cache.size >= MAX_CACHE_ENTRIES) {
                const oldestKey = this.cache.keys().next().value;
                if (oldestKey) {
                    this.cache.delete(oldestKey);
                }
            }
            this.cache.set(cacheKey, bundle);
            return bundle;
        });

        this.inFlight.set(cacheKey, loadPromise);
        try {
            return await loadPromise;
        } finally {
            if (this.inFlight.get(cacheKey) === loadPromise) {
                this.inFlight.delete(cacheKey);
            }
        }
    }

    public async LaunchMotionVote(params: {
        motionId: string;
        committeeId: string;
        termId?: string;
        secrecyMode?: VotingSecrecyMode;
        threshold?: VotingThresholdKind;
        closesAt?: string;
    }): Promise<{ Success: boolean; ElectionID?: string; Message: string }> {
        try {
            const graphQlParams = [
                { Name: 'MotionID', Value: params.motionId, Type: 'Input' as const },
                { Name: 'CommitteeID', Value: params.committeeId, Type: 'Input' as const },
                ...(params.termId ? [{ Name: 'TermID', Value: params.termId, Type: 'Input' as const }] : []),
                { Name: 'SecrecyMode', Value: params.secrecyMode ?? 'Confidential', Type: 'Input' as const },
                { Name: 'Threshold', Value: params.threshold ?? 'Majority', Type: 'Input' as const },
                ...(params.closesAt ? [{ Name: 'ClosesAt', Value: params.closesAt, Type: 'Input' as const }] : []),
            ];

            const actionMutation = `mutation RunCommitteeAction($ActionName: String!, $Params: [ActionParamInput!]) {
                RunAction(ActionName: $ActionName, Params: $Params) {
                    Success
                    Message
                    ResultCode
                }
            }`;
            const res = await GraphQLDataProvider.Instance.ExecuteGQL(actionMutation, {
                ActionName: 'Committees.CreateMotionVote',
                Params: graphQlParams,
            }) as { RunAction?: { Success?: boolean; Message?: string } } | null;

            if (res?.RunAction?.Success) {
                this.InvalidateCache();
                return { Success: true, Message: res.RunAction.Message ?? 'Formal vote launched.' };
            }
        } catch {
            // Fall through to MotionService direct operation in offline/mocked environments
        }

        const fallback = await new MotionService().LaunchMotionVote({
            MotionID: params.motionId,
            CommitteeID: params.committeeId,
            TermID: params.termId,
            SecrecyMode: params.secrecyMode,
            Threshold: params.threshold,
            ClosesAt: params.closesAt,
        });
        if (fallback.Success) {
            this.InvalidateCache();
        }
        return {
            Success: fallback.Success,
            ElectionID: fallback.ElectionID ?? undefined,
            Message: fallback.ErrorMessage ?? (fallback.Success ? 'Formal vote launched.' : 'Unable to launch vote.'),
        };
    }

    public async SyncMotionResults(motionId: string): Promise<{ Success: boolean; Message: string }> {
        try {
            const res = await new MotionService().SyncMotionResultsFromVoting(motionId, undefined, undefined, {
                syncWhileRunning: true,
            });
            if (res.Success) {
                this.InvalidateCache();
            }
            return {
                Success: res.Success,
                Message: res.ErrorMessage ?? (res.Synced ? 'Results synchronized.' : 'Results not yet available.'),
            };
        } catch (err) {
            return {
                Success: false,
                Message: err instanceof Error ? err.message : 'Failed to synchronize motion results.',
            };
        }
    }

    public OpenEntityRecord(entityName: string, recordId: string): void {
        if (!UUID_PATTERN.test(recordId)) return;
        this.navigation?.OpenEntityRecord(entityName, CompositeKey.FromID(recordId));
    }

    public OpenNewEntityRecord(entityName: string): void {
        this.navigation?.OpenNewEntityRecord(entityName);
    }

    public NavigateToCommandCenter(): void {
        if (typeof this.navigation?.SwitchToApp === 'function') {
            void this.navigation.SwitchToApp(COMMITTEE_MGMT_APP_ID, 'Command Center');
            return;
        }
        if (typeof this.navigation?.OpenNavItemByName === 'function') {
            void this.navigation.OpenNavItemByName('Command Center', undefined, COMMITTEE_MGMT_APP_ID);
        }
    }

    private async fetchSpaceBundle(
        spaceId: string,
        spaceTypeCode: 'committee' | 'committee-term'
    ): Promise<CommitteeSpaceBundle> {
        await Promise.all([
            CommitteesLookupEngine.Instance.Config(),
            VotingEngineBase.Instance.Config(),
        ]);

        const rv = new RunView();
        const currentUserId = new Metadata().CurrentUser?.ID ?? '';

        // Resolve parent Committee ID when opened on a Term space
        let resolvedCommitteeId = spaceId;
        if (spaceTypeCode === 'committee-term') {
            const termSelf = await rv.RunView<{ ID: string; ParentID: string | null }>({
                EntityName: 'Committees: Terms',
                ExtraFilter: `ID = '${spaceId}'`,
                Fields: ['ID', 'ParentID'],
                MaxRows: 1,
                ResultType: 'simple',
            });
            const parentId = termSelf.Success ? termSelf.Results?.[0]?.ParentID : null;
            if (parentId && UUID_PATTERN.test(parentId)) {
                resolvedCommitteeId = parentId;
            }
        }

        const stage1Queries: RunViewParams[] = [
            {
                EntityName: 'Committees: Committees',
                ExtraFilter: `ID = '${resolvedCommitteeId}'`,
                Fields: [
                    'ID', 'Name', 'Description', 'MissionStatement', 'CharterDocumentURL',
                    'Status', 'IsPublic', 'Type', 'Organization', 'StartedAt', 'ClosedAt',
                ],
                MaxRows: 1,
                ResultType: 'simple',
            },
            {
                EntityName: 'Committees: Terms',
                ExtraFilter: `ParentID = '${resolvedCommitteeId}'`,
                Fields: ['ID', 'ParentID', 'Name', 'Status', 'StartedAt', 'PlannedCloseAt', 'ClosedAt'],
                OrderBy: 'StartedAt DESC',
                ResultType: 'simple',
            },
            {
                EntityName: 'MJ_BizApps_Tasks: Meeting Links',
                ExtraFilter: `EntityID = '${COMMITTEES_ENTITY_ID}' AND RecordID = '${resolvedCommitteeId}'`,
                Fields: ['MeetingID'],
                ResultType: 'simple',
            },
            {
                EntityName: 'Committees: Artifacts',
                ExtraFilter: `CommitteeID = '${resolvedCommitteeId}'`,
                Fields: [
                    'ID', 'Name', 'Description', 'CommitteeID', 'MeetingID', 'AgendaItemID',
                    'TaskID', 'ArtifactTypeID', 'Provider', 'ExternalID', 'URL', 'MimeType',
                    'FileSize', 'MJArtifactID',
                ],
                ResultType: 'simple',
            },
            {
                EntityName: 'MJ_BizApps_Collaboration: Space Members',
                ExtraFilter: `SpaceID = '${spaceId}' AND Status = 'Active'`,
                Fields: ['ID', 'UserID', 'User', 'SpaceRoleType', 'Band', 'SyncSource', 'Status'],
                ResultType: 'simple',
            },
            {
                EntityName: 'MJ_BizApps_Collaboration: Space Items',
                ExtraFilter: `SpaceID = '${spaceId}'`,
                Fields: ['RecordID', 'Band'],
                ResultType: 'simple',
            },
        ];

        const [
            committeeRes,
            termsRes,
            meetingLinksRes,
            artifactsRes,
            spaceMembersRes,
            spaceItemsRes,
        ] = await rv.RunViews(stage1Queries);

        const committee = committeeRes.Success && committeeRes.Results?.length
            ? (committeeRes.Results[0] as CommitteeSpaceHeaderSummary)
            : null;
        const terms: CommitteeTermSummary[] = termsRes.Success
            ? (termsRes.Results as RawTermQueryRow[]).map((t) => ({
                ID: t.ID,
                ParentID: t.ParentID,
                Name: t.Name,
                Status: t.ClosedAt ? 'Completed' : (t.StartedAt && new Date(t.StartedAt) > new Date() ? 'Upcoming' : t.Status || 'Active'),
                StartedAt: t.StartedAt,
                PlannedCloseAt: t.PlannedCloseAt,
                ClosedAt: t.ClosedAt,
            }))
            : [];

        const activeTerm = spaceTypeCode === 'committee-term'
            ? (terms.find((t) => t.ID.toLowerCase() === spaceId.toLowerCase()) ?? terms.find((t) => t.Status === 'Active') ?? terms[0] ?? null)
            : (terms.find((t) => t.Status === 'Active') ?? terms[0] ?? null);

        const spaceMembers: CollaborationSeatSummary[] = spaceMembersRes.Success
            ? (spaceMembersRes.Results as CollaborationSeatSummary[])
            : [];

        const mySeat = currentUserId
            ? spaceMembers.find((m) => m.UserID.toLowerCase() === currentUserId.toLowerCase())
            : undefined;
        const isStaffOrAdmin = await CommitteePermissionHelper.CanAccessCommandCenter();
        const viewerBand: SpaceBand = mySeat?.Band === 'Team' || isStaffOrAdmin ? 'Team' : 'Shared';
        const canSeeTeamSide = viewerBand === 'Team';

        const termIds = terms.map((t) => t.ID).filter((id) => UUID_PATTERN.test(id));
        const meetingIds = meetingLinksRes.Success
            ? [...new Set((meetingLinksRes.Results as RawMeetingLinkQueryRow[]).map((l) => l.MeetingID).filter((id) => UUID_PATTERN.test(id)))]
            : [];

        const stage2Queries: RunViewParams[] = [];
        const membershipIdx = termIds.length > 0 ? stage2Queries.push({
            EntityName: 'Committees: Memberships',
            ExtraFilter: `TermID IN (${termIds.map((id) => `'${id}'`).join(',')})`,
            Fields: ['ID', 'TermID', 'PersonID', 'Person', 'RoleID', 'Role', 'Status', 'RenewalIntent', 'StartDate', 'EndDate'],
            OrderBy: 'Person ASC',
            ResultType: 'simple',
        }) - 1 : -1;

        const meetingsIdx = meetingIds.length > 0 ? stage2Queries.push({
            EntityName: 'MJ_BizApps_Tasks: Meetings',
            ExtraFilter: `ID IN (${meetingIds.map((id) => `'${id}'`).join(',')})`,
            Fields: ['ID', 'Name', 'Description', 'StartsAt', 'EndsAt', 'TimeZone', 'LocationType', 'Location', 'VideoJoinURL', 'Status'],
            OrderBy: 'StartsAt DESC',
            ResultType: 'simple',
        }) - 1 : -1;

        const govIdx = meetingIds.length > 0 ? stage2Queries.push({
            EntityName: 'Committees: Meeting Governances',
            ExtraFilter: `MeetingID IN (${meetingIds.map((id) => `'${id}'`).join(',')})`,
            Fields: [
                'ID', 'MeetingID', 'QuorumRequired', 'QuorumMet', 'HasExecutiveSession',
                'PredictedQuorumRiskBand', 'PredictedQuorumRiskProbability', 'CallToOrderAt', 'AdjournedAt',
            ],
            ResultType: 'simple',
        }) - 1 : -1;

        const minutesIdx = meetingIds.length > 0 ? stage2Queries.push({
            EntityName: 'Committees: Minutes',
            ExtraFilter: `MeetingID IN (${meetingIds.map((id) => `'${id}'`).join(',')})`,
            Fields: ['ID', 'MeetingID', 'Content', 'ApprovalStatus', 'ApprovedAt', 'ApprovedByMeetingID', 'MJArtifactID', 'ApprovedArtifactVersionID'],
            OrderBy: '__mj_CreatedAt DESC',
            ResultType: 'simple',
        }) - 1 : -1;

        const motionsIdx = stage2Queries.push({
            EntityName: 'Committees: Motions',
            ExtraFilter: meetingIds.length > 0
                ? `(CommitteeID = '${resolvedCommitteeId}' OR MeetingID IN (${meetingIds.map((id) => `'${id}'`).join(',')}))`
                : `CommitteeID = '${resolvedCommitteeId}'`,
            Fields: [
                'ID', 'CommitteeID', 'MeetingID', 'Name', 'Description', 'Result',
                'ResultSummary', 'YesCount', 'NoCount', 'AbstainCount', 'VotingElectionID',
            ],
            OrderBy: '__mj_CreatedAt DESC',
            ResultType: 'simple',
        }) - 1;

        const tasksPromise = new CommitteeTaskService().GetTasks({ IncludeCompleted: true });
        const registerPromise = new MotionService().GetRegister(resolvedCommitteeId);
        const stage2Results = stage2Queries.length > 0 ? await rv.RunViews(stage2Queries) : [];

        const rawMemberships: RawMembershipQueryRow[] = membershipIdx >= 0 && stage2Results[membershipIdx]?.Success
            ? (stage2Results[membershipIdx].Results as RawMembershipQueryRow[])
            : [];
        const rawMeetings: RawMeetingQueryRow[] = meetingsIdx >= 0 && stage2Results[meetingsIdx]?.Success
            ? (stage2Results[meetingsIdx].Results as RawMeetingQueryRow[])
            : [];
        const rawGovs: CommitteeMeetingGovernanceSummary[] = govIdx >= 0 && stage2Results[govIdx]?.Success
            ? (stage2Results[govIdx].Results as CommitteeMeetingGovernanceSummary[])
            : [];
        const rawMinutes: MinuteDualReadInput[] = minutesIdx >= 0 && stage2Results[minutesIdx]?.Success
            ? (stage2Results[minutesIdx].Results as MinuteDualReadInput[])
            : [];
        const rawMotions: RawMotionQueryRow[] = motionsIdx >= 0 && stage2Results[motionsIdx]?.Success
            ? (stage2Results[motionsIdx].Results as RawMotionQueryRow[])
            : [];

        const memberships: CommitteeMembershipSummary[] = rawMemberships.map((m) => ({
            ...m,
            IsOfficer: CommitteesLookupEngine.Instance.IsOfficerRole(m.RoleID),
            IsVoting: CommitteesLookupEngine.Instance.IsVotingRole(m.RoleID),
        }));

        // Resolve linked Voting Elections + Ballot Distributions for Motions
        const electionIds = [...new Set(
            rawMotions.map((m) => m.VotingElectionID).filter((id): id is string => Boolean(id && UUID_PATTERN.test(id)))
        )];
        const electionsById = new Map<string, CommitteeElectionSummary>();
        if (electionIds.length > 0) {
            const [elRes, distRes] = await rv.RunViews([
                {
                    EntityName: 'MJ_BizApps_Voting: Elections',
                    ExtraFilter: `ID IN (${electionIds.map((id) => `'${id}'`).join(',')})`,
                    Fields: ['ID', 'Name', 'Status', 'SecrecyMode', 'OpensAt', 'ClosesAt'],
                    ResultType: 'simple',
                },
                {
                    EntityName: 'MJ_BizApps_Voting: Ballot Distributions',
                    ExtraFilter: `ElectionID IN (${electionIds.map((id) => `'${id}'`).join(',')}) AND Status = 'Active'`,
                    Fields: ['ElectionID', 'DistributionKey', 'Status'],
                    ResultType: 'simple',
                },
            ]);
            const distMap = new Map<string, string>();
            if (distRes?.Success) {
                for (const d of distRes.Results as RawDistributionQueryRow[]) {
                    if (!distMap.has(d.ElectionID.toLowerCase())) {
                        distMap.set(d.ElectionID.toLowerCase(), d.DistributionKey);
                    }
                }
            }
            if (elRes?.Success) {
                for (const el of elRes.Results as RawElectionQueryRow[]) {
                    electionsById.set(el.ID.toLowerCase(), {
                        ...el,
                        DistributionSlug: distMap.get(el.ID.toLowerCase()) ?? null,
                    });
                }
            }
        }

        // Resolve LinkedUserIDs for active term memberships to compute SyncSeats preview
        const activeMemberships = activeTerm
            ? memberships.filter((m) => m.TermID.toLowerCase() === activeTerm.ID.toLowerCase() && m.Status === 'Active')
            : memberships.filter((m) => m.Status === 'Active');

        const personIds = [...new Set(activeMemberships.map((m) => m.PersonID).filter((id) => UUID_PATTERN.test(id)))];
        const linkedUserByPersonId = new Map<string, string | null>();
        if (personIds.length > 0) {
            const peopleRes = await rv.RunView<RawPersonUserQueryRow>({
                EntityName: 'MJ_BizApps_Common: People',
                ExtraFilter: `ID IN (${personIds.map((id) => `'${id}'`).join(',')})`,
                Fields: ['ID', 'LinkedUserID'],
                ResultType: 'simple',
            });
            if (peopleRes.Success) {
                for (const p of peopleRes.Results ?? []) {
                    linkedUserByPersonId.set(p.ID.toLowerCase(), p.LinkedUserID ?? null);
                }
            }
        }

        const seatByUserId = new Map(spaceMembers.map((s) => [s.UserID.toLowerCase(), s]));
        const syncSeatsPreview: SyncSeatPreviewRow[] = activeMemberships.map((m) => {
            const roleNameLower = (m.Role ?? '').toLowerCase();
            const expectedRole: SyncSeatPreviewRow['ExpectedSpaceRole'] =
                roleNameLower === 'chair' || roleNameLower === 'co-chair'
                    ? 'Owner'
                    : m.IsOfficer
                        ? 'Admin'
                        : 'Member';
            const expectedBand: SpaceBand = expectedRole === 'Member' ? 'Shared' : 'Team';
            const linkedUserId = linkedUserByPersonId.get(m.PersonID.toLowerCase()) ?? null;
            const seat = linkedUserId ? seatByUserId.get(linkedUserId.toLowerCase()) : undefined;
            const syncStatus: SyncSeatPreviewRow['SyncStatus'] = !linkedUserId
                ? 'UnlinkedUser'
                : seat && seat.Band === expectedBand
                    ? 'Synced'
                    : 'NeedsSync';
            return {
                PersonID: m.PersonID,
                PersonName: m.Person,
                CommitteeRole: m.Role,
                ExpectedSpaceRole: expectedRole,
                ExpectedBand: expectedBand,
                SyncStatus: syncStatus,
            };
        });

        const [resolvedMinutes, resolvedArtifacts, allTasks, register] = await Promise.all([
            this.bridgeService.LoadAndResolveMinutes(rawMinutes),
            this.bridgeService.LoadAndResolveCommitteeArtifacts(
                artifactsRes.Success ? (artifactsRes.Results as CommitteeArtifactBridgeInput[]) : []
            ),
            tasksPromise,
            registerPromise,
        ]);

        const govByMeeting = new Map(rawGovs.map((g) => [g.MeetingID.toLowerCase(), g]));
        const minuteByMeeting = new Map<string, ResolvedMinuteDocument>();
        for (const min of resolvedMinutes) {
            if (min.MeetingID && !minuteByMeeting.has(min.MeetingID.toLowerCase())) {
                minuteByMeeting.set(min.MeetingID.toLowerCase(), min);
            }
        }

        const meetings: CommitteeMeetingSummary[] = rawMeetings
            .filter((m) => canSeeTeamSide || !govByMeeting.get(m.ID.toLowerCase())?.HasExecutiveSession)
            .map((m) => {
                const gov = govByMeeting.get(m.ID.toLowerCase()) ?? null;
                const min = minuteByMeeting.get(m.ID.toLowerCase());
                return {
                    ...m,
                    JoinURL: m.VideoJoinURL ?? m.JoinURL ?? null,
                    Governance: gov,
                    MinuteID: min?.MinuteID ?? null,
                    MinuteMJArtifactID: min?.MJArtifactID ?? null,
                    MinuteApprovedVersionNumber:
                        min && (min.Kind === 'mj-doc-pinned' || min.Kind === 'mj-doc-latest')
                            ? (min.VersionNumber ?? null)
                            : null,
                };
            });

        const meetingCards: SpaceMeetingCardItem[] = meetings.map((m) => ({
            ID: m.ID,
            Name: m.Name,
            Description: m.Description ?? undefined,
            StartsAt: m.StartsAt,
            EndsAt: m.EndsAt ?? m.StartsAt,
            TimeZone: m.TimeZone ?? undefined,
            LocationType: (m.LocationType as SpaceMeetingCardItem['LocationType']) ?? 'Virtual',
            Location: m.Location ?? undefined,
            VideoJoinURL: m.JoinURL ?? undefined,
            Status: (m.Status as SpaceMeetingCardItem['Status']) ?? 'Scheduled',
            Band: m.Governance?.HasExecutiveSession ? 'Team' : 'Shared',
            SpaceID: spaceId,
            SpaceName: committee?.Name ?? 'Committee',
            AgendaCount: 0,
            AttendeeCount: activeMemberships.length,
            NoteCount: m.MinuteID ? 1 : 0,
            OpenFollowUpCount: 0,
        }));

        const motions: CommitteeMotionSummary[] = rawMotions.map((m) => ({
            ...m,
            Election: m.VotingElectionID ? (electionsById.get(m.VotingElectionID.toLowerCase()) ?? null) : null,
        }));

        const taskBands: Record<string, SpaceBand> = {};
        if (spaceItemsRes.Success) {
            for (const row of spaceItemsRes.Results as RawSpaceItemQueryRow[]) {
                taskBands[row.RecordID] = row.Band;
                const normalizedId = row.RecordID.replace(/^ID\|/i, '');
                taskBands[normalizedId] = row.Band;
                taskBands[normalizedId.toLowerCase()] = row.Band;
            }
        }
        const scopedTasks = allTasks.filter((t) =>
            t.CommitteeIDs.some((cid) => cid.toLowerCase() === resolvedCommitteeId.toLowerCase())
        );

        const termHygiene = CommitteeHealthService.ComputeTermHygiene(
            terms.map((t) => ({
                ID: t.ID,
                CommitteeID: t.ParentID,
                Status: t.Status,
                StartDate: t.StartedAt ?? new Date().toISOString(),
                EndDate: t.ClosedAt ?? t.PlannedCloseAt ?? null,
            })),
            new Date()
        );

        const votingCount = activeMemberships.filter((m) => m.IsVoting).length;
        const quorumForecast = CommitteeHealthService.ComputeQuorumForecast(votingCount, null);
        const renewalPipeline = SuccessionService.ComputePipeline(
            terms.map((t) => ({
                ID: t.ID,
                CommitteeID: t.ParentID,
                Committee: committee?.Name ?? '',
                Name: t.Name,
                StartDate: t.StartedAt ?? new Date(),
                EndDate: t.ClosedAt ?? t.PlannedCloseAt ?? null,
                Status: t.Status,
            })),
            activeMemberships.map((m) => ({
                ID: m.ID,
                TermID: m.TermID,
                PersonID: m.PersonID,
                Person: m.Person,
                RoleID: m.RoleID,
                Role: m.Role,
                Status: m.Status,
                RenewalIntent: (m.RenewalIntent as PipelineSeat['RenewalIntent']) ?? null,
            })),
            new Map<string, number>(),
            new Date()
        );

        const canManageGovernance =
            canSeeTeamSide ||
            activeMemberships.some((m) => m.IsOfficer && linkedUserByPersonId.get(m.PersonID.toLowerCase())?.toLowerCase() === currentUserId?.toLowerCase());

        return {
            spaceId,
            resolvedCommitteeId,
            spaceTypeCode,
            viewerBand,
            canSeeTeamSide,
            canManageGovernance,
            committee,
            terms,
            activeTerm,
            termHygiene,
            memberships,
            spaceMembers,
            syncSeatsPreview,
            meetings,
            meetingCards,
            motions,
            motionRegisterRows: register.Rows,
            minutes: resolvedMinutes,
            approvedMinutes: resolvedMinutes.filter((m) => m.ApprovalStatus === 'Approved'),
            artifacts: resolvedArtifacts,
            tasks: scopedTasks,
            taskBands,
            taskGroups: [
                {
                    ID: resolvedCommitteeId,
                    Title: committee?.Name ?? 'Committee Action Items',
                    TagLabel: 'Committee',
                    Tasks: scopedTasks.map((t) => ({
                        ID: t.ID,
                        Name: t.Name,
                        Status: t.Status as 'Open' | 'InProgress' | 'Completed' | 'Cancelled' | 'Blocked',
                        Priority: (t.Priority === 'Urgent' ? 'Critical' : t.Priority) as 'Low' | 'Medium' | 'High' | 'Critical' | undefined,
                        DueAt: t.DueAt,
                        AssigneeName: t.AssigneeName,
                    })),
                },
            ],
            quorumForecast,
            renewalPipeline,
            openElectionsCount: motions.filter((m) => m.Election?.Status === 'Open').length,
            executiveSessionCount: rawGovs.filter((g) => g.HasExecutiveSession).length,
        };
    }

    private emptyBundle(spaceId: string, spaceTypeCode: 'committee' | 'committee-term'): CommitteeSpaceBundle {
        return {
            spaceId,
            resolvedCommitteeId: spaceId,
            spaceTypeCode,
            viewerBand: 'Shared',
            canSeeTeamSide: false,
            canManageGovernance: false,
            committee: null,
            terms: [],
            activeTerm: null,
            termHygiene: { Kind: 'NotStarted', EndDate: null, DaysRemaining: null, HasStagedNextTerm: false },
            memberships: [],
            spaceMembers: [],
            syncSeatsPreview: [],
            meetings: [],
            meetingCards: [],
            motions: [],
            motionRegisterRows: [],
            minutes: [],
            approvedMinutes: [],
            artifacts: [],
            tasks: [],
            taskBands: {},
            taskGroups: [],
            quorumForecast: { Level: 'None', ExpectedAttendees: 0, Required: 0, VotingMemberCount: 0 },
            renewalPipeline: [],
            openElectionsCount: 0,
            executiveSessionCount: 0,
        };
    }
}
