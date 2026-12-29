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
import type { mjBizAppsCommitteesMinuteEntity } from '@mj-biz-apps/committees-entities';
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
    ENTITY_MEETING_LINKS,
    ENTITY_MINUTES,
    ENTITY_TASKS,
    ENTITY_TASK_LINKS,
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

/** Registered `BaseDashboardPart` ClassFactory key for {@link CommitteesActionItemsWidgetComponent}. */
export const COMMITTEES_ACTION_ITEMS_WIDGET_CLASS = 'CommitteesActionItemsWidget' as const;

/** Canonical supported surfaces for {@link CommitteesActionItemsWidgetComponent}. */
export const COMMITTEES_ACTION_ITEMS_SUPPORTED_SURFACES: readonly CommitteesWidgetSurface[] = [
    'home',
    'dashboard',
    'tray',
    'companion',
];

const MS_PER_DAY = 86_400_000;
const DUE_SOON_DAYS = 7;

/** Explicit `Fields` requested from `MJ_BizApps_Tasks: Tasks` (`ResultType: 'simple'`). */
export const ACTION_ITEMS_TASK_FIELDS = ['ID', 'Name', 'Status', 'Priority', 'DueAt'] as const;

/** Narrow projected row for `MJ_BizApps_Tasks: Task Links`. */
export interface ActionItemTaskLinkRow {
    readonly TaskID: string;
    readonly RecordID: string;
}

/** Narrow projected row for `MJ_BizApps_Tasks: Tasks`. */
export interface ActionItemTaskQueryRow {
    readonly ID: string;
    readonly Name: string;
    readonly Status: mjBizAppsTasksTaskEntity['Status'];
    readonly Priority?: mjBizAppsTasksTaskEntity['Priority'] | null;
    readonly DueAt?: Date | string | null;
}

/** Narrow projected row for `MJ_BizApps_Tasks: Meeting Links`. */
export interface ActionItemMeetingLinkRow {
    readonly MeetingID: string | null;
    readonly RecordID: string;
}

/** Narrow projected row for `Committees: Minutes`. */
export interface ActionItemMinuteQueryRow {
    readonly ID: string;
    readonly MeetingID?: string | null;
    readonly Meeting?: string | null;
    readonly ApprovalStatus: mjBizAppsCommitteesMinuteEntity['ApprovalStatus'];
    readonly __mj_CreatedAt?: Date | string | null;
}

/** Kind union for committee action items. */
export type CommitteeActionItemKind = 'task' | 'minutes';

/** Presentation view model for one committee action item row. */
export interface CommitteeActionItemViewModel {
    readonly Key: string;
    readonly Kind: CommitteeActionItemKind;
    readonly EntityName: typeof ENTITY_TASKS | typeof ENTITY_MINUTES;
    readonly RecordID: string;
    readonly Title: string;
    readonly ContextLabel: string;
    readonly StatusLabel: string;
    readonly IsOverdue: boolean;
    readonly Tone: CommitteesPrimitiveTone;
    readonly IconName: CommitteesPrimitiveIconName;
    readonly SortRank: number;
}

/** Input accepted by {@link BuildCommitteeActionItemsSummary}. */
export interface CommitteeActionItemsComputationInput {
    readonly tasks: readonly ActionItemTaskQueryRow[];
    readonly taskLinks?: readonly ActionItemTaskLinkRow[];
    readonly minutes?: readonly ActionItemMinuteQueryRow[];
    readonly meetingLinks?: readonly ActionItemMeetingLinkRow[];
    readonly committeeNamesById?: ReadonlyMap<string, string>;
    readonly maxItems?: number;
    readonly nowMs?: number;
    readonly hasLoadedOnce?: boolean;
}

/** Deterministic view model rendered by {@link CommitteesActionItemsWidgetComponent}. */
export interface CommitteesActionItemsSummary {
    readonly HasLoadedOnce: boolean;
    readonly TotalCount: number;
    readonly OverdueTaskCount: number;
    readonly OpenTaskCount: number;
    readonly PendingMinutesCount: number;
    readonly ShowingCount: number;
    readonly StatusTone: CommitteesPrimitiveTone;
    readonly StatusLabel: string;
    readonly VisibleItems: readonly CommitteeActionItemViewModel[];
}

