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
import { TERM_EXPIRY_WINDOW_DAYS } from '@mj-biz-apps/committees-core';
import type {
    mjBizAppsCommitteesCommitteeEntity,
    mjBizAppsCommitteesMinuteEntity,
    mjBizAppsCommitteesTermEntity,
} from '@mj-biz-apps/committees-entities';
import type { mjBizAppsTasksTaskEntity } from '@mj-biz-apps/tasks-entities';
import {
    BaseCommitteesWidgetComponent,
    BuildUuidInFilters,
    COMMITTEES_ENTITY_ID,
    COMMITTEES_SOURCE_APP,
    COMMITTEES_WIDGET_CATEGORY,
    CanReadWidgetEntity,
    ClampBoundedInteger,
    DEFAULT_WIDGET_MAX_ITEMS,
    ENTITY_COMMITTEES,
    ENTITY_MEETING_LINKS,
    ENTITY_MEMBERSHIPS,
    ENTITY_MINUTES,
    ENTITY_TASKS,
    ENTITY_TASK_LINKS,
    ENTITY_TERMS,
    MAX_SCOPED_FETCH_ROWS,
    MAX_WIDGET_ITEMS_CAP,
    ResolveScopedCommittees,
    StripWidgetMarkdown,
    type CommitteesPrimitiveTone,
    type CommitteesWidgetDiscoveryMetadata,
    type CommitteesWidgetSettingsSchema,
    type CommitteesWidgetSurface,
} from './committees-widget-shared';

/** Registered `BaseDashboardPart` ClassFactory key for {@link CommitteesCommandCenterStatsWidgetComponent}. */
export const COMMITTEES_COMMAND_CENTER_STATS_WIDGET_CLASS = 'CommitteesCommandCenterStatsWidget' as const;

/** Canonical supported surfaces for {@link CommitteesCommandCenterStatsWidgetComponent}. */
export const COMMITTEES_COMMAND_CENTER_STATS_SUPPORTED_SURFACES: readonly CommitteesWidgetSurface[] = [
    'home',
    'dashboard',
    'desktop-widget',
];

const MS_PER_DAY = 86_400_000;

/** Explicit `Fields` requested from `Committees: Committees` (`ResultType: 'simple'`). */
export const COMMAND_CENTER_STATS_COMMITTEE_FIELDS = [
    'ID',
    'Name',
    'Status',
    '__mj_CreatedAt',
] as const;

/** Narrow projected row for `Committees: Committees`. */
export interface CommandCenterCommitteeRow {
    readonly ID: string;
    readonly Name: string;
    readonly Status: mjBizAppsCommitteesCommitteeEntity['Status'];
    readonly __mj_CreatedAt?: Date | string | null;
}

/** Narrow projected row for `Committees: Terms`. */
export interface CommandCenterTermRow {
    readonly ID: string;
    readonly ParentID?: string | null;
    readonly Status: mjBizAppsCommitteesTermEntity['Status'];
    readonly PlannedCloseAt?: Date | string | null;
    readonly ClosedAt?: Date | string | null;
}

/** Narrow projected row for `Committees: Memberships`. */
export interface CommandCenterMembershipRow {
    readonly ID: string;
    readonly TermID: string;
    readonly PersonID: string;
}

/** Narrow projected row for `MJ_BizApps_Tasks: Task Links`. */
export interface CommandCenterTaskLinkRow {
    readonly TaskID: string;
    readonly RecordID: string;
}

/** Narrow projected row for `MJ_BizApps_Tasks: Tasks`. */
export interface CommandCenterTaskRow {
    readonly ID: string;
    readonly Status: mjBizAppsTasksTaskEntity['Status'];
    readonly DueAt?: Date | string | null;
}

/** Narrow projected row for `MJ_BizApps_Tasks: Meeting Links`. */
export interface CommandCenterMeetingLinkRow {
    readonly MeetingID: string | null;
    readonly RecordID: string;
}

