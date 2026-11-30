import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { LogError, RunView, type RunViewParams, type UserInfo } from '@memberjunction/core';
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
    mjBizAppsCommitteesMeetingGovernanceEntity,
} from '@mj-biz-apps/committees-entities';
import type {
    mjBizAppsTasksMeetingAgendaItemEntity,
    mjBizAppsTasksMeetingEntity,
    mjBizAppsTasksMeetingLinkEntity,
} from '@mj-biz-apps/tasks-entities';
import {
    BaseCommitteesWidgetComponent,
    COMMITTEES_ENTITY_COMMITTEES,
    COMMITTEES_ENTITY_ID,
    COMMITTEES_ENTITY_MEETINGS,
    COMMITTEES_ENTITY_MEETING_AGENDA_ITEMS,
    COMMITTEES_ENTITY_MEETING_GOVERNANCES,
    COMMITTEES_ENTITY_MEETING_LINKS,
    COMMITTEES_IN_FILTER_CHUNK_SIZE,
    COMMITTEES_SOURCE_APP,
    COMMITTEES_WIDGET_CATEGORY,
    COMMITTEES_WIDGET_SHARED_STYLES,
    buildIdInFilter,
    chunkIds,
    formatMeetingDateTime,
    formatUpcomingCountdown,
    isValidUuid,
    quoteUuidLiteral,
    stripMarkdownPreview,
    type CommitteesPrimitiveIconName,
    type CommitteesPrimitiveTone,
    type CommitteesWidgetDiscoveryMetadata,
    type CommitteesWidgetSettingsSchema,
    type CommitteesWidgetSurface,
} from './committees-widget-base';

/** Registered `BaseDashboardPart` ClassFactory key for {@link CommitteesUpcomingMeetingsWidgetComponent}. */
export const COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS = 'CommitteesUpcomingMeetingsWidget';

/** Default and maximum row caps for {@link CommitteesUpcomingMeetingsWidgetComponent}. */
export const DEFAULT_UPCOMING_MEETINGS_MAX_ITEMS = 6;
export const MAX_UPCOMING_MEETINGS_CAP = 20;

/** Supported surfaces declared for {@link CommitteesUpcomingMeetingsWidgetComponent}. */
export const COMMITTEES_UPCOMING_MEETINGS_SUPPORTED_SURFACES: readonly CommitteesWidgetSurface[] = [
    'home',
    'dashboard',
    'tray',
    'companion',
];

const UPCOMING_MEETING_FIELDS: string[] = [
    'ID',
    'Name',
    'Status',
    'StartsAt',
    'EndsAt',
    'TimeZone',
    'LocationType',
    'Location',
    'VideoJoinURL',
];

const MEETING_GOVERNANCE_FIELDS: string[] = [
    'ID',
    'MeetingID',
    'CommitteeID',
    'Committee',
    'QuorumRequired',
    'QuorumMet',
    'HasExecutiveSession',
    'PredictedQuorumRiskBand',
];

const MEETING_LINK_FIELDS: string[] = ['MeetingID', 'RecordID'];
const AGENDA_ITEM_FIELDS: string[] = ['ID', 'MeetingID'];
const COMMITTEE_NAME_FIELDS: string[] = ['ID', 'Name'];

/** Projected simple-object row for `MJ_BizApps_Tasks: Meetings`. */
export type UpcomingMeetingRow = Pick<
    mjBizAppsTasksMeetingEntity,
    'ID' | 'Name' | 'Status' | 'TimeZone' | 'LocationType' | 'Location' | 'VideoJoinURL'
> & {
    StartsAt: Date | string;
    EndsAt?: Date | string | null;
};

/** Projected simple-object row for `Committees: Meeting Governances`. */
export type UpcomingMeetingGovernanceRow = Pick<
    mjBizAppsCommitteesMeetingGovernanceEntity,
    | 'ID'
    | 'MeetingID'
    | 'CommitteeID'
    | 'Committee'
    | 'QuorumRequired'
    | 'QuorumMet'
    | 'HasExecutiveSession'
    | 'PredictedQuorumRiskBand'
>;

/** Projected simple-object row for `MJ_BizApps_Tasks: Meeting Links`. */
export type UpcomingMeetingLinkRow = Pick<mjBizAppsTasksMeetingLinkEntity, 'MeetingID' | 'RecordID'>;

/** Projected simple-object row for `MJ_BizApps_Tasks: Meeting Agenda Items`. */
export type UpcomingMeetingAgendaRow = Pick<mjBizAppsTasksMeetingAgendaItemEntity, 'ID' | 'MeetingID'>;

