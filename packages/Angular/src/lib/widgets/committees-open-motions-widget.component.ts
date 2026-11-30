import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    EventEmitter,
    Input,
    Output,
    inject,
} from '@angular/core';
import {
    type AggregateExpression,
    type AggregateResult,
    CompositeKey,
    RunView,
} from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import {
    BaseDashboardPart,
    BuildWidgetDiscoveryFromCompiledClass,
    type CompiledWidgetComponentInstance,
} from '@memberjunction/ng-dashboard-viewer';
import { NavigationService } from '@memberjunction/ng-shared';
import type { PrimitiveTone } from '@memberjunction/ui-primitives-core';
import {
    MJBadgeComponent,
    MJCardBodyDirective,
    MJCardComponent,
    MJCardHeaderDirective,
    MJIconComponent,
    MJMetricComponent,
    MJRowComponent,
    MJRowContentDirective,
    MJRowLeadingDirective,
    MJRowTrailingDirective,
    MJStatTileComponent,
    MJSurfaceBodyDirective,
    MJSurfaceComponent,
} from '@memberjunction/ui-primitives-core/angular';
import type { mjBizAppsCommitteesMotionEntity } from '@mj-biz-apps/committees-entities';
import {
    COMMITTEES_MOTIONS_ENTITY,
    COMMITTEES_SOURCE_APP,
    CanReadEntity,
    ExtractRecordIDFromOpenRequest,
    IsCompactWidgetSurface,
    ResolveWidgetMaxRows,
    type CommitteesPrimitiveIconName,
    type CommitteesWidgetDiscoveryMetadata,
    type CommitteesWidgetHostContext,
    type CommitteesWidgetHostProps,
    type CommitteesWidgetInvokeActionRequest,
    type CommitteesWidgetInvokeActionResult,
    type CommitteesWidgetJsonObject,
    type CommitteesWidgetNotifyRequest,
    type CommitteesWidgetOpenRecordRequest,
    type CommitteesWidgetSettingsSchema,
    type CommitteesWidgetSizeClass,
    type CommitteesWidgetSurface,
} from './widget-shared';

/** Canonical `BaseDashboardPart` ClassFactory registration key. */
export const COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS = 'CommitteesOpenMotionsWidget';

/** Row limit bounds for {@link CommitteesOpenMotionsWidgetComponent}. */
export const DEFAULT_OPEN_MOTIONS_MAX_ROWS = 6;
export const MIN_OPEN_MOTIONS_MAX_ROWS = 1;
export const MAX_OPEN_MOTIONS_MAX_ROWS = 20;
export const OPEN_MOTIONS_AGGREGATE_MAX_ROWS = 500;

/** Canonical host surfaces supported by {@link CommitteesOpenMotionsWidgetComponent}. */
export const OPEN_MOTIONS_SUPPORTED_SURFACES: readonly CommitteesWidgetSurface[] = [
    'home',
    'dashboard',
    'desktop-widget',
];

/** Open motion status values retained by the widget (`Result IN ('Pending', 'Tabled')`). */
export const OPEN_MOTION_STATUSES: readonly mjBizAppsCommitteesMotionEntity['Result'][] = [
    'Pending',
    'Tabled',
];

/** Narrow simple-object projection of `Committees: Motions`. */
export interface OpenMotionRow {
    ID: mjBizAppsCommitteesMotionEntity['ID'];
    Name: mjBizAppsCommitteesMotionEntity['Name'];
    CommitteeID: mjBizAppsCommitteesMotionEntity['CommitteeID'] | null;
    Committee?: mjBizAppsCommitteesMotionEntity['Committee'] | null;
    MeetingID: mjBizAppsCommitteesMotionEntity['MeetingID'] | null;
    Meeting?: mjBizAppsCommitteesMotionEntity['Meeting'] | null;
    VotingElectionID: mjBizAppsCommitteesMotionEntity['VotingElectionID'] | null;
    Result: mjBizAppsCommitteesMotionEntity['Result'];
    YesCount: mjBizAppsCommitteesMotionEntity['YesCount'] | null;
    NoCount: mjBizAppsCommitteesMotionEntity['NoCount'] | null;
    AbstainCount: mjBizAppsCommitteesMotionEntity['AbstainCount'] | null;
    __mj_CreatedAt?: mjBizAppsCommitteesMotionEntity['__mj_CreatedAt'] | string;
}