/** Narrow projected row for `Committees: Minutes`. */
export interface CommandCenterMinuteRow {
    readonly ID: string;
    readonly MeetingID?: string | null;
    readonly ApprovalStatus: mjBizAppsCommitteesMinuteEntity['ApprovalStatus'];
}

/** Spotlight row for a committee with an expiring term. */
export interface ExpiringTermSpotlightItem {
    readonly CommitteeID: string;
    readonly CommitteeName: string;
    readonly DaysRemaining: number;
    readonly ExpiryLabel: string;
    readonly Tone: CommitteesPrimitiveTone;
}

/** Input accepted by {@link BuildCommandCenterStatsSummary}. */
export interface CommandCenterStatsComputationInput {
    readonly committees: readonly CommandCenterCommitteeRow[];
    readonly terms?: readonly CommandCenterTermRow[];
    readonly memberships?: readonly CommandCenterMembershipRow[];
    readonly taskLinks?: readonly CommandCenterTaskLinkRow[];
    readonly tasks?: readonly CommandCenterTaskRow[];
    readonly meetingLinks?: readonly CommandCenterMeetingLinkRow[];
    readonly minutes?: readonly CommandCenterMinuteRow[];
    readonly maxItems?: number;
    readonly nowMs?: number;
    readonly hasLoadedOnce?: boolean;
}

/** Deterministic view model rendered by {@link CommitteesCommandCenterStatsWidgetComponent}. */
export interface CommitteesCommandCenterStatsSummary {
    readonly HasLoadedOnce: boolean;
    readonly TotalCommittees: number;
    readonly ActiveCommittees: number;
    readonly NewThisYear: number;
    readonly ServingMembers: number;
    readonly TotalSeats: number;
    readonly TermsExpiringSoon: number;
    readonly NearestExpiryLabel: string | null;
    readonly OpenActions: number;
    readonly OverdueActions: number;
    readonly OldestOverdueDays: number;
    readonly PendingMinutes: number;
    readonly StatusTone: CommitteesPrimitiveTone;
    readonly StatusLabel: string;
    readonly ExpiringCommittees: readonly ExpiringTermSpotlightItem[];
}

const COMMAND_CENTER_STATS_SETTINGS_SCHEMA: CommitteesWidgetSettingsSchema = {
    type: 'object',
    title: 'Governance Portfolio Stats Settings',
    properties: {
        committeeId: {
            type: 'string',
            title: 'Committee ID',
            description: 'Optional Committee UUID to scope portfolio KPIs.',
        },
        maxItems: {
            type: 'integer',
            title: 'Maximum Renewal Alerts Shown',
            description: 'Caps the number of expiring-term spotlight rows displayed.',
            minimum: 1,
            maximum: MAX_WIDGET_ITEMS_CAP,
            default: DEFAULT_WIDGET_MAX_ITEMS,
        },
    },
    additionalProperties: false,
};

const BASE_COMMAND_CENTER_STATS_DISCOVERY = BuildWidgetDiscoveryFromCompiledClass(
    COMMITTEES_COMMAND_CENTER_STATS_WIDGET_CLASS,
    {
        Name: COMMITTEES_COMMAND_CENTER_STATS_WIDGET_CLASS,
        Title: 'Governance Portfolio Stats',
        Description:
            'Executive governance KPIs covering active committees, serving members, expiring terms, and overdue actions.',
        Icon: 'fa-solid fa-chart-simple',
        SupportedSurfaces: COMMITTEES_COMMAND_CENTER_STATS_SUPPORTED_SURFACES,
        DefaultSizeClass: 'md',
        DefaultColSpan: 6,
        DefaultRowSpan: 2,
        Properties: [
            {
                name: 'committeeId',
                type: 'string',
                required: false,
                description: 'Optional Committee UUID to filter portfolio KPIs.',
            },
            {
                name: 'maxItems',
                type: 'number',
                required: false,
                defaultValue: DEFAULT_WIDGET_MAX_ITEMS,
                description: 'Maximum number of renewal alert rows shown.',
            },
        ],
        SettingsSchema: COMMAND_CENTER_STATS_SETTINGS_SCHEMA,
    },
);

