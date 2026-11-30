import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    EventEmitter,
    Input,
    Output,
    inject,
} from '@angular/core';
import { CompositeKey, RunView } from '@memberjunction/core';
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
import type { mjBizAppsTasksMeetingEntity } from '@mj-biz-apps/tasks-entities';
import {
    COMMITTEES_MEETINGS_ENTITY,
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
export const COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS = 'CommitteesUpcomingMeetingsWidget';

/** Row limit bounds and time windows for {@link CommitteesUpcomingMeetingsWidgetComponent}. */
export const DEFAULT_UPCOMING_MEETINGS_MAX_ROWS = 6;
export const MIN_UPCOMING_MEETINGS_MAX_ROWS = 1;
export const MAX_UPCOMING_MEETINGS_MAX_ROWS = 20;
export const UPCOMING_MEETINGS_AGGREGATE_MAX_ROWS = 500;
export const UPCOMING_MEETINGS_WINDOW_DAYS = 30;
export const UPCOMING_MEETINGS_WEEK_DAYS = 7;

const MS_PER_DAY = 86_400_000;

/** Canonical host surfaces supported by {@link CommitteesUpcomingMeetingsWidgetComponent}. */
export const UPCOMING_MEETINGS_SUPPORTED_SURFACES: readonly CommitteesWidgetSurface[] = [
    'home',
    'dashboard',
    'tray',
    'companion',
];

/** Narrow simple-object projection of `MJ_BizApps_Tasks: Meetings`. */
export interface UpcomingMeetingRow {
    ID: mjBizAppsTasksMeetingEntity['ID'];
    Name: mjBizAppsTasksMeetingEntity['Name'];
    StartsAt: mjBizAppsTasksMeetingEntity['StartsAt'] | string;
    EndsAt: mjBizAppsTasksMeetingEntity['EndsAt'] | string | null;
    TimeZone?: mjBizAppsTasksMeetingEntity['TimeZone'] | null;
    Status: mjBizAppsTasksMeetingEntity['Status'];
    LocationType: mjBizAppsTasksMeetingEntity['LocationType'] | null;
    Location: mjBizAppsTasksMeetingEntity['Location'] | null;
    VideoJoinURL: mjBizAppsTasksMeetingEntity['VideoJoinURL'] | null;
    Type?: mjBizAppsTasksMeetingEntity['Type'] | null;
}

/** Presentation view model for one upcoming meeting row. */
export interface UpcomingMeetingItem {
    readonly ID: string;
    readonly Name: string;
    readonly TypeLabel: string | null;
    readonly StartsAtIso: string;
    readonly DateLabel: string;
    readonly CompactDateLabel: string;
    readonly LocationLabel: string | null;
    readonly Status: mjBizAppsTasksMeetingEntity['Status'];
    readonly StatusBadgeLabel: string;
    readonly StatusTone: PrimitiveTone;
    readonly IconName: CommitteesPrimitiveIconName;
    readonly IsWithin7Days: boolean;
    readonly IsWithin30Days: boolean;
}

/** Deterministic summary state rendered by {@link CommitteesUpcomingMeetingsWidgetComponent}. */
export interface UpcomingMeetingsSummary {
    readonly HasLoadedOnce: boolean;
    readonly UpcomingCount: number;
    readonly Next7DaysCount: number;
    readonly Next30DaysCount: number;
    readonly MaxRowsApplied: number;
    readonly StatTone: PrimitiveTone;
    readonly StatBadgeText: string;
    readonly VisibleMeetings: readonly UpcomingMeetingItem[];
}

const UPCOMING_MEETINGS_SETTINGS_SCHEMA: CommitteesWidgetSettingsSchema = {
    type: 'object',
    title: 'Upcoming Meetings Settings',
    properties: {
        maxRows: {
            type: 'integer',
            title: 'Maximum Meetings',
            description: 'Maximum number of upcoming meetings shown.',
            minimum: MIN_UPCOMING_MEETINGS_MAX_ROWS,
            maximum: MAX_UPCOMING_MEETINGS_MAX_ROWS,
            default: DEFAULT_UPCOMING_MEETINGS_MAX_ROWS,
        },
    },
    additionalProperties: false,
};

const UPCOMING_MEETINGS_DESCRIPTION =
    'Upcoming scheduled committee meetings ordered ascending by start time with status badges and 7/30-day counts.';

const BASE_UPCOMING_MEETINGS_DISCOVERY = BuildWidgetDiscoveryFromCompiledClass(
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
    {
        Name: COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
        Title: 'Upcoming Meetings',
        Description: UPCOMING_MEETINGS_DESCRIPTION,
        Icon: 'fa-solid fa-calendar-days',
        SupportedSurfaces: UPCOMING_MEETINGS_SUPPORTED_SURFACES,
        DefaultSizeClass: 'md',
        DefaultColSpan: 4,
        DefaultRowSpan: 2,
        Properties: [
            {
                name: 'maxRows',
                type: 'number',
                required: false,
                defaultValue: DEFAULT_UPCOMING_MEETINGS_MAX_ROWS,
                description: 'Maximum number of upcoming meetings displayed.',
            },
        ],
        SettingsSchema: UPCOMING_MEETINGS_SETTINGS_SCHEMA,
    },
);

/** Canonical discovery metadata for {@link CommitteesUpcomingMeetingsWidgetComponent}. */
export const COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA: CommitteesWidgetDiscoveryMetadata = {
    ...BASE_UPCOMING_MEETINGS_DISCOVERY,
    id: COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
    title: 'Upcoming Meetings',
    description: UPCOMING_MEETINGS_DESCRIPTION,
    category: COMMITTEES_SOURCE_APP,
    icon: 'fa-solid fa-calendar-days',
    kind: 'compiled-angular',
    classRegistrationKey: COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
    supportedSurfaces: UPCOMING_MEETINGS_SUPPORTED_SURFACES,
    sourceApp: COMMITTEES_SOURCE_APP,
    defaultSizeClass: 'md',
    defaultSpan: {
        colSpan: 4,
        rowSpan: 2,
    },
};

/** Narrow field projection requested with `ResultType: 'simple'`. */
export const UPCOMING_MEETING_FIELDS: string[] = [
    'ID',
    'Name',
    'StartsAt',
    'EndsAt',
    'TimeZone',
    'Status',
    'LocationType',
    'Location',
    'VideoJoinURL',
    'Type',
];

/** Builds the `ExtraFilter` for future-dated, non-cancelled, non-completed meetings. */
export function BuildUpcomingMeetingsFilter(referenceDate: Date = new Date()): string {
    const iso = referenceDate.toISOString();
    return `StartsAt >= '${iso}' AND Status NOT IN ('Cancelled', 'Completed')`;
}

function toValidDate(value: Date | string | null | undefined): Date | null {
    if (value == null) {
        return null;
    }
    const parsed = value instanceof Date ? value : new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatMeetingDate(date: Date, compact: boolean): string {
    if (compact) {
        return date.toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
        });
    }
    return date.toLocaleString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    });
}