const ACTION_ITEMS_SETTINGS_SCHEMA: CommitteesWidgetSettingsSchema = {
    type: 'object',
    title: 'Committee Action Items Settings',
    properties: {
        committeeId: {
            type: 'string',
            title: 'Committee ID',
            description: 'Optional Committee UUID to scope action items.',
        },
        maxItems: {
            type: 'integer',
            title: 'Maximum Items Shown',
            description: 'Caps the number of action item rows displayed.',
            minimum: 1,
            maximum: MAX_WIDGET_ITEMS_CAP,
            default: DEFAULT_WIDGET_MAX_ITEMS,
        },
    },
    additionalProperties: false,
};

const BASE_ACTION_ITEMS_DISCOVERY = BuildWidgetDiscoveryFromCompiledClass(
    COMMITTEES_ACTION_ITEMS_WIDGET_CLASS,
    {
        Name: COMMITTEES_ACTION_ITEMS_WIDGET_CLASS,
        Title: 'Committee Action Items',
        Description:
            'Open and overdue committee tasks alongside draft and pending minutes awaiting review or approval.',
        Icon: 'fa-solid fa-list-check',
        SupportedSurfaces: COMMITTEES_ACTION_ITEMS_SUPPORTED_SURFACES,
        DefaultSizeClass: 'md',
        DefaultColSpan: 6,
        DefaultRowSpan: 2,
        Properties: [
            {
                name: 'committeeId',
                type: 'string',
                required: false,
                description: 'Optional Committee UUID to filter action items.',
            },
            {
                name: 'maxItems',
                type: 'number',
                required: false,
                defaultValue: DEFAULT_WIDGET_MAX_ITEMS,
                description: 'Maximum number of action items shown.',
            },
        ],
        SettingsSchema: ACTION_ITEMS_SETTINGS_SCHEMA,
    },
);

/** Canonical WidgetDiscoveryMetadata descriptor for {@link CommitteesActionItemsWidgetComponent}. */
export const COMMITTEES_ACTION_ITEMS_WIDGET_METADATA: CommitteesWidgetDiscoveryMetadata = {
    ...BASE_ACTION_ITEMS_DISCOVERY,
    id: COMMITTEES_ACTION_ITEMS_WIDGET_CLASS,
    title: 'Committee Action Items',
    description:
        'Open and overdue committee tasks alongside draft and pending minutes awaiting review or approval.',
    category: COMMITTEES_WIDGET_CATEGORY,
    icon: 'fa-solid fa-list-check',
    kind: 'compiled-angular',
    classRegistrationKey: COMMITTEES_ACTION_ITEMS_WIDGET_CLASS,
    supportedSurfaces: COMMITTEES_ACTION_ITEMS_SUPPORTED_SURFACES,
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

function formatUtcDate(ms: number): string {
    return new Date(ms).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
    });
}

/**
 * Pure deterministic summary computation for {@link CommitteesActionItemsWidgetComponent}.
 */
