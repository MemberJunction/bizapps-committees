import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { LogError, RunView, type RunViewParams } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import { BaseDashboardPart, BuildWidgetDiscoveryFromCompiledClass } from '@memberjunction/ng-dashboard-viewer';
import {
    MJBadgeComponent,
    MJCardBodyDirective,
    MJCardComponent,
    MJCardFooterDirective,
    MJCardHeaderDirective,
    MJIconComponent,
    MJMetricComponent,
    MJRowComponent,
    MJRowContentDirective,
    MJRowLeadingDirective,
    MJRowTrailingDirective,
    MJStatTileComponent,
    MJSurfaceComponent,
} from '@memberjunction/ui-primitives-core/angular';
import type {
    mjBizAppsCommitteesCommitteeEntity,
    mjBizAppsCommitteesMotionEntity,
} from '@mj-biz-apps/committees-entities';
import type { mjBizAppsTasksMeetingEntity } from '@mj-biz-apps/tasks-entities';
import type { mjBizAppsVotingElectionEntity } from '@mj-biz-apps/voting-entities';
import {
    BaseCommitteesWidgetComponent,
    COMMITTEES_ENTITY_COMMITTEES,
    COMMITTEES_ENTITY_ELECTIONS,
    COMMITTEES_ENTITY_MEETINGS,
    COMMITTEES_ENTITY_MOTIONS,
    COMMITTEES_IN_FILTER_CHUNK_SIZE,
    COMMITTEES_SOURCE_APP,
    COMMITTEES_WIDGET_CATEGORY,
    COMMITTEES_WIDGET_SHARED_STYLES,
    buildIdInFilter,
    chunkIds,
    isValidUuid,
    quoteUuidLiteral,
    stripMarkdownPreview,
    type CommitteesPrimitiveIconName,
    type CommitteesPrimitiveTone,
    type CommitteesWidgetDiscoveryMetadata,
    type CommitteesWidgetSettingsSchema,
    type CommitteesWidgetSurface,
} from './committees-widget-base';

/** Registered `BaseDashboardPart` ClassFactory key for {@link CommitteesOpenMotionsWidgetComponent}. */
export const COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS = 'CommitteesOpenMotionsWidget';

/** Default and maximum row caps for {@link CommitteesOpenMotionsWidgetComponent}. */
export const DEFAULT_OPEN_MOTIONS_MAX_ITEMS = 6;
export const MAX_OPEN_MOTIONS_CAP = 20;

/** Supported surfaces declared for {@link CommitteesOpenMotionsWidgetComponent}. */
export const COMMITTEES_OPEN_MOTIONS_SUPPORTED_SURFACES: readonly CommitteesWidgetSurface[] = [
    'home',
    'dashboard',
    'desktop-widget',
];

const OPEN_MOTION_FIELDS: string[] = [
    'ID',
    'Name',
    'Description',
    'CommitteeID',
    'Committee',
    'MeetingID',
    'Meeting',
    'Result',
    'ResultSummary',
    'YesCount',
    'NoCount',
    'AbstainCount',
    'VotingElectionID',
    'VotingElection',
    'Sequence',
    '__mj_CreatedAt',
];

const MOTION_ELECTION_FIELDS: string[] = ['ID', 'Name', 'Status', 'SecrecyMode', 'ClosesAt'];
const MOTION_COMMITTEE_FIELDS: string[] = ['ID', 'Name'];
const MOTION_MEETING_FIELDS: string[] = ['ID', 'Name'];

/** Projected simple-object row for `Committees: Motions`. */
export type OpenMotionRow = Pick<
    mjBizAppsCommitteesMotionEntity,
    | 'ID'
    | 'Name'
    | 'Description'
    | 'CommitteeID'
    | 'Committee'
    | 'MeetingID'
    | 'Meeting'
    | 'Result'
    | 'ResultSummary'
    | 'YesCount'
    | 'NoCount'
    | 'AbstainCount'
    | 'VotingElectionID'
    | 'VotingElection'
    | 'Sequence'
> & {
    __mj_CreatedAt?: Date | string | null;
};

/** Projected simple-object row for `MJ_BizApps_Voting: Elections`. */
export type OpenMotionElectionRow = Pick<
    mjBizAppsVotingElectionEntity,
    'ID' | 'Name' | 'Status' | 'SecrecyMode'
