import { LoadCommitteesUpcomingMeetingsWidget } from './committees-upcoming-meetings-widget.component';

export {
    BuildMeetingIdsFilterChunks,
    BuildUpcomingMeetingsFilter,
    BuildUpcomingMeetingsSummary,
    COMMITTEES_MEETING_GOVERNANCES_ENTITY,
    COMMITTEES_MEETINGS_ENTITY,
    COMMITTEES_SOURCE_APP,
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA,
    ClampUpcomingMeetingsRowCount,
    CommitteesUpcomingMeetingsWidgetComponent,
    DEFAULT_UPCOMING_MEETINGS_MAX_ROWS,
    LoadCommitteesUpcomingMeetingsWidget,
    MAX_UPCOMING_MEETINGS_MAX_ROWS,
    MEETING_GOVERNANCE_FIELDS,
    MIN_UPCOMING_MEETINGS_MAX_ROWS,
    ResolveUpcomingMeetingsMaxRows,
    UPCOMING_MEETING_FIELDS,
    UPCOMING_MEETINGS_SUPPORTED_SURFACES,
    UPCOMING_MEETINGS_WINDOW_DAYS,
    type CommitteesPrimitiveIconName,
    type CommitteesUpcomingMeetingsWidgetDiscoveryMetadata,
    type CommitteesWidgetBaseSurface,
    type CommitteesWidgetHostContext,
    type CommitteesWidgetHostProps,
    type CommitteesWidgetInvokeActionRequest,
    type CommitteesWidgetInvokeActionResult,
    type CommitteesWidgetJsonObject,
    type CommitteesWidgetJsonValue,
    type CommitteesWidgetNotifyRequest,
    type CommitteesWidgetOpenRecordRequest,
    type CommitteesWidgetSettingsSchema,
    type CommitteesWidgetSizeClass,
    type CommitteesWidgetStandardSizeClass,
    type CommitteesWidgetSurface,
    type MeetingGovernanceCommitteeRow,
    type UpcomingMeetingItem,
    type UpcomingMeetingRow,
    type UpcomingMeetingsSummary,
} from './committees-upcoming-meetings-widget.component';

/** Retains all compiled Committees dashboard widgets against production tree-shaking. */
export function LoadCommitteesWidgets(): void {
    LoadCommitteesUpcomingMeetingsWidget();
}