export function BuildCommitteeActionItemsSummary(
    input: CommitteeActionItemsComputationInput,
): CommitteesActionItemsSummary {
    const maxItems = ClampBoundedInteger(
        input.maxItems,
        DEFAULT_WIDGET_MAX_ITEMS,
        1,
        MAX_WIDGET_ITEMS_CAP,
    );
    const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();

    const committeeByTask = new Map<string, string>();
    for (const link of input.taskLinks ?? []) {
        const key = link.TaskID.trim().toLowerCase();
        if (!committeeByTask.has(key) && link.RecordID) {
            committeeByTask.set(key, link.RecordID.trim().toLowerCase());
        }
    }

    const committeeByMeeting = new Map<string, string>();
    for (const link of input.meetingLinks ?? []) {
        const key = link.MeetingID?.trim().toLowerCase();
        if (key && !committeeByMeeting.has(key) && link.RecordID) {
            committeeByMeeting.set(key, link.RecordID.trim().toLowerCase());
        }
    }

    const items: CommitteeActionItemViewModel[] = [];
    let overdueTaskCount = 0;
    let openTaskCount = 0;
    let pendingMinutesCount = 0;

    for (const task of input.tasks) {
        if (task.Status !== 'Open' && task.Status !== 'InProgress') continue;
        openTaskCount += 1;
        const commKey = committeeByTask.get(task.ID.trim().toLowerCase());
        const committeeName =
            (commKey ? input.committeeNamesById?.get(commKey) : undefined) ?? 'Committee';
        const dueMs = parseMs(task.DueAt);
        const isOverdue = dueMs !== null && dueMs < nowMs;
        let dueText = 'No due date';
        let statusLabel = task.Status === 'InProgress' ? 'In Progress' : 'Open';
        let tone: CommitteesPrimitiveTone = 'neutral';
        let iconName: CommitteesPrimitiveIconName = 'circle';
        let sortRank = 4;

        if (isOverdue && dueMs !== null) {
            overdueTaskCount += 1;
            const daysOverdue = Math.max(1, Math.floor((nowMs - dueMs) / MS_PER_DAY));
            dueText = `${daysOverdue}d overdue`;
            statusLabel = 'Overdue';
            tone = 'error';
            iconName = 'alert-triangle';
            sortRank = 0;
        } else if (dueMs !== null && dueMs <= nowMs + DUE_SOON_DAYS * MS_PER_DAY) {
            dueText = `Due ${formatUtcDate(dueMs)}`;
            statusLabel = 'Due Soon';
            tone = 'warning';
            iconName = 'info';
            sortRank = 1;
        } else if (dueMs !== null) {
            dueText = `Due ${formatUtcDate(dueMs)}`;
            if (task.Priority === 'Critical' || task.Priority === 'High') {
                tone = 'warning';
                sortRank = 2;
            }
        } else if (task.Priority === 'Critical' || task.Priority === 'High') {
            tone = 'warning';
            statusLabel = task.Priority;
            sortRank = 2;
        }

        items.push({
            Key: `task:${task.ID}`,
            Kind: 'task',
            EntityName: ENTITY_TASKS,
            RecordID: task.ID,
            Title: StripWidgetMarkdown(task.Name, 90) || 'Committee Task',
            ContextLabel: `${committeeName} · ${dueText}`,
            StatusLabel: statusLabel,
            IsOverdue: isOverdue,
            Tone: tone,
            IconName: iconName,
            SortRank: sortRank,
        });
    }

    for (const minute of input.minutes ?? []) {
        if (minute.ApprovalStatus !== 'Draft' && minute.ApprovalStatus !== 'PendingApproval') continue;
        pendingMinutesCount += 1;
        const meetingKey = minute.MeetingID?.trim().toLowerCase() ?? '';
        const commKey = meetingKey ? committeeByMeeting.get(meetingKey) : undefined;
        const committeeName =
            (commKey ? input.committeeNamesById?.get(commKey) : undefined) ?? 'Committee';
        const meetingLabel = StripWidgetMarkdown(minute.Meeting, 60) || 'Meeting minutes';
        const createdMs = parseMs(minute.__mj_CreatedAt);
        const ageDays = createdMs !== null && nowMs > createdMs ? Math.floor((nowMs - createdMs) / MS_PER_DAY) : 0;
        const ageText = ageDays > 0 ? ` · ${ageDays}d old` : '';

        items.push({
            Key: `minutes:${minute.ID}`,
            Kind: 'minutes',
            EntityName: ENTITY_MINUTES,
            RecordID: minute.ID,
            Title: `Minutes: ${meetingLabel}`,
            ContextLabel: `${committeeName}${ageText}`,
            StatusLabel: minute.ApprovalStatus === 'PendingApproval' ? 'Approval' : 'Draft',
            IsOverdue: false,
            Tone: 'info',
            IconName: 'info',
            SortRank: minute.ApprovalStatus === 'PendingApproval' ? 2 : 3,
        });
    }

    items.sort((a, b) => a.SortRank - b.SortRank || a.Title.localeCompare(b.Title));

    const visible = items.slice(0, maxItems);
    let statusTone: CommitteesPrimitiveTone = 'neutral';
    let statusLabel = 'All clear';
    if (overdueTaskCount > 0) {
        statusTone = 'error';
        statusLabel = `${overdueTaskCount} overdue`;
    } else if (items.length > 0) {
        statusTone = 'info';
        statusLabel = `${items.length} open`;
    }

    return {
        HasLoadedOnce: input.hasLoadedOnce ?? true,
        TotalCount: items.length,
        OverdueTaskCount: overdueTaskCount,
        OpenTaskCount: openTaskCount,
        PendingMinutesCount: pendingMinutesCount,
        ShowingCount: visible.length,
        StatusTone: statusTone,
        StatusLabel: statusLabel,
        VisibleItems: visible,
    };
}