> & {
    ClosesAt?: Date | string | null;
};

/** Projected simple-object row for `Committees: Committees`. */
export type OpenMotionCommitteeRow = Pick<mjBizAppsCommitteesCommitteeEntity, 'ID' | 'Name'>;

/** Projected simple-object row for `MJ_BizApps_Tasks: Meetings`. */
export type OpenMotionMeetingRow = Pick<mjBizAppsTasksMeetingEntity, 'ID' | 'Name'>;

/** Presentation view model for one open committee motion row. */
export interface CommitteesOpenMotionItem {
    readonly ID: string;
    readonly Name: string;
    readonly SummaryPreview: string;
    readonly CommitteeID: string | null;
    readonly CommitteeName: string;
    readonly MeetingID: string | null;
    readonly ContextLabel: string;
    readonly IsBallotMotion: boolean;
    readonly HasLiveElection: boolean;
    readonly ElectionStatus: mjBizAppsVotingElectionEntity['Status'] | null;
    readonly BadgeLabel: string;
    readonly BadgeTone: CommitteesPrimitiveTone;
    readonly IconName: CommitteesPrimitiveIconName;
    readonly VoteCountLabel: string;
    readonly TotalVotesRecorded: number;
}

/** Input accepted by {@link ComputeOpenMotionsSummary}. */
export interface OpenMotionsComputationInput {
    readonly motions: readonly OpenMotionRow[];
    readonly elections?: readonly OpenMotionElectionRow[];
    readonly committeeNamesById?: ReadonlyMap<string, string>;
    readonly meetingNamesById?: ReadonlyMap<string, string>;
    readonly maxItems?: number;
    readonly hasLoadedOnce?: boolean;
}

/** Deterministic summary view model rendered by {@link CommitteesOpenMotionsWidgetComponent}. */
export interface CommitteesOpenMotionsSummary {
    readonly HasLoadedOnce: boolean;
    readonly TotalCount: number;
    readonly LiveBallotCount: number;
    readonly BetweenMeetingsCount: number;
    readonly DistinctCommitteeCount: number;
    readonly TotalVotesRecorded: number;
    readonly ShowingCount: number;
    readonly HasOverflow: boolean;
    readonly HeaderTone: CommitteesPrimitiveTone;
    readonly HeaderBadgeText: string;
    readonly VisibleMotions: readonly CommitteesOpenMotionItem[];
}

const OPEN_MOTIONS_SETTINGS_SCHEMA: CommitteesWidgetSettingsSchema = {
    type: 'object',
    title: 'Open Motions Settings',
    properties: {
        maxItems: {
            type: 'integer',
            title: 'Maximum Motions',
            description: 'Maximum number of pending motions shown.',
            minimum: 1,
            maximum: MAX_OPEN_MOTIONS_CAP,
            default: DEFAULT_OPEN_MOTIONS_MAX_ITEMS,
        },
        committeeId: {
            type: 'string',
            title: 'Committee Filter (UUID)',
            description: 'Optional Committee UUID to scope open motions to one committee.',
        },
    },
    additionalProperties: false,
};

const BASE_OPEN_MOTIONS_DISCOVERY = BuildWidgetDiscoveryFromCompiledClass(
    COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
    {
        Name: COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
        Title: 'Committees Open Motions',
        Description:
            'Pending committee motions and active e-ballots with committee context, vote counts, and election status.',
        Icon: 'fa-solid fa-gavel',
        SupportedSurfaces: COMMITTEES_OPEN_MOTIONS_SUPPORTED_SURFACES,
        DefaultSizeClass: 'md',
        DefaultColSpan: 6,
        DefaultRowSpan: 2,
        Properties: [
            {
                name: 'maxItems',
                type: 'number',
                required: false,
                defaultValue: DEFAULT_OPEN_MOTIONS_MAX_ITEMS,
                description: 'Maximum number of open motion rows displayed in the widget.',
            },
            {
                name: 'committeeId',
                type: 'string',
                required: false,
                description: 'Optional Committee UUID filter.',
            },
        ],
        SettingsSchema: OPEN_MOTIONS_SETTINGS_SCHEMA,
    },
);

