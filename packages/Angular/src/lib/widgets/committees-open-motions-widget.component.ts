import { ChangeDetectionStrategy, Component } from '@angular/core';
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
import type { mjBizAppsCommitteesMotionEntity } from '@mj-biz-apps/committees-entities';
import type { mjBizAppsVotingElectionEntity } from '@mj-biz-apps/voting-entities';
import {
    BaseCommitteesWidgetComponent,
    BuildUuidInFilters,
    COMMITTEES_SOURCE_APP,
    COMMITTEES_WIDGET_CATEGORY,
    CanReadWidgetEntity,
    ClampBoundedInteger,
    DEFAULT_WIDGET_MAX_ITEMS,
    ENTITY_MOTIONS,
    ENTITY_VOTING_ELECTIONS,
    IsNonEmptyValidUuid,
    MAX_SCOPED_FETCH_ROWS,
    MAX_WIDGET_ITEMS_CAP,
    ResolveScopedCommittees,
    StripWidgetMarkdown,
    type CommitteesPrimitiveIconName,
    type CommitteesPrimitiveTone,
    type CommitteesWidgetDiscoveryMetadata,
    type CommitteesWidgetSettingsSchema,
    type CommitteesWidgetSurface,
} from './committees-widget-shared';

/** Registered `BaseDashboardPart` ClassFactory key for {@link CommitteesOpenMotionsWidgetComponent}. */
export const COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS = 'CommitteesOpenMotionsWidget' as const;

/** Canonical supported surfaces for {@link CommitteesOpenMotionsWidgetComponent}. */
export const COMMITTEES_OPEN_MOTIONS_SUPPORTED_SURFACES: readonly CommitteesWidgetSurface[] = [
    'home',
    'dashboard',
    'desktop-widget',
];

const MS_PER_DAY = 86_400_000;
const CLOSING_SOON_WINDOW_MS = 2 * MS_PER_DAY;

/** Explicit `Fields` requested from `Committees: Motions` (`ResultType: 'simple'`). */
export const OPEN_MOTIONS_QUERY_FIELDS = [
    'ID',
    'CommitteeID',
    'Committee',
    'MeetingID',
    'Meeting',
    'Name',
    'Description',
    'Result',
    'YesCount',
    'NoCount',
    'AbstainCount',
    'VotingElectionID',
    '__mj_CreatedAt',
] as const;

/** Narrow projected row for `Committees: Motions`. */
export interface OpenMotionQueryRow {
    readonly ID: string;
    readonly CommitteeID?: string | null;
    readonly Committee?: string | null;
    readonly MeetingID?: string | null;
    readonly Meeting?: string | null;
    readonly Name: string;
    readonly Description?: string | null;
    readonly Result: mjBizAppsCommitteesMotionEntity['Result'];
    readonly YesCount?: number | null;
    readonly NoCount?: number | null;
    readonly AbstainCount?: number | null;
    readonly VotingElectionID?: string | null;
    readonly __mj_CreatedAt?: Date | string | null;
}

/** Narrow projected row for `MJ_BizApps_Voting: Elections`. */
export interface OpenMotionElectionQueryRow {
    readonly ID: string;
    readonly Name: string;
    readonly Status: mjBizAppsVotingElectionEntity['Status'];
    readonly SecrecyMode?: mjBizAppsVotingElectionEntity['SecrecyMode'] | null;
    readonly OpensAt?: Date | string | null;
    readonly ClosesAt?: Date | string | null;
}

/** Presentation view model for one open motion row. */
export interface OpenMotionItemViewModel {
    readonly MotionID: string;
    readonly CommitteeID: string | null;
    readonly CommitteeName: string;
    readonly Name: string;
    readonly ContextLabel: string;
    readonly TallyLabel: string;
    readonly VotesCast: number;
    readonly HasLiveBallot: boolean;
    readonly ElectionStatus: mjBizAppsVotingElectionEntity['Status'] | null;
    readonly StatusLabel: string;
    readonly Tone: CommitteesPrimitiveTone;
    readonly IconName: CommitteesPrimitiveIconName;
}