/**
 * Standalone compiled Angular `BaseDashboardPart` widget presenting open/overdue committee tasks
 * and pending minutes across `home`, `dashboard`, `tray`, and `companion` surfaces using
 * `@memberjunction/ui-primitives-core/angular` exclusively.
 */
@RegisterClass(BaseDashboardPart, COMMITTEES_ACTION_ITEMS_WIDGET_CLASS)
@Component({
    standalone: true,
    selector: 'committees-action-items-widget',
    templateUrl: './committees-action-items-widget.component.html',
    styleUrls: ['./committees-action-items-widget.component.css'],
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
export class CommitteesActionItemsWidgetComponent extends BaseCommitteesWidgetComponent {
    /** Canonical WidgetDiscoveryMetadata descriptor. */
    public static readonly WidgetDiscoveryMetadata: CommitteesWidgetDiscoveryMetadata =
        COMMITTEES_ACTION_ITEMS_WIDGET_METADATA;

    public Summary: CommitteesActionItemsSummary = BuildCommitteeActionItemsSummary({
        tasks: [],
        hasLoadedOnce: false,
    });

    public HasResolvedScope = false;

    protected override get widgetClassKey(): string {
        return COMMITTEES_ACTION_ITEMS_WIDGET_CLASS;
    }

    protected override get defaultSettingsSchema(): CommitteesWidgetSettingsSchema {
        return ACTION_ITEMS_SETTINGS_SCHEMA;
    }

    public async loadContent(): Promise<void> {
        const requestId = ++this.activeRequestId;
        const maxItems = this.EffectiveMaxItems;
        this.ErrorMessage = null;

        const scope = this.resolveCurrentScope();
        if (!scope.Valid) {
            this.HasResolvedScope = false;
            this.Summary = BuildCommitteeActionItemsSummary({ tasks: [], maxItems, hasLoadedOnce: true });
            this.IsLoading = false;
            this.cdr.markForCheck();
            return;
        }

        const provider = this.ProviderToUse;
        const canReadTasks = CanReadWidgetEntity(provider, ENTITY_TASKS) && CanReadWidgetEntity(provider, ENTITY_TASK_LINKS);
        const canReadMinutes =
            CanReadWidgetEntity(provider, ENTITY_MINUTES) && CanReadWidgetEntity(provider, ENTITY_MEETING_LINKS);
        if (!provider || (!canReadTasks && !canReadMinutes)) {
            this.HasResolvedScope = false;
            this.Summary = BuildCommitteeActionItemsSummary({ tasks: [], maxItems, hasLoadedOnce: true });
            this.IsLoading = false;
            this.cdr.markForCheck();
            return;
        }

        this.IsLoading = true;
        this.cdr.markForCheck();

        try {
            const rv = RunView.FromMetadataProvider(provider);
            const scopeRes = await ResolveScopedCommittees(
                'CommitteesActionItemsWidget.loadContent',
                provider,
                rv,
                scope,
            );
            if (requestId !== this.activeRequestId) return;

            if (scopeRes.Failed) {
                this.HasResolvedScope = false;
                this.ErrorMessage = scopeRes.ErrorMessage ?? 'Unable to resolve committee scope.';
                this.Summary = BuildCommitteeActionItemsSummary({ tasks: [], maxItems, hasLoadedOnce: true });
                return;
            }

            if (scopeRes.CommitteeIds.length === 0) {
                this.HasResolvedScope = false;
                this.Summary = BuildCommitteeActionItemsSummary({ tasks: [], maxItems, hasLoadedOnce: true });
                return;
            }

            this.HasResolvedScope = true;
            const stage1Queries: RunViewParams[] = [];
            const taskLinkIndices: number[] = [];
            if (canReadTasks) {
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
            if (canReadMinutes) {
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

            const taskLinks: ActionItemTaskLinkRow[] = [];
            for (const idx of taskLinkIndices) {
                const res = stage1Results[idx];
                if (!res?.Success) {
                    const msg = res?.ErrorMessage || 'Failed to load committee task links.';
                    LogError('CommitteesActionItemsWidget.loadContent', undefined, msg);
                    this.ErrorMessage = msg;
                    this.Summary = BuildCommitteeActionItemsSummary({ tasks: [], maxItems, hasLoadedOnce: true });
                    return;
                }
                taskLinks.push(...((res.Results ?? []) as ActionItemTaskLinkRow[]));
            }

            const meetingLinks: ActionItemMeetingLinkRow[] = [];
            for (const idx of meetingLinkIndices) {
                const res = stage1Results[idx];
                if (!res?.Success) {
                    const msg = res?.ErrorMessage || 'Failed to load committee meeting links.';
                    LogError('CommitteesActionItemsWidget.loadContent', undefined, msg);
                    this.ErrorMessage = msg;
                    this.Summary = BuildCommitteeActionItemsSummary({ tasks: [], maxItems, hasLoadedOnce: true });
                    return;
                }
                meetingLinks.push(...((res.Results ?? []) as ActionItemMeetingLinkRow[]));
            }

            const stage2Queries: RunViewParams[] = [];
            const taskIndices: number[] = [];
            if (taskLinks.length > 0 && canReadTasks) {
                for (const filter of BuildUuidInFilters(
                    'ID',
                    taskLinks.map((l) => l.TaskID),
                )) {
                    taskIndices.push(
                        stage2Queries.push({
                            EntityName: ENTITY_TASKS,
                            ExtraFilter: `${filter} AND Status IN ('Open', 'InProgress')`,
                            Fields: [...ACTION_ITEMS_TASK_FIELDS],
                            OrderBy: 'DueAt ASC',
                            MaxRows: MAX_SCOPED_FETCH_ROWS,
                            ResultType: 'simple',
                        }) - 1,
                    );
                }
            }

            const minuteIndices: number[] = [];
            const meetingIds = meetingLinks.map((l) => l.MeetingID ?? '');
            if (meetingIds.length > 0 && canReadMinutes) {
                for (const filter of BuildUuidInFilters('MeetingID', meetingIds)) {
                    minuteIndices.push(
                        stage2Queries.push({
                            EntityName: ENTITY_MINUTES,
                            ExtraFilter: `${filter} AND ApprovalStatus IN ('Draft', 'PendingApproval')`,
                            Fields: ['ID', 'MeetingID', 'Meeting', 'ApprovalStatus', '__mj_CreatedAt'],
                            OrderBy: '__mj_CreatedAt ASC',
                            MaxRows: MAX_SCOPED_FETCH_ROWS,
                            ResultType: 'simple',
                        }) - 1,
                    );
                }
            }

            const tasks: ActionItemTaskQueryRow[] = [];
            const minutes: ActionItemMinuteQueryRow[] = [];

            if (stage2Queries.length > 0) {
                const stage2Results = await rv.RunViews(stage2Queries, provider.CurrentUser);
                if (requestId !== this.activeRequestId) return;

                for (const idx of taskIndices) {
                    const res = stage2Results[idx];
                    if (!res?.Success) {
                        const msg = res?.ErrorMessage || 'Failed to load committee tasks.';
                        LogError('CommitteesActionItemsWidget.loadContent', undefined, msg);
                        this.ErrorMessage = msg;
                        this.Summary = BuildCommitteeActionItemsSummary({ tasks: [], maxItems, hasLoadedOnce: true });
                        return;
                    }
                    tasks.push(...((res.Results ?? []) as ActionItemTaskQueryRow[]));
                }

                for (const idx of minuteIndices) {
                    const res = stage2Results[idx];
                    if (res?.Success) {
                        minutes.push(...((res.Results ?? []) as ActionItemMinuteQueryRow[]));
                    }
                }
            }

            this.Summary = BuildCommitteeActionItemsSummary({
                tasks,
                taskLinks,
                minutes,
                meetingLinks,
                committeeNamesById: scopeRes.CommitteeNamesById,
                maxItems,
                hasLoadedOnce: true,
            });
        } catch (err) {
            if (requestId !== this.activeRequestId) return;
            const msg = err instanceof Error ? err.message : 'Unable to load committee action items.';
            LogError('CommitteesActionItemsWidget.loadContent', undefined, err);
            this.ErrorMessage = msg;
            this.Summary = BuildCommitteeActionItemsSummary({ tasks: [], maxItems, hasLoadedOnce: true });
        } finally {
            if (requestId === this.activeRequestId) {
                this.IsLoading = false;
                this.cdr.markForCheck();
            }
        }
    }

    public OnOpenItem(item: CommitteeActionItemViewModel): void {
        void this.onOpenRecord({
            entityName: item.EntityName,
            primaryKey: [{ fieldName: 'ID', value: item.RecordID }],
            openMode: 'default',
        });
    }
}
