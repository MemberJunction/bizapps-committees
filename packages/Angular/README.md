# `@mj-biz-apps/committees-ng`

Angular UI components, entity forms, custom form panels, Collaboration Space UI drivers, and MJ Explorer resources for the **MemberJunction Committees OpenApp** (`C4` Collaboration / Tasks / Voting architecture).

## Dependency Model (`@memberjunction/*` & OpenApp Sibling Peers)

Following the BizApps bounded peer-dependency standard:

- `peerDependencies`: `"^6.3.0-edge.1"` for MemberJunction libraries (`@memberjunction/ng-artifacts`, `@memberjunction/ng-dashboard-viewer`, `@memberjunction/ng-ui-components`, `@memberjunction/ng-base-types`, `@memberjunction/ui-primitives-core`, etc.) and sibling OpenApp UI/entity packages (`@mj-biz-apps/collaboration-core`, `collaboration-engine-base`, `collaboration-entities`, `collaboration-ng`, `collaboration-ng-widgets`, `tasks-ng`, `tasks-ng-widgets`, `voting-engine-base`, `voting-entities`, `voting-ng`, `voting-ng-widgets`).
- `devDependencies`: pinned `"6.3.0-edge.1"` to anchor local `ngc` builds and Vitest runs; never shipped in `dependencies`.

## MJ UI Primitives Adoption (`@memberjunction/ui-primitives-core/angular`)

Governance workspaces compose standalone One Contract UI primitives directly inside `CommitteesModule` (zero proxy wrappers, semantic `--mj-*` tokens only):

- **Command Center (`CommandCenterComponent`, `CommandCenterStatsComponent`, `HealthGridComponent`, `WeekRailComponent`, `AttentionRailComponent`)**:
  - Uses `<mj-stat-tile>` for the 4 portfolio KPI tiles, `<mj-surface>` (`[mjSurfaceHeader]`/`[mjSurfaceBody]`/`[mjSurfaceFooter]`) for the governance health table surface, `<mj-card>` (`[mjCardHeader]`/`[mjCardBody]`) for rail and status cards, `<mj-row>` (`[mjRowLeading]`/`[mjRowContent]`/`[mjRowTrailing]`) for interactive week/attention items, and `<mj-badge>` for header/quorum/term/minutes/actions status indicators.
- **Management Committee List (`ManagementCommitteeListComponent`)**:
  - Uses strongly-typed `ManagementCommitteeRow` / `CommitteeStatus` models (`mjBizAppsCommitteesCommitteeEntity['Status']`), `<mj-stat-tile>` summary metrics, `<mj-surface>` sunken toolbar container, interactive `<mj-card>` committee cards, and `<mj-badge>` type/status badges.
- **Motions & Ballots (`MotionsBallotsComponent`)**:
  - Uses `<mj-stat-tile>` ballot register KPIs, `<mj-card>` open ballot hero & immutable audit trail cards, `<mj-metric>` participation/threshold metrics, `<mj-row>` voter roll & audit rows, `<mj-surface>` motion register container, and `<mj-badge>` status/voter badges.
- **Read-Only Form Panels (`CustomFormsModule` / `BaseFormPanel`)**:
  - **`CommitteeHeaderPanel` (`form-panel:Committees:header`) & `MeetingHeaderPanel` (`form-panel:MeetingGovernances:header`)**: Wrapped in bare frameless `<mj-surface Level="bare" [Frameless]="true" Padding="none">`, using `<mj-row>` for the hero identity/actions header and `<mj-metric>` for the collapsible summary metrics row (`fa-solid` icons, `UserInfoEngine.Instance` collapse state, zero extra `<mj-card>` wrappers).
  - **`CommitteeOverviewPanel` (`form-panel:Committees:overview`) & `MeetingOverviewPanel` (`form-panel:MeetingGovernances:overview`)**: Wrapped in bare frameless `<mj-surface Level="bare" [Frameless]="true" Padding="none">`, preserving the two-card layout with `<mj-card>`, `<mj-badge>` counts/status chips, `<mj-row>` record-linked and detail rows, `<mj-icon>` empty/error rows, and fail-closed `RunView.FromMetadataProvider(...).RunViews(...)` guards (`IsValidUUID`, `CurrentUser`, `CanRead`, `LogError`).
  - **Untouched / Skipped Form-Panel Candidates**: Interactive delegation shells (`PersonCommitteesPanel`, `CommitteeRosterPanel`), MJ Docs viewers (`ArtifactDocumentFormPanel`, `MinuteDocumentFormPanel`), interactive hierarchy tree (`CommitteeGovernanceTreePanel`), and interactive seat/grid components (`CommitteeMembersComponent`, `PersonCommitteesComponent`, `committee-seat-data.ts`) remain unchanged.