/** Canonical discovery metadata for {@link CommitteesOpenMotionsWidgetComponent}. */
export const COMMITTEES_OPEN_MOTIONS_WIDGET_METADATA: CommitteesWidgetDiscoveryMetadata = {
    ...BASE_OPEN_MOTIONS_DISCOVERY,
    id: COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
    title: 'Committees Open Motions',
    description:
        'Pending committee motions and active e-ballots with committee context, vote counts, and election status.',
    category: COMMITTEES_WIDGET_CATEGORY,
    icon: 'fa-solid fa-gavel',
    kind: 'compiled-angular',
    classRegistrationKey: COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
    supportedSurfaces: COMMITTEES_OPEN_MOTIONS_SUPPORTED_SURFACES,
    defaultSizeClass: 'md',
    defaultSpan: {
        colSpan: 6,
        rowSpan: 2,
    },
    sourceApp: COMMITTEES_SOURCE_APP,
};

function resolveMotionBadge(
    electionStatus: mjBizAppsVotingElectionEntity['Status'] | null,
    hasElectionLink: boolean,
): { label: string; tone: CommitteesPrimitiveTone; icon: CommitteesPrimitiveIconName } {
    if (electionStatus === 'Open') {
        return { label: 'Ballot Open', tone: 'success', icon: 'activity' };
    }
    if (electionStatus === 'Ready' || electionStatus === 'Nominations') {
        return { label: `Ballot ${electionStatus}`, tone: 'info', icon: 'info' };
    }
    if (electionStatus === 'Closed' || electionStatus === 'Tallied') {
        return { label: 'Awaiting Tally', tone: 'warning', icon: 'alert-triangle' };
    }
    if (hasElectionLink) {
        return { label: 'E-Ballot', tone: 'info', icon: 'info' };
    }
    return { label: 'Pending', tone: 'warning', icon: 'circle' };
}

function parseOptionalCreatedAtMs(raw: Date | string | null | undefined): number {
    if (!raw) return 0;
    const ms = (raw instanceof Date ? raw : new Date(raw)).getTime();
    return Number.isFinite(ms) ? ms : 0;
}

/**
 * Computes the deterministic presentation model for {@link CommitteesOpenMotionsWidgetComponent}.
 * Pure and DOM-free so unit tests can verify ordering, e-ballot urgency, Markdown stripping, and caps directly.
 */
