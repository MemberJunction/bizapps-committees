import {
    CommitteesOpenMotionsWidgetComponent,
    LoadCommitteesOpenMotionsWidget,
} from './committees-open-motions-widget.component';
import {
    CommitteesUpcomingMeetingsWidgetComponent,
    LoadCommitteesUpcomingMeetingsWidget,
} from './committees-upcoming-meetings-widget.component';

export * from './committees-widget-base';
export * from './committees-upcoming-meetings-widget.component';
export * from './committees-open-motions-widget.component';

/**
 * Tree-shaking retention helper ensuring all Committees compiled widgets stay registered
 * in `MJGlobal.Instance.ClassFactory` under `BaseDashboardPart`.
 */
export function LoadCommitteesWidgets(): void {
    LoadCommitteesUpcomingMeetingsWidget();
    LoadCommitteesOpenMotionsWidget();
    void CommitteesUpcomingMeetingsWidgetComponent;
    void CommitteesOpenMotionsWidgetComponent;
}
