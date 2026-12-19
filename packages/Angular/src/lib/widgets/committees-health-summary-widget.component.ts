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
import {
    ACTION_ERROR_THRESHOLD,
    MINUTES_AGE_CALLOUT_DAYS,
    TERM_EXPIRY_WINDOW_DAYS,
    type HealthLevel,
} from '@mj-biz-apps/committees-core';
import type {
    mjBizAppsCommitteesCommitteeEntity,
    mjBizAppsCommitteesMeetingGovernanceEntity,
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
    ENTITY_MEETING_GOVERNANCES,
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
    type CommitteesPrimitiveIconName,
    type CommitteesPrimitiveTone,
    type CommitteesWidgetDiscoveryMetadata,
    type CommitteesWidgetSettingsSchema,
    type CommitteesWidgetSurface,
} from './committees-widget-shared';

/** Registered `BaseDashboardPart` ClassFactory key for {@link CommitteesHealthSummaryWidgetComponent}. */
export const COMMITTEES_HEALTH_SUMMARY_WIDGET_CLASS = 'CommitteesHealthSummaryWidget' as const;

/** Canonical supported surfaces for {@link CommitteesHealthSummaryWidgetComponent}. */
export const COMMITTEES_HEALTH_SUMMARY_SUPPORTED_SURFACES: readonly CommitteesWidgetSurface[] = [
    'home',
    'dashboard',
];

const MS_PER_DAY = 86_400_000;

/** Explicit `Fields` requested from `Committees: Committees` (`ResultType: 'simple'`). */
export const HEALTH_SUMMARY_COMMITTEE_FIELDS = ['ID', 'Name', 'Type', 'Status'] as const;

/** Narrow projected row for `Committees: Committees`. */
export interface HealthSummaryCommitteeRow {
    readonly ID: string;
    readonly Name: string;
    readonly Type?: string | null;
    readonly Status: mjBizAppsCommitteesCommitteeEntity['Status'];
}

/** Narrow projected row for `Committees: Terms`. */
export interface HealthSummaryTermRow {
    readonly ID: string;
    readonly ParentID?: string | null;
    readonly Status: mjBizAppsCommitteesTermEntity['Status'];
    readonly StartedAt?: Date | string | null;
    readonly PlannedCloseAt?: Date | string | null;
    readonly ClosedAt?: Date | string | null;
}

/** Narrow projected row for `Committees: Memberships`. */
export interface HealthSummaryMembershipRow {
    readonly ID: string;
    readonly TermID: string;
    readonly PersonID: string;
    readonly Role?: string | null;
}

/** Narrow projected row for `Committees: Meeting Governances`. */
export interface HealthSummaryGovernanceRow {
    readonly MeetingID: string;
    readonly CommitteeID: string;
    readonly PredictedQuorumRiskBand?: mjBizAppsCommitteesMeetingGovernanceEntity['PredictedQuorumRiskBand'];
}

/** Narrow projected row for `MJ_BizApps_Tasks: Meeting Links`. */
export interface HealthSummaryMeetingLinkRow {
    readonly MeetingID: string | null;
    readonly RecordID: string;
}

/** Narrow projected row for `Committees: Minutes`. */
export interface HealthSummaryMinuteRow {
    readonly ID: string;
    readonly MeetingID?: string | null;
    readonly ApprovalStatus: mjBizAppsCommitteesMinuteEntity['ApprovalStatus'];
    readonly __mj_CreatedAt?: Date | string | null;
}

/** Narrow projected row for `MJ_BizApps_Tasks: Task Links`. */
export interface HealthSummaryTaskLinkRow {
    readonly TaskID: string;
    readonly RecordID: string;
}

/** Narrow projected row for `MJ_BizApps_Tasks: Tasks`. */
export interface HealthSummaryTaskRow {
    readonly ID: string;
    readonly Status: mjBizAppsTasksTaskEntity['Status'];
    readonly DueAt?: Date | string | null;
}

