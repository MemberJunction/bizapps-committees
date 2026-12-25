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
    mjBizAppsCommitteesMeetingGovernanceEntity,
} from '@mj-biz-apps/committees-entities';
import type { mjBizAppsTasksMeetingEntity } from '@mj-biz-apps/tasks-entities';
import {
    BaseCommitteesWidgetComponent,
    BuildUuidInFilters,
    COMMITTEES_ENTITY_ID,
    COMMITTEES_SOURCE_APP,
    COMMITTEES_WIDGET_CATEGORY,
    CanReadWidgetEntity,
    ClampBoundedInteger,
    DEFAULT_WIDGET_MAX_ITEMS,
    ENTITY_MEETINGS,
    ENTITY_MEETING_AGENDA_ITEMS,
    ENTITY_MEETING_GOVERNANCES,
    ENTITY_MEETING_LINKS,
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

/** Registered `BaseDashboardPart` ClassFactory key for {@link CommitteesUpcomingMeetingsWidgetComponent}. */
export const COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS = 'CommitteesUpcomingMeetingsWidget' as const;

/** Canonical supported surfaces for {@link CommitteesUpcomingMeetingsWidgetComponent}. */
export const COMMITTEES_UPCOMING_MEETINGS_SUPPORTED_SURFACES: readonly CommitteesWidgetSurface[] = [
    'home',
    'dashboard',
    'tray',
    'companion',
];

export const DEFAULT_UPCOMING_MEETINGS_HORIZON_DAYS = 30;
export const MIN_UPCOMING_MEETINGS_HORIZON_DAYS = 1;
export const MAX_UPCOMING_MEETINGS_HORIZON_DAYS = 180;
const IN_PROGRESS_GRACE_MS = 2 * 60 * 60 * 1000;
const MS_PER_DAY = 86_400_000;

/** Explicit `Fields` requested from `MJ_BizApps_Tasks: Meetings` (`ResultType: 'simple'`). */
export const UPCOMING_MEETINGS_QUERY_FIELDS = [
    'ID',
    'Name',
    'StartsAt',
    'EndsAt',
    'TimeZone',
    'LocationType',
    'Location',
    'VideoJoinURL',
    'Status',
] as const;

/** Narrow projected row for `MJ_BizApps_Tasks: Meetings`. */
export interface UpcomingMeetingQueryRow {
    readonly ID: string;
    readonly Name: string;
    readonly StartsAt: Date | string;
    readonly EndsAt?: Date | string | null;
    readonly TimeZone?: string | null;
    readonly LocationType?: mjBizAppsTasksMeetingEntity['LocationType'] | null;
    readonly Location?: string | null;
    readonly VideoJoinURL?: string | null;
    readonly Status: mjBizAppsTasksMeetingEntity['Status'];
}

/** Narrow projected row for `MJ_BizApps_Tasks: Meeting Links`. */
export interface UpcomingMeetingLinkRow {
    readonly MeetingID: string | null;
    readonly RecordID: string;
}

/** Narrow projected row for `Committees: Meeting Governances`. */
export interface UpcomingMeetingGovernanceRow {
    readonly MeetingID: string;
    readonly CommitteeID: string;
    readonly QuorumRequired?: number | null;
    readonly QuorumMet?: boolean | null;
    readonly HasExecutiveSession?: boolean | null;
    readonly PredictedQuorumRiskBand?: mjBizAppsCommitteesMeetingGovernanceEntity['PredictedQuorumRiskBand'];
}

/** Narrow projected row for `MJ_BizApps_Tasks: Meeting Agenda Items`. */
export interface UpcomingMeetingAgendaItemRow {
    readonly ID: string;
    readonly MeetingID: string;
}

/** Presentation view model for one upcoming meeting row. */
export interface UpcomingMeetingItemViewModel {
    readonly MeetingID: string;
    readonly CommitteeID: string | null;
    readonly CommitteeName: string;
    readonly Name: string;
    readonly StartsAtIso: string;
    readonly ScheduleLabel: string;
    readonly LocationLabel: string;
    readonly AgendaItemCount: number;
    readonly StatusLabel: string;
    readonly QuorumRiskBand: mjBizAppsCommitteesMeetingGovernanceEntity['PredictedQuorumRiskBand'];
    readonly HasExecutiveSession: boolean;
    readonly Tone: CommitteesPrimitiveTone;
    readonly IconName: CommitteesPrimitiveIconName;
}

/** Input accepted by {@link BuildUpcomingMeetingsSummary}. */
export interface UpcomingMeetingsComputationInput {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    readonly meetings: readonly UpcomingMeetingQueryRow[];
    readonly links?: readonly UpcomingMeetingLinkRow[];
    readonly governances?: readonly UpcomingMeetingGovernanceRow[];
    readonly agendaItems?: readonly UpcomingMeetingAgendaItemRow[];
    readonly committeeNamesById?: ReadonlyMap<string, string>;
    readonly maxItems?: number;
    readonly horizonDays?: number;
    readonly nowMs?: number;
    readonly hasLoadedOnce?: boolean;
}

/** Deterministic view model rendered by {@link CommitteesUpcomingMeetingsWidgetComponent}. */
export interface CommitteesUpcomingMeetingsSummary {
    readonly HasLoadedOnce: boolean;
    readonly TotalUpcomingCount: number;
    readonly ThisWeekCount: number;
    readonly QuorumWatchCount: number;
    readonly ShowingCount: number;
    readonly HorizonDays: number;
    readonly StatusTone: CommitteesPrimitiveTone;
    readonly StatusLabel: string;
    readonly VisibleMeetings: readonly UpcomingMeetingItemViewModel[];
}

const UPCOMING_MEETINGS_SETTINGS_SCHEMA: CommitteesWidgetSettingsSchema = {
    type: 'object',
    title: 'Upcoming Meetings Settings',
    properties: {
        committeeId: {
            type: 'string',
            title: 'Committee ID',
            description: 'Optional Committee UUID to scope upcoming meetings.',
        },
        maxItems: {
            type: 'integer',
            title: 'Maximum Meetings Shown',
            description: 'Caps the number of upcoming meeting rows displayed.',
            minimum: 1,
            maximum: MAX_WIDGET_ITEMS_CAP,
            default: DEFAULT_WIDGET_MAX_ITEMS,
        },
        horizonDays: {
            type: 'integer',
            title: 'Lookahead Window (Days)',
            description: 'Number of days ahead included in the upcoming meetings schedule.',
            minimum: MIN_UPCOMING_MEETINGS_HORIZON_DAYS,
            maximum: MAX_UPCOMING_MEETINGS_HORIZON_DAYS,
            default: DEFAULT_UPCOMING_MEETINGS_HORIZON_DAYS,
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
            'Upcoming committee meetings with schedule, location/video format, agenda count, and quorum risk.',
        Icon: 'fa-solid fa-calendar-days',
        SupportedSurfaces: COMMITTEES_UPCOMING_MEETINGS_SUPPORTED_SURFACES,
        DefaultSizeClass: 'md',
        DefaultColSpan: 6,
        DefaultRowSpan: 2,
        Properties: [
            {
                name: 'committeeId',
                type: 'string',
                required: false,
                description: 'Optional Committee UUID to filter upcoming meetings.',
            },
            {
                name: 'maxItems',
                type: 'number',
                required: false,
                defaultValue: DEFAULT_WIDGET_MAX_ITEMS,
                description: 'Maximum number of upcoming meetings shown.',
            },
            {
                name: 'horizonDays',
                type: 'number',
                required: false,
                defaultValue: DEFAULT_UPCOMING_MEETINGS_HORIZON_DAYS,
                description: 'Lookahead window in days.',
            },
        ],
        SettingsSchema: UPCOMING_MEETINGS_SETTINGS_SCHEMA,
    },
);

/** Canonical WidgetDiscoveryMetadata descriptor for {@link CommitteesUpcomingMeetingsWidgetComponent}. */
export const COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA: CommitteesWidgetDiscoveryMetadata = {
    ...BASE_UPCOMING_MEETINGS_DISCOVERY,
    id: COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
    title: 'Upcoming Meetings',
    description:
        'Upcoming committee meetings with schedule, location/video format, agenda count, and quorum risk.',
    category: COMMITTEES_WIDGET_CATEGORY,
    icon: 'fa-solid fa-calendar-days',
    kind: 'compiled-angular',
    classRegistrationKey: COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
    supportedSurfaces: COMMITTEES_UPCOMING_MEETINGS_SUPPORTED_SURFACES,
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

function formatMeetingSchedule(startsAtMs: number, endsAtMs: number | null): string {
    const start = new Date(startsAtMs);
    const datePart = start.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
    });
    const startTime = start.toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        timeZone: 'UTC',
    });
    if (endsAtMs !== null && endsAtMs > startsAtMs) {
        const endTime = new Date(endsAtMs).toLocaleTimeString('en-US', {
            hour: 'numeric',
            minute: '2-digit',
            timeZone: 'UTC',
        });
        return `${datePart} · ${startTime}–${endTime} UTC`;
    }
    return `${datePart} · ${startTime} UTC`;
}