/** Projected simple-object row for `Committees: Committees`. */
export type UpcomingMeetingCommitteeRow = Pick<mjBizAppsCommitteesCommitteeEntity, 'ID' | 'Name'>;

/** Presentation view model for one upcoming committee meeting row. */
export interface CommitteesUpcomingMeetingItem {
    readonly ID: string;
    readonly GovernanceID: string | null;
    readonly CommitteeID: string;
    readonly CommitteeName: string;
    readonly Name: string;
    readonly Status: mjBizAppsTasksMeetingEntity['Status'];
    readonly StatusTone: CommitteesPrimitiveTone;
    readonly StatusLabel: string;
    readonly IconName: CommitteesPrimitiveIconName;
    readonly ScheduleLabel: string;
    readonly DateTimeLabel: string;
    readonly LocationLabel: string;
    readonly AgendaCount: number;
    readonly QuorumRiskBand: mjBizAppsCommitteesMeetingGovernanceEntity['PredictedQuorumRiskBand'];
    readonly HasExecutiveSession: boolean;
}

/** Input accepted by {@link ComputeUpcomingMeetingsSummary}. */
export interface UpcomingMeetingsComputationInput {
    readonly meetings: readonly UpcomingMeetingRow[];
    readonly governances?: readonly UpcomingMeetingGovernanceRow[];
    readonly links?: readonly UpcomingMeetingLinkRow[];
    readonly agendaItems?: readonly UpcomingMeetingAgendaRow[];
    readonly committeeNamesById?: ReadonlyMap<string, string>;
    readonly committeeFilterId?: string | null;
    readonly maxItems?: number;
    readonly hasLoadedOnce?: boolean;
    readonly nowMs?: number;
}

/** Deterministic summary view model rendered by {@link CommitteesUpcomingMeetingsWidgetComponent}. */
export interface CommitteesUpcomingMeetingsSummary {
    readonly HasLoadedOnce: boolean;
    readonly TotalCount: number;
    readonly ScheduledCount: number;
    readonly InProgressCount: number;
    readonly AtRiskCount: number;
    readonly TotalAgendaItems: number;
    readonly NextCountdownLabel: string;
    readonly ShowingCount: number;
    readonly HasOverflow: boolean;
    readonly HeaderTone: CommitteesPrimitiveTone;
    readonly HeaderBadgeText: string;
    readonly VisibleMeetings: readonly CommitteesUpcomingMeetingItem[];
}

const UPCOMING_MEETINGS_SETTINGS_SCHEMA: CommitteesWidgetSettingsSchema = {
    type: 'object',
    title: 'Upcoming Meetings Settings',
    properties: {
        maxItems: {
            type: 'integer',
            title: 'Maximum Meetings',
            description: 'Maximum number of upcoming committee meetings shown.',
            minimum: 1,
            maximum: MAX_UPCOMING_MEETINGS_CAP,
            default: DEFAULT_UPCOMING_MEETINGS_MAX_ITEMS,
        },
        committeeId: {
            type: 'string',
            title: 'Committee Filter (UUID)',
            description: 'Optional Committee UUID to scope upcoming meetings to one committee.',
        },
    },
    additionalProperties: false,
};

const BASE_UPCOMING_MEETINGS_DISCOVERY = BuildWidgetDiscoveryFromCompiledClass(
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
    {
        Name: COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
        Title: 'Committees Upcoming Meetings',
        Description:
            'Scheduled and in-progress committee meetings with quorum readiness, agenda counts, and location details.',
        Icon: 'fa-solid fa-calendar-days',
        SupportedSurfaces: COMMITTEES_UPCOMING_MEETINGS_SUPPORTED_SURFACES,
        DefaultSizeClass: 'md',
        DefaultColSpan: 6,
        DefaultRowSpan: 2,
        Properties: [
            {
                name: 'maxItems',
                type: 'number',
                required: false,
                defaultValue: DEFAULT_UPCOMING_MEETINGS_MAX_ITEMS,
                description: 'Maximum number of meeting rows displayed in the widget.',
            },
            {
                name: 'committeeId',
                type: 'string',
                required: false,
                description: 'Optional Committee UUID filter.',
            },
        ],
        SettingsSchema: UPCOMING_MEETINGS_SETTINGS_SCHEMA,
    },
);

