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
    CompositeKey,
    RunView,
    type IMetadataProvider,
    type RunViewParams,
} from '@memberjunction/core';
import { IsValidUUID, RegisterClass } from '@memberjunction/global';
import {
    BaseDashboardPart,
    BuildWidgetDiscoveryFromCompiledClass,
    type CompiledWidgetComponentInstance,
    type WidgetDiscoveryMetadata,
} from '@memberjunction/ng-dashboard-viewer';
import { NavigationService } from '@memberjunction/ng-shared';
import type { PrimitiveTone } from '@memberjunction/ui-primitives-core';
import {
    MJBadgeComponent,
    MJCardBodyDirective,
    MJCardComponent,
    MJCardHeaderDirective,
    MJIconComponent,
    MJRowComponent,
    MJRowContentDirective,
    MJRowLeadingDirective,
    MJRowTrailingDirective,
    MJStatTileComponent,
    MJSurfaceBodyDirective,
    MJSurfaceComponent,
} from '@memberjunction/ui-primitives-core/angular';
import type { mjBizAppsCommitteesMeetingGovernanceEntity } from '@mj-biz-apps/committees-entities';
import type { mjBizAppsTasksMeetingEntity } from '@mj-biz-apps/tasks-entities';

/** Canonical `BaseDashboardPart` ClassFactory registration key. */
export const COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS = 'CommitteesUpcomingMeetingsWidget';

/** Canonical source application name declared on widget discovery metadata. */
export const COMMITTEES_SOURCE_APP = 'Committees';

/** Canonical MJ entity names queried by {@link CommitteesUpcomingMeetingsWidgetComponent}. */
export const COMMITTEES_MEETINGS_ENTITY = 'MJ_BizApps_Tasks: Meetings';
export const COMMITTEES_MEETING_GOVERNANCES_ENTITY = 'Committees: Meeting Governances';

/** Row limit bounds and defaults driven by widget span/size class. */
export const DEFAULT_UPCOMING_MEETINGS_MAX_ROWS = 6;
export const MIN_UPCOMING_MEETINGS_MAX_ROWS = 1;
export const MAX_UPCOMING_MEETINGS_MAX_ROWS = 20;
export const UPCOMING_MEETINGS_WINDOW_DAYS = 30;
const MS_PER_DAY = 86_400_000;
const MEETING_ID_CHUNK_SIZE = 400;

/** Widget host contract derived from {@link CompiledWidgetComponentInstance.WidgetHostProps}. */
export type CommitteesWidgetHostProps = NonNullable<
    CompiledWidgetComponentInstance['WidgetHostProps']
>;
export type CommitteesWidgetBaseSurface = CommitteesWidgetHostProps['surface'];
export type CommitteesWidgetSurface = CommitteesWidgetBaseSurface | 'mobile';
export type CommitteesWidgetSizeClass = CommitteesWidgetHostProps['sizeClass'];
export type CommitteesWidgetStandardSizeClass = Extract<
    CommitteesWidgetSizeClass,
    'sm' | 'md' | 'lg' | 'wide' | 'tall'
>;
export type CommitteesWidgetHostContext = CommitteesWidgetHostProps['hostContext'];
export type CommitteesWidgetJsonObject = Parameters<
    CommitteesWidgetHostProps['onSaveUserSettings']
>[0];
export type CommitteesWidgetJsonValue = CommitteesWidgetJsonObject[string];
export type CommitteesWidgetSettingsSchema = NonNullable<
    CommitteesWidgetHostProps['settingsSchema']
>;
export type CommitteesWidgetOpenRecordRequest = Parameters<
    CommitteesWidgetHostProps['onOpenRecord']
>[0];
export type CommitteesWidgetInvokeActionRequest = Parameters<
    CommitteesWidgetHostProps['onInvokeAction']
>[0];
export type CommitteesWidgetInvokeActionResult = Awaited<
    ReturnType<CommitteesWidgetHostProps['onInvokeAction']>
>;
export type CommitteesWidgetNotifyRequest = Parameters<
    CommitteesWidgetHostProps['onNotify']
>[0];

/** Supported surfaces declared for {@link CommitteesUpcomingMeetingsWidgetComponent}. */
export const UPCOMING_MEETINGS_SUPPORTED_SURFACES: readonly CommitteesWidgetSurface[] = [
    'home',
    'dashboard',
    'mobile',
    'tray',
];

const BASE_WIDGET_SURFACES: readonly CommitteesWidgetBaseSurface[] = [
    'home',
    'dashboard',
    'tray',
];