/** Presentation view model for one committee health row. */
export interface CommitteeHealthItemViewModel {
    readonly CommitteeID: string;
    readonly Name: string;
    readonly TypeName: string;
    readonly Health: HealthLevel;
    readonly HealthLabel: string;
    readonly MemberCount: number;
    readonly PendingMinutesCount: number;
    readonly OldestPendingMinutesDays: number;
    readonly OpenActionsCount: number;
    readonly OverdueActionsCount: number;
    readonly QuorumAtRisk: boolean;
    readonly SignalsLabel: string;
    readonly Tone: CommitteesPrimitiveTone;
    readonly IconName: CommitteesPrimitiveIconName;
}

/** Input accepted by {@link BuildCommitteeHealthSummary}. */
export interface CommitteeHealthComputationInput {
    readonly committees: readonly HealthSummaryCommitteeRow[];
    readonly terms?: readonly HealthSummaryTermRow[];
    readonly memberships?: readonly HealthSummaryMembershipRow[];
    readonly governances?: readonly HealthSummaryGovernanceRow[];
    readonly meetingLinks?: readonly HealthSummaryMeetingLinkRow[];
    readonly minutes?: readonly HealthSummaryMinuteRow[];
    readonly taskLinks?: readonly HealthSummaryTaskLinkRow[];
    readonly tasks?: readonly HealthSummaryTaskRow[];
    readonly maxItems?: number;
    readonly nowMs?: number;
    readonly hasLoadedOnce?: boolean;
}

/** Deterministic view model rendered by {@link CommitteesHealthSummaryWidgetComponent}. */
export interface CommitteesHealthSummaryViewModel {
    readonly HasLoadedOnce: boolean;
    readonly TotalCommittees: number;
    readonly HealthyCount: number;
    readonly AttentionCount: number;
    readonly AtRiskCount: number;
    readonly WatchCount: number;
    readonly PendingMinutesTotal: number;
    readonly ShowingCount: number;
    readonly StatusTone: CommitteesPrimitiveTone;
    readonly StatusLabel: string;
    readonly VisibleCommittees: readonly CommitteeHealthItemViewModel[];
}

const HEALTH_SUMMARY_SETTINGS_SCHEMA: CommitteesWidgetSettingsSchema = {
    type: 'object',
    title: 'Committee Health Settings',
    properties: {
        committeeId: {
            type: 'string',
            title: 'Committee ID',
            description: 'Optional Committee UUID to scope the health rollup.',
        },
        maxItems: {
            type: 'integer',
            title: 'Maximum Committees Shown',
            description: 'Caps the number of committee health rows displayed.',
            minimum: 1,
            maximum: MAX_WIDGET_ITEMS_CAP,
            default: DEFAULT_WIDGET_MAX_ITEMS,
        },
    },
    additionalProperties: false,
};

const BASE_HEALTH_SUMMARY_DISCOVERY = BuildWidgetDiscoveryFromCompiledClass(
    COMMITTEES_HEALTH_SUMMARY_WIDGET_CLASS,
    {
        Name: COMMITTEES_HEALTH_SUMMARY_WIDGET_CLASS,
        Title: 'Committee Health',
        Description:
            'Portfolio health rollup across scoped committees with term hygiene, quorum risk, pending minutes, and overdue actions.',
        Icon: 'fa-solid fa-heart-pulse',
        SupportedSurfaces: COMMITTEES_HEALTH_SUMMARY_SUPPORTED_SURFACES,
        DefaultSizeClass: 'md',
        DefaultColSpan: 6,
        DefaultRowSpan: 2,
        Properties: [
            {
                name: 'committeeId',
                type: 'string',
                required: false,
                description: 'Optional Committee UUID to filter the health rollup.',
            },
            {
                name: 'maxItems',
                type: 'number',
                required: false,
                defaultValue: DEFAULT_WIDGET_MAX_ITEMS,
                description: 'Maximum number of committees shown.',
            },
        ],
        SettingsSchema: HEALTH_SUMMARY_SETTINGS_SCHEMA,
    },
);