/** Status rollup chip rendered with `<mj-badge>`. */
export interface OpenMotionStatusBadge {
    readonly Status: mjBizAppsCommitteesMotionEntity['Result'];
    readonly Label: string;
    readonly Count: number;
    readonly Tone: PrimitiveTone;
}

/** Presentation view model for one open motion row. */
export interface OpenMotionItem {
    readonly ID: string;
    readonly Name: string;
    readonly CommitteeLabel: string | null;
    readonly MeetingLabel: string | null;
    readonly HasBallot: boolean;
    readonly Status: mjBizAppsCommitteesMotionEntity['Result'];
    readonly StatusLabel: string;
    readonly StatusTone: PrimitiveTone;
    readonly IconName: CommitteesPrimitiveIconName;
    readonly TallySummary: string | null;
}

/** Deterministic summary state rendered by {@link CommitteesOpenMotionsWidgetComponent}. */
export interface OpenMotionsSummary {
    readonly HasLoadedOnce: boolean;
    readonly TotalOpenCount: number;
    readonly PendingCount: number;
    readonly TabledCount: number;
    readonly ActiveBallotCount: number;
    readonly MaxRowsApplied: number;
    readonly StatTone: PrimitiveTone;
    readonly StatBadgeText: string;
    readonly StatusBadges: readonly OpenMotionStatusBadge[];
    readonly VisibleMotions: readonly OpenMotionItem[];
}

const OPEN_MOTIONS_SETTINGS_SCHEMA: CommitteesWidgetSettingsSchema = {
    type: 'object',
    title: 'Open Motions Settings',
    properties: {
        maxRows: {
            type: 'integer',
            title: 'Maximum Motions',
            description: 'Maximum number of open motions shown.',
            minimum: MIN_OPEN_MOTIONS_MAX_ROWS,
            maximum: MAX_OPEN_MOTIONS_MAX_ROWS,
            default: DEFAULT_OPEN_MOTIONS_MAX_ROWS,
        },
    },
    additionalProperties: false,
};

const OPEN_MOTIONS_DESCRIPTION =
    'Open committee motions awaiting vote or disposition with count tiles and status badges.';

const BASE_OPEN_MOTIONS_DISCOVERY = BuildWidgetDiscoveryFromCompiledClass(
    COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
    {
        Name: COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
        Title: 'Open Motions',
        Description: OPEN_MOTIONS_DESCRIPTION,
        Icon: 'fa-solid fa-gavel',
        SupportedSurfaces: OPEN_MOTIONS_SUPPORTED_SURFACES,
        DefaultSizeClass: 'md',
        DefaultColSpan: 4,
        DefaultRowSpan: 2,
        Properties: [
            {
                name: 'maxRows',
                type: 'number',
                required: false,
                defaultValue: DEFAULT_OPEN_MOTIONS_MAX_ROWS,
                description: 'Maximum number of open motions displayed.',
            },
        ],
        SettingsSchema: OPEN_MOTIONS_SETTINGS_SCHEMA,
    },
);

/** Canonical discovery metadata for {@link CommitteesOpenMotionsWidgetComponent}. */
export const COMMITTEES_OPEN_MOTIONS_WIDGET_METADATA: CommitteesWidgetDiscoveryMetadata = {
    ...BASE_OPEN_MOTIONS_DISCOVERY,
    id: COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
    title: 'Open Motions',
    description: OPEN_MOTIONS_DESCRIPTION,
    category: COMMITTEES_SOURCE_APP,
    icon: 'fa-solid fa-gavel',
    kind: 'compiled-angular',
    classRegistrationKey: COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
    supportedSurfaces: OPEN_MOTIONS_SUPPORTED_SURFACES,
    sourceApp: COMMITTEES_SOURCE_APP,
    defaultSizeClass: 'md',
    defaultSpan: {
        colSpan: 4,
        rowSpan: 2,
    },
};

/** Narrow field projection requested with `ResultType: 'simple'`. */
export const OPEN_MOTION_FIELDS: string[] = [
    'ID',
    'Name',
    'CommitteeID',
    'Committee',
    'MeetingID',
    'Meeting',
    'VotingElectionID',
    'Result',
    'YesCount',
    'NoCount',
    'AbstainCount',
    '__mj_CreatedAt',
];

