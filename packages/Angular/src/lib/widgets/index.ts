import { CommitteesActionItemsWidgetComponent } from './committees-action-items-widget.component';
import { CommitteesCommandCenterStatsWidgetComponent } from './committees-command-center-stats-widget.component';
import { CommitteesHealthSummaryWidgetComponent } from './committees-health-summary-widget.component';
import { CommitteesMyOverviewWidgetComponent } from './committees-my-overview-widget.component';
import { CommitteesOpenMotionsWidgetComponent } from './committees-open-motions-widget.component';
import { CommitteesUpcomingMeetingsWidgetComponent } from './committees-upcoming-meetings-widget.component';

export {
    BaseCommitteesWidgetComponent,
    BuildUuidInFilters,
    COMMITTEES_ENTITY_ID,
    COMMITTEES_SOURCE_APP,
    COMMITTEES_WIDGET_CATEGORY,
    CanReadWidgetEntity,
    ChunkUuidList,
    ClampBoundedInteger,
    DEFAULT_WIDGET_MAX_ITEMS,
    ENTITY_COMMITTEES,
    ENTITY_MEETINGS,
    ENTITY_MEETING_AGENDA_ITEMS,
    ENTITY_MEETING_GOVERNANCES,
    ENTITY_MEETING_LINKS,
    ENTITY_MEMBERSHIPS,
    ENTITY_MINUTES,
    ENTITY_MOTIONS,
    ENTITY_PEOPLE,
    ENTITY_ROLES,
    ENTITY_TASKS,
    ENTITY_TASK_LINKS,
    ENTITY_TERMS,
    ENTITY_VOTING_ELECTIONS,
    IN_CLAUSE_CHUNK_SIZE,
    IsNonEmptyValidUuid,
    MAX_SCOPED_FETCH_ROWS,
    MAX_WIDGET_ITEMS_CAP,
    QuoteValidatedUuid,
    ResolveCommitteeWidgetScope,
    ResolveScopedCommittees,
    StripWidgetMarkdown,
} from './committees-widget-shared';
export type {
    CommitteeScopeResolution,
    CommitteeWidgetScope,
    CommitteeWidgetScopeFailureReason,
    CommitteesPrimitiveIconName,
    CommitteesPrimitiveTone,
    CommitteesWidgetDiscoveryMetadata,
    CommitteesWidgetHostContext,
    CommitteesWidgetHostProps,
    CommitteesWidgetInvokeActionRequest,
    CommitteesWidgetInvokeActionResult,
    CommitteesWidgetJsonObject,
    CommitteesWidgetJsonValue,
    CommitteesWidgetNotifyRequest,
    CommitteesWidgetOpenRecordRequest,
    CommitteesWidgetSettingsSchema,
    CommitteesWidgetSizeClass,
    CommitteesWidgetStandardSizeClass,
    CommitteesWidgetSurface,
} from './committees-widget-shared';

export {
    BuildUpcomingMeetingsSummary,
    COMMITTEES_UPCOMING_MEETINGS_SUPPORTED_SURFACES,
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA,
    CommitteesUpcomingMeetingsWidgetComponent,
    DEFAULT_UPCOMING_MEETINGS_HORIZON_DAYS,
    MAX_UPCOMING_MEETINGS_HORIZON_DAYS,
    MIN_UPCOMING_MEETINGS_HORIZON_DAYS,
    UPCOMING_MEETINGS_QUERY_FIELDS,
} from './committees-upcoming-meetings-widget.component';
export type {
    CommitteesUpcomingMeetingsSummary,
    UpcomingMeetingAgendaItemRow,
    UpcomingMeetingGovernanceRow,
    UpcomingMeetingItemViewModel,
    UpcomingMeetingLinkRow,
    UpcomingMeetingQueryRow,
    UpcomingMeetingsComputationInput,
} from './committees-upcoming-meetings-widget.component';

export {
    BuildOpenMotionsSummary,
    COMMITTEES_OPEN_MOTIONS_SUPPORTED_SURFACES,
    COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
    COMMITTEES_OPEN_MOTIONS_WIDGET_METADATA,
    CommitteesOpenMotionsWidgetComponent,
    OPEN_MOTIONS_QUERY_FIELDS,
} from './committees-open-motions-widget.component';
export type {
    CommitteesOpenMotionsSummary,
    OpenMotionElectionQueryRow,
    OpenMotionItemViewModel,
    OpenMotionQueryRow,
    OpenMotionsComputationInput,
} from './committees-open-motions-widget.component';