/** Narrow simple-object projection of `MJ_BizApps_Tasks: Meetings`. */
export interface UpcomingMeetingRow {
    ID: mjBizAppsTasksMeetingEntity['ID'];
    Name: mjBizAppsTasksMeetingEntity['Name'];
    StartsAt: mjBizAppsTasksMeetingEntity['StartsAt'] | string;
    EndsAt: mjBizAppsTasksMeetingEntity['EndsAt'] | string | null;
    Status: mjBizAppsTasksMeetingEntity['Status'];
    LocationType: mjBizAppsTasksMeetingEntity['LocationType'] | null;
    Location: mjBizAppsTasksMeetingEntity['Location'] | null;
    VideoJoinURL: mjBizAppsTasksMeetingEntity['VideoJoinURL'] | null;
}

/** Narrow simple-object projection of `Committees: Meeting Governances`. */
export interface MeetingGovernanceCommitteeRow {
    MeetingID: mjBizAppsCommitteesMeetingGovernanceEntity['MeetingID'];
    CommitteeID: mjBizAppsCommitteesMeetingGovernanceEntity['CommitteeID'];
    Committee: mjBizAppsCommitteesMeetingGovernanceEntity['Committee'];
}

/** Built-in SVG icon slugs supported by `<mj-icon>` in `@memberjunction/ui-primitives-core`. */
export type CommitteesPrimitiveIconName =
    | 'activity'
    | 'alert-triangle'
    | 'check'
    | 'circle'
    | 'info';

/** Presentation view model for one upcoming meeting row. */
export interface UpcomingMeetingItem {
    readonly ID: string;
    readonly Name: string;
    readonly CommitteeID: string | null;
    readonly CommitteeName: string | null;
    readonly StartsAtIso: string;
    readonly DateLabel: string;
    readonly CompactDateLabel: string;
    readonly LocationLabel: string | null;
    readonly Status: mjBizAppsTasksMeetingEntity['Status'];
    readonly StatusBadgeLabel: string | null;
    readonly StatusTone: PrimitiveTone;
    readonly IconName: CommitteesPrimitiveIconName;
    readonly IsWithin30Days: boolean;
}

/** Deterministic summary state rendered by {@link CommitteesUpcomingMeetingsWidgetComponent}. */
export interface UpcomingMeetingsSummary {
    readonly HasLoadedOnce: boolean;
    readonly Next30DaysCount: number;
    readonly TotalLoadedCount: number;
    readonly MaxRowsApplied: number;
    readonly StatTone: PrimitiveTone;
    readonly StatBadgeText: string;
    readonly VisibleMeetings: readonly UpcomingMeetingItem[];
}

/** Extended discovery metadata exposed on {@link CommitteesUpcomingMeetingsWidgetComponent}. */
export interface CommitteesUpcomingMeetingsWidgetDiscoveryMetadata
    extends Omit<WidgetDiscoveryMetadata, 'SupportedSurfaces'> {
    readonly SupportedSurfaces: readonly CommitteesWidgetSurface[];
    readonly id: string;
    readonly title: string;
    readonly description: string;
    readonly category: 'Committees';
    readonly icon: 'fa-solid fa-calendar-days';
    readonly kind: 'compiled-angular';
    readonly classRegistrationKey: typeof COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS;
    readonly surfaces: readonly CommitteesWidgetSurface[];
    readonly supportedSurfaces: readonly CommitteesWidgetSurface[];
    readonly sourceApp: typeof COMMITTEES_SOURCE_APP;
    readonly defaultSizeClass: CommitteesWidgetStandardSizeClass;
    readonly defaultSpan: {
        readonly colSpan: number;
        readonly rowSpan: number;
    };
}

const UPCOMING_MEETINGS_SETTINGS_SCHEMA: CommitteesWidgetSettingsSchema = {
    type: 'object',
    title: 'Upcoming Meetings Settings',
    properties: {
        maxItems: {
            type: 'integer',
            title: 'Maximum Meetings',
            description: 'Maximum number of upcoming committee meetings shown.',
            minimum: MIN_UPCOMING_MEETINGS_MAX_ROWS,
            maximum: MAX_UPCOMING_MEETINGS_MAX_ROWS,
            default: DEFAULT_UPCOMING_MEETINGS_MAX_ROWS,
        },
    },
    additionalProperties: false,
};

const BASE_UPCOMING_MEETINGS_DISCOVERY = BuildWidgetDiscoveryFromCompiledClass(
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
    {
        Name: COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
        Title: 'Upcoming Meetings',
        Description:
            'Upcoming scheduled committee meetings ordered by start time with committee badges and 30-day counts.',
        Icon: 'fa-solid fa-calendar-days',
        SupportedSurfaces: BASE_WIDGET_SURFACES,
        DefaultSizeClass: 'md',
        DefaultColSpan: 4,
        DefaultRowSpan: 2,
        Properties: [
            {
                name: 'maxItems',
                type: 'number',
                required: false,
                defaultValue: DEFAULT_UPCOMING_MEETINGS_MAX_ROWS,
                description: 'Maximum number of upcoming meetings fetched and displayed.',
            },
        ],
        SettingsSchema: UPCOMING_MEETINGS_SETTINGS_SCHEMA,
    },
);

