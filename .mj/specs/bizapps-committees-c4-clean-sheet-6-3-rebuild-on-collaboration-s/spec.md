# Specification — BizApps Committees C4 Clean-Sheet 6.3 Rebuild

## 1. Overview & Architecture

`MemberJunction/bizapps-committees` v6.3 (**C4**) is a clean-sheet governance rebuild layered on four upstream MemberJunction OpenApps and MJ Core (`>=6.3.0-edge.1 <7.0.0`):

1. **BizApps Common (`@mj-biz-apps/common-*`)**: Shared `People` and `Organizations`.
2. **BizApps Collaboration (`@mj-biz-apps/collaboration-*`)**: `Committees: Committees` (`Type='committee'`) and `Committees: Terms` (`Type='committee-term'`) are disjoint IsA subtypes of `MJ_BizApps_Collaboration: Spaces`, inheriting `Space.Name`, `Description`, `ParentID`, `OwnerID`, `StartedAt`, `PlannedCloseAt`, `ClosedAt`, `Discoverability`, `SpaceTypeID`, and `InheritsMembership`.
3. **BizApps Tasks (`@mj-biz-apps/tasks-*`)**: Replaces legacy C3 meeting/agenda/attendance/video tables with `MJ_BizApps_Tasks: Meetings`, `Meeting Links`, `Meeting Agenda Items` (9 parliamentary `MeetingAgendaItemTypes`), `Meeting Attendees`, `Meeting Notes`, and `Video Providers`, paired 1:1 with `Committees: Meeting Governances`.
4. **BizApps Voting (`@mj-biz-apps/voting-*`)**: Replaces legacy C3 `Ballot` and `Vote` tables with verifiable `MJ_BizApps_Voting: Elections` linked via `Committees: Motions.VotingElectionID`.
5. **MJ Docs (`MJ: Artifacts` & `MJ: Artifact Versions`)**: Backs `Committees: Minutes` (`MJArtifactID` + immutable `ApprovedArtifactVersionID`) and native `Committees: Artifacts` (`MJArtifactID`), with Collaboration `SpaceItem` delegation (`DelegateEntityID`/`DelegateRecordID`) and `Team` -> `Shared` promotion upon formal minute approval.

## 2. Dual-DBMS Schema & Migrations

- **T-SQL Migration**: `migrations/V202611281200__v6.3.x__Committees_On_Collaboration_Tasks_And_Voting.sql`
- **Deterministic PostgreSQL Counterpart**: `migrations-pg/V202611281200__v6.3.x__Committees_On_Collaboration_Tasks_And_Voting.pg.sql` (`-- @mj-pg-provenance: split-bake v1`)
- **Retired Legacy Tables (6)**: `Meeting`, `AgendaItem`, `Attendance`, `VideoProvider`, `Ballot`, `Vote` (+ SPs, views, MJ entity metadata, legacy `Visible Votes` RLS filter, and Predictive Studio ML rows).
- **Remaining 11 Tables in `__mj_BizAppsCommittees`**: `Type`, `Committee` (IsA `Space`), `Term` (IsA `Space`), `Role`, `Membership`, `MeetingGovernance` (1:1 `MeetingID` + `CommitteeID`), `Motion` (`CommitteeID`, `VotingElectionID`), `ArtifactType`, `Artifact`, `Minute`, `Comment`.

## 3. Server Drivers, Entities, Core Services & Actions

- **Entities (`@mj-biz-apps/committees-entities`)**:
  - `CommitteeEntityCustom`: defaults `SpaceTypeID` (`5FABEBE3-0207-4DB2-8B4C-8DAF0178A3C6`), `InheritsMembership = false`, syncs `Dissolved` <-> `ClosedAt`, preserves `ClosedAt` on closed re-save, ensures Owner `SpaceMember` seat.
  - `TermEntityCustom`: defaults `SpaceTypeID` (`B7CA4E22-91F3-4E04-A812-3C9F08D42E11`), `InheritsMembership = true`, syncs `Completed` <-> `ClosedAt`.
  - `MinuteEntityCustom` & `MembershipEntityCustom`: enforce MJ Docs version-ownership & active-term seat invariants.
- **Collaboration Space Server Drivers (`@mj-biz-apps/committees-core-entities-server`)**:
  - `CommitteeSpaceServerDriver`: enforces max-1-open-term per committee, blocks manual edits/removals on `SyncSource = 'committees:membership'` seats, `SyncCommitteeSeats` role/band mapping (`Chair`/`Co-Chair` -> `Owner`/`Team`, `IsOfficer` -> `Admin`/`Team`, regular member -> Shared-band role), blocks closing/dissolving while a linked `MJ_BizApps_Voting: Elections` record is `Open`, enforces read-only chat/message rules when `Dissolved`/`ClosedAt != null`, and redacts officer-only / `HasExecutiveSession` data in `BuildAgentContext` when Shared viewers are present.
  - `TermSpaceServerDriver`: enforces parent Committee presence, `InheritsMembership = true`, leaf-space restriction (no child spaces under Term), open-election close refusal, ancestor-aware read-only enforcement, and band-aware `BuildAgentContext`.