export {
    BuildCommitteeHealthSummary,
    COMMITTEES_HEALTH_SUMMARY_SUPPORTED_SURFACES,
    COMMITTEES_HEALTH_SUMMARY_WIDGET_CLASS,
    COMMITTEES_HEALTH_SUMMARY_WIDGET_METADATA,
    CommitteesHealthSummaryWidgetComponent,
    HEALTH_SUMMARY_COMMITTEE_FIELDS,
} from './committees-health-summary-widget.component';
export type {
    CommitteeHealthComputationInput,
    CommitteeHealthItemViewModel,
    CommitteesHealthSummaryViewModel,
    HealthSummaryCommitteeRow,
    HealthSummaryGovernanceRow,
    HealthSummaryMeetingLinkRow,
    HealthSummaryMembershipRow,
    HealthSummaryMinuteRow,
    HealthSummaryTaskLinkRow,
    HealthSummaryTaskRow,
    HealthSummaryTermRow,
} from './committees-health-summary-widget.component';

export {
    BuildCommandCenterStatsSummary,
    COMMAND_CENTER_STATS_COMMITTEE_FIELDS,
    COMMITTEES_COMMAND_CENTER_STATS_SUPPORTED_SURFACES,
    COMMITTEES_COMMAND_CENTER_STATS_WIDGET_CLASS,
    COMMITTEES_COMMAND_CENTER_STATS_WIDGET_METADATA,
    CommitteesCommandCenterStatsWidgetComponent,
} from './committees-command-center-stats-widget.component';
export type {
    CommandCenterCommitteeRow,
    CommandCenterMeetingLinkRow,
    CommandCenterMembershipRow,
    CommandCenterMinuteRow,
    CommandCenterStatsComputationInput,
    CommandCenterTaskLinkRow,
    CommandCenterTaskRow,
    CommandCenterTermRow,
    CommitteesCommandCenterStatsSummary,
    ExpiringTermSpotlightItem,
} from './committees-command-center-stats-widget.component';

export {
    ACTION_ITEMS_TASK_FIELDS,
    BuildCommitteeActionItemsSummary,
    COMMITTEES_ACTION_ITEMS_SUPPORTED_SURFACES,
    COMMITTEES_ACTION_ITEMS_WIDGET_CLASS,
    COMMITTEES_ACTION_ITEMS_WIDGET_METADATA,
    CommitteesActionItemsWidgetComponent,
} from './committees-action-items-widget.component';
export type {
    ActionItemMeetingLinkRow,
    ActionItemMinuteQueryRow,
    ActionItemTaskLinkRow,
    ActionItemTaskQueryRow,
    CommitteeActionItemKind,
    CommitteeActionItemViewModel,
    CommitteeActionItemsComputationInput,
    CommitteesActionItemsSummary,
} from './committees-action-items-widget.component';

export {
    BuildMyCommitteesOverviewSummary,
    COMMITTEES_MY_OVERVIEW_SUPPORTED_SURFACES,
    COMMITTEES_MY_OVERVIEW_WIDGET_CLASS,
    COMMITTEES_MY_OVERVIEW_WIDGET_METADATA,
    CommitteesMyOverviewWidgetComponent,
    MY_OVERVIEW_MEMBERSHIP_FIELDS,
} from './committees-my-overview-widget.component';
export type {
    CommitteesMyOverviewSummary,
    MyCommitteeSeatViewModel,
    MyCommitteesOverviewComputationInput,
    MyOverviewMembershipRow,
    MyOverviewRoleRow,
    MyOverviewTermRow,
} from './committees-my-overview-widget.component';

/** Retains all compiled Committees `BaseDashboardPart` widgets against tree-shaking. */
export function LoadCommitteesWidgets(): void {
    void CommitteesUpcomingMeetingsWidgetComponent;
    void CommitteesOpenMotionsWidgetComponent;
    void CommitteesHealthSummaryWidgetComponent;
    void CommitteesCommandCenterStatsWidgetComponent;
    void CommitteesActionItemsWidgetComponent;
    void CommitteesMyOverviewWidgetComponent;
}