export function ComputeOpenMotionsSummary(input: OpenMotionsComputationInput): CommitteesOpenMotionsSummary {
    const maxItems =
        typeof input.maxItems === 'number' && Number.isInteger(input.maxItems) && input.maxItems >= 1
            ? Math.min(input.maxItems, MAX_OPEN_MOTIONS_CAP)
            : DEFAULT_OPEN_MOTIONS_MAX_ITEMS;

    const electionsById = new Map<string, OpenMotionElectionRow>();
    for (const election of input.elections ?? []) {
        electionsById.set(election.ID.trim().toLowerCase(), election);
    }

    const pending = input.motions.filter((m) => m.Result === 'Pending');

    const sorted = [...pending].sort((a, b) => {
        const aElection = a.VotingElectionID ? electionsById.get(a.VotingElectionID.trim().toLowerCase()) : undefined;
        const bElection = b.VotingElectionID ? electionsById.get(b.VotingElectionID.trim().toLowerCase()) : undefined;
        const aOpen = aElection?.Status === 'Open' ? 0 : 1;
        const bOpen = bElection?.Status === 'Open' ? 0 : 1;
        if (aOpen !== bOpen) return aOpen - bOpen;

        const createdDiff = parseOptionalCreatedAtMs(b.__mj_CreatedAt) - parseOptionalCreatedAtMs(a.__mj_CreatedAt);
        if (createdDiff !== 0) return createdDiff;
        return (a.Sequence ?? 0) - (b.Sequence ?? 0);
    });

    let liveBallotCount = 0;
    let betweenMeetingsCount = 0;
    let totalVotesRecorded = 0;
    const distinctCommittees = new Set<string>();

    const mapped: CommitteesOpenMotionItem[] = sorted.map((row) => {
        const election = row.VotingElectionID
            ? electionsById.get(row.VotingElectionID.trim().toLowerCase())
            : undefined;
        const electionStatus = election?.Status ?? null;
        const hasLiveElection = electionStatus === 'Open';
        if (hasLiveElection) liveBallotCount++;

        const isBallotMotion = !row.MeetingID;
        if (isBallotMotion) betweenMeetingsCount++;

        if (row.CommitteeID) {
            distinctCommittees.add(row.CommitteeID.trim().toLowerCase());
        }

        const committeeName =
            stripMarkdownPreview(row.Committee) ||
            (row.CommitteeID
                ? stripMarkdownPreview(input.committeeNamesById?.get(row.CommitteeID.trim().toLowerCase()))
                : '') ||
            'Committee';

        const meetingName =
            stripMarkdownPreview(row.Meeting) ||
            (row.MeetingID
                ? stripMarkdownPreview(input.meetingNamesById?.get(row.MeetingID.trim().toLowerCase()))
                : '') ||
            '';
        const contextLabel = meetingName || (isBallotMotion ? 'Between meetings' : 'Meeting motion');

        const yes = row.YesCount ?? 0;
        const no = row.NoCount ?? 0;
        const abstain = row.AbstainCount ?? 0;
        const rowVotes = yes + no + abstain;
        totalVotesRecorded += rowVotes;
        const voteCountLabel = rowVotes > 0 ? `${yes}-${no}-${abstain} recorded` : 'No votes yet';

        const badge = resolveMotionBadge(electionStatus, Boolean(row.VotingElectionID));

        return {
            ID: row.ID,
            Name: stripMarkdownPreview(row.Name) || 'Untitled Motion',
            SummaryPreview: stripMarkdownPreview(row.Description),
            CommitteeID: row.CommitteeID,
            CommitteeName: committeeName,
            MeetingID: row.MeetingID,
            ContextLabel: contextLabel,
            IsBallotMotion: isBallotMotion,
            HasLiveElection: hasLiveElection,
            ElectionStatus: electionStatus,
            BadgeLabel: badge.label,
            BadgeTone: badge.tone,
            IconName: badge.icon,
            VoteCountLabel: voteCountLabel,
            TotalVotesRecorded: rowVotes,
        };
    });

    const visible = mapped.slice(0, maxItems);
    const totalCount = mapped.length;
    const headerTone: CommitteesPrimitiveTone =
        liveBallotCount > 0 ? 'success' : totalCount > 0 ? 'warning' : 'neutral';
    const headerBadgeText =
        liveBallotCount > 0
            ? `${liveBallotCount} Live Ballot`
            : totalCount > 0
              ? `${totalCount} Pending`
              : 'None Open';

    return {
        HasLoadedOnce: input.hasLoadedOnce ?? true,
        TotalCount: totalCount,
        LiveBallotCount: liveBallotCount,
        BetweenMeetingsCount: betweenMeetingsCount,
        DistinctCommitteeCount: distinctCommittees.size,
        TotalVotesRecorded: totalVotesRecorded,
        ShowingCount: visible.length,
        HasOverflow: totalCount > visible.length,
        HeaderTone: headerTone,
        HeaderBadgeText: headerBadgeText,
        VisibleMotions: visible,
    };
}

/**
 * Compiled Angular `BaseDashboardPart` widget displaying pending committee motions and active
 * e-ballots across `home`, `dashboard`, and `desktop-widget` surfaces using MJ UI Primitives.
 */