function resolveMeetingStatusDisplay(status: mjBizAppsTasksMeetingEntity['Status']): {
    badgeLabel: string;
    tone: PrimitiveTone;
    icon: CommitteesPrimitiveIconName;
} {
    switch (status) {
        case 'InProgress':
            return { badgeLabel: 'Live', tone: 'success', icon: 'activity' };
        case 'Postponed':
            return { badgeLabel: 'Postponed', tone: 'warning', icon: 'alert-triangle' };
        case 'Draft':
            return { badgeLabel: 'Draft', tone: 'neutral', icon: 'info' };
        default:
            return { badgeLabel: 'Scheduled', tone: 'info', icon: 'check' };
    }
}

function formatLocationLabel(row: UpcomingMeetingRow): string | null {
    const location = row.Location?.trim();
    if (location) {
        return location;
    }
    switch (row.LocationType) {
        case 'Virtual':
            return 'Virtual';
        case 'Hybrid':
            return 'Hybrid';
        case 'Phone':
            return 'Phone';
        case 'InPerson':
            return 'In Person';
        default:
            return null;
    }
}

/**
 * Pure deterministic builder computing 7/30-day counts and ascending meeting items from simple
 * `RunView` row projections.
 */
export function BuildUpcomingMeetingsSummary(params: {
    readonly meetings: readonly UpcomingMeetingRow[];
    readonly maxRows?: number;
    readonly referenceDate?: Date;
    readonly hasLoadedOnce?: boolean;
    readonly totalMatchingCount?: number;
}): UpcomingMeetingsSummary {
    const now = params.referenceDate ?? new Date();
    const nowMs = now.getTime();
    const sevenDaysMs = nowMs + UPCOMING_MEETINGS_WEEK_DAYS * MS_PER_DAY;
    const thirtyDaysMs = nowMs + UPCOMING_MEETINGS_WINDOW_DAYS * MS_PER_DAY;
    const maxRows = ResolveWidgetMaxRows({
        explicitMaxRows: params.maxRows,
        defaultRows: DEFAULT_UPCOMING_MEETINGS_MAX_ROWS,
        minRows: MIN_UPCOMING_MEETINGS_MAX_ROWS,
        maxRows: MAX_UPCOMING_MEETINGS_MAX_ROWS,
    });

    const parsedItems: Array<{ sortMs: number; item: UpcomingMeetingItem }> = [];
    for (const row of params.meetings) {
        if (row.Status === 'Cancelled' || row.Status === 'Completed') {
            continue;
        }
        const startDate = toValidDate(row.StartsAt);
        if (!startDate) {
            continue;
        }
        const startMs = startDate.getTime();
        if (startMs < nowMs) {
            continue;
        }

        const display = resolveMeetingStatusDisplay(row.Status);
        parsedItems.push({
            sortMs: startMs,
            item: {
                ID: row.ID,
                Name: row.Name,
                TypeLabel: row.Type?.trim() || null,
                StartsAtIso: startDate.toISOString(),
                DateLabel: formatMeetingDate(startDate, false),
                CompactDateLabel: formatMeetingDate(startDate, true),
                LocationLabel: formatLocationLabel(row),
                Status: row.Status,
                StatusBadgeLabel: display.badgeLabel,
                StatusTone: display.tone,
                IconName: display.icon,
                IsWithin7Days: startMs <= sevenDaysMs,
                IsWithin30Days: startMs <= thirtyDaysMs,
            },
        });
    }

    parsedItems.sort((a, b) => a.sortMs - b.sortMs);
    const ordered = parsedItems.map((entry) => entry.item);
    const next7DaysCount = ordered.filter((item) => item.IsWithin7Days).length;
    const next30DaysCount = ordered.filter((item) => item.IsWithin30Days).length;
    const visibleMeetings = ordered.slice(0, maxRows);
    const upcomingCount =
        typeof params.totalMatchingCount === 'number' &&
        Number.isFinite(params.totalMatchingCount) &&
        params.totalMatchingCount > ordered.length
            ? Math.floor(params.totalMatchingCount)
            : ordered.length;

    const hasLiveMeeting = ordered.some((item) => item.Status === 'InProgress');
    const statTone: PrimitiveTone = hasLiveMeeting
        ? 'success'
        : upcomingCount > 0
          ? 'info'
          : 'neutral';
    const statBadgeText = hasLiveMeeting
        ? 'In Progress'
        : next7DaysCount > 0
          ? `${next7DaysCount} this week`
          : upcomingCount > 0
            ? 'Scheduled'
            : 'Clear';

    return {
        HasLoadedOnce: params.hasLoadedOnce ?? true,
        UpcomingCount: upcomingCount,
        Next7DaysCount: next7DaysCount,
        Next30DaysCount: next30DaysCount,
        MaxRowsApplied: maxRows,
        StatTone: statTone,
        StatBadgeText: statBadgeText,
        VisibleMeetings: visibleMeetings,
    };
}