function formatLocationLabel(row: UpcomingMeetingQueryRow): string {
    const cleanLocation = StripWidgetMarkdown(row.Location, 60);
    switch (row.LocationType) {
        case 'Virtual':
            return row.VideoJoinURL ? 'Virtual · Video link ready' : 'Virtual';
        case 'Hybrid':
            return cleanLocation ? `Hybrid · ${cleanLocation}` : 'Hybrid';
        case 'Phone':
            return cleanLocation ? `Phone · ${cleanLocation}` : 'Phone';
        case 'InPerson':
            return cleanLocation ? cleanLocation : 'In person';
        default:
            return cleanLocation || 'Location TBD';
    }
}

function resolveMeetingVisual(
    status: mjBizAppsTasksMeetingEntity['Status'],
    riskBand: mjBizAppsCommitteesMeetingGovernanceEntity['PredictedQuorumRiskBand'] | undefined,
): {
    readonly tone: CommitteesPrimitiveTone;
    readonly iconName: CommitteesPrimitiveIconName;
    readonly label: string;
} {
    if (status === 'InProgress') {
        return { tone: 'info', iconName: 'activity', label: 'In Progress' };
    }
    if (riskBand === 'Critical') {
        return { tone: 'error', iconName: 'alert-triangle', label: 'Critical Risk' };
    }
    if (riskBand === 'High') {
        return { tone: 'warning', iconName: 'alert-triangle', label: 'Quorum Watch' };
    }
    if (status === 'Postponed') {
        return { tone: 'warning', iconName: 'info', label: 'Postponed' };
    }
    if (riskBand === 'Low') {
        return { tone: 'success', iconName: 'check', label: 'On Track' };
    }
    return { tone: 'neutral', iconName: 'circle', label: status };
}