/** Canonical WidgetDiscoveryMetadata descriptor for {@link CommitteesCommandCenterStatsWidgetComponent}. */
export const COMMITTEES_COMMAND_CENTER_STATS_WIDGET_METADATA: CommitteesWidgetDiscoveryMetadata = {
    ...BASE_COMMAND_CENTER_STATS_DISCOVERY,
    id: COMMITTEES_COMMAND_CENTER_STATS_WIDGET_CLASS,
    title: 'Governance Portfolio Stats',
    description:
        'Executive governance KPIs covering active committees, serving members, expiring terms, and overdue actions.',
    category: COMMITTEES_WIDGET_CATEGORY,
    icon: 'fa-solid fa-chart-simple',
    kind: 'compiled-angular',
    classRegistrationKey: COMMITTEES_COMMAND_CENTER_STATS_WIDGET_CLASS,
    supportedSurfaces: COMMITTEES_COMMAND_CENTER_STATS_SUPPORTED_SURFACES,
    defaultSizeClass: 'md',
    defaultSpan: {
        colSpan: 6,
        rowSpan: 2,
    },
    sourceApp: COMMITTEES_SOURCE_APP,
};

function parseMs(raw: Date | string | null | undefined): number | null {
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

function formatShortUtcDate(ms: number): string {
    return new Date(ms).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
    });
}

/**
 * Pure deterministic summary computation for {@link CommitteesCommandCenterStatsWidgetComponent}.
 */