/** Canonical discovery metadata for {@link CommitteesUpcomingMeetingsWidgetComponent}. */
export const COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA: CommitteesUpcomingMeetingsWidgetDiscoveryMetadata =
    {
        ...BASE_UPCOMING_MEETINGS_DISCOVERY,
        SupportedSurfaces: UPCOMING_MEETINGS_SUPPORTED_SURFACES,
        id: COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
        title: 'Upcoming Meetings',
        description:
            'Upcoming scheduled committee meetings ordered by start time with committee badges and 30-day counts.',
        category: 'Committees',
        icon: 'fa-solid fa-calendar-days',
        kind: 'compiled-angular',
        classRegistrationKey: COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
        surfaces: UPCOMING_MEETINGS_SUPPORTED_SURFACES,
        supportedSurfaces: UPCOMING_MEETINGS_SUPPORTED_SURFACES,
        sourceApp: COMMITTEES_SOURCE_APP,
        defaultSizeClass: 'md',
        defaultSpan: {
            colSpan: 4,
            rowSpan: 2,
        },
    };

/** Narrow field projections requested with `ResultType: 'simple'`. */
export const UPCOMING_MEETING_FIELDS: readonly (keyof UpcomingMeetingRow)[] = [
    'ID',
    'Name',
    'StartsAt',
    'EndsAt',
    'Status',
    'LocationType',
    'Location',
    'VideoJoinURL',
];

export const MEETING_GOVERNANCE_FIELDS: readonly (keyof MeetingGovernanceCommitteeRow)[] = [
    'MeetingID',
    'CommitteeID',
    'Committee',
];

/** Clamps a numeric setting within `[min, max]`, falling back to `defaultValue`. */
export function ClampUpcomingMeetingsRowCount(
    value: number | null | undefined,
    defaultValue: number = DEFAULT_UPCOMING_MEETINGS_MAX_ROWS,
    min: number = MIN_UPCOMING_MEETINGS_MAX_ROWS,
    max: number = MAX_UPCOMING_MEETINGS_MAX_ROWS,
): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return defaultValue;
    }
    return Math.min(max, Math.max(min, Math.floor(value)));
}

/**
 * Resolves `MaxRows` for the `RunView` query from widget span/size class or explicit setting.
 */
export function ResolveUpcomingMeetingsMaxRows(options?: {
    sizeClass?: CommitteesWidgetSizeClass | null;
    rowSpan?: number | null;
    explicitMaxItems?: number | null;
}): number {
    if (typeof options?.explicitMaxItems === 'number' && Number.isFinite(options.explicitMaxItems)) {
        return ClampUpcomingMeetingsRowCount(options.explicitMaxItems);
    }
    if (typeof options?.rowSpan === 'number' && Number.isFinite(options.rowSpan)) {
        if (options.rowSpan <= 1) {
            return 4;
        }
        if (options.rowSpan >= 3) {
            return 10;
        }
        return DEFAULT_UPCOMING_MEETINGS_MAX_ROWS;
    }
    switch (options?.sizeClass) {
        case 'sm':
            return 4;
        case 'lg':
        case 'wide':
        case 'tall':
            return 10;
        default:
            return DEFAULT_UPCOMING_MEETINGS_MAX_ROWS;
    }
}

/** Builds the `ExtraFilter` for future-dated, non-cancelled, non-completed meetings. */
export function BuildUpcomingMeetingsFilter(referenceDate: Date = new Date()): string {
    const iso = referenceDate.toISOString();
    return `StartsAt >= '${iso}' AND Status NOT IN ('Cancelled', 'Completed')`;
}

/** Builds a chunked `MeetingID IN (...)` filter from validated UUIDs. */
export function BuildMeetingIdsFilterChunks(meetingIds: readonly string[]): string[] {
    const validIds: string[] = [];
    const seen = new Set<string>();
    for (const id of meetingIds) {
        const trimmed = id?.trim() ?? '';
        if (!trimmed || !IsValidUUID(trimmed)) {
            continue;
        }
        const key = trimmed.toLowerCase();
        if (seen.has(key)) {
            continue;
        }
        seen.add(key);
        validIds.push(trimmed);
    }

    const chunks: string[] = [];
    for (let i = 0; i < validIds.length; i += MEETING_ID_CHUNK_SIZE) {
        const slice = validIds.slice(i, i + MEETING_ID_CHUNK_SIZE);
        const literals = slice.map((id) => `'${id}'`).join(',');
        chunks.push(`MeetingID IN (${literals})`);
    }
    return chunks;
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

function resolveStatusDisplay(status: mjBizAppsTasksMeetingEntity['Status']): {
    badgeLabel: string | null;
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
            return { badgeLabel: null, tone: 'info', icon: 'info' };
    }
}