/**
 * Pure deterministic summary computation for {@link CommitteesUpcomingMeetingsWidgetComponent}.
 */
export function BuildUpcomingMeetingsSummary(
    input: UpcomingMeetingsComputationInput,
): CommitteesUpcomingMeetingsSummary {
    const maxItems = ClampBoundedInteger(
        input.maxItems,
        DEFAULT_WIDGET_MAX_ITEMS,
        1,
        MAX_WIDGET_ITEMS_CAP,
    );
    const horizonDays = ClampBoundedInteger(
        input.horizonDays,
        DEFAULT_UPCOMING_MEETINGS_HORIZON_DAYS,
        MIN_UPCOMING_MEETINGS_HORIZON_DAYS,
        MAX_UPCOMING_MEETINGS_HORIZON_DAYS,
    );
    const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
    const minStartMs = nowMs - IN_PROGRESS_GRACE_MS;
    const maxStartMs = nowMs + horizonDays * MS_PER_DAY;
    const weekCutoffMs = nowMs + 7 * MS_PER_DAY;

    const committeeByMeeting = new Map<string, string>();
    for (const link of input.links ?? []) {
        if (link.MeetingID && link.RecordID) {
            committeeByMeeting.set(link.MeetingID.trim().toLowerCase(), link.RecordID.trim());
        }
    }

    const govByMeeting = new Map<string, UpcomingMeetingGovernanceRow>();
    for (const gov of input.governances ?? []) {
        const key = gov.MeetingID.trim().toLowerCase();
        govByMeeting.set(key, gov);
        if (gov.CommitteeID && !committeeByMeeting.has(key)) {
            committeeByMeeting.set(key, gov.CommitteeID.trim());
        }
    }

    const agendaCountByMeeting = new Map<string, number>();
    for (const item of input.agendaItems ?? []) {
        const key = item.MeetingID.trim().toLowerCase();
        agendaCountByMeeting.set(key, (agendaCountByMeeting.get(key) ?? 0) + 1);
    }

    const eligible: Array<{ readonly row: UpcomingMeetingQueryRow; readonly startsAtMs: number; readonly endsAtMs: number | null }> = [];
    for (const row of input.meetings) {
        if (row.Status === 'Cancelled' || row.Status === 'Completed' || row.Status === 'Draft') {
            continue;
        }
        const startsAtMs = parseTimestampMs(row.StartsAt);
        if (startsAtMs === null) continue;
        const endsAtMs = parseTimestampMs(row.EndsAt);
        const isActiveNow = row.Status === 'InProgress' && (endsAtMs === null || endsAtMs >= nowMs);
        if (!isActiveNow && (startsAtMs < minStartMs || startsAtMs > maxStartMs)) {
            continue;
        }
        eligible.push({ row, startsAtMs, endsAtMs });
    }

    eligible.sort((a, b) => a.startsAtMs - b.startsAtMs);

    let thisWeekCount = 0;
    let quorumWatchCount = 0;
    const allItems: UpcomingMeetingItemViewModel[] = eligible.map(({ row, startsAtMs, endsAtMs }) => {
        const meetingKey = row.ID.trim().toLowerCase();
        const gov = govByMeeting.get(meetingKey);
        const committeeId = committeeByMeeting.get(meetingKey) ?? null;
        const committeeName = committeeId
            ? input.committeeNamesById?.get(committeeId.toLowerCase()) ?? 'Committee'
            : 'Committee';
        const riskBand = gov?.PredictedQuorumRiskBand ?? null;
        if (startsAtMs <= weekCutoffMs) {
            thisWeekCount += 1;
        }
        if (riskBand === 'High' || riskBand === 'Critical') {
            quorumWatchCount += 1;
        }
        const visual = resolveMeetingVisual(row.Status, riskBand);
        return {
            MeetingID: row.ID,
            CommitteeID: committeeId,
            CommitteeName: committeeName,
            Name: StripWidgetMarkdown(row.Name, 90) || 'Committee Meeting',
            StartsAtIso: new Date(startsAtMs).toISOString(),
            ScheduleLabel: formatMeetingSchedule(startsAtMs, endsAtMs),
            LocationLabel: formatLocationLabel(row),
            AgendaItemCount: agendaCountByMeeting.get(meetingKey) ?? 0,
            StatusLabel: visual.label,
            QuorumRiskBand: riskBand,
            HasExecutiveSession: gov?.HasExecutiveSession === true,
            Tone: visual.tone,
            IconName: visual.iconName,
        };
    });

    const visible = allItems.slice(0, maxItems);
    const totalCount = allItems.length;
    let statusTone: CommitteesPrimitiveTone = 'neutral';
    let statusLabel = 'Clear';
    if (quorumWatchCount > 0) {
        statusTone = 'warning';
        statusLabel = `${quorumWatchCount} quorum watch`;
    } else if (totalCount > 0) {
        statusTone = 'info';
        statusLabel = `${totalCount} scheduled`;
    }

    return {
        HasLoadedOnce: input.hasLoadedOnce ?? true,
        TotalUpcomingCount: totalCount,
        ThisWeekCount: thisWeekCount,
        QuorumWatchCount: quorumWatchCount,
        ShowingCount: visible.length,
        HorizonDays: horizonDays,
        StatusTone: statusTone,
        StatusLabel: statusLabel,
        VisibleMeetings: visible,
    };
}