export function BuildCommandCenterStatsSummary(
    input: CommandCenterStatsComputationInput,
): CommitteesCommandCenterStatsSummary {
    const maxItems = ClampBoundedInteger(
        input.maxItems,
        DEFAULT_WIDGET_MAX_ITEMS,
        1,
        MAX_WIDGET_ITEMS_CAP,
    );
    const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
    const yearStartMs = Date.UTC(new Date(nowMs).getUTCFullYear(), 0, 1);

    const committeeNamesById = new Map<string, string>();
    let activeCommittees = 0;
    let newThisYear = 0;
    for (const c of input.committees) {
        committeeNamesById.set(c.ID.trim().toLowerCase(), StripWidgetMarkdown(c.Name, 80) || 'Committee');
        if (c.Status === 'Active') activeCommittees += 1;
        const createdMs = parseMs(c.__mj_CreatedAt);
        if (createdMs !== null && createdMs >= yearStartMs) newThisYear += 1;
    }

    const activeTermIds = new Set<string>();
    const termsByCommittee = new Map<string, CommandCenterTermRow[]>();
    for (const t of input.terms ?? []) {
        const commKey = t.ParentID?.trim().toLowerCase();
        if (!commKey) continue;
        if (t.Status === 'Active') {
            activeTermIds.add(t.ID.trim().toLowerCase());
        }
        const list = termsByCommittee.get(commKey) ?? [];
        list.push(t);
        termsByCommittee.set(commKey, list);
    }

    const servingPeople = new Set<string>();
    let totalSeats = 0;
    for (const m of input.memberships ?? []) {
        totalSeats += 1;
        if (activeTermIds.has(m.TermID.trim().toLowerCase())) {
            servingPeople.add(m.PersonID.trim().toLowerCase());
        }
    }

    const expiringItems: Array<ExpiringTermSpotlightItem & { readonly endMs: number }> = [];
    for (const c of input.committees) {
        const commKey = c.ID.trim().toLowerCase();
        const commTerms = termsByCommittee.get(commKey) ?? [];
        const activeTerms = commTerms.filter((t) => t.Status === 'Active');
        const hasStaged = commTerms.some((t) => t.Status === 'Upcoming');
        if (activeTerms.length === 0 || hasStaged) continue;

        let latestEndMs = -Infinity;
        for (const t of activeTerms) {
            const endMs = parseMs(t.ClosedAt ?? t.PlannedCloseAt) ?? Number.MAX_SAFE_INTEGER;
            if (endMs > latestEndMs) latestEndMs = endMs;
        }
        if (latestEndMs === Number.MAX_SAFE_INTEGER || !Number.isFinite(latestEndMs)) continue;
        const daysRemaining = Math.ceil((latestEndMs - nowMs) / MS_PER_DAY);
        if (daysRemaining >= 0 && daysRemaining <= TERM_EXPIRY_WINDOW_DAYS) {
            expiringItems.push({
                CommitteeID: c.ID,
                CommitteeName: committeeNamesById.get(commKey) ?? 'Committee',
                DaysRemaining: daysRemaining,
                ExpiryLabel: `Ends ${formatShortUtcDate(latestEndMs)} · ${daysRemaining}d`,
                Tone: daysRemaining <= 30 ? 'error' : 'warning',
                endMs: latestEndMs,
            });
        }
    }
    expiringItems.sort((a, b) => a.endMs - b.endMs || a.CommitteeName.localeCompare(b.CommitteeName));

    const openTaskIds = new Set<string>();
    let overdueActions = 0;
    let oldestOverdueDays = 0;
    const allowedTaskIds = new Set((input.taskLinks ?? []).map((l) => l.TaskID.trim().toLowerCase()));
    const hasTaskLinks = input.taskLinks !== undefined;
    for (const task of input.tasks ?? []) {
        const taskKey = task.ID.trim().toLowerCase();
        if (hasTaskLinks && !allowedTaskIds.has(taskKey)) continue;
        if (task.Status !== 'Open' && task.Status !== 'InProgress') continue;
        if (openTaskIds.has(taskKey)) continue;
        openTaskIds.add(taskKey);
        const dueMs = parseMs(task.DueAt);
        if (dueMs !== null && dueMs < nowMs) {
            overdueActions += 1;
            const days = Math.floor((nowMs - dueMs) / MS_PER_DAY);
            if (days > oldestOverdueDays) oldestOverdueDays = days;
        }
    }

    const allowedMeetingIds = new Set(
        (input.meetingLinks ?? []).map((l) => (l.MeetingID ?? '').trim().toLowerCase()).filter(Boolean),
    );
    const hasMeetingLinks = input.meetingLinks !== undefined;
    let pendingMinutes = 0;
    for (const minute of input.minutes ?? []) {
        if (minute.ApprovalStatus !== 'Draft' && minute.ApprovalStatus !== 'PendingApproval') continue;
        const meetingKey = minute.MeetingID?.trim().toLowerCase() ?? '';
        if (hasMeetingLinks && (!meetingKey || !allowedMeetingIds.has(meetingKey))) continue;
        pendingMinutes += 1;
    }

    const nearestExpiryLabel = expiringItems.length > 0 ? formatShortUtcDate(expiringItems[0].endMs) : null;
    let statusTone: CommitteesPrimitiveTone = 'neutral';
    let statusLabel = 'No data';
    if (overdueActions > 0) {
        statusTone = 'error';
        statusLabel = `${overdueActions} overdue`;
    } else if (expiringItems.length > 0 || pendingMinutes > 0) {
        statusTone = 'warning';
        statusLabel = expiringItems.length > 0 ? 'Renewal season' : `${pendingMinutes} minutes pending`;
    } else if (input.committees.length > 0) {
        statusTone = 'success';
        statusLabel = 'All current';
    }

    return {
        HasLoadedOnce: input.hasLoadedOnce ?? true,
        TotalCommittees: input.committees.length,
        ActiveCommittees: activeCommittees,
        NewThisYear: newThisYear,
        ServingMembers: servingPeople.size,
        TotalSeats: totalSeats,
        TermsExpiringSoon: expiringItems.length,
        NearestExpiryLabel: nearestExpiryLabel,
        OpenActions: openTaskIds.size,
        OverdueActions: overdueActions,
        OldestOverdueDays: oldestOverdueDays,
        PendingMinutes: pendingMinutes,
        StatusTone: statusTone,
        StatusLabel: statusLabel,
        ExpiringCommittees: expiringItems.slice(0, maxItems).map(({ endMs: _endMs, ...rest }) => rest),
    };
}

