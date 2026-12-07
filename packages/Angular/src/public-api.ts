// Import entity package to trigger @RegisterClass decorators for C4 entity subclasses.
import '@mj-biz-apps/committees-entities';

// Generated form components (triggers @RegisterClass for form components).
// Re-exported so consumers can import GeneratedFormsModule from this package.
export * from './lib/generated/generated-forms.module';

// Custom form panels (triggers @RegisterClassEx for header, overview, and MJ Docs panels)
import './lib/custom/custom-forms.module';
export * from './lib/custom/custom-forms.module';
export { CommitteeHeaderPanel } from './lib/custom/form-panels/committee-header.panel';
export { CommitteeOverviewPanel } from './lib/custom/form-panels/committee-overview.panel';
export { CommitteeGovernanceTreePanel } from './lib/custom/form-panels/committee-governance-tree.panel';
export { CommitteeRosterPanel } from './lib/custom/form-panels/committee-roster.panel';
export { PersonCommitteesPanel } from './lib/custom/form-panels/person-committees.panel';
export { PersonCommitteesComponent } from './lib/custom/form-panels/person-committees.component';
export { CommitteeMembersComponent } from './lib/custom/form-panels/committee-members.component';
export { CommitteeRosterComponent } from './lib/membership/committee-roster.component';
export { MeetingHeaderPanel } from './lib/custom/form-panels/meeting-header.panel';
export { MeetingOverviewPanel } from './lib/custom/form-panels/meeting-overview.panel';
export { MinuteDocumentFormPanel } from './lib/custom/form-panels/minute-document.panel';
export { ArtifactDocumentFormPanel } from './lib/custom/form-panels/artifact-document.panel';

// Collaboration Space UI drivers, overview cards, and contributed tabs
export {
    COMMITTEE_SPACE_TYPE_CODE,
    TERM_SPACE_TYPE_CODE,
    CommitteeSpaceUIDriver,
    TermSpaceUIDriver,
    LoadCommitteeSpaceUIDrivers,
} from './lib/drivers/committee-space-ui-driver';
export { CommitteeCharterCardComponent } from './lib/drivers/cards/committee-charter-card.component';
export { CommitteeOfficerOpsCardComponent } from './lib/drivers/cards/committee-officer-ops-card.component';
export { CommitteeOverviewTabComponent } from './lib/drivers/tabs/committee-overview-tab.component';
export { CommitteeMeetingsTabComponent } from './lib/drivers/tabs/committee-meetings-tab.component';
export { CommitteeMotionsBallotsTabComponent } from './lib/drivers/tabs/committee-motions-ballots-tab.component';
export { CommitteeMinutesDocsTabComponent } from './lib/drivers/tabs/committee-minutes-docs-tab.component';
export { CommitteeWorkTabComponent } from './lib/drivers/tabs/committee-work-tab.component';
export { CommitteeRosterTermsTabComponent } from './lib/drivers/tabs/committee-roster-terms-tab.component';
export { CommitteeSpaceDataService } from './lib/services/committee-space-data.service';
export type {
    CommitteeSpaceBundle,
    CommitteeSpaceHeaderSummary,
    CommitteeTermSummary,
    CommitteeMembershipSummary,
    CollaborationSeatSummary,
    SyncSeatPreviewRow,
    CommitteeMeetingGovernanceSummary,
    CommitteeMeetingSummary,
    CommitteeElectionSummary,
    CommitteeMotionSummary,
} from './lib/services/committee-space-data.service';

export * from './lib/module';
export * from './lib/dashboard/committee-dashboard.component';
export * from './lib/committee-list/committee-list.component';
export * from './lib/committee-list/committee-edit-dialog.component';
export * from './lib/meeting-list/meeting-list.component';
export * from './lib/meeting-list/meeting-edit-dialog.component';
export * from './lib/tasks/task-tracker.component';
export * from './lib/documents/document-browser.component';
export * from './lib/documents/document-edit-dialog.component';
export * from './lib/documents/document-preview-panel.component';
export * from './lib/documents/committee-artifact-preview.component';
export * from './lib/shared/person-picker.component';
export * from './lib/shared/committee-permission-helper';
export * from './lib/comments/comment-thread.component';
export * from './lib/agenda/agenda-item-edit-dialog.component';
export * from './lib/agenda/agenda-record-link.component';
export * from './lib/agenda/agenda-record-link';
export * from './lib/motions/motion-edit-dialog.component';
export * from './lib/terms/term-edit-dialog.component';
export * from './lib/membership/membership-list.component';
export * from './lib/membership/membership-panel.component';
export * from './lib/membership/membership-edit-dialog.component';
export * from './lib/membership/person-detail-panel.component';
export * from './lib/minutes/generate-minutes-panel.component';
export * from './lib/minutes/minute-dual-read.model';
export * from './lib/minutes/minute-document-viewer.component';
export * from './lib/meeting-detail/meeting-detail-view.component';
export * from './lib/management-committee-list/management-committee-list.component';
export * from './lib/management-membership-list/management-membership-list.component';
export * from './lib/bulk-import/bulk-import-panel.component';
export * from './lib/command-center/command-center.component';
export * from './lib/committee-workspace/committee-workspace.component';
export * from './lib/motions-ballots/motions-ballots.component';
export * from './lib/motions-ballots/e-ballot-dialog.component';
export * from './lib/live-meeting/live-meeting.component';
export * from './lib/minutes-review/minutes-review.component';
export * from './lib/people-terms/people-terms.component';
export * from './lib/people-terms/succession-suggestions.component';
export * from './lib/people-terms/term-renewal-wizard.component';
export * from './lib/motions-ballots/ballot-close-dialog.component';
export * from './lib/meeting-detail/agenda-builder.component';
export * from './lib/shared/person-create-dialog.component';
export * from './lib/member-home/member-home.component';

// Pluggable compiled-Angular dashboard widgets (BaseDashboardPart)
export * from './lib/widgets';
