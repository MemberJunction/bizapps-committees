export {
    COMMITTEES_MEETINGS_ENTITY,
    COMMITTEES_MOTIONS_ENTITY,
    COMMITTEES_SOURCE_APP,
    CanReadEntity,
    ClampWidgetMaxRows,
    ExtractRecordIDFromOpenRequest,
    IsCompactWidgetSurface,
    ReadPanelPropInteger,
    ReadPositiveIntegerSetting,
    ResolveWidgetMaxRows,
    type CommitteesPrimitiveIconName,
    type CommitteesWidgetDiscoveryMetadata,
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
} from './widget-shared';

export {
    BuildUpcomingMeetingsFilter,
    BuildUpcomingMeetingsSummary,
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA,
    CommitteesUpcomingMeetingsWidgetComponent,
    DEFAULT_UPCOMING_MEETINGS_MAX_ROWS,
    LoadCommitteesUpcomingMeetingsWidget,
    MAX_UPCOMING_MEETINGS_MAX_ROWS,
    MIN_UPCOMING_MEETINGS_MAX_ROWS,
    UPCOMING_MEETINGS_AGGREGATE_MAX_ROWS,
    UPCOMING_MEETING_FIELDS,
    UPCOMING_MEETINGS_SUPPORTED_SURFACES,
    UPCOMING_MEETINGS_WEEK_DAYS,
    UPCOMING_MEETINGS_WINDOW_DAYS,
    type UpcomingMeetingItem,
    type UpcomingMeetingRow,
    type UpcomingMeetingsSummary,
} from './committees-upcoming-meetings-widget.component';

export {
    BuildOpenMotionsFilter,
    BuildOpenMotionsSummary,
    COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
    COMMITTEES_OPEN_MOTIONS_WIDGET_METADATA,
    CommitteesOpenMotionsWidgetComponent,
    DEFAULT_OPEN_MOTIONS_MAX_ROWS,
    LoadCommitteesOpenMotionsWidget,
    MAX_OPEN_MOTIONS_MAX_ROWS,
    MIN_OPEN_MOTIONS_MAX_ROWS,
    OPEN_MOTIONS_AGGREGATE_BALLOTS_ALIAS,
    OPEN_MOTIONS_AGGREGATE_MAX_ROWS,
    OPEN_MOTIONS_AGGREGATE_PENDING_ALIAS,
    OPEN_MOTIONS_AGGREGATE_TABLED_ALIAS,
    OPEN_MOTIONS_AGGREGATES,
    OPEN_MOTION_FIELDS,
    OPEN_MOTION_STATUSES,
    OPEN_MOTIONS_SUPPORTED_SURFACES,
    type OpenMotionItem,
    type OpenMotionRow,
    type OpenMotionStatusBadge,
    type OpenMotionsSummary,
} from './committees-open-motions-widget.component';

import { LoadCommitteesOpenMotionsWidget } from './committees-open-motions-widget.component';
import { LoadCommitteesUpcomingMeetingsWidget } from './committees-upcoming-meetings-widget.component';

/**
 * Tree-shaking prevention retaining all Committees compiled Angular pluggable widgets in
 * `@RegisterClass(BaseDashboardPart, ...)` registries.
 */
export function LoadCommitteesWidgets(): void {
    LoadCommitteesUpcomingMeetingsWidget();
    LoadCommitteesOpenMotionsWidget();
}