@RegisterClass(BaseDashboardPart, COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS)
@Component({
    standalone: true,
    selector: 'committees-open-motions-widget',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        MJSurfaceComponent,
        MJCardComponent,
        MJCardHeaderDirective,
        MJCardBodyDirective,
        MJCardFooterDirective,
        MJStatTileComponent,
        MJMetricComponent,
        MJBadgeComponent,
        MJRowComponent,
        MJRowLeadingDirective,
        MJRowContentDirective,
        MJRowTrailingDirective,
        MJIconComponent,
    ],
    template: `
        <mj-surface class="committees-widget-surface" Level="bare" [Frameless]="true" Padding="none">
            <mj-card
                class="committees-widget-card"
                [class.committees-widget-compact]="IsCompactSurface"
                Level="elevated"
                Elevation="sm"
                [Padding]="IsCompactSurface ? 'sm' : 'md'"
                [Gap]="IsCompactSurface ? 'sm' : 'md'"
            >
                <div mjCardHeader class="committees-widget-header">
                    <div class="committees-widget-title-group">
                        <div class="committees-widget-title-row">
                            <mj-icon Name="info" Size="sm" Tone="warning" [Decorative]="true" />
                            <h3 class="committees-widget-title">Open Motions</h3>
                        </div>
                        @if (!IsCompactSurface) {
                            <span class="committees-widget-subtitle">
                                Pending motions &amp; active committee e-ballots
                            </span>
                        }
                    </div>
                    <div class="committees-widget-header-actions">
                        <mj-badge [Tone]="Summary.HeaderTone" Variant="subtle" Size="sm" [Pill]="true">
                            {{ Summary.HeaderBadgeText }}
                        </mj-badge>
                        <button
                            type="button"
                            class="committees-widget-refresh-btn"
                            aria-label="Refresh open motions"
                            [disabled]="IsLoading"
                            (click)="Refresh()"
                        >
                            <mj-icon Name="circle" Size="xs" [Decorative]="true" />
                        </button>
                    </div>
                </div>

                <div mjCardBody class="committees-widget-body">
                    @if (IsLoading && !Summary.HasLoadedOnce) {
                        <div class="committees-widget-skeleton-list" role="status" aria-label="Loading open motions">
                            <div class="committees-widget-skeleton-row"></div>
                            <div class="committees-widget-skeleton-row"></div>
                            <div class="committees-widget-skeleton-row"></div>
                        </div>
                    } @else {
                        <div class="committees-widget-kpi-grid">
                            <mj-stat-tile
                                Label="Open Motions"
                                [Value]="Summary.TotalCount"
                                IconName="info"
                                [IconTone]="Summary.TotalCount > 0 ? 'warning' : 'neutral'"
                                [Tone]="Summary.TotalCount > 0 ? 'warning' : 'neutral'"
                                Size="sm"
                                Level="base"
                                Elevation="none"
                            />
                            <mj-stat-tile
                                Label="Live E-Ballots"
                                [Value]="Summary.LiveBallotCount"
                                IconName="activity"
                                [IconTone]="Summary.LiveBallotCount > 0 ? 'success' : 'neutral'"
                                [Tone]="Summary.LiveBallotCount > 0 ? 'success' : 'neutral'"
                                Size="sm"
                                Level="base"
                                Elevation="none"
                            />
                            @if (!IsCompactSurface) {
                                <mj-stat-tile
                                    Label="Committees"
                                    [Value]="Summary.DistinctCommitteeCount"
                                    IconName="chart-line"
                                    IconTone="info"
                                    Size="sm"
                                    Level="base"
                                    Elevation="none"
                                />
                            }
                        </div>

                        <div class="committees-widget-metric-strip">
                            <mj-metric
                                Label="Between Meetings"
                                [Value]="Summary.BetweenMeetingsCount"
                                Density="xs"
                                [Tone]="Summary.BetweenMeetingsCount > 0 ? 'info' : 'neutral'"
                            />
                            <mj-metric
                                Label="Votes Recorded"
                                [Value]="Summary.TotalVotesRecorded"
                                Density="xs"
                                Tone="neutral"
                            />
                        </div>

                        @if (Summary.VisibleMotions.length === 0) {
                            <div class="committees-widget-state" role="status" data-testid="empty-state">
                                <mj-icon Name="info" Size="sm" Tone="neutral" [Decorative]="true" />
                                <span>No open committee motions right now.</span>
                            </div>
                        } @else {
                            <div class="committees-widget-list" role="list" aria-label="Open committee motions">
                                @for (item of Summary.VisibleMotions; track item.ID) {
                                    <mj-row
                                        [Density]="IsCompactSurface ? 'sm' : 'md'"
                                        [Interactive]="true"
                                        [Tone]="item.BadgeTone"
                                        (AfterSelect)="OnOpenMotion(item.ID)"
                                    >
                                        <span mjRowLeading>
                                            <mj-icon
                                                [Name]="item.IconName"
                                                Size="sm"
                                                [Tone]="item.BadgeTone"
                                                [Decorative]="true"
                                            />
                                        </span>
                                        <div mjRowContent>
                                            <div class="committees-widget-row-primary">{{ item.Name }}</div>
                                            <div class="committees-widget-row-meta">
                                                {{ item.CommitteeName }} · {{ item.ContextLabel }} · {{ item.VoteCountLabel }}
                                            </div>
                                        </div>
                                        <span mjRowTrailing class="committees-widget-trailing-group">
                                            <mj-badge [Tone]="item.BadgeTone" Variant="subtle" Size="xs" [Pill]="true">
                                                {{ item.BadgeLabel }}
                                            </mj-badge>
                                        </span>
                                    </mj-row>
                                }
                            </div>
                        }
                    }
                </div>

                @if (Summary.HasOverflow) {
                    <div mjCardFooter class="committees-widget-footer">
                        <span>Showing {{ Summary.ShowingCount }} of {{ Summary.TotalCount }} open motions</span>
                        <span>{{ Summary.LiveBallotCount }} live ballots</span>
                    </div>
                }
            </mj-card>
        </mj-surface>
    `,
    styles: [COMMITTEES_WIDGET_SHARED_STYLES],
})
export class CommitteesOpenMotionsWidgetComponent extends BaseCommitteesWidgetComponent {
    /** Canonical MJ P13 {@link CommitteesWidgetDiscoveryMetadata} descriptor. */
    public static readonly WidgetDiscoveryMetadata: CommitteesWidgetDiscoveryMetadata =
        COMMITTEES_OPEN_MOTIONS_WIDGET_METADATA;