/** Canonical aggregate aliases requested alongside open motions row projections. */
export const OPEN_MOTIONS_AGGREGATE_PENDING_ALIAS = 'PendingCount';
export const OPEN_MOTIONS_AGGREGATE_TABLED_ALIAS = 'TabledCount';
export const OPEN_MOTIONS_AGGREGATE_BALLOTS_ALIAS = 'ActiveBallotCount';

/**
 * Server-side aggregate expressions evaluated in parallel inside the single `RunView` query so
 * status badges, active e-ballots, and total open counts remain exact when matches exceed
 * `OPEN_MOTIONS_AGGREGATE_MAX_ROWS`.
 */
export const OPEN_MOTIONS_AGGREGATES: AggregateExpression[] = [
    {
        expression: "SUM(CASE WHEN Result = 'Pending' THEN 1 ELSE 0 END)",
        alias: OPEN_MOTIONS_AGGREGATE_PENDING_ALIAS,
    },
    {
        expression: "SUM(CASE WHEN Result = 'Tabled' THEN 1 ELSE 0 END)",
        alias: OPEN_MOTIONS_AGGREGATE_TABLED_ALIAS,
    },
    {
        expression: 'SUM(CASE WHEN VotingElectionID IS NOT NULL THEN 1 ELSE 0 END)',
        alias: OPEN_MOTIONS_AGGREGATE_BALLOTS_ALIAS,
    },
];

/** Builds the `ExtraFilter` matching open motions (`Pending` or `Tabled`). */
export function BuildOpenMotionsFilter(): string {
    return "Result IN ('Pending', 'Tabled')";
}

function isOpenMotionResult(status: mjBizAppsCommitteesMotionEntity['Result']): boolean {
    return status === 'Pending' || status === 'Tabled';
}

function resolveMotionStatusDisplay(
    status: mjBizAppsCommitteesMotionEntity['Result'],
    hasBallot: boolean,
): {
    label: string;
    tone: PrimitiveTone;
    icon: CommitteesPrimitiveIconName;
} {
    if (status === 'Tabled') {
        return { label: 'Tabled', tone: 'neutral', icon: 'info' };
    }
    if (hasBallot) {
        return { label: 'Pending · Ballot', tone: 'info', icon: 'activity' };
    }
    return { label: 'Pending', tone: 'warning', icon: 'alert-triangle' };
}

function formatTallySummary(row: OpenMotionRow): string | null {
    const yes = row.YesCount ?? 0;
    const no = row.NoCount ?? 0;
    const abstain = row.AbstainCount ?? 0;
    if (yes === 0 && no === 0 && abstain === 0) {
        return null;
    }
    return `${yes}Y · ${no}N · ${abstain}A`;
}

function parseAggregateCount(
    results: readonly AggregateResult[] | undefined,
    alias: string,
): number | undefined {
    const match = results?.find((entry) => entry.alias === alias && !entry.error);
    if (!match || match.value == null) {
        return undefined;
    }
    const numeric =
        typeof match.value === 'number'
            ? match.value
            : typeof match.value === 'string' && match.value.trim() !== ''
              ? Number(match.value)
              : Number.NaN;
    if (!Number.isFinite(numeric) || numeric < 0) {
        return undefined;
    }
    return Math.floor(numeric);
}

/**
 * Pure deterministic builder computing open motion counts, status badges, and capped rows from
 * simple `RunView` row projections and optional server `AggregateResults`.
 */