/** Canonical discovery metadata for {@link CommitteesUpcomingMeetingsWidgetComponent}. */
export const COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA: CommitteesWidgetDiscoveryMetadata = {
    ...BASE_UPCOMING_MEETINGS_DISCOVERY,
    id: COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
    title: 'Committees Upcoming Meetings',
    description:
        'Scheduled and in-progress committee meetings with quorum readiness, agenda counts, and location details.',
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

function parseTimestampMs(raw: Date | string | null | undefined): number {
    if (!raw) return Number.POSITIVE_INFINITY;
    const ms = (raw instanceof Date ? raw : new Date(raw)).getTime();
    return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
}

function resolveMeetingLocationLabel(row: UpcomingMeetingRow): string {
    const cleanLoc = stripMarkdownPreview(row.Location);
    if (cleanLoc) return cleanLoc;
    if (row.VideoJoinURL) return 'Video meeting';
    switch (row.LocationType) {
        case 'Virtual':
            return 'Virtual';
        case 'Hybrid':
            return 'Hybrid';
        case 'Phone':
            return 'Phone';
        case 'InPerson':
            return 'In person';
        default:
            return 'Location TBD';
    }
}

function resolveMeetingBadge(
    status: mjBizAppsTasksMeetingEntity['Status'],
    riskBand: mjBizAppsCommitteesMeetingGovernanceEntity['PredictedQuorumRiskBand'] | undefined,
): { tone: CommitteesPrimitiveTone; label: string; icon: CommitteesPrimitiveIconName } {
    if (status === 'InProgress') {
        return { tone: 'success', label: 'In Progress', icon: 'activity' };
    }
    if (riskBand === 'Critical' || riskBand === 'High') {
        return { tone: 'warning', label: `Quorum ${riskBand}`, icon: 'alert-triangle' };
    }
    if (riskBand === 'Medium') {
        return { tone: 'info', label: 'Quorum Watch', icon: 'info' };
    }
    if (riskBand === 'Low') {
        return { tone: 'success', label: 'Quorum Ready', icon: 'check' };
    }
    return { tone: 'info', label: 'Scheduled', icon: 'circle' };
}

/**
 * Computes the deterministic presentation model for {@link CommitteesUpcomingMeetingsWidgetComponent}.
 * Pure and DOM-free so unit tests can verify sorting, quorum badges, Markdown stripping, and caps directly.
 */
export function ComputeUpcomingMeetingsSummary(
    input: UpcomingMeetingsComputationInput,
): CommitteesUpcomingMeetingsSummary {
    const nowMs = input.nowMs ?? Date.now();
    const maxItems =
        typeof input.maxItems === 'number' && Number.isInteger(input.maxItems) && input.maxItems >= 1
            ? Math.min(input.maxItems, MAX_UPCOMING_MEETINGS_CAP)
            : DEFAULT_UPCOMING_MEETINGS_MAX_ITEMS;

    const governanceByMeetingId = new Map<string, UpcomingMeetingGovernanceRow>();
    for (const gov of input.governances ?? []) {
        governanceByMeetingId.set(gov.MeetingID.trim().toLowerCase(), gov);
    }

    const committeeIdByLinkMeeting = new Map<string, string>();
    for (const link of input.links ?? []) {
        if (link.MeetingID && link.RecordID) {
            committeeIdByLinkMeeting.set(link.MeetingID.trim().toLowerCase(), link.RecordID);
        }
    }

    const agendaCountByMeeting = new Map<string, number>();
    for (const item of input.agendaItems ?? []) {
        const key = item.MeetingID.trim().toLowerCase();
        agendaCountByMeeting.set(key, (agendaCountByMeeting.get(key) ?? 0) + 1);
    }

    const filterCommitteeNorm = input.committeeFilterId?.trim().toLowerCase() || null;

    const linkedMeetings = input.meetings.filter((m) => {
        if (m.Status !== 'Scheduled' && m.Status !== 'InProgress') {
            return false;
        }
        const key = m.ID.trim().toLowerCase();
        const gov = governanceByMeetingId.get(key);
        const linkedCommitteeId = gov?.CommitteeID ?? committeeIdByLinkMeeting.get(key) ?? null;
        if (!linkedCommitteeId) {
            return false;
        }
        if (filterCommitteeNorm && linkedCommitteeId.trim().toLowerCase() !== filterCommitteeNorm) {
            return false;
        }
        return true;
    });

    const sorted = [...linkedMeetings].sort((a, b) => {
        if (a.Status === 'InProgress' && b.Status !== 'InProgress') return -1;
        if (b.Status === 'InProgress' && a.Status !== 'InProgress') return 1;
        const aMs = parseTimestampMs(a.StartsAt);
        const bMs = parseTimestampMs(b.StartsAt);
        if (aMs !== bMs) return aMs - bMs;
        return a.Name.localeCompare(b.Name);
    });

    let scheduledCount = 0;
    let inProgressCount = 0;
    let atRiskCount = 0;
    let totalAgendaItems = 0;

    const mapped: CommitteesUpcomingMeetingItem[] = sorted.map((row) => {
        if (row.Status === 'InProgress') inProgressCount++;
        else scheduledCount++;

        const key = row.ID.trim().toLowerCase();
        const gov = governanceByMeetingId.get(key);
        const committeeId = gov?.CommitteeID ?? committeeIdByLinkMeeting.get(key) ?? '';
        const committeeName =
            stripMarkdownPreview(gov?.Committee) ||
            stripMarkdownPreview(input.committeeNamesById?.get(committeeId.trim().toLowerCase())) ||
            'Committee';

        const riskBand = gov?.PredictedQuorumRiskBand ?? null;
        if (riskBand === 'High' || riskBand === 'Critical') {
            atRiskCount++;
        }

        const agendaCount = agendaCountByMeeting.get(key) ?? 0;
        totalAgendaItems += agendaCount;

        const badge = resolveMeetingBadge(row.Status, riskBand);

        return {
            ID: row.ID,
            GovernanceID: gov?.ID ?? null,
            CommitteeID: committeeId,
            CommitteeName: committeeName,
            Name: stripMarkdownPreview(row.Name) || 'Untitled Meeting',
            Status: row.Status,
            StatusTone: badge.tone,
            StatusLabel: badge.label,
            IconName: badge.icon,
            ScheduleLabel: formatUpcomingCountdown(row.StartsAt, row.Status, nowMs),
            DateTimeLabel: formatMeetingDateTime(row.StartsAt),
            LocationLabel: resolveMeetingLocationLabel(row),
            AgendaCount: agendaCount,
            QuorumRiskBand: riskBand,
            HasExecutiveSession: gov?.HasExecutiveSession === true,
        };
    });

    const visible = mapped.slice(0, maxItems);
    const totalCount = mapped.length;
    const headerTone: CommitteesPrimitiveTone =
        inProgressCount > 0 ? 'success' : atRiskCount > 0 ? 'warning' : totalCount > 0 ? 'info' : 'neutral';
    const headerBadgeText =
        inProgressCount > 0
            ? `${inProgressCount} Live`
            : totalCount > 0
              ? `${totalCount} Upcoming`
              : 'None Scheduled';
    const nextCountdownLabel = visible[0]?.ScheduleLabel ?? 'None';

    return {
        HasLoadedOnce: input.hasLoadedOnce ?? true,
        TotalCount: totalCount,
        ScheduledCount: scheduledCount,
        InProgressCount: inProgressCount,
        AtRiskCount: atRiskCount,
        TotalAgendaItems: totalAgendaItems,
        NextCountdownLabel: nextCountdownLabel,
        ShowingCount: visible.length,
        HasOverflow: totalCount > visible.length,
        HeaderTone: headerTone,
        HeaderBadgeText: headerBadgeText,
        VisibleMeetings: visible,
    };
}

/**
 * Compiled Angular `BaseDashboardPart` widget displaying upcoming and in-progress
 * committee meetings across `home`, `dashboard`, `tray`, and `companion` surfaces
 * using MJ UI Primitives.
 */
@RegisterClass(BaseDashboardPart, COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS)
@Component({
    standalone: true,
    selector: 'committees-upcoming-meetings-widget',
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
                            <mj-icon Name="activity" Size="sm" Tone="info" [Decorative]="true" />
                            <h3 class="committees-widget-title">Upcoming Meetings</h3>
                        </div>
                        @if (!IsCompactSurface) {
                            <span class="committees-widget-subtitle">
                                Scheduled &amp; live committee sessions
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
                            aria-label="Refresh upcoming meetings"
                            [disabled]="IsLoading"
                            (click)="Refresh()"
                        >
                            <mj-icon Name="circle" Size="xs" [Decorative]="true" />
                        </button>
                    </div>
                </div>

                <div mjCardBody class="committees-widget-body">
                    @if (IsLoading && !Summary.HasLoadedOnce) {
                        <div class="committees-widget-skeleton-list" role="status" aria-label="Loading upcoming meetings">
                            <div class="committees-widget-skeleton-row"></div>
                            <div class="committees-widget-skeleton-row"></div>
                            <div class="committees-widget-skeleton-row"></div>
                        </div>
                    } @else {
                        <div class="committees-widget-kpi-grid">
                            <mj-stat-tile
                                Label="Upcoming"
                                [Value]="Summary.TotalCount"
                                IconName="activity"
                                [IconTone]="Summary.TotalCount > 0 ? 'info' : 'neutral'"
                                [Tone]="Summary.TotalCount > 0 ? 'info' : 'neutral'"
                                Size="sm"
                                Level="base"
                                Elevation="none"
                            />
                            <mj-stat-tile
                                Label="In Progress"
                                [Value]="Summary.InProgressCount"
                                IconName="check"
                                [IconTone]="Summary.InProgressCount > 0 ? 'success' : 'neutral'"
                                [Tone]="Summary.InProgressCount > 0 ? 'success' : 'neutral'"
                                Size="sm"
                                Level="base"
                                Elevation="none"
                            />
                            @if (!IsCompactSurface) {
                                <mj-stat-tile
                                    Label="Quorum Risk"
                                    [Value]="Summary.AtRiskCount"
                                    IconName="alert-triangle"
                                    [IconTone]="Summary.AtRiskCount > 0 ? 'warning' : 'neutral'"
                                    [Tone]="Summary.AtRiskCount > 0 ? 'warning' : 'neutral'"
                                    Size="sm"
                                    Level="base"
                                    Elevation="none"
                                />
                            }
                        </div>

                        <div class="committees-widget-metric-strip">
                            <mj-metric
                                Label="Next Session"
                                [Value]="Summary.NextCountdownLabel"
                                Density="xs"
                                [Tone]="Summary.InProgressCount > 0 ? 'success' : 'info'"
                            />
                            <mj-metric
                                Label="Agenda Items"
                                [Value]="Summary.TotalAgendaItems"
                                Density="xs"
                                Tone="neutral"
                            />
                        </div>

                        @if (Summary.VisibleMeetings.length === 0) {
                            <div class="committees-widget-state" role="status" data-testid="empty-state">
                                <mj-icon Name="info" Size="sm" Tone="neutral" [Decorative]="true" />
                                <span>No upcoming committee meetings scheduled.</span>
                            </div>
                        } @else {
                            <div class="committees-widget-list" role="list" aria-label="Upcoming committee meetings">
                                @for (item of Summary.VisibleMeetings; track item.ID) {
                                    <mj-row
                                        [Density]="IsCompactSurface ? 'sm' : 'md'"
                                        [Interactive]="true"
                                        [Tone]="item.StatusTone"
                                        (AfterSelect)="OnOpenMeeting(item)"
                                    >
                                        <span mjRowLeading>
                                            <mj-icon
                                                [Name]="item.IconName"
                                                Size="sm"
                                                [Tone]="item.StatusTone"
                                                [Decorative]="true"
                                            />
                                        </span>
                                        <div mjRowContent>
                                            <div class="committees-widget-row-primary">{{ item.Name }}</div>
                                            <div class="committees-widget-row-meta">
                                                {{ item.CommitteeName }} · {{ item.DateTimeLabel }} · {{ item.LocationLabel }}
                                            </div>
                                        </div>
                                        <span mjRowTrailing class="committees-widget-trailing-group">
                                            <mj-badge [Tone]="item.StatusTone" Variant="subtle" Size="xs" [Pill]="true">
                                                {{ item.StatusLabel }}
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
                        <span>Showing {{ Summary.ShowingCount }} of {{ Summary.TotalCount }} meetings</span>
                        <span>{{ Summary.TotalAgendaItems }} agenda items</span>
                    </div>
                }
            </mj-card>
        </mj-surface>
    `,
    styles: [COMMITTEES_WIDGET_SHARED_STYLES],
})
export class CommitteesUpcomingMeetingsWidgetComponent extends BaseCommitteesWidgetComponent {
    /** Canonical MJ P13 {@link CommitteesWidgetDiscoveryMetadata} descriptor. */
    public static readonly WidgetDiscoveryMetadata: CommitteesWidgetDiscoveryMetadata =
        COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA;

    @Input() public MaxItems: number = DEFAULT_UPCOMING_MEETINGS_MAX_ITEMS;
    @Input() public CommitteeID: string | null = null;

    public Summary: CommitteesUpcomingMeetingsSummary = ComputeUpcomingMeetingsSummary({
        meetings: [],
        governances: [],
        links: [],
        agendaItems: [],
        hasLoadedOnce: false,
    });

    public get EffectiveMaxItems(): number {
        return this.resolveMaxItems(DEFAULT_UPCOMING_MEETINGS_MAX_ITEMS, this.MaxItems, MAX_UPCOMING_MEETINGS_CAP);
    }

    public get EffectiveCommitteeFilterId(): string | null {
        const candidate = this.readSettingString('committeeId') ?? this.CommitteeID;
        return isValidUuid(candidate) ? candidate.trim() : null;
    }

    public Refresh(): void {
        void this.loadContent();
    }

    public OnOpenMeeting(item: CommitteesUpcomingMeetingItem): void {
        if (item.GovernanceID) {
            this.openEntityRecord(COMMITTEES_ENTITY_MEETING_GOVERNANCES, item.GovernanceID);
            return;
        }
        this.openEntityRecord(COMMITTEES_ENTITY_MEETINGS, item.ID);
    }

    private setEmptyState(): void {
        this.Summary = ComputeUpcomingMeetingsSummary({
            meetings: [],
            governances: [],
            links: [],
            agendaItems: [],
            hasLoadedOnce: true,
        });
        this.emitDataChanged(this.Summary);
        this.setLoading(false);
    }

    private async loadMeetingsByFilter(
        rv: RunView,
        currentUser: UserInfo,
        extraFilter: string,
        maxRows: number,
    ): Promise<UpcomingMeetingRow[]> {
        const meetingsRes = await rv.RunView<UpcomingMeetingRow>(
            {
                EntityName: COMMITTEES_ENTITY_MEETINGS,
                Fields: UPCOMING_MEETING_FIELDS,
                ExtraFilter: extraFilter,
                OrderBy: 'StartsAt ASC',
                MaxRows: maxRows,
                ResultType: 'simple',
            },
            currentUser,
        );
        if (!meetingsRes.Success) {
            throw new Error(meetingsRes.ErrorMessage || 'Failed to load upcoming meetings.');
        }
        return Array.isArray(meetingsRes.Results) ? meetingsRes.Results : [];
    }

    private async loadCommitteeScopedMeetings(
        rv: RunView,
        currentUser: UserInfo,
        committeeFilterId: string,
        fetchMaxRows: number,
        canReadGov: boolean,
        canReadLinks: boolean,
    ): Promise<{
        meetings: UpcomingMeetingRow[];
        governances: UpcomingMeetingGovernanceRow[];
        links: UpcomingMeetingLinkRow[];
    }> {
        const quotedCommitteeId = quoteUuidLiteral(committeeFilterId);
        const scopeQueries: RunViewParams[] = [];
        const scopeKinds: Array<'governances' | 'links'> = [];

        if (canReadGov) {
            scopeQueries.push({
                EntityName: COMMITTEES_ENTITY_MEETING_GOVERNANCES,
                Fields: MEETING_GOVERNANCE_FIELDS,
                ExtraFilter: `CommitteeID = ${quotedCommitteeId}`,
                ResultType: 'simple',
            });
            scopeKinds.push('governances');
        }
        if (canReadLinks) {
            scopeQueries.push({
                EntityName: COMMITTEES_ENTITY_MEETING_LINKS,
                Fields: MEETING_LINK_FIELDS,
                ExtraFilter: `EntityID = '${COMMITTEES_ENTITY_ID}' AND RecordID = ${quotedCommitteeId}`,
                ResultType: 'simple',
            });
            scopeKinds.push('links');
        }

        if (scopeQueries.length === 0) {
            return { meetings: [], governances: [], links: [] };
        }

        const governances: UpcomingMeetingGovernanceRow[] = [];
        const links: UpcomingMeetingLinkRow[] = [];
        const scopeResponses = await rv.RunViews(scopeQueries, currentUser);
        for (let i = 0; i < scopeResponses.length; i++) {
            const res = scopeResponses[i];
            if (!res.Success) {
                throw new Error(res.ErrorMessage || 'Failed to load meeting governance details.');
            }
            const kind = scopeKinds[i];
            const rows = Array.isArray(res.Results) ? res.Results : [];
            if (kind === 'governances') {
                governances.push(...(rows as UpcomingMeetingGovernanceRow[]));
            } else if (kind === 'links') {
                links.push(...(rows as UpcomingMeetingLinkRow[]));
            }
        }

        const scopedMeetingIds = [
            ...governances.map((g) => g.MeetingID),
            ...links.map((l) => l.MeetingID),
        ].filter((id): id is string => typeof id === 'string' && id.trim().length > 0);

        const scopedChunks = chunkIds(scopedMeetingIds, COMMITTEES_IN_FILTER_CHUNK_SIZE);
        if (scopedChunks.length === 0) {
            return { meetings: [], governances, links };
        }

        const meetings: UpcomingMeetingRow[] = [];
        if (scopedChunks.length === 1) {
            const extraFilter = `Status IN ('Scheduled', 'InProgress') AND ${buildIdInFilter('ID', scopedChunks[0])}`;
            meetings.push(...(await this.loadMeetingsByFilter(rv, currentUser, extraFilter, fetchMaxRows)));
        } else {
            const meetingQueries: RunViewParams[] = scopedChunks.map((chunk) => ({
                EntityName: COMMITTEES_ENTITY_MEETINGS,
                Fields: UPCOMING_MEETING_FIELDS,
                ExtraFilter: `Status IN ('Scheduled', 'InProgress') AND ${buildIdInFilter('ID', chunk)}`,
                OrderBy: 'StartsAt ASC',
                MaxRows: fetchMaxRows,
                ResultType: 'simple',
            }));
            const meetingResponses = await rv.RunViews<UpcomingMeetingRow>(meetingQueries, currentUser);
            for (const res of meetingResponses) {
                if (!res.Success) {
                    throw new Error(res.ErrorMessage || 'Failed to load upcoming meetings.');
                }
                meetings.push(...(Array.isArray(res.Results) ? res.Results : []));
            }
        }

        return { meetings, governances, links };
    }

    public async loadContent(): Promise<void> {
        const provider = this.resolveProvider();
        const currentUser = this.resolveCurrentUser(provider);
        // Fail closed when user context is absent — zero RunView calls.
        if (!provider || !currentUser) {
            this.setEmptyState();
            return;
        }

        if (!this.canReadEntity(provider, COMMITTEES_ENTITY_MEETINGS, currentUser)) {
            this.setEmptyState();
            return;
        }

        this.ErrorMessage = null;
        this.setLoading(true);

        try {
            const rv = RunView.FromMetadataProvider(provider);
            const maxItems = this.EffectiveMaxItems;
            const fetchMaxRows = Math.min(maxItems * 3, 60);
            const committeeFilterId = this.EffectiveCommitteeFilterId;

            const canReadGov = this.canReadEntity(provider, COMMITTEES_ENTITY_MEETING_GOVERNANCES, currentUser);
            const canReadLinks = this.canReadEntity(provider, COMMITTEES_ENTITY_MEETING_LINKS, currentUser);
            const canReadAgenda = this.canReadEntity(provider, COMMITTEES_ENTITY_MEETING_AGENDA_ITEMS, currentUser);

            let meetings: UpcomingMeetingRow[] = [];
            const governances: UpcomingMeetingGovernanceRow[] = [];
            const links: UpcomingMeetingLinkRow[] = [];
            const agendaItems: UpcomingMeetingAgendaRow[] = [];

            if (committeeFilterId) {
                const scoped = await this.loadCommitteeScopedMeetings(
                    rv,
                    currentUser,
                    committeeFilterId,
                    fetchMaxRows,
                    canReadGov,
                    canReadLinks,
                );
                meetings = scoped.meetings;
                governances.push(...scoped.governances);
                links.push(...scoped.links);
            } else {
                meetings = await this.loadMeetingsByFilter(
                    rv,
                    currentUser,
                    "Status IN ('Scheduled', 'InProgress')",
                    fetchMaxRows,
                );
            }

            const meetingIds = meetings.map((m) => m.ID).filter((id) => typeof id === 'string' && id.trim().length > 0);
            const returnedMeetingIdSet = new Set(meetingIds.map((id) => id.trim().toLowerCase()));

            if (meetingIds.length > 0) {
                const chunks = chunkIds(meetingIds, COMMITTEES_IN_FILTER_CHUNK_SIZE);
                const batchQueries: RunViewParams[] = [];
                const batchKinds: Array<'governances' | 'links' | 'agenda'> = [];

                for (const chunk of chunks) {
                    const meetingInFilter = buildIdInFilter('MeetingID', chunk);
                    if (!committeeFilterId && canReadGov) {
                        batchQueries.push({
                            EntityName: COMMITTEES_ENTITY_MEETING_GOVERNANCES,
                            Fields: MEETING_GOVERNANCE_FIELDS,
                            ExtraFilter: meetingInFilter,
                            ResultType: 'simple',
                        });
                        batchKinds.push('governances');
                    }
                    if (!committeeFilterId && canReadLinks) {
                        batchQueries.push({
                            EntityName: COMMITTEES_ENTITY_MEETING_LINKS,
                            Fields: MEETING_LINK_FIELDS,
                            ExtraFilter: `EntityID = '${COMMITTEES_ENTITY_ID}' AND ${meetingInFilter}`,
                            ResultType: 'simple',
                        });
                        batchKinds.push('links');
                    }
                    if (canReadAgenda) {
                        batchQueries.push({
                            EntityName: COMMITTEES_ENTITY_MEETING_AGENDA_ITEMS,
                            Fields: AGENDA_ITEM_FIELDS,
                            ExtraFilter: meetingInFilter,
                            ResultType: 'simple',
                        });
                        batchKinds.push('agenda');
                    }
                }

                if (batchQueries.length > 0) {
                    const batchResponses = await rv.RunViews(batchQueries, currentUser);
                    for (let i = 0; i < batchResponses.length; i++) {
                        const res = batchResponses[i];
                        if (!res.Success) {
                            throw new Error(res.ErrorMessage || 'Failed to load meeting governance details.');
                        }
                        const kind = batchKinds[i];
                        const rows = Array.isArray(res.Results) ? res.Results : [];
                        if (kind === 'governances') {
                            governances.push(...(rows as UpcomingMeetingGovernanceRow[]));
                        } else if (kind === 'links') {
                            links.push(...(rows as UpcomingMeetingLinkRow[]));
                        } else if (kind === 'agenda') {
                            agendaItems.push(...(rows as UpcomingMeetingAgendaRow[]));
                        }
                    }
                }
            }

            const committeeNamesById = new Map<string, string>();
            for (const gov of governances) {
                if (gov.CommitteeID && gov.Committee) {
                    committeeNamesById.set(gov.CommitteeID.trim().toLowerCase(), gov.Committee);
                }
            }

            const missingCommitteeIds =
                meetingIds.length === 0
                    ? []
                    : links
                          .filter(
                              (l) =>
                                  typeof l.MeetingID === 'string' &&
                                  returnedMeetingIdSet.has(l.MeetingID.trim().toLowerCase()),
                          )
                          .map((l) => l.RecordID)
                          .filter((id) => isValidUuid(id) && !committeeNamesById.has(id.trim().toLowerCase()));

            if (
                missingCommitteeIds.length > 0 &&
                this.canReadEntity(provider, COMMITTEES_ENTITY_COMMITTEES, currentUser)
            ) {
                const committeeChunks = chunkIds(missingCommitteeIds, COMMITTEES_IN_FILTER_CHUNK_SIZE);
                const committeeQueries: RunViewParams[] = committeeChunks.map((chunk) => ({
                    EntityName: COMMITTEES_ENTITY_COMMITTEES,
                    Fields: COMMITTEE_NAME_FIELDS,
                    ExtraFilter: buildIdInFilter('ID', chunk),
                    ResultType: 'simple',
                }));
                const committeeResponses = await rv.RunViews<UpcomingMeetingCommitteeRow>(
                    committeeQueries,
                    currentUser,
                );
                for (const res of committeeResponses) {
                    if (!res.Success) {
                        throw new Error(res.ErrorMessage || 'Failed to load committee names.');
                    }
                    for (const c of res.Results ?? []) {
                        committeeNamesById.set(c.ID.trim().toLowerCase(), c.Name);
                    }
                }
            }

            if (this.isDestroyed) return;
            this.Summary = ComputeUpcomingMeetingsSummary({
                meetings,
                governances,
                links,
                agendaItems,
                committeeNamesById,
                committeeFilterId: this.EffectiveCommitteeFilterId,
                maxItems,
                hasLoadedOnce: true,
            });
            this.emitDataChanged(this.Summary);
        } catch (err) {
            LogError('CommitteesUpcomingMeetingsWidget: load meetings', null, err);
            if (this.isDestroyed) return;
            this.Summary = ComputeUpcomingMeetingsSummary({
                meetings: [],
                governances: [],
                links: [],
                agendaItems: [],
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
 * Tree-shaking retention helper ensuring `@RegisterClass(BaseDashboardPart, 'CommitteesUpcomingMeetingsWidget')`
 * stays live in client bundles.
 */
export function LoadCommitteesUpcomingMeetingsWidget(): void {
    void CommitteesUpcomingMeetingsWidgetComponent;
}