    @Input() public MaxItems: number = DEFAULT_OPEN_MOTIONS_MAX_ITEMS;
    @Input() public CommitteeID: string | null = null;

    public Summary: CommitteesOpenMotionsSummary = ComputeOpenMotionsSummary({
        motions: [],
        elections: [],
        hasLoadedOnce: false,
    });

    public get EffectiveMaxItems(): number {
        return this.resolveMaxItems(DEFAULT_OPEN_MOTIONS_MAX_ITEMS, this.MaxItems, MAX_OPEN_MOTIONS_CAP);
    }

    public get EffectiveCommitteeFilterId(): string | null {
        const candidate = this.readSettingString('committeeId') ?? this.CommitteeID;
        return isValidUuid(candidate) ? candidate.trim() : null;
    }

    public Refresh(): void {
        void this.loadContent();
    }

    public OnOpenMotion(motionId: string): void {
        this.openEntityRecord(COMMITTEES_ENTITY_MOTIONS, motionId);
    }

    private setEmptyState(): void {
        this.Summary = ComputeOpenMotionsSummary({
            motions: [],
            elections: [],
            hasLoadedOnce: true,
        });
        this.emitDataChanged(this.Summary);
        this.setLoading(false);
    }

    public async loadContent(): Promise<void> {
        const provider = this.resolveProvider();
        const currentUser = this.resolveCurrentUser(provider);
        // Fail closed when user context is absent — zero RunView calls.
        if (!provider || !currentUser) {
            this.setEmptyState();
            return;
        }

        if (!this.canReadEntity(provider, COMMITTEES_ENTITY_MOTIONS, currentUser)) {
            this.setEmptyState();
            return;
        }

        this.ErrorMessage = null;
        this.setLoading(true);

        try {
            const rv = RunView.FromMetadataProvider(provider);
            const maxItems = this.EffectiveMaxItems;
            const fetchMaxRows = Math.min(maxItems * 3, 60);
            const committeeId = this.EffectiveCommitteeFilterId;
            const extraFilter = committeeId
                ? `Result = 'Pending' AND CommitteeID = ${quoteUuidLiteral(committeeId)}`
                : "Result = 'Pending'";

            const motionsRes = await rv.RunView<OpenMotionRow>(
                {
                    EntityName: COMMITTEES_ENTITY_MOTIONS,
                    Fields: OPEN_MOTION_FIELDS,
                    ExtraFilter: extraFilter,
                    OrderBy: '__mj_CreatedAt DESC, Sequence ASC',
                    MaxRows: fetchMaxRows,
                    ResultType: 'simple',
                },
                currentUser,
            );

            if (!motionsRes.Success) {
                throw new Error(motionsRes.ErrorMessage || 'Failed to load open motions.');
            }

            const motions = Array.isArray(motionsRes.Results) ? motionsRes.Results : [];
            const electionIds = motions
                .map((m) => m.VotingElectionID)
                .filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
            const missingCommitteeIds = motions
                .filter((m) => !m.Committee && isValidUuid(m.CommitteeID))
                .map((m) => m.CommitteeID as string);
            const missingMeetingIds = motions
                .filter((m) => !m.Meeting && isValidUuid(m.MeetingID))
                .map((m) => m.MeetingID as string);

            const batchQueries: RunViewParams[] = [];
            const batchKinds: Array<'elections' | 'committees' | 'meetings'> = [];

            if (electionIds.length > 0 && this.canReadEntity(provider, COMMITTEES_ENTITY_ELECTIONS, currentUser)) {
                for (const chunk of chunkIds(electionIds, COMMITTEES_IN_FILTER_CHUNK_SIZE)) {
                    batchQueries.push({
                        EntityName: COMMITTEES_ENTITY_ELECTIONS,
                        Fields: MOTION_ELECTION_FIELDS,
                        ExtraFilter: buildIdInFilter('ID', chunk),
                        ResultType: 'simple',
                    });
                    batchKinds.push('elections');
                }
            }

            if (
                missingCommitteeIds.length > 0 &&
                this.canReadEntity(provider, COMMITTEES_ENTITY_COMMITTEES, currentUser)
            ) {
                for (const chunk of chunkIds(missingCommitteeIds, COMMITTEES_IN_FILTER_CHUNK_SIZE)) {
                    batchQueries.push({
                        EntityName: COMMITTEES_ENTITY_COMMITTEES,
                        Fields: MOTION_COMMITTEE_FIELDS,
                        ExtraFilter: buildIdInFilter('ID', chunk),
                        ResultType: 'simple',
                    });
                    batchKinds.push('committees');
                }
            }

            if (
                missingMeetingIds.length > 0 &&
                this.canReadEntity(provider, COMMITTEES_ENTITY_MEETINGS, currentUser)
            ) {
                for (const chunk of chunkIds(missingMeetingIds, COMMITTEES_IN_FILTER_CHUNK_SIZE)) {
                    batchQueries.push({
                        EntityName: COMMITTEES_ENTITY_MEETINGS,
                        Fields: MOTION_MEETING_FIELDS,
                        ExtraFilter: buildIdInFilter('ID', chunk),
                        ResultType: 'simple',
                    });
                    batchKinds.push('meetings');
                }
            }

            const elections: OpenMotionElectionRow[] = [];
            const committeeNamesById = new Map<string, string>();
            const meetingNamesById = new Map<string, string>();

            if (batchQueries.length > 0) {
                const batchResponses = await rv.RunViews(batchQueries, currentUser);
                for (let i = 0; i < batchResponses.length; i++) {
                    const res = batchResponses[i];
                    if (!res.Success) {
                        throw new Error(res.ErrorMessage || 'Failed to load motion context details.');
                    }
                    const kind = batchKinds[i];
                    const rows = Array.isArray(res.Results) ? res.Results : [];
                    if (kind === 'elections') {
                        elections.push(...(rows as OpenMotionElectionRow[]));
                    } else if (kind === 'committees') {
                        for (const c of rows as OpenMotionCommitteeRow[]) {
                            committeeNamesById.set(c.ID.trim().toLowerCase(), c.Name);
                        }
                    } else if (kind === 'meetings') {
                        for (const m of rows as OpenMotionMeetingRow[]) {
                            meetingNamesById.set(m.ID.trim().toLowerCase(), m.Name);
                        }
                    }
                }
            }

            if (this.isDestroyed) return;
            this.Summary = ComputeOpenMotionsSummary({
                motions,
                elections,
                committeeNamesById,
                meetingNamesById,
                maxItems,
                hasLoadedOnce: true,
            });
            this.emitDataChanged(this.Summary);
        } catch (err) {
            LogError('CommitteesOpenMotionsWidget: load motions', null, err);
            if (this.isDestroyed) return;
            this.Summary = ComputeOpenMotionsSummary({
                motions: [],
                elections: [],
                hasLoadedOnce: true,
            });
            this.emitDataChanged(this.Summary);
        } finally {
            if (!this.isDestroyed) {
                this.setLoading(false);
            }
        }
    }
}

/**
 * Tree-shaking retention helper ensuring `@RegisterClass(BaseDashboardPart, 'CommitteesOpenMotionsWidget')`
 * stays live in client bundles.
 */
export function LoadCommitteesOpenMotionsWidget(): void {
    void CommitteesOpenMotionsWidgetComponent;
}