export function BuildOpenMotionsSummary(params: {
    readonly motions: readonly OpenMotionRow[];
    readonly maxRows?: number;
    readonly hasLoadedOnce?: boolean;
    readonly totalMatchingCount?: number;
    readonly aggregateResults?: readonly AggregateResult[];
}): OpenMotionsSummary {
    const maxRows = ResolveWidgetMaxRows({
        explicitMaxRows: params.maxRows,
        defaultRows: DEFAULT_OPEN_MOTIONS_MAX_ROWS,
        minRows: MIN_OPEN_MOTIONS_MAX_ROWS,
        maxRows: MAX_OPEN_MOTIONS_MAX_ROWS,
    });

    const openRows = params.motions.filter((row) => isOpenMotionResult(row.Result));
    let rowPendingCount = 0;
    let rowTabledCount = 0;
    let rowActiveBallotCount = 0;

    const items: OpenMotionItem[] = openRows.map((row) => {
        const hasBallot = Boolean(row.VotingElectionID?.trim());
        if (row.Result === 'Pending') {
            rowPendingCount += 1;
        } else if (row.Result === 'Tabled') {
            rowTabledCount += 1;
        }
        if (hasBallot) {
            rowActiveBallotCount += 1;
        }

        const display = resolveMotionStatusDisplay(row.Result, hasBallot);
        return {
            ID: row.ID,
            Name: row.Name,
            CommitteeLabel: row.Committee?.trim() || null,
            MeetingLabel: row.Meeting?.trim() || null,
            HasBallot: hasBallot,
            Status: row.Result,
            StatusLabel: display.label,
            StatusTone: display.tone,
            IconName: display.icon,
            TallySummary: formatTallySummary(row),
        };
    });

    const aggPending = parseAggregateCount(
        params.aggregateResults,
        OPEN_MOTIONS_AGGREGATE_PENDING_ALIAS,
    );
    const aggTabled = parseAggregateCount(
        params.aggregateResults,
        OPEN_MOTIONS_AGGREGATE_TABLED_ALIAS,
    );
    const aggBallots = parseAggregateCount(
        params.aggregateResults,
        OPEN_MOTIONS_AGGREGATE_BALLOTS_ALIAS,
    );

    const pendingCount =
        aggPending !== undefined ? Math.max(aggPending, rowPendingCount) : rowPendingCount;
    const tabledCount =
        aggTabled !== undefined ? Math.max(aggTabled, rowTabledCount) : rowTabledCount;
    const activeBallotCount =
        aggBallots !== undefined ? Math.max(aggBallots, rowActiveBallotCount) : rowActiveBallotCount;

    const statusBadges: OpenMotionStatusBadge[] = [];
    if (pendingCount > 0) {
        statusBadges.push({
            Status: 'Pending',
            Label: `${pendingCount} Pending`,
            Count: pendingCount,
            Tone: 'warning',
        });
    }
    if (tabledCount > 0) {
        statusBadges.push({
            Status: 'Tabled',
            Label: `${tabledCount} Tabled`,
            Count: tabledCount,
            Tone: 'neutral',
        });
    }

    const matchingCount =
        typeof params.totalMatchingCount === 'number' &&
        Number.isFinite(params.totalMatchingCount) &&
        params.totalMatchingCount > 0
            ? Math.floor(params.totalMatchingCount)
            : 0;
    const totalOpen = Math.max(items.length, matchingCount, pendingCount + tabledCount);
    const statTone: PrimitiveTone =
        pendingCount > 0 ? 'warning' : totalOpen > 0 ? 'info' : 'neutral';
    const statBadgeText =
        activeBallotCount > 0
            ? `${activeBallotCount} e-ballot${activeBallotCount === 1 ? '' : 's'}`
            : totalOpen > 0
              ? `${totalOpen} open`
              : 'All decided';

    return {
        HasLoadedOnce: params.hasLoadedOnce ?? true,
        TotalOpenCount: totalOpen,
        PendingCount: pendingCount,
        TabledCount: tabledCount,
        ActiveBallotCount: activeBallotCount,
        MaxRowsApplied: maxRows,
        StatTone: statTone,
        StatBadgeText: statBadgeText,
        StatusBadges: statusBadges,
        VisibleMotions: items.slice(0, maxRows),
    };
}

function createEmptyOpenMotionsSummary(maxRows: number, hasLoadedOnce: boolean): OpenMotionsSummary {
    return {
        HasLoadedOnce: hasLoadedOnce,
        TotalOpenCount: 0,
        PendingCount: 0,
        TabledCount: 0,
        ActiveBallotCount: 0,
        MaxRowsApplied: maxRows,
        StatTone: 'neutral',
        StatBadgeText: 'All decided',
        StatusBadges: [],
        VisibleMotions: [],
    };
}

/**
 * Compiled Angular pluggable dashboard widget surfacing open committee motions (`Pending` and
 * `Tabled`) with `<mj-stat-tile>` counts and per-status `<mj-badge>` chips across `home`,
 * `dashboard`, and `desktop-widget` surfaces.
 */