## Pluggable Dashboard Widgets (`BaseDashboardPart` / `LoadCommitteesWidgets`)

Standalone compiled Angular widgets exported from `@mj-biz-apps/committees-ng` (`src/lib/widgets/`, retained via `LoadCommitteesWidgets()`), composed strictly from `@memberjunction/ui-primitives-core/angular` (`<mj-surface>`, `<mj-card>`, `<mj-stat-tile>`, `<mj-metric>`, `<mj-badge>`, `<mj-row>`, `<mj-icon>`) with semantic `--mj-*` tokens and fail-closed `CurrentUser` / scope guards (neither widget is declared or exported by `CommitteesModule`):

| Widget Class | Registration Key (`BaseDashboardPart`) | Icon | Kind | Supported Surfaces | Default Span | Source App |
|---|---|---|---|---|---|---|
| `CommitteesUpcomingMeetingsWidgetComponent` | `CommitteesUpcomingMeetingsWidget` | `fa-solid fa-calendar-days` | `compiled-angular` | `['home', 'dashboard', 'tray', 'companion']` | `{ colSpan: 6, rowSpan: 2 }` | `Committees` |
| `CommitteesOpenMotionsWidgetComponent` | `CommitteesOpenMotionsWidget` | `fa-solid fa-gavel` | `compiled-angular` | `['home', 'dashboard', 'desktop-widget']` | `{ colSpan: 6, rowSpan: 2 }` | `Committees` |

## Collaboration Space UI Drivers & Band-Aware Architecture

Committees mounts directly inside Collaboration Spaces via `LoadCommitteeSpaceUIDrivers()`:

- **`CommitteeSpaceUIDriver` (`committee`) & `TermSpaceUIDriver` (`committee-term`)**:
  - **Overview Cards (`BaseSpaceOverviewCard`)**:
    - `CommitteeCharterCardComponent` (`side: 'Shared'`, `placement: 'hero'`) — Committee Charter, active term, next meeting, open elections, and approved minutes (`COLLAB_OPEN_ARTIFACT` slide-over trigger).
    - `CommitteeOfficerOpsCardComponent` (`side: 'Team'`, `placement: 'rail'`) — Officer-only quorum risk forecast, renewal pipeline, and executive sessions (hidden from `Shared`-band external participants).
  - **Contributed Tabs (`BaseSpaceTab`)**:
    - `CommitteeOverviewTabComponent` (`committee:overview`) — Band-aware Bento governance overview.
    - `CommitteeMeetingsTabComponent` (`committee:meetings`) — Wraps Collaboration `<mjc-space-meetings-tab>` + `Committees: Meeting Governances` + Capture Motion + Approved Minutes MJ Doc link.
    - `CommitteeMotionsBallotsTabComponent` (`committee:motions-ballots`) — Motion register, `MotionService.LaunchMotionVote`, `VotingEngineBase` configuration, `<mj-voting-explorer-ballot>`, `VotingVerifyReceiptOperation` receipt check, and `MotionService.SyncMotionResultsFromVoting`.
    - `CommitteeMinutesDocsTabComponent` (`committee:library`) — Wraps `<mjc-space-library>` + `#104` dual-read `<committees-minute-document-viewer>` / `<committees-artifact-preview>`, filtering `Team`-band drafts away when `!CanSeeTeamSide`.
    - `CommitteeWorkTabComponent` (`committee:work`) — Wraps `<mjc-space-work-workspace>` for committee-linked Tasks & WBS groups.
    - `CommitteeRosterTermsTabComponent` (`committee:roster`) — Terms (`ParentID`), inline `RenewalIntent` updates, next-term staging via `TermRenewalService`, and Collaboration `SyncSeats` preview (`Memberships` ↔ `Space Members`).
  - **Governance Hooks**: `GetHeaderChips` (guards Team-band quorum chips), `GetHeaderActions` (exposes Command Center only to internal Command Center roles), `GetDetailsForm` (hides `ParentID` & `ClosedAt`), and `TermSpaceUIDriver.BeforeInvite` (rejects invites to closed terms or `Team`-band invites for standard members).