function createEmptyUpcomingSummary(maxRows: number, hasLoadedOnce: boolean): UpcomingMeetingsSummary {
    return {
        HasLoadedOnce: hasLoadedOnce,
        UpcomingCount: 0,
        Next7DaysCount: 0,
        Next30DaysCount: 0,
        MaxRowsApplied: maxRows,
        StatTone: 'neutral',
        StatBadgeText: 'Clear',
        VisibleMeetings: [],
    };
}

/**
 * Compiled Angular pluggable dashboard widget surfacing upcoming committee meetings ordered
 * ascending by start time across `home`, `dashboard`, `tray`, and `companion` surfaces.
 */
@RegisterClass(BaseDashboardPart, COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS)
@Component({
    standalone: true,
    selector: 'committees-upcoming-meetings-widget',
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
    templateUrl: './committees-upcoming-meetings-widget.component.html',
    styleUrls: ['./committees-upcoming-meetings-widget.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommitteesUpcomingMeetingsWidgetComponent
    extends BaseDashboardPart
    implements CompiledWidgetComponentInstance, CommitteesWidgetHostProps
{
    public static readonly WidgetDiscoveryMetadata: CommitteesWidgetDiscoveryMetadata =
        COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA;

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
    @Input() public MaxRows: number = DEFAULT_UPCOMING_MEETINGS_MAX_ROWS;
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
            COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS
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
            CommitteesUpcomingMeetingsWidgetComponent.WidgetDiscoveryMetadata.SettingsSchema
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
    public Summary: UpcomingMeetingsSummary = createEmptyUpcomingSummary(
        DEFAULT_UPCOMING_MEETINGS_MAX_ROWS,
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
            defaultRows: DEFAULT_UPCOMING_MEETINGS_MAX_ROWS,
            minRows: MIN_UPCOMING_MEETINGS_MAX_ROWS,
            maxRows: MAX_UPCOMING_MEETINGS_MAX_ROWS,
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
     * Loads upcoming meetings via a single `RunView` (`ResultType: 'simple'`) sorted ascending
     * by `StartsAt`. Fetches up to `UPCOMING_MEETINGS_AGGREGATE_MAX_ROWS` so aggregate counts
     * (`UpcomingCount`, `Next7DaysCount`, `Next30DaysCount`) reflect true totals independent of
     * the display `MaxRows` slice.
     */
    public async loadContent(): Promise<void> {
        const requestId = ++this.activeRequestId;
        const maxRows = this.EffectiveMaxRows;
        this.ErrorMessage = null;

        const provider = this.ProviderToUse;
        if (!provider || !CanReadEntity(provider, COMMITTEES_MEETINGS_ENTITY)) {
            this.Summary = createEmptyUpcomingSummary(maxRows, true);
            this.IsLoading = false;
            this.cdr.markForCheck();
            return;
        }

        this.IsLoading = true;
        this.cdr.markForCheck();

        try {
            const referenceDate = new Date();
            const queryMaxRows = Math.max(maxRows, UPCOMING_MEETINGS_AGGREGATE_MAX_ROWS);
            const rv = RunView.FromMetadataProvider(provider);
            const result = await rv.RunView<UpcomingMeetingRow>(
                {
                    EntityName: COMMITTEES_MEETINGS_ENTITY,
                    ExtraFilter: BuildUpcomingMeetingsFilter(referenceDate),
                    Fields: UPCOMING_MEETING_FIELDS,
                    OrderBy: 'StartsAt ASC',
                    MaxRows: queryMaxRows,
                    ResultType: 'simple',
                },
                provider.CurrentUser,
            );

            if (requestId !== this.activeRequestId) {
                return;
            }

            if (!result?.Success) {
                this.ErrorMessage = result?.ErrorMessage || 'Unable to load upcoming meetings.';
                this.Summary = createEmptyUpcomingSummary(maxRows, true);
                return;
            }

            const rows: UpcomingMeetingRow[] = Array.isArray(result.Results) ? result.Results : [];
            const totalMatchingCount =
                typeof result.TotalRowCount === 'number' && result.TotalRowCount > rows.length
                    ? result.TotalRowCount
                    : undefined;
            this.Summary = BuildUpcomingMeetingsSummary({
                meetings: rows,
                maxRows,
                referenceDate,
                hasLoadedOnce: true,
                totalMatchingCount,
            });
        } catch (err) {
            if (requestId !== this.activeRequestId) {
                return;
            }
            this.ErrorMessage =
                err instanceof Error ? err.message : 'Unable to load upcoming meetings.';
            this.Summary = createEmptyUpcomingSummary(maxRows, true);
        } finally {
            if (requestId === this.activeRequestId) {
                this.IsLoading = false;
                this.cdr.markForCheck();
            }
        }
    }

    /** Requests opening the selected meeting record via the active widget host or NavigationService. */
    public OnOpenMeeting(item: UpcomingMeetingItem): void {
        void this.onOpenRecord({
            entityName: COMMITTEES_MEETINGS_ENTITY,
            primaryKey: [{ fieldName: 'ID', value: item.ID }],
            openMode: 'default',
        });
    }
}

/**
 * Tree-shaking retention helper so `@RegisterClass(BaseDashboardPart, 'CommitteesUpcomingMeetingsWidget')`
 * remains active in production bundles.
 */
export function LoadCommitteesUpcomingMeetingsWidget(): void {
    void CommitteesUpcomingMeetingsWidgetComponent;
}