/**
 * Standalone compiled Angular `BaseDashboardPart` widget presenting scoped upcoming committee
 * meetings across `home`, `dashboard`, `tray`, and `companion` surfaces using
 * `@memberjunction/ui-primitives-core/angular` exclusively.
 */
@RegisterClass(BaseDashboardPart, COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS)
@Component({
    standalone: true,
    selector: 'committees-upcoming-meetings-widget',
    templateUrl: './committees-upcoming-meetings-widget.component.html',
    styleUrls: ['./committees-upcoming-meetings-widget.component.css'],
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
export class CommitteesUpcomingMeetingsWidgetComponent extends BaseCommitteesWidgetComponent {
    /** Canonical WidgetDiscoveryMetadata descriptor. */
    public static readonly WidgetDiscoveryMetadata: CommitteesWidgetDiscoveryMetadata =
        COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA;

    @Input() public HorizonDays: number = DEFAULT_UPCOMING_MEETINGS_HORIZON_DAYS;

    public Summary: CommitteesUpcomingMeetingsSummary = BuildUpcomingMeetingsSummary({
        meetings: [],
        horizonDays: DEFAULT_UPCOMING_MEETINGS_HORIZON_DAYS,
        hasLoadedOnce: false,
    });

    public HasResolvedScope = false;

    protected override get widgetClassKey(): string {
        return COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS;
    }

    protected override get defaultSettingsSchema(): CommitteesWidgetSettingsSchema {
        return UPCOMING_MEETINGS_SETTINGS_SCHEMA;
    }

    public get EffectiveHorizonDays(): number {
        return this.readSettingInt(
            'horizonDays',
            this.HorizonDays,
            MIN_UPCOMING_MEETINGS_HORIZON_DAYS,
            MAX_UPCOMING_MEETINGS_HORIZON_DAYS,
        );
    }

    public async loadContent(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const requestId = ++this.activeRequestId;
        const maxItems = this.EffectiveMaxItems;
        const horizonDays = this.EffectiveHorizonDays;
        this.ErrorMessage = null;

        const scope = this.resolveCurrentScope();
        if (!scope.Valid) {
            this.HasResolvedScope = false;
            this.Summary = BuildUpcomingMeetingsSummary({
                meetings: [],
                maxItems,
                horizonDays,
                hasLoadedOnce: true,
            });
            this.IsLoading = false;
            this.cdr.markForCheck();
            return;
        }

        const provider = this.ProviderToUse;
        if (!provider || !CanReadWidgetEntity(provider, ENTITY_MEETINGS)) {
            this.HasResolvedScope = false;
            this.Summary = BuildUpcomingMeetingsSummary({
                meetings: [],
                maxItems,
                horizonDays,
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
                'CommitteesUpcomingMeetingsWidget.loadContent',
                provider,
                rv,
                scope,
            );
            if (requestId !== this.activeRequestId) return;

            if (scopeRes.Failed) {
                this.HasResolvedScope = false;
                this.ErrorMessage = scopeRes.ErrorMessage ?? 'Unable to resolve committee scope.';
                this.Summary = BuildUpcomingMeetingsSummary({
                    meetings: [],
                    maxItems,
                    horizonDays,
                    hasLoadedOnce: true,
                });
                return;
            }

            if (scopeRes.CommitteeIds.length === 0) {
                this.HasResolvedScope = false;
                this.Summary = BuildUpcomingMeetingsSummary({
                    meetings: [],
                    maxItems,
                    horizonDays,
                    hasLoadedOnce: true,
                });
                return;
            }

            this.HasResolvedScope = true;
            const stage1Queries: RunViewParams[] = [];
            const canReadLinks = CanReadWidgetEntity(provider, ENTITY_MEETING_LINKS);
            const canReadGov = CanReadWidgetEntity(provider, ENTITY_MEETING_GOVERNANCES);

            const linkFilters = canReadLinks ? BuildUuidInFilters('RecordID', scopeRes.CommitteeIds) : [];
            const govFilters = canReadGov ? BuildUuidInFilters('CommitteeID', scopeRes.CommitteeIds) : [];

            const linkIndices: number[] = [];
            for (const filter of linkFilters) {
                const idx = stage1Queries.push({
                    EntityName: ENTITY_MEETING_LINKS,
                    ExtraFilter: `EntityID = '${COMMITTEES_ENTITY_ID}' AND ${filter}`,
                    Fields: ['MeetingID', 'RecordID'],
                    MaxRows: MAX_SCOPED_FETCH_ROWS,
                    ResultType: 'simple',
                }) - 1;
                linkIndices.push(idx);
            }

            const govIndices: number[] = [];
            for (const filter of govFilters) {
                const idx = stage1Queries.push({
                    EntityName: ENTITY_MEETING_GOVERNANCES,
                    ExtraFilter: filter,
                    Fields: [
                        'MeetingID',
                        'CommitteeID',
                        'QuorumRequired',
                        'QuorumMet',
                        'HasExecutiveSession',
                        'PredictedQuorumRiskBand',
                    ],
                    MaxRows: MAX_SCOPED_FETCH_ROWS,
                    ResultType: 'simple',
                }) - 1;
                govIndices.push(idx);
            }

            if (stage1Queries.length === 0) {
                this.Summary = BuildUpcomingMeetingsSummary({
                    meetings: [],
                    maxItems,
                    horizonDays,
                    hasLoadedOnce: true,
                });
                return;
            }

            const stage1Results = await rv.RunViews(stage1Queries, provider.CurrentUser);
            if (requestId !== this.activeRequestId) return;

            const links: UpcomingMeetingLinkRow[] = [];
            for (const idx of linkIndices) {
                const res = stage1Results[idx];
                if (!res?.Success) {
                    const msg = res?.ErrorMessage || 'Failed to load committee meeting links.';
                    LogError('CommitteesUpcomingMeetingsWidget.loadContent', undefined, msg);
                    this.ErrorMessage = msg;
                    this.Summary = BuildUpcomingMeetingsSummary({
                        meetings: [],
                        maxItems,
                        horizonDays,
                        hasLoadedOnce: true,
                    });
                    return;
                }
                links.push(...((res.Results ?? []) as UpcomingMeetingLinkRow[]));
            }

            const governances: UpcomingMeetingGovernanceRow[] = [];
            for (const idx of govIndices) {
                const res = stage1Results[idx];
                if (!res?.Success) {
                    const msg = res?.ErrorMessage || 'Failed to load committee meeting governance.';
                    LogError('CommitteesUpcomingMeetingsWidget.loadContent', undefined, msg);
                    this.ErrorMessage = msg;
                    this.Summary = BuildUpcomingMeetingsSummary({
                        meetings: [],
                        maxItems,
                        horizonDays,
                        hasLoadedOnce: true,
                    });
                    return;
                }
                governances.push(...((res.Results ?? []) as UpcomingMeetingGovernanceRow[]));
            }

            const meetingFilters = BuildUuidInFilters('ID', [
                ...links.map((l) => l.MeetingID ?? ''),
                ...governances.map((g) => g.MeetingID),
            ]);

            if (meetingFilters.length === 0) {
                this.Summary = BuildUpcomingMeetingsSummary({
                    meetings: [],
                    links,
                    governances,
                    committeeNamesById: scopeRes.CommitteeNamesById,
                    maxItems,
                    horizonDays,
                    hasLoadedOnce: true,
                });
                return;
            }

            const stage2Queries: RunViewParams[] = [];
            const meetingIndices: number[] = [];
            for (const filter of meetingFilters) {
                const idx = stage2Queries.push({
                    EntityName: ENTITY_MEETINGS,
                    ExtraFilter: `${filter} AND Status IN ('Scheduled', 'InProgress', 'Postponed')`,
                    Fields: [...UPCOMING_MEETINGS_QUERY_FIELDS],
                    OrderBy: 'StartsAt ASC',
                    MaxRows: MAX_SCOPED_FETCH_ROWS,
                    ResultType: 'simple',
                }) - 1;
                meetingIndices.push(idx);
            }

            const canReadAgenda = CanReadWidgetEntity(provider, ENTITY_MEETING_AGENDA_ITEMS);
            const agendaFilters = canReadAgenda
                ? BuildUuidInFilters('MeetingID', [
                      ...links.map((l) => l.MeetingID ?? ''),
                      ...governances.map((g) => g.MeetingID),
                  ])
                : [];
            const agendaIndices: number[] = [];
            for (const filter of agendaFilters) {
                const idx = stage2Queries.push({
                    EntityName: ENTITY_MEETING_AGENDA_ITEMS,
                    ExtraFilter: filter,
                    Fields: ['ID', 'MeetingID'],
                    MaxRows: MAX_SCOPED_FETCH_ROWS,
                    ResultType: 'simple',
                }) - 1;
                agendaIndices.push(idx);
            }

            const stage2Results = await rv.RunViews(stage2Queries, provider.CurrentUser);
            if (requestId !== this.activeRequestId) return;

            const meetings: UpcomingMeetingQueryRow[] = [];
            for (const idx of meetingIndices) {
                const res = stage2Results[idx];
                if (!res?.Success) {
                    const msg = res?.ErrorMessage || 'Failed to load upcoming meetings.';
                    LogError('CommitteesUpcomingMeetingsWidget.loadContent', undefined, msg);
                    this.ErrorMessage = msg;
                    this.Summary = BuildUpcomingMeetingsSummary({
                        meetings: [],
                        maxItems,
                        horizonDays,
                        hasLoadedOnce: true,
                    });
                    return;
                }
                meetings.push(...((res.Results ?? []) as UpcomingMeetingQueryRow[]));
            }

            const agendaItems: UpcomingMeetingAgendaItemRow[] = [];
            for (const idx of agendaIndices) {
                const res = stage2Results[idx];
                if (res?.Success) {
                    agendaItems.push(...((res.Results ?? []) as UpcomingMeetingAgendaItemRow[]));
                }
            }

            this.Summary = BuildUpcomingMeetingsSummary({
                meetings,
                links,
                governances,
                agendaItems,
                committeeNamesById: scopeRes.CommitteeNamesById,
                maxItems,
                horizonDays,
                hasLoadedOnce: true,
            });
        } catch (err) {
            if (requestId !== this.activeRequestId) return;
            const msg = err instanceof Error ? err.message : 'Unable to load upcoming meetings.';
            LogError('CommitteesUpcomingMeetingsWidget.loadContent', undefined, err);
            this.ErrorMessage = msg;
            this.Summary = BuildUpcomingMeetingsSummary({
                meetings: [],
                maxItems,
                horizonDays,
                hasLoadedOnce: true,
            });
        } finally {
            if (requestId === this.activeRequestId) {
                this.IsLoading = false;
                this.cdr.markForCheck();
            }
        }
    }

    public OnOpenMeeting(item: UpcomingMeetingItemViewModel): void {
        void this.onOpenRecord({
            entityName: ENTITY_MEETINGS,
            primaryKey: [{ fieldName: 'ID', value: item.MeetingID }],
            openMode: 'default',
        });
    }
}