function formatLocationLabel(row: UpcomingMeetingRow): string | null {
    const location = row.Location?.trim();
    if (location) {
        return location;
    }
    if (row.LocationType === 'Virtual') {
        return 'Virtual';
    }
    if (row.LocationType === 'Hybrid') {
        return 'Hybrid';
    }
    if (row.LocationType === 'Phone') {
        return 'Phone';
    }
    if (row.LocationType === 'InPerson') {
        return 'In Person';
    }
    return null;
}

/**
 * Pure deterministic builder computing 30-day counts and ordered meeting items from simple
 * `RunView` row projections.
 */
export function BuildUpcomingMeetingsSummary(params: {
    readonly meetings: readonly UpcomingMeetingRow[];
    readonly governances?: readonly MeetingGovernanceCommitteeRow[];
    readonly maxRows?: number;
    readonly referenceDate?: Date;
    readonly hasLoadedOnce?: boolean;
}): UpcomingMeetingsSummary {
    const now = params.referenceDate ?? new Date();
    const nowMs = now.getTime();
    const thirtyDaysMs = nowMs + UPCOMING_MEETINGS_WINDOW_DAYS * MS_PER_DAY;
    const maxRows = ClampUpcomingMeetingsRowCount(params.maxRows);

    const committeeByMeetingId = new Map<string, { id: string | null; name: string | null }>();
    for (const gov of params.governances ?? []) {
        const meetingKey = gov.MeetingID?.trim().toLowerCase();
        if (!meetingKey) {
            continue;
        }
        const committeeName = gov.Committee?.trim() || null;
        committeeByMeetingId.set(meetingKey, {
            id: gov.CommitteeID?.trim() || null,
            name: committeeName,
        });
    }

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

        const committee = committeeByMeetingId.get(row.ID.trim().toLowerCase());
        const statusDisplay = resolveStatusDisplay(row.Status);
        const isWithin30Days = startMs <= thirtyDaysMs;

        parsedItems.push({
            sortMs: startMs,
            item: {
                ID: row.ID,
                Name: row.Name?.trim() || 'Committee Meeting',
                CommitteeID: committee?.id ?? null,
                CommitteeName: committee?.name ?? null,
                StartsAtIso: startDate.toISOString(),
                DateLabel: formatMeetingDate(startDate, false),
                CompactDateLabel: formatMeetingDate(startDate, true),
                LocationLabel: formatLocationLabel(row),
                Status: row.Status,
                StatusBadgeLabel: statusDisplay.badgeLabel,
                StatusTone: statusDisplay.tone,
                IconName: statusDisplay.icon,
                IsWithin30Days: isWithin30Days,
            },
        });
    }

    parsedItems.sort((a, b) => a.sortMs - b.sortMs);

    const next30DaysCount = parsedItems.filter((entry) => entry.item.IsWithin30Days).length;
    const visibleMeetings = parsedItems.slice(0, maxRows).map((entry) => entry.item);
    const statTone: PrimitiveTone = next30DaysCount > 0 ? 'info' : 'neutral';
    const statBadgeText =
        next30DaysCount === 0
            ? 'Clear'
            : next30DaysCount === 1
              ? '1 scheduled'
              : `${next30DaysCount} scheduled`;

    return {
        HasLoadedOnce: params.hasLoadedOnce ?? true,
        Next30DaysCount: next30DaysCount,
        TotalLoadedCount: parsedItems.length,
        MaxRowsApplied: maxRows,
        StatTone: statTone,
        StatBadgeText: statBadgeText,
        VisibleMeetings: visibleMeetings,
    };
}

/**
 * Compiled Angular widget rendering upcoming committee meetings on a bare, frameless `<mj-surface>`
 * using `@memberjunction/ui-primitives-core/angular` primitives exclusively.
 */