- **Core Services & Actions (`@mj-biz-apps/committees-core` & `@mj-biz-apps/committees-actions`)**:
  - `CommitteesLookupEngine`: bounded lookup caching for `Roles`, `Types`, `Artifact Types` (with zero `VideoProviders`).
  - `MotionService`, `CreateMotionVoteAction` (`Committees.CreateMotionVote`), `SyncMotionResultsAction` (`Committees.SyncMotionResults`).
  - `MinuteArtifactBridgeService`, `HandoffMeetingNoteToMinuteAction` (`Committees.HandoffMeetingNoteToMinute`).

## 4. Dual-Surface Angular UI & OpenApp v3 Readiness (`@mj-biz-apps/committees-ng`)

- **Dual-Surface Landing & Internal Gate**:
  - `CommandCenterComponent`: restricted via `CommitteePermissionHelper.CanAccessCommandCenter()` (`Committee Admin`, `Developer`, `Owner`, or `Committee Management` app access); redirects external `Space Participant` users cleanly to `My Committees`.
  - `MemberHomeComponent`: Collaboration Space-backed landing surface for members and external `Space Participant` users.
- **Collaboration Space UI Drivers (`CommitteeSpaceUIDriver`, `TermSpaceUIDriver`) & 6 `BaseSpaceTab` Components**:
  - `committee:overview` (`CommitteeOverviewTabComponent`), `committee:meetings` (`CommitteeMeetingsTabComponent`), `committee:motions-ballots` (`CommitteeMotionsBallotsTabComponent` embedding `<mj-voting-explorer-ballot>`), `committee:library` (`CommitteeMinutesDocsTabComponent` embedding `<mj-artifact-viewer-panel>` with Shared-band Approved-only filter), `committee:work` (`CommitteeWorkTabComponent` embedding `<mj-collab-space-work>`), `committee:roster` (`CommitteeRosterTermsTabComponent`).
- **Bounded Space Bundle Cache**: `CommitteeSpaceDataService` implements `ConversationEngine`-style bounded LRU caching (`MAX_CACHED_BUNDLES = 32`), in-flight deduplication, user-switch clearing, and `BaseEntity` mutation invalidation.
- **Pluggable Dashboard Widgets (`BaseDashboardPart` + `WidgetHostProps`)**:
  - `CommitteesUpcomingMeetingsWidgetComponent` (`CommitteesUpcomingMeetingsWidget`, `fa-solid fa-calendar-days`, `supportedSurfaces: ['home', 'dashboard', 'tray', 'companion']`, `defaultSpan: { colSpan: 4, rowSpan: 2 }`, source entity `MJ_BizApps_Tasks: Meetings` filtered to future non-cancelled/non-completed rows).
  - `CommitteesOpenMotionsWidgetComponent` (`CommitteesOpenMotionsWidget`, `fa-solid fa-gavel`, `supportedSurfaces: ['home', 'dashboard', 'desktop-widget']`, `defaultSpan: { colSpan: 4, rowSpan: 2 }`, source entity `Committees: Motions` filtered to `Result IN ('Pending', 'Tabled')` with `OPEN_MOTIONS_AGGREGATES`).
  - Both widgets are retained by `LoadCommitteesWidgets()` inside `LoadCommitteesClient()`, compose `@memberjunction/ui-primitives-core/angular` inside `<mj-surface Level="bare" [Frameless]="true" Padding="none">` with `--mj-*` tokens, and rely on responsive layout for mobile viewports.

## 5. RLS, Chief of Staff & Verification

- **Row-Level Security**: 8 `Collaboration: Data Reach` filters (`C0300001-*`) backed by `fnCollaborationAccess` and `fnCollaborationMeetingAccess` across `Committees`, `Terms`, `Memberships`, `Motions`, `Minutes`, `Artifacts`, `Comments`, and `Meeting Governances`.
- **Chief of Staff Skill (`Committees & Governance`)**: Updated in `metadata/chief-of-staff-skills/` to query C4 entities via `RunView` with zero legacy table references.
- **Verification**:
  - Unit tests (`pnpm run test`) across all packages + `@mj-biz-apps/committees-integration-tests` static/registration/catalog-sync tests.
  - Dual-DBMS integration suite (`test-harnesses/integration.mjs` + `packages/IntegrationTests`: `committees-world`, `c4-collaboration-meetings`, `voting-motion-ballots`, `minute-artifact-dual-read`, `pg-parity-and-boundary`, `pluggable-widgets`) verified across SQL Server and PostgreSQL.