/**
 * Standalone compiled Angular `BaseDashboardPart` widget presenting Command Center portfolio KPIs
 * across `home`, `dashboard`, and `desktop-widget` surfaces using
 * `@memberjunction/ui-primitives-core/angular` exclusively.
 */
@RegisterClass(BaseDashboardPart, COMMITTEES_COMMAND_CENTER_STATS_WIDGET_CLASS)
@Component({
    standalone: true,
    selector: 'committees-command-center-stats-widget',
    templateUrl: './committees-command-center-stats-widget.component.html',
    styleUrls: ['./committees-command-center-stats-widget.component.css'],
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
export class CommitteesCommandCenterStatsWidgetComponent extends BaseCommitteesWidgetComponent {
    /** Canonical WidgetDiscoveryMetadata descriptor. */
    public static readonly WidgetDiscoveryMetadata: CommitteesWidgetDiscoveryMetadata =
        COMMITTEES_COMMAND_CENTER_STATS_WIDGET_METADATA;

    public Summary: CommitteesCommandCenterStatsSummary = BuildCommandCenterStatsSummary({
        committees: [],
        hasLoadedOnce: false,
    });

    public HasResolvedScope = false;

    protected override get widgetClassKey(): string {
        return COMMITTEES_COMMAND_CENTER_STATS_WIDGET_CLASS;
    }

    protected override get defaultSettingsSchema(): CommitteesWidgetSettingsSchema {
        return COMMAND_CENTER_STATS_SETTINGS_SCHEMA;
    }

    public async loadContent(): Promise<void> {
        const requestId = ++this.activeRequestId;
        const maxItems = this.EffectiveMaxItems;
        this.ErrorMessage = null;

        const scope = this.resolveCurrentScope();
        if (!scope.Valid) {
            this.HasResolvedScope = false;
            this.Summary = BuildCommandCenterStatsSummary({ committees: [], maxItems, hasLoadedOnce: true });
            this.IsLoading = false;
            this.cdr.markForCheck();
            return;
        }

        const provider = this.ProviderToUse;
        if (!provider || !CanReadWidgetEntity(provider, ENTITY_COMMITTEES)) {
            this.HasResolvedScope = false;
            this.Summary = BuildCommandCenterStatsSummary({ committees: [], maxItems, hasLoadedOnce: true });
            this.IsLoading = false;
            this.cdr.markForCheck();
            return;
        }

        this.IsLoading = true;
        this.cdr.markForCheck();

        try {
            const rv = RunView.FromMetadataProvider(provider);
            const scopeRes = await ResolveScopedCommittees(
                'CommitteesCommandCenterStatsWidget.loadContent',
                provider,
                rv,
                scope,
            );
            if (requestId !== this.activeRequestId) return;

            if (scopeRes.Failed) {
                this.HasResolvedScope = false;
                this.ErrorMessage = scopeRes.ErrorMessage ?? 'Unable to resolve committee scope.';
                this.Summary = BuildCommandCenterStatsSummary({ committees: [], maxItems, hasLoadedOnce: true });
                return;
            }

            if (scopeRes.CommitteeIds.length === 0) {
                this.HasResolvedScope = false;
                this.Summary = BuildCommandCenterStatsSummary({ committees: [], maxItems, hasLoadedOnce: true });
                return;
            }

            this.HasResolvedScope = true;
            const stage1Queries: RunViewParams[] = [];
            const commIndices: number[] = [];
            for (const filter of BuildUuidInFilters('ID', scopeRes.CommitteeIds)) {
                commIndices.push(
                    stage1Queries.push({
                        EntityName: ENTITY_COMMITTEES,
                        ExtraFilter: filter,
                        Fields: [...COMMAND_CENTER_STATS_COMMITTEE_FIELDS],
                        MaxRows: MAX_SCOPED_FETCH_ROWS,
                        ResultType: 'simple',
                    }) - 1,
                );
            }

            const termIndices: number[] = [];
            if (CanReadWidgetEntity(provider, ENTITY_TERMS)) {
                for (const filter of BuildUuidInFilters('ParentID', scopeRes.CommitteeIds)) {
                    termIndices.push(
                        stage1Queries.push({
                            EntityName: ENTITY_TERMS,
                            ExtraFilter: filter,
                            Fields: ['ID', 'ParentID', 'Status', 'PlannedCloseAt', 'ClosedAt'],
                            MaxRows: MAX_SCOPED_FETCH_ROWS,
                            ResultType: 'simple',
                        }) - 1,
                    );
                }
            }

            const taskLinkIndices: number[] = [];
            if (CanReadWidgetEntity(provider, ENTITY_TASK_LINKS)) {
                for (const filter of BuildUuidInFilters('RecordID', scopeRes.CommitteeIds)) {
                    taskLinkIndices.push(
                        stage1Queries.push({
                            EntityName: ENTITY_TASK_LINKS,
                            ExtraFilter: `EntityID = '${COMMITTEES_ENTITY_ID}' AND ${filter}`,
                            Fields: ['TaskID', 'RecordID'],
                            MaxRows: MAX_SCOPED_FETCH_ROWS,
                            ResultType: 'simple',
                        }) - 1,
                    );
                }
            }

            const meetingLinkIndices: number[] = [];
            if (CanReadWidgetEntity(provider, ENTITY_MEETING_LINKS)) {
                for (const filter of BuildUuidInFilters('RecordID', scopeRes.CommitteeIds)) {
                    meetingLinkIndices.push(
                        stage1Queries.push({
                            EntityName: ENTITY_MEETING_LINKS,
                            ExtraFilter: `EntityID = '${COMMITTEES_ENTITY_ID}' AND ${filter}`,
                            Fields: ['MeetingID', 'RecordID'],
                            MaxRows: MAX_SCOPED_FETCH_ROWS,
                            ResultType: 'simple',
                        }) - 1,
                    );
                }
            }

            const stage1Results = await rv.RunViews(stage1Queries, provider.CurrentUser);
            if (requestId !== this.activeRequestId) return;

            const committees: CommandCenterCommitteeRow[] = [];
            for (const idx of commIndices) {
                const res = stage1Results[idx];
                if (!res?.Success) {
                    const msg = res?.ErrorMessage || 'Failed to load portfolio committees.';
                    LogError('CommitteesCommandCenterStatsWidget.loadContent', undefined, msg);
                    this.ErrorMessage = msg;
                    this.Summary = BuildCommandCenterStatsSummary({ committees: [], maxItems, hasLoadedOnce: true });
                    return;
                }
                committees.push(...((res.Results ?? []) as CommandCenterCommitteeRow[]));
            }

            const terms: CommandCenterTermRow[] = [];
            for (const idx of termIndices) {
                const res = stage1Results[idx];
                if (res?.Success) terms.push(...((res.Results ?? []) as CommandCenterTermRow[]));
            }

            const taskLinks: CommandCenterTaskLinkRow[] = [];
            for (const idx of taskLinkIndices) {
                const res = stage1Results[idx];
                if (res?.Success) taskLinks.push(...((res.Results ?? []) as CommandCenterTaskLinkRow[]));
            }

            const meetingLinks: CommandCenterMeetingLinkRow[] = [];
            for (const idx of meetingLinkIndices) {
                const res = stage1Results[idx];
                if (res?.Success) meetingLinks.push(...((res.Results ?? []) as CommandCenterMeetingLinkRow[]));
            }

            const stage2Queries: RunViewParams[] = [];
            const memIndices: number[] = [];
            if (terms.length > 0 && CanReadWidgetEntity(provider, ENTITY_MEMBERSHIPS)) {
                for (const filter of BuildUuidInFilters(
                    'TermID',
                    terms.map((t) => t.ID),
                )) {
                    memIndices.push(
                        stage2Queries.push({
                            EntityName: ENTITY_MEMBERSHIPS,
                            ExtraFilter: `${filter} AND Status = 'Active'`,
                            Fields: ['ID', 'TermID', 'PersonID'],
                            MaxRows: MAX_SCOPED_FETCH_ROWS,
                            ResultType: 'simple',
                        }) - 1,
                    );
                }
            }

            const taskIndices: number[] = [];
            if (taskLinks.length > 0 && CanReadWidgetEntity(provider, ENTITY_TASKS)) {
                for (const filter of BuildUuidInFilters(
                    'ID',
                    taskLinks.map((l) => l.TaskID),
                )) {
                    taskIndices.push(
                        stage2Queries.push({
                            EntityName: ENTITY_TASKS,
                            ExtraFilter: `${filter} AND Status IN ('Open', 'InProgress')`,
                            Fields: ['ID', 'Status', 'DueAt'],
                            MaxRows: MAX_SCOPED_FETCH_ROWS,
                            ResultType: 'simple',
                        }) - 1,
                    );
                }
            }

            const minuteIndices: number[] = [];
            const meetingIds = meetingLinks.map((l) => l.MeetingID ?? '');
            if (meetingIds.length > 0 && CanReadWidgetEntity(provider, ENTITY_MINUTES)) {
                for (const filter of BuildUuidInFilters('MeetingID', meetingIds)) {
                    minuteIndices.push(
                        stage2Queries.push({
                            EntityName: ENTITY_MINUTES,
                            ExtraFilter: `${filter} AND ApprovalStatus IN ('Draft', 'PendingApproval')`,
                            Fields: ['ID', 'MeetingID', 'ApprovalStatus'],
                            MaxRows: MAX_SCOPED_FETCH_ROWS,
                            ResultType: 'simple',
                        }) - 1,
                    );
                }
            }

            const memberships: CommandCenterMembershipRow[] = [];
            const tasks: CommandCenterTaskRow[] = [];
            const minutes: CommandCenterMinuteRow[] = [];

            if (stage2Queries.length > 0) {
                const stage2Results = await rv.RunViews(stage2Queries, provider.CurrentUser);
                if (requestId !== this.activeRequestId) return;

                for (const idx of memIndices) {
                    const res = stage2Results[idx];
                    if (res?.Success) memberships.push(...((res.Results ?? []) as CommandCenterMembershipRow[]));
                }
                for (const idx of taskIndices) {
                    const res = stage2Results[idx];
                    if (res?.Success) tasks.push(...((res.Results ?? []) as CommandCenterTaskRow[]));
                }
                for (const idx of minuteIndices) {
                    const res = stage2Results[idx];
                    if (res?.Success) minutes.push(...((res.Results ?? []) as CommandCenterMinuteRow[]));
                }
            }

            this.Summary = BuildCommandCenterStatsSummary({
                committees,
                terms,
                memberships,
                taskLinks,
                tasks,
                meetingLinks,
                minutes,
                maxItems,
                hasLoadedOnce: true,
            });
        } catch (err) {
            if (requestId !== this.activeRequestId) return;
            const msg = err instanceof Error ? err.message : 'Unable to load portfolio stats.';
            LogError('CommitteesCommandCenterStatsWidget.loadContent', undefined, err);
            this.ErrorMessage = msg;
            this.Summary = BuildCommandCenterStatsSummary({ committees: [], maxItems, hasLoadedOnce: true });
        } finally {
            if (requestId === this.activeRequestId) {
                this.IsLoading = false;
                this.cdr.markForCheck();
            }
        }
    }

    public OnOpenCommittee(item: ExpiringTermSpotlightItem): void {
        void this.onOpenRecord({
            entityName: ENTITY_COMMITTEES,
            primaryKey: [{ fieldName: 'ID', value: item.CommitteeID }],
            openMode: 'default',
        });
    }
}