- **`CommitteeSpaceDataService`**: Bounded 24-entry LRU cache per normalized `spaceTypeCode:spaceId` key, automatic cache flush when `Metadata.CurrentUser?.ID` changes, in-flight promise deduplication, `CommitteesLookupEngine` / `VotingEngineBase` usage, and batched `RunViews` with `ResultType: 'simple'`.

## Dual-Surface Landing & Role Gating

- **Member Surface (`My Committees` / `MemberHomeComponent`)**: Primary landing experience for committee members and external `Space Participant` users, backed by `MJ_BizApps_Tasks: Meetings` / `Meeting Attendees` / `Meeting Agenda Items` and `MJ_BizApps_Voting: Elections` + `<mj-voting-explorer-ballot>`.
- **Staff Surface (`Command Center` / `CommandCenterComponent`)**: Restricted to internal staff (`Committee Admin`, `Developer`, `Administrator`, `Owner`, or `Team`-band users). Direct deep-links by external `Space Participant` users short-circuit before loading portfolio metrics (`AccessDenied = true`) and redirect to `My Committees` (`NavigationService.SwitchToApp('B5D2C7A4-3E61-4E8B-9F2A-6C815D9E4A01', 'My Committees')`).

## Dual-Read Minutes & `<mj-artifact-viewer-panel>` Integration

### `MinuteDocumentViewerComponent` (`<committees-minute-document-viewer>`)

Wired into `MinutesReviewComponent`, `MeetingDetailViewComponent`, `CommitteeMinutesDocsTabComponent`, and `MinuteDocumentFormPanel` (`slot: 'after-fields'` on `Committees: Minutes`):

- **Pinned MJ Docs (`MJArtifactID` + `ApprovedArtifactVersionID`)**: Renders the immutable approved snapshot (`CanEdit = false`).
- **Live Draft MJ Docs (`MJArtifactID` set, `ApprovedArtifactVersionID IS NULL`)**: Renders live versions with officer pinning support.
- **Legacy Minutes (`MJArtifactID IS NULL`)**: Renders `Minute.Content` intact with opt-in bridging via `MinuteArtifactBridgeService`.

## OpenApp v3 Readiness & UI Hygiene

- **Dual Form Registration Parity**: `LoadCommitteesClient` (`mj-app.json` `startupExport`) retains `GeneratedFormsModule`, all 11 C4 `@RegisterClass(BaseFormComponent, 'Committees: ...')` form classes, `CustomFormsModule` (`@RegisterClassEx(BaseFormPanel, ...)` panels), and `LoadCommitteeSpaceUIDrivers()`.
- **Navigation & Resource Parity**: Every `BaseResourceComponent` is wired in application `DefaultNavItems` or mounted in a wired parent template, using `<mj-page-layout>`, `queueMicrotask(() => this.NotifyLoadStarted())`, and `NotifyLoadComplete()`.
- **Tokens & Preferences**: Uses semantic `--mj-*` CSS custom properties exclusively (zero hardcoded `#hex`/`rgb()`/`rgba()`/`hsl()` color literals, zero `window.print()`, zero `localStorage`), `ChangeDetectionStrategy.OnPush`, and `UserInfoEngine.Instance`.

## Build & Test

```bash
pnpm --filter @mj-biz-apps/committees-ng build
pnpm --filter @mj-biz-apps/committees-ng test
```