/** Input accepted by {@link BuildOpenMotionsSummary}. */
export interface OpenMotionsComputationInput {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    readonly motions: readonly OpenMotionQueryRow[];
    readonly elections?: readonly OpenMotionElectionQueryRow[];
    readonly committeeNamesById?: ReadonlyMap<string, string>;
    readonly maxItems?: number;
    readonly nowMs?: number;
    readonly hasLoadedOnce?: boolean;
}

/** Deterministic view model rendered by {@link CommitteesOpenMotionsWidgetComponent}. */
export interface CommitteesOpenMotionsSummary {
    readonly HasLoadedOnce: boolean;
    readonly TotalOpenCount: number;
    readonly LiveBallotCount: number;
    readonly FloorMotionCount: number;
    readonly TotalVotesCast: number;
    readonly ShowingCount: number;
    readonly StatusTone: CommitteesPrimitiveTone;
    readonly StatusLabel: string;
    readonly VisibleMotions: readonly OpenMotionItemViewModel[];
}

const OPEN_MOTIONS_SETTINGS_SCHEMA: CommitteesWidgetSettingsSchema = {
    type: 'object',
    title: 'Open Motions Settings',
    properties: {
        committeeId: {
            type: 'string',
            title: 'Committee ID',
            description: 'Optional Committee UUID to scope open motions.',
        },
        maxItems: {
            type: 'integer',
            title: 'Maximum Motions Shown',
            description: 'Caps the number of open motion rows displayed.',
            minimum: 1,
            maximum: MAX_WIDGET_ITEMS_CAP,
            default: DEFAULT_WIDGET_MAX_ITEMS,
        },
    },
    additionalProperties: false,
};

const BASE_OPEN_MOTIONS_DISCOVERY = BuildWidgetDiscoveryFromCompiledClass(
    COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
    {
        Name: COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
        Title: 'Open Motions',
        Description:
            'Pending committee motions and active electronic ballots with vote tallies and closing status.',
        Icon: 'fa-solid fa-gavel',
        SupportedSurfaces: COMMITTEES_OPEN_MOTIONS_SUPPORTED_SURFACES,
        DefaultSizeClass: 'md',
        DefaultColSpan: 6,
        DefaultRowSpan: 2,
        Properties: [
            {
                name: 'committeeId',
                type: 'string',
                required: false,
                description: 'Optional Committee UUID to filter open motions.',
            },
            {
                name: 'maxItems',
                type: 'number',
                required: false,
                defaultValue: DEFAULT_WIDGET_MAX_ITEMS,
                description: 'Maximum number of open motions shown.',
            },
        ],
        SettingsSchema: OPEN_MOTIONS_SETTINGS_SCHEMA,
    },
);