@RegisterClass(BaseDashboardPart, COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS)
@Component({
    standalone: true,
    selector: 'committees-open-motions-widget',
    imports: [
        MJSurfaceComponent,
        MJSurfaceBodyDirective,
        MJCardComponent,
        MJCardHeaderDirective,
        MJCardBodyDirective,
        MJStatTileComponent,
        MJMetricComponent,
        MJBadgeComponent,
        MJRowComponent,
        MJRowLeadingDirective,
        MJRowContentDirective,
        MJRowTrailingDirective,
        MJIconComponent,
    ],
    templateUrl: './committees-open-motions-widget.component.html',
    styleUrls: ['./committees-open-motions-widget.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommitteesOpenMotionsWidgetComponent
    extends BaseDashboardPart
    implements CompiledWidgetComponentInstance, CommitteesWidgetHostProps
{
    public static readonly WidgetDiscoveryMetadata: CommitteesWidgetDiscoveryMetadata =
        COMMITTEES_OPEN_MOTIONS_WIDGET_METADATA;

    @Input()
    public set WidgetHostProps(value: CommitteesWidgetHostProps | null) {
        this._widgetHostProps = value;
        if (this.initialized) {
            void this.loadContent();
        }
    }
    public get WidgetHostProps(): CommitteesWidgetHostProps | null {
        return this._widgetHostProps;
    }
    private _widgetHostProps: CommitteesWidgetHostProps | null = null;

    @Input() public UserStateScope: string | null = null;
    @Input() public MaxRows: number = DEFAULT_OPEN_MOTIONS_MAX_ROWS;
    @Output() public UserSettingsChanged = new EventEmitter<CommitteesWidgetJsonObject>();

    // ── WidgetHostProps contract ──
    public readonly componentRole = 'widget' as const;

    public get surface(): CommitteesWidgetSurface {
        return this._widgetHostProps?.surface ?? 'dashboard';
    }

    public get placementId(): string {
        return (
            this._widgetHostProps?.placementId ??
            this.Panel?.id ??
            COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS
        );
    }

    public get sizeClass(): CommitteesWidgetSizeClass {
        return this._widgetHostProps?.sizeClass ?? 'md';
    }

    public get hostContext(): CommitteesWidgetHostContext {
        return this._widgetHostProps?.hostContext ?? {};
    }

    public get userSettings(): Readonly<CommitteesWidgetJsonObject> {
        return this._widgetHostProps?.userSettings ?? {};
    }

    public get settingsSchema(): CommitteesWidgetSettingsSchema | undefined {
        return (
            this._widgetHostProps?.settingsSchema ??
            CommitteesOpenMotionsWidgetComponent.WidgetDiscoveryMetadata.SettingsSchema
        );
    }

    public readonly onOpenRecord: CommitteesWidgetHostProps['onOpenRecord'] = (
        request: CommitteesWidgetOpenRecordRequest,
    ) => {
        if (this._widgetHostProps?.onOpenRecord) {
            return this._widgetHostProps.onOpenRecord(request);
        }
        const recordId = ExtractRecordIDFromOpenRequest(request);
        if (!recordId) {
            return;
        }
        if (this.Panel && this.NavigationRequested.observers.length > 0) {
            this.RequestOpenEntityRecord(request.entityName, recordId, 'view');
            return;
        }
        if (this.navigationService) {
            this.navigationService.OpenEntityRecord(
                request.entityName,
                CompositeKey.FromID(recordId),
            );
        }
    };

    public readonly onInvokeAction: CommitteesWidgetHostProps['onInvokeAction'] = async (
        request: CommitteesWidgetInvokeActionRequest,
    ): Promise<CommitteesWidgetInvokeActionResult> => {
        if (this._widgetHostProps?.onInvokeAction) {
            return this._widgetHostProps.onInvokeAction(request);
        }
        return {
            success: false,
            resultCode: 'NO_HOST',
            message: 'No widget host action handler available.',
        };
    };

    public readonly onNotify: CommitteesWidgetHostProps['onNotify'] = (
        request: CommitteesWidgetNotifyRequest,
    ) => {
        this._widgetHostProps?.onNotify?.(request);
    };

    public readonly onSaveUserSettings: CommitteesWidgetHostProps['onSaveUserSettings'] = async (
        settings: CommitteesWidgetJsonObject,
    ) => {
        this.UserSettingsChanged.emit(settings);
        if (this._widgetHostProps?.onSaveUserSettings) {
            await this._widgetHostProps.onSaveUserSettings(settings);
        }
    };

    // ── View state ──
    public Summary: OpenMotionsSummary = createEmptyOpenMotionsSummary(
        DEFAULT_OPEN_MOTIONS_MAX_ROWS,
        false,
    );

    private initialized = false;
    private activeRequestId = 0;
    private readonly navigationService = inject(NavigationService, { optional: true });

    constructor() {
        super(inject(ChangeDetectorRef));
    }

    public get IsCompactSurface(): boolean {
        return IsCompactWidgetSurface(this.surface, this.sizeClass, this.hostContext);
    }

    public get EffectiveMaxRows(): number {
        return ResolveWidgetMaxRows({
            explicitMaxRows: this.MaxRows,
            userSettings: this.userSettings,
            panel: this.Panel,
            sizeClass: this.sizeClass,
            settingKey: 'maxRows',
            defaultRows: DEFAULT_OPEN_MOTIONS_MAX_ROWS,
            minRows: MIN_OPEN_MOTIONS_MAX_ROWS,
            maxRows: MAX_OPEN_MOTIONS_MAX_ROWS,
        });
    }

    protected override initialize(): void {
        this.initialized = true;
        this.IsLoading = true;
        queueMicrotask(() => {
            void this.loadContent();
        });
    }

    /**
     * Loads open motions (`Pending` / `Tabled`) via a single `RunView` (`ResultType: 'simple'`).
     * Requests server-side `OPEN_MOTIONS_AGGREGATES` in parallel alongside the capped row
     * projection (`OPEN_MOTIONS_AGGREGATE_MAX_ROWS`) so total count, per-status badges, and active
     * e-ballot metrics remain exact even when open motions exceed the 500-row safety ceiling.
     */
    public async loadContent(): Promise<void> {
        const requestId = ++this.activeRequestId;
        const maxRows = this.EffectiveMaxRows;
        this.ErrorMessage = null;

        const provider = this.ProviderToUse;
        if (!provider || !CanReadEntity(provider, COMMITTEES_MOTIONS_ENTITY)) {
            this.Summary = createEmptyOpenMotionsSummary(maxRows, true);
            this.IsLoading = false;
            this.cdr.markForCheck();
            return;
        }

        this.IsLoading = true;
        this.cdr.markForCheck();

        try {
            const queryMaxRows = Math.max(maxRows, OPEN_MOTIONS_AGGREGATE_MAX_ROWS);
            const rv = RunView.FromMetadataProvider(provider);
            const result = await rv.RunView<OpenMotionRow>(
                {
                    EntityName: COMMITTEES_MOTIONS_ENTITY,
                    ExtraFilter: BuildOpenMotionsFilter(),
                    Fields: OPEN_MOTION_FIELDS,
                    OrderBy: '__mj_CreatedAt DESC',
                    MaxRows: queryMaxRows,
                    ResultType: 'simple',
                    Aggregates: OPEN_MOTIONS_AGGREGATES,
                },
                provider.CurrentUser,
            );

            if (requestId !== this.activeRequestId) {
                return;
            }

            if (!result?.Success) {
                this.ErrorMessage = result?.ErrorMessage || 'Unable to load open motions.';
                this.Summary = createEmptyOpenMotionsSummary(maxRows, true);
                return;
            }

            const rows: OpenMotionRow[] = Array.isArray(result.Results) ? result.Results : [];
            const totalMatchingCount =
                typeof result.TotalRowCount === 'number' && result.TotalRowCount > rows.length
                    ? result.TotalRowCount
                    : undefined;
            this.Summary = BuildOpenMotionsSummary({
                motions: rows,
                maxRows,
                hasLoadedOnce: true,
                totalMatchingCount,
                aggregateResults: result.AggregateResults,
            });
        } catch (err) {
            if (requestId !== this.activeRequestId) {
                return;
            }
            this.ErrorMessage =
                err instanceof Error ? err.message : 'Unable to load open motions.';
            this.Summary = createEmptyOpenMotionsSummary(maxRows, true);
        } finally {
            if (requestId === this.activeRequestId) {
                this.IsLoading = false;
                this.cdr.markForCheck();
            }
        }
    }

    /** Requests opening the selected motion record via the active widget host or NavigationService. */
    public OnOpenMotion(item: OpenMotionItem): void {
        void this.onOpenRecord({
            entityName: COMMITTEES_MOTIONS_ENTITY,
            primaryKey: [{ fieldName: 'ID', value: item.ID }],
            openMode: 'default',
        });
    }
}

/**
 * Tree-shaking retention helper so `@RegisterClass(BaseDashboardPart, 'CommitteesOpenMotionsWidget')`
 * remains active in production bundles.
 */
export function LoadCommitteesOpenMotionsWidget(): void {
    void CommitteesOpenMotionsWidgetComponent;
}
