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
    ENTITY_MOTIONS,
    ENTITY_PEOPLE,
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

/** Retains both compiled Committees `BaseDashboardPart` widgets against tree-shaking. */
export function LoadCommitteesWidgets(): void {
    void CommitteesUpcomingMeetingsWidgetComponent;
    void CommitteesOpenMotionsWidgetComponent;
}