/** Canonical WidgetDiscoveryMetadata descriptor for {@link CommitteesOpenMotionsWidgetComponent}. */
export const COMMITTEES_OPEN_MOTIONS_WIDGET_METADATA: CommitteesWidgetDiscoveryMetadata = {
    ...BASE_OPEN_MOTIONS_DISCOVERY,
    id: COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
    title: 'Open Motions',
    description:
        'Pending committee motions and active electronic ballots with vote tallies and closing status.',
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

function parseTimestampMs(raw: Date | string | null | undefined): number | null {
    if (raw instanceof Date) {
        const ms = raw.getTime();
        return Number.isFinite(ms) ? ms : null;
    }
    if (typeof raw === 'string' && raw.trim().length > 0) {
        const ms = new Date(raw).getTime();
        return Number.isFinite(ms) ? ms : null;
    }
    return null;
}

function toSafeCount(value: number | null | undefined): number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

function resolveMotionVisual(
    election: OpenMotionElectionQueryRow | undefined,
    nowMs: number,
): {
    readonly hasLiveBallot: boolean;
    readonly statusLabel: string;
    readonly tone: CommitteesPrimitiveTone;
    readonly iconName: CommitteesPrimitiveIconName;
} {
    if (election?.Status === 'Open') {
        const closesMs = parseTimestampMs(election.ClosesAt);
        if (closesMs !== null && closesMs <= nowMs + CLOSING_SOON_WINDOW_MS) {
            return {
                hasLiveBallot: true,
                statusLabel: 'Closes Soon',
                tone: 'warning',
                iconName: 'alert-triangle',
            };
        }
        return {
            hasLiveBallot: true,
            statusLabel: 'Live Ballot',
            tone: 'info',
            iconName: 'activity',
        };
    }
    if (election?.Status === 'Closed' || election?.Status === 'Tallied' || election?.Status === 'Certified') {
        return {
            hasLiveBallot: false,
            statusLabel: 'Tally Pending',
            tone: 'warning',
            iconName: 'check',
        };
    }
    return {
        hasLiveBallot: false,
        statusLabel: 'Pending',
        tone: 'neutral',
        iconName: 'circle',
    };
}

/**
 * Pure deterministic summary computation for {@link CommitteesOpenMotionsWidgetComponent}.
 */
export function BuildOpenMotionsSummary(input: OpenMotionsComputationInput): CommitteesOpenMotionsSummary {
    const maxItems = ClampBoundedInteger(
        input.maxItems,
        DEFAULT_WIDGET_MAX_ITEMS,
        1,
        MAX_WIDGET_ITEMS_CAP,
    );
    const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();

    const electionsById = new Map<string, OpenMotionElectionQueryRow>();
    for (const election of input.elections ?? []) {
        electionsById.set(election.ID.trim().toLowerCase(), election);
    }

    const pendingMotions = input.motions.filter((m) => m.Result === 'Pending');
    let liveBallotCount = 0;
    let totalVotesCast = 0;

    const items: OpenMotionItemViewModel[] = pendingMotions.map((motion) => {
        const election = motion.VotingElectionID
            ? electionsById.get(motion.VotingElectionID.trim().toLowerCase())
            : undefined;
        const visual = resolveMotionVisual(election, nowMs);
        if (visual.hasLiveBallot) {
            liveBallotCount += 1;
        }

        const yes = toSafeCount(motion.YesCount);
        const no = toSafeCount(motion.NoCount);
        const abstain = toSafeCount(motion.AbstainCount);
        const votesCast = yes + no + abstain;
        totalVotesCast += votesCast;

        const committeeId = motion.CommitteeID?.trim() || null;
        const committeeName =
            (committeeId ? input.committeeNamesById?.get(committeeId.toLowerCase()) : undefined) ??
            StripWidgetMarkdown(motion.Committee, 60) ??
            'Committee';
        const meetingText = StripWidgetMarkdown(motion.Meeting, 60);
        const contextSuffix = motion.MeetingID
            ? meetingText || 'Meeting motion'
            : 'Between-meeting e-ballot';
        const contextLabel = `${committeeName || 'Committee'} · ${contextSuffix}`;
        const tallyLabel =
            votesCast > 0
                ? `${yes}Y · ${no}N · ${abstain}A`
                : visual.hasLiveBallot
                  ? 'Ballot open'
                  : 'Awaiting vote';

        return {
            MotionID: motion.ID,
            CommitteeID: committeeId,
            CommitteeName: committeeName || 'Committee',
            Name: StripWidgetMarkdown(motion.Name, 90) || 'Committee Motion',
            ContextLabel: contextLabel,
            TallyLabel: tallyLabel,
            VotesCast: votesCast,
            HasLiveBallot: visual.hasLiveBallot,
            ElectionStatus: election?.Status ?? null,
            StatusLabel: visual.statusLabel,
            Tone: visual.tone,
            IconName: visual.iconName,
        };
    });

    items.sort((a, b) => Number(b.HasLiveBallot) - Number(a.HasLiveBallot) || b.VotesCast - a.VotesCast);

    const visible = items.slice(0, maxItems);
    const totalOpenCount = items.length;
    const floorMotionCount = Math.max(0, totalOpenCount - liveBallotCount);

    let statusTone: CommitteesPrimitiveTone = 'neutral';
    let statusLabel = 'None open';
    if (liveBallotCount > 0) {
        statusTone = 'info';
        statusLabel = `${liveBallotCount} live ballot${liveBallotCount === 1 ? '' : 's'}`;
    } else if (totalOpenCount > 0) {
        statusTone = 'warning';
        statusLabel = `${totalOpenCount} pending`;
    }

    return {
        HasLoadedOnce: input.hasLoadedOnce ?? true,
        TotalOpenCount: totalOpenCount,
        LiveBallotCount: liveBallotCount,
        FloorMotionCount: floorMotionCount,
        TotalVotesCast: totalVotesCast,
        ShowingCount: visible.length,
        StatusTone: statusTone,
        StatusLabel: statusLabel,
        VisibleMotions: visible,
    };
}

/**
 * Standalone compiled Angular `BaseDashboardPart` widget presenting scoped open motions and active
 * electronic ballots across `home`, `dashboard`, and `desktop-widget` surfaces using
 * `@memberjunction/ui-primitives-core/angular` exclusively.
 */
@RegisterClass(BaseDashboardPart, COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS)
@Component({
    standalone: true,
    selector: 'committees-open-motions-widget',
    templateUrl: './committees-open-motions-widget.component.html',
    styleUrls: ['./committees-open-motions-widget.component.css'],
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
})
export class CommitteesOpenMotionsWidgetComponent extends BaseCommitteesWidgetComponent {
    /** Canonical WidgetDiscoveryMetadata descriptor. */
    public static readonly WidgetDiscoveryMetadata: CommitteesWidgetDiscoveryMetadata =
        COMMITTEES_OPEN_MOTIONS_WIDGET_METADATA;

    public Summary: CommitteesOpenMotionsSummary = BuildOpenMotionsSummary({
        motions: [],
        hasLoadedOnce: false,
    });

    public HasResolvedScope = false;

    protected override get widgetClassKey(): string {
        return COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS;
    }

    protected override get defaultSettingsSchema(): CommitteesWidgetSettingsSchema {
        return OPEN_MOTIONS_SETTINGS_SCHEMA;
    }

    public async loadContent(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const requestId = ++this.activeRequestId;
        const maxItems = this.EffectiveMaxItems;
        this.ErrorMessage = null;

        const scope = this.resolveCurrentScope();
        if (!scope.Valid) {
            this.HasResolvedScope = false;
            this.Summary = BuildOpenMotionsSummary({
                motions: [],
                maxItems,
                hasLoadedOnce: true,
            });
            this.IsLoading = false;
            this.cdr.markForCheck();
            return;
        }

        const provider = this.ProviderToUse;
        if (!provider || !CanReadWidgetEntity(provider, ENTITY_MOTIONS)) {
            this.HasResolvedScope = false;
            this.Summary = BuildOpenMotionsSummary({
                motions: [],
                maxItems,
                hasLoadedOnce: true,
            });
            this.IsLoading = false;
            this.cdr.markForCheck();
            return;
        }

        this.IsLoading = true;
        this.cdr.markForCheck();

        try {
            const rv = RunView.FromMetadataProvider(provider);
            const scopeRes = await ResolveScopedCommittees(
                'CommitteesOpenMotionsWidget.loadContent',
                provider,
                rv,
                scope,
            );
            if (requestId !== this.activeRequestId) return;

            if (scopeRes.Failed) {
                this.HasResolvedScope = false;
                this.ErrorMessage = scopeRes.ErrorMessage ?? 'Unable to resolve committee scope.';
                this.Summary = BuildOpenMotionsSummary({
                    motions: [],
                    maxItems,
                    hasLoadedOnce: true,
                });
                return;
            }

            if (scopeRes.CommitteeIds.length === 0) {
                this.HasResolvedScope = false;
                this.Summary = BuildOpenMotionsSummary({
                    motions: [],
                    maxItems,
                    hasLoadedOnce: true,
                });
                return;
            }

            this.HasResolvedScope = true;
            const motionFilters = BuildUuidInFilters('CommitteeID', scopeRes.CommitteeIds);
            if (motionFilters.length === 0) {
                this.Summary = BuildOpenMotionsSummary({
                    motions: [],
                    committeeNamesById: scopeRes.CommitteeNamesById,
                    maxItems,
                    hasLoadedOnce: true,
                });
                return;
            }

            const motionResults = await rv.RunViews(
                motionFilters.map(
                    (filter): RunViewParams => ({
                        EntityName: ENTITY_MOTIONS,
                        ExtraFilter: `${filter} AND Result = 'Pending'`,
                        Fields: [...OPEN_MOTIONS_QUERY_FIELDS],
                        OrderBy: '__mj_CreatedAt DESC',
                        MaxRows: MAX_SCOPED_FETCH_ROWS,
                        ResultType: 'simple',
                    }),
                ),
                provider.CurrentUser,
            );
            if (requestId !== this.activeRequestId) return;

            const motions: OpenMotionQueryRow[] = [];
            for (const res of motionResults) {
                if (!res?.Success) {
                    const msg = res?.ErrorMessage || 'Failed to load open motions.';
                    LogError('CommitteesOpenMotionsWidget.loadContent', undefined, msg);
                    this.ErrorMessage = msg;
                    this.Summary = BuildOpenMotionsSummary({
                        motions: [],
                        maxItems,
                        hasLoadedOnce: true,
                    });
                    return;
                }
                motions.push(...((res.Results ?? []) as OpenMotionQueryRow[]));
            }

            const electionIds = motions
                .map((m) => m.VotingElectionID ?? '')
                .filter((id) => IsNonEmptyValidUuid(id));
            const elections: OpenMotionElectionQueryRow[] = [];

            if (electionIds.length > 0 && CanReadWidgetEntity(provider, ENTITY_VOTING_ELECTIONS)) {
                const electionFilters = BuildUuidInFilters('ID', electionIds);
                const electionResults = await rv.RunViews(
                    electionFilters.map(
                        (filter): RunViewParams => ({
                            EntityName: ENTITY_VOTING_ELECTIONS,
                            ExtraFilter: filter,
                            Fields: ['ID', 'Name', 'Status', 'SecrecyMode', 'OpensAt', 'ClosesAt'],
                            MaxRows: MAX_SCOPED_FETCH_ROWS,
                            ResultType: 'simple',
                        }),
                    ),
                    provider.CurrentUser,
                );
                if (requestId !== this.activeRequestId) return;

                for (const er of electionResults) {
                    if (!er?.Success) {
                        const msg = er?.ErrorMessage || 'Failed to load voting elections.';
                        LogError('CommitteesOpenMotionsWidget.loadContent', undefined, msg);
                        this.ErrorMessage = msg;
                        this.Summary = BuildOpenMotionsSummary({
                            motions: [],
                            maxItems,
                            hasLoadedOnce: true,
                        });
                        return;
                    }
                    elections.push(...((er.Results ?? []) as OpenMotionElectionQueryRow[]));
                }
            }

            this.Summary = BuildOpenMotionsSummary({
                motions,
                elections,
                committeeNamesById: scopeRes.CommitteeNamesById,
                maxItems,
                hasLoadedOnce: true,
            });
        } catch (err) {
            if (requestId !== this.activeRequestId) return;
            const msg = err instanceof Error ? err.message : 'Unable to load open motions.';
            LogError('CommitteesOpenMotionsWidget.loadContent', undefined, err);
            this.ErrorMessage = msg;
            this.Summary = BuildOpenMotionsSummary({
                motions: [],
                maxItems,
                hasLoadedOnce: true,
            });
        } finally {
            if (requestId === this.activeRequestId) {
                this.IsLoading = false;
                this.cdr.markForCheck();
            }
        }
    }

    public OnOpenMotion(item: OpenMotionItemViewModel): void {
        void this.onOpenRecord({
            entityName: ENTITY_MOTIONS,
            primaryKey: [{ fieldName: 'ID', value: item.MotionID }],
            openMode: 'default',
        });
    }
}