/** Canonical WidgetDiscoveryMetadata descriptor for {@link CommitteesHealthSummaryWidgetComponent}. */
export const COMMITTEES_HEALTH_SUMMARY_WIDGET_METADATA: CommitteesWidgetDiscoveryMetadata = {
    ...BASE_HEALTH_SUMMARY_DISCOVERY,
    id: COMMITTEES_HEALTH_SUMMARY_WIDGET_CLASS,
    title: 'Committee Health',
    description:
        'Portfolio health rollup across scoped committees with term hygiene, quorum risk, pending minutes, and overdue actions.',
    category: COMMITTEES_WIDGET_CATEGORY,
    icon: 'fa-solid fa-heart-pulse',
    kind: 'compiled-angular',
    classRegistrationKey: COMMITTEES_HEALTH_SUMMARY_WIDGET_CLASS,
    supportedSurfaces: COMMITTEES_HEALTH_SUMMARY_SUPPORTED_SURFACES,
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

function resolveHealthVisual(health: HealthLevel): {
    readonly label: string;
    readonly tone: CommitteesPrimitiveTone;
    readonly iconName: CommitteesPrimitiveIconName;
} {
    switch (health) {
        case 'AtRisk':
            return { label: 'At Risk', tone: 'error', iconName: 'alert-triangle' };
        case 'Watch':
            return { label: 'Watch', tone: 'warning', iconName: 'info' };
        case 'Healthy':
            return { label: 'Healthy', tone: 'success', iconName: 'check' };
        case 'Pending':
            return { label: 'Pending', tone: 'neutral', iconName: 'circle' };
        case 'Dissolved':
            return { label: 'Dissolved', tone: 'neutral', iconName: 'minus' };
    }
}

const HEALTH_SORT_ORDER: Readonly<Record<HealthLevel, number>> = {
    AtRisk: 0,
    Watch: 1,
    Healthy: 2,
    Pending: 3,
    Dissolved: 4,
};

/**
 * Pure deterministic summary computation for {@link CommitteesHealthSummaryWidgetComponent}.
 * Mirrors `CommitteeHealthService` thresholds and sorts needs-attention committees first.
 */
export function BuildCommitteeHealthSummary(
    input: CommitteeHealthComputationInput,
): CommitteesHealthSummaryViewModel {
    const maxItems = ClampBoundedInteger(
        input.maxItems,
        DEFAULT_WIDGET_MAX_ITEMS,
        1,
        MAX_WIDGET_ITEMS_CAP,
    );
    const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();

    const termsByCommittee = new Map<string, HealthSummaryTermRow[]>();
    for (const term of input.terms ?? []) {
        const key = term.ParentID?.trim().toLowerCase();
        if (!key) continue;
        const list = termsByCommittee.get(key) ?? [];
        list.push(term);
        termsByCommittee.set(key, list);
    }

    const memberCountByTerm = new Map<string, number>();
    for (const mem of input.memberships ?? []) {
        const key = mem.TermID.trim().toLowerCase();
        memberCountByTerm.set(key, (memberCountByTerm.get(key) ?? 0) + 1);
    }

    const committeeByMeeting = new Map<string, string>();
    for (const link of input.meetingLinks ?? []) {
        if (link.MeetingID && link.RecordID) {
            committeeByMeeting.set(link.MeetingID.trim().toLowerCase(), link.RecordID.trim().toLowerCase());
        }
    }

    const quorumRiskByCommittee = new Set<string>();
    const quorumWatchByCommittee = new Set<string>();
    for (const gov of input.governances ?? []) {
        const meetingKey = gov.MeetingID.trim().toLowerCase();
        const commKey = gov.CommitteeID.trim().toLowerCase();
        if (!committeeByMeeting.has(meetingKey)) {
            committeeByMeeting.set(meetingKey, commKey);
        }
        if (gov.PredictedQuorumRiskBand === 'Critical' || gov.PredictedQuorumRiskBand === 'High') {
            quorumRiskByCommittee.add(commKey);
        } else if (gov.PredictedQuorumRiskBand === 'Medium') {
            quorumWatchByCommittee.add(commKey);
        }
    }

    const pendingMinutesByCommittee = new Map<string, { count: number; oldestDays: number }>();
    let pendingMinutesTotal = 0;
    for (const minute of input.minutes ?? []) {
        if (minute.ApprovalStatus !== 'Draft' && minute.ApprovalStatus !== 'PendingApproval') continue;
        const meetingKey = minute.MeetingID?.trim().toLowerCase();
        if (!meetingKey) continue;
        const commKey = committeeByMeeting.get(meetingKey);
        if (!commKey) continue;
        const createdMs = parseMs(minute.__mj_CreatedAt);
        const ageDays = createdMs !== null && nowMs > createdMs ? Math.floor((nowMs - createdMs) / MS_PER_DAY) : 0;
        const existing = pendingMinutesByCommittee.get(commKey) ?? { count: 0, oldestDays: 0 };
        pendingMinutesByCommittee.set(commKey, {
            count: existing.count + 1,
            oldestDays: Math.max(existing.oldestDays, ageDays),
        });
        pendingMinutesTotal += 1;
    }

    const openTaskById = new Map<string, HealthSummaryTaskRow>();
    for (const task of input.tasks ?? []) {
        if (task.Status === 'Open' || task.Status === 'InProgress') {
            openTaskById.set(task.ID.trim().toLowerCase(), task);
        }
    }

    const seenTaskPerCommittee = new Set<string>();
    const actionsByCommittee = new Map<string, { openCount: number; overdueCount: number }>();
    for (const link of input.taskLinks ?? []) {
        const taskKey = link.TaskID.trim().toLowerCase();
        const commKey = link.RecordID.trim().toLowerCase();
        const task = openTaskById.get(taskKey);
        if (!task) continue;
        const dedupeKey = `${commKey}:${taskKey}`;
        if (seenTaskPerCommittee.has(dedupeKey)) continue;
        seenTaskPerCommittee.add(dedupeKey);
        const dueMs = parseMs(task.DueAt);
        const isOverdue = dueMs !== null && dueMs < nowMs;
        const existing = actionsByCommittee.get(commKey) ?? { openCount: 0, overdueCount: 0 };
        actionsByCommittee.set(commKey, {
            openCount: existing.openCount + 1,
            overdueCount: existing.overdueCount + (isOverdue ? 1 : 0),
        });
    }

    let healthyCount = 0;
    let atRiskCount = 0;
    let watchCount = 0;

    const items: CommitteeHealthItemViewModel[] = input.committees.map((committee) => {
        const commKey = committee.ID.trim().toLowerCase();
        const commTerms = termsByCommittee.get(commKey) ?? [];
        const activeTerms = commTerms.filter((t) => t.Status === 'Active');
        const hasStagedTerm = commTerms.some((t) => t.Status === 'Upcoming');
        const hasPastTerm = commTerms.some((t) => {
            if (t.Status === 'Completed') return true;
            const endMs = parseMs(t.ClosedAt ?? t.PlannedCloseAt);
            return endMs !== null && endMs < nowMs;
        });

        let termEndingSoon = false;
        let termDaysRemaining: number | null = null;
        if (activeTerms.length > 0) {
            let latestEndMs = -Infinity;
            for (const active of activeTerms) {
                const endMs = parseMs(active.ClosedAt ?? active.PlannedCloseAt) ?? Number.MAX_SAFE_INTEGER;
                if (endMs > latestEndMs) latestEndMs = endMs;
            }
            if (latestEndMs !== Number.MAX_SAFE_INTEGER && Number.isFinite(latestEndMs)) {
                termDaysRemaining = Math.ceil((latestEndMs - nowMs) / MS_PER_DAY);
                termEndingSoon = termDaysRemaining <= TERM_EXPIRY_WINDOW_DAYS && !hasStagedTerm;
            }
        }

        const memberCount = activeTerms.reduce(
            (sum, t) => sum + (memberCountByTerm.get(t.ID.trim().toLowerCase()) ?? 0),
            0,
        );
        const minuteStats = pendingMinutesByCommittee.get(commKey) ?? { count: 0, oldestDays: 0 };
        const actionStats = actionsByCommittee.get(commKey) ?? { openCount: 0, overdueCount: 0 };
        const quorumAtRisk = quorumRiskByCommittee.has(commKey);
        const quorumWatch = quorumWatchByCommittee.has(commKey);

        let health: HealthLevel = 'Healthy';
        if (committee.Status === 'Dissolved' || committee.Status === 'Inactive') {
            health = 'Dissolved';
        } else if (committee.Status === 'Pending' || (activeTerms.length === 0 && !hasPastTerm)) {
            health = 'Pending';
        } else if (activeTerms.length === 0 || quorumAtRisk || actionStats.overdueCount >= ACTION_ERROR_THRESHOLD) {
            health = 'AtRisk';
        } else if (
            quorumWatch ||
            minuteStats.count > 0 ||
            actionStats.overdueCount > 0 ||
            termEndingSoon
        ) {
            health = 'Watch';
        }

        if (health === 'Healthy') healthyCount += 1;
        if (health === 'AtRisk') atRiskCount += 1;
        if (health === 'Watch') watchCount += 1;

        const signals: string[] = [];
        if (activeTerms.length === 0 && hasPastTerm) {
            signals.push('No active term');
        } else if (termEndingSoon && termDaysRemaining !== null) {
            signals.push(`Term ends ${Math.max(0, termDaysRemaining)}d`);
        }
        if (quorumAtRisk) {
            signals.push('Quorum risk');
        }
        if (minuteStats.count > 0) {
            signals.push(
                minuteStats.oldestDays > MINUTES_AGE_CALLOUT_DAYS
                    ? `Minutes draft ${minuteStats.oldestDays}d`
                    : `${minuteStats.count} minutes pending`,
            );
        }
        if (actionStats.overdueCount > 0) {
            signals.push(`${actionStats.overdueCount} overdue`);
        } else if (actionStats.openCount > 0) {
            signals.push(`${actionStats.openCount} open`);
        }
        if (signals.length === 0) {
            signals.push(`${memberCount} active seat${memberCount === 1 ? '' : 's'}`);
        }

        const visual = resolveHealthVisual(health);
        return {
            CommitteeID: committee.ID,
            Name: StripWidgetMarkdown(committee.Name, 80) || 'Committee',
            TypeName: StripWidgetMarkdown(committee.Type, 40) || 'Committee',
            Health: health,
            HealthLabel: visual.label,
            MemberCount: memberCount,
            PendingMinutesCount: minuteStats.count,
            OldestPendingMinutesDays: minuteStats.oldestDays,
            OpenActionsCount: actionStats.openCount,
            OverdueActionsCount: actionStats.overdueCount,
            QuorumAtRisk: quorumAtRisk,
            SignalsLabel: signals.join(' · '),
            Tone: visual.tone,
            IconName: visual.iconName,
        };
    });

    items.sort(
        (a, b) => HEALTH_SORT_ORDER[a.Health] - HEALTH_SORT_ORDER[b.Health] || a.Name.localeCompare(b.Name),
    );

    const visible = items.slice(0, maxItems);
    const attentionCount = atRiskCount + watchCount;

    let statusTone: CommitteesPrimitiveTone = 'neutral';
    let statusLabel = 'No data';
    if (atRiskCount > 0) {
        statusTone = 'error';
        statusLabel = `${atRiskCount} at risk`;
    } else if (watchCount > 0) {
        statusTone = 'warning';
        statusLabel = `${watchCount} watch`;
    } else if (items.length > 0) {
        statusTone = 'success';
        statusLabel = 'All healthy';
    }

    return {
        HasLoadedOnce: input.hasLoadedOnce ?? true,
        TotalCommittees: items.length,
        HealthyCount: healthyCount,
        AttentionCount: attentionCount,
        AtRiskCount: atRiskCount,
        WatchCount: watchCount,
        PendingMinutesTotal: pendingMinutesTotal,
        ShowingCount: visible.length,
        StatusTone: statusTone,
        StatusLabel: statusLabel,
        VisibleCommittees: visible,
    };
}

/**
 * Standalone compiled Angular `BaseDashboardPart` widget presenting a committee governance health
 * rollup across `home` and `dashboard` surfaces using `@memberjunction/ui-primitives-core/angular`
 * exclusively.
 */
@RegisterClass(BaseDashboardPart, COMMITTEES_HEALTH_SUMMARY_WIDGET_CLASS)
@Component({
    standalone: true,
    selector: 'committees-health-summary-widget',
    templateUrl: './committees-health-summary-widget.component.html',
    styleUrls: ['./committees-health-summary-widget.component.css'],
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
export class CommitteesHealthSummaryWidgetComponent extends BaseCommitteesWidgetComponent {
    /** Canonical WidgetDiscoveryMetadata descriptor. */
    public static readonly WidgetDiscoveryMetadata: CommitteesWidgetDiscoveryMetadata =
        COMMITTEES_HEALTH_SUMMARY_WIDGET_METADATA;

    public Summary: CommitteesHealthSummaryViewModel = BuildCommitteeHealthSummary({
        committees: [],
        hasLoadedOnce: false,
    });

    public HasResolvedScope = false;

    protected override get widgetClassKey(): string {
        return COMMITTEES_HEALTH_SUMMARY_WIDGET_CLASS;
    }

    protected override get defaultSettingsSchema(): CommitteesWidgetSettingsSchema {
        return HEALTH_SUMMARY_SETTINGS_SCHEMA;
    }

    public async loadContent(): Promise<void> {
        const requestId = ++this.activeRequestId;
        const maxItems = this.EffectiveMaxItems;
        this.ErrorMessage = null;

        const scope = this.resolveCurrentScope();
        if (!scope.Valid) {
            this.HasResolvedScope = false;
            this.Summary = BuildCommitteeHealthSummary({ committees: [], maxItems, hasLoadedOnce: true });
            this.IsLoading = false;
            this.cdr.markForCheck();
            return;
        }

        const provider = this.ProviderToUse;
        if (!provider || !CanReadWidgetEntity(provider, ENTITY_COMMITTEES)) {
            this.HasResolvedScope = false;
            this.Summary = BuildCommitteeHealthSummary({ committees: [], maxItems, hasLoadedOnce: true });
            this.IsLoading = false;
            this.cdr.markForCheck();
            return;
        }

        this.IsLoading = true;
        this.cdr.markForCheck();

        try {
            const rv = RunView.FromMetadataProvider(provider);
            const scopeRes = await ResolveScopedCommittees(
                'CommitteesHealthSummaryWidget.loadContent',
                provider,
                rv,
                scope,
            );
            if (requestId !== this.activeRequestId) return;

            if (scopeRes.Failed) {
                this.HasResolvedScope = false;
                this.ErrorMessage = scopeRes.ErrorMessage ?? 'Unable to resolve committee scope.';
                this.Summary = BuildCommitteeHealthSummary({ committees: [], maxItems, hasLoadedOnce: true });
                return;
            }

            if (scopeRes.CommitteeIds.length === 0) {
                this.HasResolvedScope = false;
                this.Summary = BuildCommitteeHealthSummary({ committees: [], maxItems, hasLoadedOnce: true });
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
                        Fields: [...HEALTH_SUMMARY_COMMITTEE_FIELDS],
                        OrderBy: 'Name ASC',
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
                            Fields: ['ID', 'ParentID', 'Status', 'StartedAt', 'PlannedCloseAt', 'ClosedAt'],
                            MaxRows: MAX_SCOPED_FETCH_ROWS,
                            ResultType: 'simple',
                        }) - 1,
                    );
                }
            }

            const govIndices: number[] = [];
            if (CanReadWidgetEntity(provider, ENTITY_MEETING_GOVERNANCES)) {
                for (const filter of BuildUuidInFilters('CommitteeID', scopeRes.CommitteeIds)) {
                    govIndices.push(
                        stage1Queries.push({
                            EntityName: ENTITY_MEETING_GOVERNANCES,
                            ExtraFilter: filter,
                            Fields: ['MeetingID', 'CommitteeID', 'PredictedQuorumRiskBand'],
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

            const stage1Results = await rv.RunViews(stage1Queries, provider.CurrentUser);
            if (requestId !== this.activeRequestId) return;

            const committees: HealthSummaryCommitteeRow[] = [];
            for (const idx of commIndices) {
                const res = stage1Results[idx];
                if (!res?.Success) {
                    const msg = res?.ErrorMessage || 'Failed to load committees.';
                    LogError('CommitteesHealthSummaryWidget.loadContent', undefined, msg);
                    this.ErrorMessage = msg;
                    this.Summary = BuildCommitteeHealthSummary({ committees: [], maxItems, hasLoadedOnce: true });
                    return;
                }
                committees.push(...((res.Results ?? []) as HealthSummaryCommitteeRow[]));
            }

            const terms: HealthSummaryTermRow[] = [];
            for (const idx of termIndices) {
                const res = stage1Results[idx];
                if (res?.Success) terms.push(...((res.Results ?? []) as HealthSummaryTermRow[]));
            }

            const governances: HealthSummaryGovernanceRow[] = [];
            for (const idx of govIndices) {
                const res = stage1Results[idx];
                if (res?.Success) governances.push(...((res.Results ?? []) as HealthSummaryGovernanceRow[]));
            }

            const meetingLinks: HealthSummaryMeetingLinkRow[] = [];
            for (const idx of meetingLinkIndices) {
                const res = stage1Results[idx];
                if (res?.Success) meetingLinks.push(...((res.Results ?? []) as HealthSummaryMeetingLinkRow[]));
            }

            const taskLinks: HealthSummaryTaskLinkRow[] = [];
            for (const idx of taskLinkIndices) {
                const res = stage1Results[idx];
                if (res?.Success) taskLinks.push(...((res.Results ?? []) as HealthSummaryTaskLinkRow[]));
            }

            const stage2Queries: RunViewParams[] = [];
            const memIndices: number[] = [];
            if (terms.length > 0 && CanReadWidgetEntity(provider, ENTITY_MEMBERSHIPS)) {
                for (const filter of BuildUuidInFilters(
                    'TermID',
                    terms.filter((t) => t.Status === 'Active').map((t) => t.ID),
                )) {
                    memIndices.push(
                        stage2Queries.push({
                            EntityName: ENTITY_MEMBERSHIPS,
                            ExtraFilter: `${filter} AND Status = 'Active'`,
                            Fields: ['ID', 'TermID', 'PersonID', 'Role'],
                            MaxRows: MAX_SCOPED_FETCH_ROWS,
                            ResultType: 'simple',
                        }) - 1,
                    );
                }
            }

            const minuteIndices: number[] = [];
            const meetingIds = [
                ...meetingLinks.map((l) => l.MeetingID ?? ''),
                ...governances.map((g) => g.MeetingID),
            ];
            if (meetingIds.length > 0 && CanReadWidgetEntity(provider, ENTITY_MINUTES)) {
                for (const filter of BuildUuidInFilters('MeetingID', meetingIds)) {
                    minuteIndices.push(
                        stage2Queries.push({
                            EntityName: ENTITY_MINUTES,
                            ExtraFilter: `${filter} AND ApprovalStatus IN ('Draft', 'PendingApproval')`,
                            Fields: ['ID', 'MeetingID', 'ApprovalStatus', '__mj_CreatedAt'],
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

            const memberships: HealthSummaryMembershipRow[] = [];
            const minutes: HealthSummaryMinuteRow[] = [];
            const tasks: HealthSummaryTaskRow[] = [];

            if (stage2Queries.length > 0) {
                const stage2Results = await rv.RunViews(stage2Queries, provider.CurrentUser);
                if (requestId !== this.activeRequestId) return;

                for (const idx of memIndices) {
                    const res = stage2Results[idx];
                    if (res?.Success) memberships.push(...((res.Results ?? []) as HealthSummaryMembershipRow[]));
                }
                for (const idx of minuteIndices) {
                    const res = stage2Results[idx];
                    if (res?.Success) minutes.push(...((res.Results ?? []) as HealthSummaryMinuteRow[]));
                }
                for (const idx of taskIndices) {
                    const res = stage2Results[idx];
                    if (res?.Success) tasks.push(...((res.Results ?? []) as HealthSummaryTaskRow[]));
                }
            }

            this.Summary = BuildCommitteeHealthSummary({
                committees,
                terms,
                memberships,
                governances,
                meetingLinks,
                minutes,
                taskLinks,
                tasks,
                maxItems,
                hasLoadedOnce: true,
            });
        } catch (err) {
            if (requestId !== this.activeRequestId) return;
            const msg = err instanceof Error ? err.message : 'Unable to load committee health.';
            LogError('CommitteesHealthSummaryWidget.loadContent', undefined, err);
            this.ErrorMessage = msg;
            this.Summary = BuildCommitteeHealthSummary({ committees: [], maxItems, hasLoadedOnce: true });
        } finally {
            if (requestId === this.activeRequestId) {
                this.IsLoading = false;
                this.cdr.markForCheck();
            }
        }
    }

    public OnOpenCommittee(item: CommitteeHealthItemViewModel): void {
        void this.onOpenRecord({
            entityName: ENTITY_COMMITTEES,
            primaryKey: [{ fieldName: 'ID', value: item.CommitteeID }],
            openMode: 'default',
        });
    }
}