@RegisterClass(BaseDashboardPart, COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS)
@Component({
    selector: 'committees-upcoming-meetings-widget',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        MJSurfaceComponent,
        MJSurfaceBodyDirective,
        MJStatTileComponent,
        MJCardComponent,
        MJCardHeaderDirective,
        MJCardBodyDirective,
        MJRowComponent,
        MJRowLeadingDirective,
        MJRowContentDirective,
        MJRowTrailingDirective,
        MJIconComponent,
        MJBadgeComponent,
    ],
    template: `
        <mj-surface
            class="cumw-surface"
            [class.cumw-compact]="IsCompactSurface"
            Level="bare"
            [Frameless]="true"
            Padding="none"
            Radius="none"
            [attr.data-surface]="surface"
            [attr.data-size]="sizeClass"
            aria-label="Upcoming Meetings">
            <div mjSurfaceBody class="cumw-body">
                <mj-stat-tile
                    class="cumw-stat-tile"
                    Label="Meetings · Next 30 Days"
                    [Value]="Summary.Next30DaysCount"
                    IconName="activity"
                    [IconTone]="Summary.StatTone"
                    [Tone]="Summary.StatTone"
                    [BadgeText]="IsCompactSurface ? null : Summary.StatBadgeText"
                    [BadgeTone]="Summary.StatTone"
                    BadgeVariant="subtle"
                    [Size]="IsCompactSurface ? 'xs' : 'sm'"
                    Level="elevated"
                    Elevation="sm"
                    [AriaLabel]="'Upcoming committee meetings in the next 30 days: ' + Summary.Next30DaysCount" />

                <mj-card
                    class="cumw-card"
                    Level="elevated"
                    Elevation="sm"
                    [Padding]="IsCompactSurface ? 'sm' : 'md'"
                    [Gap]="IsCompactSurface ? 'xs' : 'sm'"
                    AriaLabel="Upcoming committee meetings list">
                    <div mjCardHeader class="cumw-card-header">
                        <div class="cumw-card-title-group">
                            <mj-icon Name="info" Size="sm" Tone="info" [Decorative]="true" />
                            <span class="cumw-card-title">Upcoming Schedule</span>
                        </div>
                        <mj-badge
                            Tone="neutral"
                            Variant="subtle"
                            Size="xs"
                            [Pill]="true"
                            [Interactive]="!IsLoading"
                            AriaLabel="Refresh upcoming meetings"
                            (Activated)="loadContent()">
                            {{ IsLoading ? 'Refreshing…' : 'Refresh' }}
                        </mj-badge>
                    </div>

                    <div mjCardBody class="cumw-card-body">
                        @if (IsLoading && !Summary.HasLoadedOnce) {
                            <div class="cumw-list" role="status" aria-label="Loading upcoming meetings">
                                <mj-row Density="sm">
                                    <span mjRowLeading aria-hidden="true">
                                        <mj-icon Name="activity" Size="sm" Tone="info" [Decorative]="true" />
                                    </span>
                                    <span mjRowContent class="cumw-state-text">Loading upcoming meetings…</span>
                                </mj-row>
                            </div>
                        } @else if (ErrorMessage) {
                            <div class="cumw-list" role="alert">
                                <mj-row Density="sm" Tone="error">
                                    <span mjRowLeading aria-hidden="true">
                                        <mj-icon Name="alert-triangle" Size="sm" Tone="error" [Decorative]="true" />
                                    </span>
                                    <span mjRowContent class="cumw-state-text">{{ ErrorMessage }}</span>
                                    <span mjRowTrailing>
                                        <mj-badge
                                            Tone="error"
                                            Variant="subtle"
                                            Size="xs"
                                            [Pill]="true"
                                            [Interactive]="true"
                                            AriaLabel="Retry loading upcoming meetings"
                                            (Activated)="loadContent()">
                                            Retry
                                        </mj-badge>
                                    </span>
                                </mj-row>
                            </div>
                        } @else if (Summary.VisibleMeetings.length === 0) {
                            <div class="cumw-list" data-state="empty">
                                <mj-row Density="sm">
                                    <span mjRowLeading aria-hidden="true">
                                        <mj-icon Name="check" Size="sm" Tone="success" [Decorative]="true" />
                                    </span>
                                    <span mjRowContent class="cumw-state-text">
                                        No upcoming committee meetings scheduled.
                                    </span>
                                </mj-row>
                            </div>
                        } @else {
                            <div class="cumw-list" role="listbox" aria-label="Upcoming committee meetings">
                                @for (item of Summary.VisibleMeetings; track item.ID) {
                                    <mj-row
                                        class="cumw-meeting-row"
                                        [Density]="IsCompactSurface ? 'xs' : 'sm'"
                                        [Interactive]="true"
                                        ItemRole="option"
                                        [attr.data-meeting-id]="item.ID"
                                        (AfterSelect)="OnOpenMeeting(item)">
                                        <span mjRowLeading class="cumw-row-leading" aria-hidden="true">
                                            <mj-icon
                                                [Name]="item.IconName"
                                                Size="sm"
                                                [Tone]="item.StatusTone"
                                                [Decorative]="true" />
                                        </span>
                                        <div mjRowContent class="cumw-row-content">
                                            <span class="cumw-meeting-title">{{ item.Name }}</span>
                                            <span class="cumw-meeting-meta">
                                                {{ IsCompactSurface ? item.CompactDateLabel : item.DateLabel }}
                                                @if (!IsCompactSurface && item.LocationLabel) {
                                                    · {{ item.LocationLabel }}
                                                }
                                            </span>
                                        </div>
                                        <div mjRowTrailing class="cumw-row-trailing">
                                            @if (item.CommitteeName) {
                                                <mj-badge
                                                    Tone="info"
                                                    Variant="subtle"
                                                    Size="xs"
                                                    [Pill]="true">
                                                    {{ item.CommitteeName }}
                                                </mj-badge>
                                            }
                                            @if (!IsCompactSurface && item.StatusBadgeLabel) {
                                                <mj-badge
                                                    [Tone]="item.StatusTone"
                                                    Variant="outline"
                                                    Size="xs"
                                                    [Pill]="true">
                                                    {{ item.StatusBadgeLabel }}
                                                </mj-badge>
                                            }
                                        </div>
                                    </mj-row>
                                }
                            </div>
                        }
                    </div>
                </mj-card>
            </div>
        </mj-surface>
    `,
    styles: [
        `
            :host {
                display: block;
                width: 100%;
                min-width: 0;
                box-sizing: border-box;
                color: var(--mj-text-primary);
            }

            .cumw-surface {
                display: block;
                width: 100%;
                min-width: 0;
            }

            .cumw-body {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-2, 0.5rem);
                min-width: 0;
            }

            .cumw-compact .cumw-body {
                gap: var(--mj-space-1-5, 0.375rem);
            }

            .cumw-stat-tile,
            .cumw-card {
                width: 100%;
                min-width: 0;
            }

            .cumw-card-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: var(--mj-space-2, 0.5rem);
                min-width: 0;
            }

            .cumw-card-title-group {
                display: flex;
                align-items: center;
                gap: var(--mj-space-1-5, 0.375rem);
                min-width: 0;
            }

            .cumw-card-title {
                font-size: var(--mj-text-sm, 0.875rem);
                font-weight: var(--mj-font-semibold, 600);
                color: var(--mj-text-primary);
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .cumw-card-body {
                min-width: 0;
            }

            .cumw-list {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-1, 0.25rem);
                min-width: 0;
            }

            .cumw-row-leading {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                flex-shrink: 0;
            }

            .cumw-row-content {
                display: flex;
                flex-direction: column;
                gap: var(--mj-space-0-5, 0.125rem);
                min-width: 0;
            }

            .cumw-meeting-title {
                font-size: var(--mj-text-sm, 0.875rem);
                font-weight: var(--mj-font-semibold, 600);
                color: var(--mj-text-primary);
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .cumw-meeting-meta {
                font-size: var(--mj-text-xs, 0.75rem);
                color: var(--mj-text-secondary);
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .cumw-row-trailing {
                display: inline-flex;
                align-items: center;
                gap: var(--mj-space-1, 0.25rem);
                flex-wrap: wrap;
                justify-content: flex-end;
                flex-shrink: 0;
            }

            .cumw-state-text {
                font-size: var(--mj-text-xs, 0.75rem);
                color: var(--mj-text-secondary);
            }
        `,
    ],
})
export class CommitteesUpcomingMeetingsWidgetComponent
    extends BaseDashboardPart
    implements CompiledWidgetComponentInstance
{
    /** Canonical MJ P13 {@link WidgetDiscoveryMetadata} descriptor. */
    public static readonly WidgetDiscoveryMetadata: CommitteesUpcomingMeetingsWidgetDiscoveryMetadata =
        COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA;

    private readonly navigationService = inject(NavigationService, { optional: true });
    private _widgetHostProps: CommitteesWidgetHostProps | null = null;
    private hasInitialized = false;
    private isDestroyed = false;
    private loadSequence = 0;

    @Input() public componentRole: 'widget' = 'widget';
    @Input() public surface: CommitteesWidgetSurface = 'dashboard';
    @Input() public placementId = '';
    @Input() public sizeClass: CommitteesWidgetSizeClass = 'md';
    @Input() public hostContext: CommitteesWidgetHostContext = {};
    @Input() public userSettings: Readonly<CommitteesWidgetJsonObject> = {};
    @Input() public settingsSchema?: CommitteesWidgetSettingsSchema =
        UPCOMING_MEETINGS_SETTINGS_SCHEMA;

    @Input() public onOpenRecord: (
        request: CommitteesWidgetOpenRecordRequest,
    ) => void | Promise<void> = () => undefined;
    @Input() public onInvokeAction: (
        request: CommitteesWidgetInvokeActionRequest,
    ) => Promise<CommitteesWidgetInvokeActionResult> = async () => ({
        success: false,
        message: 'No action host handler attached.',
    });
    @Input() public onNotify: (request: CommitteesWidgetNotifyRequest) => void = () => undefined;
    @Input() public onSaveUserSettings: (
        settings: CommitteesWidgetJsonObject,
    ) => Promise<void> | void = () => undefined;

    @Input() public MaxItems: number | null = null;
    @Input() public UserStateScope: string | null = null;
    @Output() public UserSettingsChanged = new EventEmitter<CommitteesWidgetJsonObject>();

    public Summary: UpcomingMeetingsSummary = BuildUpcomingMeetingsSummary({
        meetings: [],
        governances: [],
        maxRows: DEFAULT_UPCOMING_MEETINGS_MAX_ROWS,
        hasLoadedOnce: false,
    });

    /** Unified P13 host contract bound by `ComponentPartComponent`. */
    @Input()
    public set WidgetHostProps(value: CommitteesWidgetHostProps | null) {
        this._widgetHostProps = value;
        if (value) {
            this.componentRole = value.componentRole;
            this.surface = value.surface;
            this.placementId = value.placementId;
            this.sizeClass = value.sizeClass;
            this.hostContext = value.hostContext;
            this.userSettings = value.userSettings;
            this.settingsSchema = value.settingsSchema ?? UPCOMING_MEETINGS_SETTINGS_SCHEMA;
            this.onOpenRecord = value.onOpenRecord;
            this.onInvokeAction = value.onInvokeAction;
            this.onNotify = value.onNotify;
            this.onSaveUserSettings = value.onSaveUserSettings;
            if (this.hasInitialized && !this.isDestroyed) {
                void this.loadContent();
            }
        }
    }
    public get WidgetHostProps(): CommitteesWidgetHostProps | null {
        return this._widgetHostProps;
    }

    constructor() {
        super(inject(ChangeDetectorRef));
    }

    /** True when mounted in a compact surface (`mobile`, `tray`, `desktop-widget`, `companion`, `sm`, or `hostContext.isCompact`). */
    public get IsCompactSurface(): boolean {
        const activeSurface: string = this.surface;
        return (
            activeSurface === 'mobile' ||
            activeSurface === 'tray' ||
            activeSurface === 'desktop-widget' ||
            activeSurface === 'companion' ||
            this.sizeClass === 'sm' ||
            this.hostContext?.isCompact === true
        );
    }

    /** Effective `MaxRows` resolved from explicit `maxItems` setting/input or widget span. */
    public get EffectiveMaxRows(): number {
        const explicitSetting = this.readNumericSetting('maxItems');
        const explicitInput =
            typeof this.MaxItems === 'number' && Number.isFinite(this.MaxItems)
                ? this.MaxItems
                : null;
        const rowSpan = this.readPanelSpanNumber('rowSpan');
        return ResolveUpcomingMeetingsMaxRows({
            sizeClass: this.sizeClass,
            rowSpan,
            explicitMaxItems: explicitSetting ?? explicitInput,
        });
    }

    protected override initialize(): void {
        this.hasInitialized = true;
        // Defer async RunView load out of synchronous ngOnInit to prevent NG0100.
        queueMicrotask(() => {
            if (!this.isDestroyed) {
                void this.loadContent();
            }
        });
    }

    protected override cleanup(): void {
        this.isDestroyed = true;
        this.loadSequence += 1;
    }

    /**
     * Loads future-dated non-cancelled meetings (round trip 1) and batched committee governance
     * names via `MeetingID IN (...)` (round trip 2), using `ResultType: 'simple'` only.
     */
    public override async loadContent(): Promise<void> {
        const seq = ++this.loadSequence;
        this.ErrorMessage = null;

        const provider: IMetadataProvider | null = this.ProviderToUse ?? null;
        if (!provider || !this.canReadEntity(provider, COMMITTEES_MEETINGS_ENTITY)) {
            this.Summary = BuildUpcomingMeetingsSummary({
                meetings: [],
                governances: [],
                maxRows: this.EffectiveMaxRows,
                hasLoadedOnce: true,
            });
            this.cdr.markForCheck();
            return;
        }

        this.IsLoading = true;
        this.cdr.markForCheck();

        try {
            const now = new Date();
            const maxRows = this.EffectiveMaxRows;
            const rv = RunView.FromMetadataProvider(provider);

            const meetingsResult = await rv.RunView<UpcomingMeetingRow>({
                EntityName: COMMITTEES_MEETINGS_ENTITY,
                Fields: [...UPCOMING_MEETING_FIELDS],
                ExtraFilter: BuildUpcomingMeetingsFilter(now),
                OrderBy: 'StartsAt ASC',
                MaxRows: maxRows,
                ResultType: 'simple',
            });

            if (this.isDestroyed || seq !== this.loadSequence) {
                return;
            }
            if (!meetingsResult.Success) {
                throw new Error(
                    meetingsResult.ErrorMessage || 'Unable to load upcoming meetings.',
                );
            }

            const meetingRows = meetingsResult.Results ?? [];
            if (meetingRows.length === 0) {
                this.Summary = BuildUpcomingMeetingsSummary({
                    meetings: [],
                    governances: [],
                    maxRows,
                    referenceDate: now,
                    hasLoadedOnce: true,
                });
                return;
            }

            const governances = await this.loadMeetingGovernances(
                rv,
                provider,
                meetingRows.map((m) => m.ID),
            );
            if (this.isDestroyed || seq !== this.loadSequence) {
                return;
            }

            this.Summary = BuildUpcomingMeetingsSummary({
                meetings: meetingRows,
                governances,
                maxRows,
                referenceDate: now,
                hasLoadedOnce: true,
            });
        } catch (err) {
            if (this.isDestroyed || seq !== this.loadSequence) {
                return;
            }
            this.ErrorMessage =
                err instanceof Error ? err.message : 'Unable to load upcoming meetings.';
            this.Summary = BuildUpcomingMeetingsSummary({
                meetings: [],
                governances: [],
                maxRows: this.EffectiveMaxRows,
                hasLoadedOnce: true,
            });
        } finally {
            if (!this.isDestroyed && seq === this.loadSequence) {
                this.IsLoading = false;
                this.cdr.markForCheck();
            }
        }
    }

    /** Emits an upward open-record intent for the selected upcoming meeting. */
    public OnOpenMeeting(item: UpcomingMeetingItem): void {
        if (!item?.ID) {
            return;
        }
        if (this.Panel && this.NavigationRequested.observers.length > 0) {
            this.RequestOpenEntityRecord(COMMITTEES_MEETINGS_ENTITY, item.ID, 'view');
            return;
        }
        const request: CommitteesWidgetOpenRecordRequest = {
            entityName: COMMITTEES_MEETINGS_ENTITY,
            primaryKey: [{ fieldName: 'ID', value: item.ID }],
            openMode: 'default',
        };
        if (this._widgetHostProps?.onOpenRecord) {
            void this._widgetHostProps.onOpenRecord(request);
            return;
        }
        if (this.navigationService && typeof this.navigationService.OpenEntityRecord === 'function') {
            this.navigationService.OpenEntityRecord(
                COMMITTEES_MEETINGS_ENTITY,
                CompositeKey.FromID(item.ID),
            );
            return;
        }
        void this.onOpenRecord(request);
    }

    private async loadMeetingGovernances(
        rv: RunView,
        provider: IMetadataProvider,
        meetingIds: readonly string[],
    ): Promise<MeetingGovernanceCommitteeRow[]> {
        if (!this.canReadEntity(provider, COMMITTEES_MEETING_GOVERNANCES_ENTITY)) {
            return [];
        }
        const filterChunks = BuildMeetingIdsFilterChunks(meetingIds);
        if (filterChunks.length === 0) {
            return [];
        }

        const batchParams: RunViewParams[] = filterChunks.map((extraFilter) => ({
            EntityName: COMMITTEES_MEETING_GOVERNANCES_ENTITY,
            Fields: [...MEETING_GOVERNANCE_FIELDS],
            ExtraFilter: extraFilter,
            ResultType: 'simple',
        }));

        const batchResults = await rv.RunViews<MeetingGovernanceCommitteeRow>(batchParams);
        const rows: MeetingGovernanceCommitteeRow[] = [];
        for (const res of batchResults ?? []) {
            if (res?.Success && Array.isArray(res.Results)) {
                rows.push(...res.Results);
            }
        }
        return rows;
    }

    private canReadEntity(provider: IMetadataProvider, entityName: string): boolean {
        const entities = Array.isArray(provider.Entities) ? provider.Entities : [];
        if (entities.length === 0) {
            return true;
        }
        const entityInfo =
            typeof provider.EntityByName === 'function'
                ? provider.EntityByName(entityName)
                : entities.find((e) => e.Name === entityName);
        if (!entityInfo) {
            return false;
        }
        if (typeof entityInfo.GetUserPermisions === 'function') {
            const perms = entityInfo.GetUserPermisions(provider.CurrentUser);
            if (perms && perms.CanRead === false) {
                return false;
            }
        }
        return true;
    }

    private readNumericSetting(key: string): number | null {
        const candidates: Array<CommitteesWidgetJsonValue | undefined> = [
            this._widgetHostProps?.userSettings?.[key],
            this.userSettings?.[key],
            this.readPanelProp(key),
        ];
        for (const candidate of candidates) {
            if (typeof candidate === 'number' && Number.isFinite(candidate)) {
                return candidate;
            }
        }
        return null;
    }

    private readPanelProp(key: string): CommitteesWidgetJsonValue | undefined {
        const config = this.Panel?.config;
        if (!config || typeof config !== 'object') {
            return undefined;
        }
        const props = config['props'];
        if (!props || typeof props !== 'object' || Array.isArray(props)) {
            return undefined;
        }
        const val = Reflect.get(props, key);
        if (
            val === null ||
            typeof val === 'string' ||
            typeof val === 'number' ||
            typeof val === 'boolean'
        ) {
            return val;
        }
        return undefined;
    }

    private readPanelSpanNumber(key: 'colSpan' | 'rowSpan'): number | null {
        const config = this.Panel?.config;
        if (!config || typeof config !== 'object') {
            return null;
        }
        const direct = Reflect.get(config, key);
        if (typeof direct === 'number' && Number.isFinite(direct)) {
            return direct;
        }
        const span = Reflect.get(config, 'span');
        if (span && typeof span === 'object' && !Array.isArray(span)) {
            const nested = Reflect.get(span, key);
            if (typeof nested === 'number' && Number.isFinite(nested)) {
                return nested;
            }
        }
        return null;
    }
}

/**
 * Tree-shaking retention helper so `@RegisterClass(BaseDashboardPart, 'CommitteesUpcomingMeetingsWidget')`
 * stays intact in production ESBuild bundles.
 */
export function LoadCommitteesUpcomingMeetingsWidget(): void {
    void CommitteesUpcomingMeetingsWidgetComponent;
}
