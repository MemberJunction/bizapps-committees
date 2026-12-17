# @mj-biz-apps/committees-ng

## 7.2.0

### Minor Changes

- 1a23a0b: Add migration `V202612170330__v7.2.x__Drop_Legacy_Hierarchy_Functions` (SQL Server and PostgreSQL) dropping the six remaining orphaned legacy hierarchy functions (`fnAgendaItemParentAgendaItemID_{GetHierarchyMeta,GetDescendants,GetAncestors}` and `fnCommitteeParentCommitteeID_{GetHierarchyMeta,GetDescendants,GetAncestors}`, plus their PostgreSQL snake_case counterparts) left behind after `V202611281200` dropped `AgendaItem` and `Committee.ParentCommitteeID`.

### Patch Changes

- Updated dependencies [1a23a0b]
  - @mj-biz-apps/committees-core@7.2.0
  - @mj-biz-apps/committees-entities@7.2.0

## 7.1.0

### Minor Changes

- ea6c66f: Add migration `V202612170140__v7.1.x__Drop_Legacy_RootID_Functions` (SQL Server and PostgreSQL) dropping the two orphaned legacy root-ID functions (`fnAgendaItemParentAgendaItemID_GetRootID` and `fnCommitteeParentCommitteeID_GetRootID`) left behind after `V202611281200` dropped `AgendaItem` and `Committee.ParentCommitteeID`.

### Patch Changes

- Updated dependencies [ea6c66f]
  - @mj-biz-apps/committees-core@7.1.0
  - @mj-biz-apps/committees-entities@7.1.0

## 7.0.0

### Major Changes

- 6e51649: Release v7.0.0 for MemberJunction 6.3 (`6.3.0-edge.4`) with full PostgreSQL migration parity and updated v7.x BizApp dependencies (`common@7.0.2`, `tasks@7.0.0`, `collaboration@7.0.0`, `voting@7.0.0`).

### Minor Changes

- d91ca92: Clean-sheet 6.3 C4 foundation: rebuild Committees on Collaboration Spaces (IsA subtypes), Tasks Meetings, MJ Docs, and BizApps Voting, add MeetingGovernance, parliamentary agenda item types, and Collaboration RLS filters.
- 3984dca: Add strictly additive `MJArtifactID` and `ApprovedArtifactVersionID` foreign keys to `Committees: Minutes` and `MJArtifactID` to `Committees: Artifacts` (with deterministic PostgreSQL `split-bake v1` parity), regenerate CodeGen entities/resolvers/forms with `MinuteEntityCustom` ownership validation, implement `MinuteArtifactBridgeService` dual-read/pinning/opt-in bridging helpers, integrate `@memberjunction/ng-artifacts` (`<mj-artifact-viewer-panel>`) into Minutes viewing/review and Artifact previews while preserving legacy `Minute.Content` and external URL links, and add dual-DBMS integration checks and the MJ Docs vs. Comments vs. Quick Notes architectural rubric.
- 7695c1f: Consolidate fresh-install baseline (`B202611251200__v6.3__Committees_Baseline_Metadata_Sync.sql`) with an `IF NOT EXISTS` guard around the shared `"Video Provider OAuth"` credential type (`DAA02013-510D-41F4-BFAA-9250C7BC7D37`) owned by `bizapps-tasks`, and remove the duplicate `credential-types` metadata seed from `bizapps-committees`.
- eb711ff: Add declarative `metadata/applications/` entries setting `Committees` (`DefaultForNewUser: false`, `DefaultSequence: 460`) and `Committee Management` (`DefaultForNewUser: false`, `DefaultSequence: 465`), and register `applications` in `metadata/.mj-sync.json`.
- 33bb016: Fix fresh SQL Server migration ordering in `V202611281200`, seal an RLS gap where the `UI` role lacked `Collaboration: Data Reach` `ReadRLSFilterID` bindings on `Memberships`, `Motions`, `Minutes`, `Artifacts`, and `Comments`, prevent ambient-transaction and `UQ_SpaceMember_Space_User` races during `SyncCommitteeSeats`, bind RLS-safe `Get Records`/`Get Record` actions to the `Committees & Governance` Chief of Staff skill, polish Committee Space UI tabs (committee names on Member Home ballots/cards, `Adopted` motion counts, `VideoJoinURL` meeting join buttons, dual-band `Team`/`Shared` MJ Docs `SpaceItem` ID matching, and responsive header layout), and add the More Cheese (ICF) showcase seed script, live GraphQL/RLS/LLM integration test suite, automated README screenshot refresh skill/playbook, and visual README tour.
- d9bd655: Register the compiled `CommitteesUpcomingMeetingsWidget` and `CommitteesOpenMotionsWidget` dashboard parts in `metadata/components/.committees-components.json` (linked to the `Committees` application) for central Part Gallery discovery and lazy loading.
- 4bce349: Re-adopt the declarative `[mjRecordLink]` directive (`MjRecordLinkDirective` from `@memberjunction/ng-base-forms`, introduced in MemberJunction 6.2) across custom committee components and form panels (`PersonCommitteesComponent`, `CommitteeMembersComponent`, `CommitteeRosterComponent`, `CommitteeOverviewPanel`, `MeetingOverviewPanel`).
- 994be83: Add standalone compiled Angular `BaseDashboardPart` widgets (`CommitteesUpcomingMeetingsWidgetComponent` and `CommitteesOpenMotionsWidgetComponent`) and `LoadCommitteesWidgets()`, composed strictly from `@memberjunction/ui-primitives-core/angular` with fail-closed `CurrentUser` and UUID scope guards, exported via `public-api.ts` and documented in `packages/Angular/README.md`.
- a6cd37f: Wire `@memberjunction/ui-primitives-core` (`^6.3.0-edge.1`) and `@memberjunction/ng-dashboard-viewer` (`^6.3.0-edge.1`) into `@mj-biz-apps/committees-ng` and adopt `@memberjunction/ui-primitives-core/angular` primitives (`<mj-surface>`, `<mj-card>`, `<mj-stat-tile>`, `<mj-metric>`, `<mj-badge>`, `<mj-row>`) across `CommandCenterComponent` (with `CommandCenterStatsComponent`, `HealthGridComponent`, `WeekRailComponent`, `AttentionRailComponent`), `ManagementCommitteeListComponent` (replacing untyped `Record<string, unknown>` / `$any` casts with explicit entity-derived types), and `MotionsBallotsComponent`.

### Patch Changes

- f457bb0: Move `@memberjunction/*` and sibling `@mj-biz-apps/*` packages (`@memberjunction/ng-hierarchy-tree`, `@mj-biz-apps/common-entities`, `@mj-biz-apps/common-ng`, `@mj-biz-apps/tasks-core`, `@mj-biz-apps/tasks-entities`, `@mj-biz-apps/tasks-ng`) out of `dependencies` into `peerDependencies` with caret ranges across published packages so hosts keep a single copy of MemberJunction and each Open App, and enable full repo enforcement of `check-dependency-model.mjs` in `repo-checks.yml`.
- d32ab81: Harden `CommitteesLookupEngine` (active `ProviderToUse` override, user-switch invalidation, `CanRead` gating, `CacheLocal: false` for `Video Providers`, O(1) lookup maps, `@RegisterForStartup()`), collapse `RunView` waterfalls into batched `rv.RunViews([...])` calls across server and Angular packages, replace raw cross-view SQL subqueries with RLS-safe two-step reads, and document the 5-Rule BizApps Performance & Caching Standard in `CLAUDE.md` and `AGENTS.md`.
- 2c6a24f: Add responsive mobile layouts (`<= 768px` / `<= 640px`) for Committees dashboards, Command Center, Live Meeting mode, Meeting Detail view, People & Terms timeline, Minutes Review, Motions & Ballots, Committee Workspace, and slide-in preview/minutes panels, preventing horizontal overflow and CSS Grid blowout on narrow viewports while preserving desktop layouts.
- 702c4d1: Call `LoadCommitteesWidgets()` inside `LoadCommitteesModule()` (`LoadCommitteesClient`) so both compiled `BaseDashboardPart` dashboard widgets (`CommitteesUpcomingMeetingsWidgetComponent` and `CommitteesOpenMotionsWidgetComponent`) are retained against tree-shaking in host bundles relying on the `mj-app.json` `startupExport`.
- fa58090: Toggle `ExpandedCommitteeID` when expanding or collapsing rows in `ManagementCommitteeListComponent` and remove the unused `MJIconComponent` import from `CommitteesModule`.
- b245f5c: Harden `CanReadWidgetEntity` to fail closed when `CurrentUser` or `GetUserPermisions` is missing, and log malformed `UserInfoEngine` persisted widget settings payloads via `LogError` with the `UserStateScope` key before falling back to `{}`.
- 45f866d: Migrate the read-only Committee and Meeting form header/overview panels (`CommitteeHeaderPanel`, `CommitteeOverviewPanel`, `MeetingHeaderPanel`, `MeetingOverviewPanel`) to `@memberjunction/ui-primitives-core/angular` primitives (`<mj-surface>`, `<mj-row>`, `<mj-metric>`, `<mj-card>`, `<mj-badge>`, `<mj-icon>`) with zero layout drift and fail-closed `RunViews` + `LogError` guards.
- cda0eaa: Consolidated security hardening:
  - Guard all programmatic `window.open` calls of record-stored URLs (`MJ: Files.ProviderKey`, `Meeting.VideoJoinURL`) through `OpenExternalUrl`, enforcing `http:`/`https:` schemes and `noopener,noreferrer` to prevent stored XSS and reverse tabnabbing.
  - UUID-validate `AssignedToPersonID` (and entity/assignee IDs) in `CommitteeTaskService` before SQL `ExtraFilter` interpolation.
  - Centralize email literal escaping in `BulkImportService` through `@memberjunction/global`'s `EscapeSQLString`.
  - Restrict `/api/upload-proxy` targets to known storage-provider host suffixes (extensible via `COMMITTEES_UPLOAD_PROXY_ALLOWED_HOSTS`), respect host-configured CORS headers instead of unconditionally overwriting with `*`, set `Connection: close` on 413 rejections, and close DNS-rebinding TOCTOU and hex IPv4-mapped IPv6 bypasses in `ssrf-guard` by pinning outbound HTTPS requests (`UploadProxyMiddleware`, `MinutesService`) to vetted public IPs.
  - Allow empty `ID` on unsaved `MembershipEntity` records during UUID-guarded duplicate-membership validation while still rejecting any non-UUID `ID`, `PersonID`, or `TermID`.
- Updated dependencies [57ed3cf]
- Updated dependencies [d91ca92]
- Updated dependencies [3984dca]
- Updated dependencies [7695c1f]
- Updated dependencies [f457bb0]
- Updated dependencies [d32ab81]
- Updated dependencies [0b269d6]
- Updated dependencies [6e51649]
- Updated dependencies [cda0eaa]
  - @mj-biz-apps/committees-core@7.0.0
  - @mj-biz-apps/committees-entities@7.0.0

## 1.6.0

### Patch Changes

- Updated dependencies [3bc2c79]
  - @mj-biz-apps/committees-entities@1.6.0
  - @mj-biz-apps/committees-core@1.6.0

## 1.5.0

### Patch Changes

- 22be655: Ballot sealing is enforced on the server (C0). The UI role reads Votes through the new "Committees: Visible Votes" row filter: a member sees their own vote, roll-call votes on meeting motions, and every vote on a closed or cancelled ballot that is not sealed. Closing a ballot moves to the `CloseBallot` mutation, which tallies as the system user and stamps the motion; `BallotProgress` gives open ballots their participation counts. The custom Membership and Meeting entity classes now register under their entity names ("Committees: Memberships", "Committees: Meetings"), so their validation rules run.
- bd8961d: The Person form's Committees section now renders as its own left-nav tab again. Since MJ #4311 a contribution at `after-fields` is filed into the Details tab; it now mounts at `after-related`, which MJ treats as a tab of its own.
- 6d4e23b: Document upload now resolves the server's upload proxy against the GraphQL URL's origin, so it reaches `/api/upload-proxy` when GraphQL is served under a path such as `/api/graphql` instead of requesting `/api/api/upload-proxy`.
- Updated dependencies [22be655]
- Updated dependencies [b8218d6]
- Updated dependencies [5296dc1]
- Updated dependencies [670f58a]
  - @mj-biz-apps/committees-core@1.5.0
  - @mj-biz-apps/committees-entities@1.5.0

## 1.4.0

### Minor Changes

- 476e117: Add predictive meeting quorum risk outcome columns, layered base views (vwMeetingsGenerated and vwMeetings), and scoring binding write-back.

  - Materializes `PredictedQuorumRiskProbability`, `PredictedQuorumRiskBand`, and `PredictedQuorumRiskScoredAt` on `Meeting`.
  - Updates layered base view `vwMeetings` to compute engineered quorum features (`QuorumRiskOutcome`, `MeetingDurationMinutes`, `DaysUntilMeeting`, `IsVirtualFlag`, `IsHybridFlag`, `IsInPersonFlag`, `HasVideoLink`, `AgendaItemCount`, `TotalAttendees`, `ExpectedAttendees`, `PresentAttendees`, `AbsentAttendees`).
  - Configures ML training pipeline, model candidates (XGBoost, LightGBM, Random Forest), and scheduled scoring binding targeting `PredictedQuorumRiskProbability`.

### Patch Changes

- Updated dependencies [476e117]
  - @mj-biz-apps/committees-entities@1.4.0
  - @mj-biz-apps/committees-core@1.4.0

## 1.3.0

### Patch Changes

- Updated dependencies [dbb0270]
  - @mj-biz-apps/committees-entities@1.3.0
  - @mj-biz-apps/committees-core@1.3.0

## 1.2.0

### Minor Changes

- 59496d1: Add CommitteeHeaderPanel, CommitteeOverviewPanel, MeetingHeaderPanel, and MeetingOverviewPanel custom form panels for enhanced entity workspace experience.

### Patch Changes

- af1c6e6: License declarations now agree on BUSL-1.1 everywhere.

  The Open App manifest (`mj-app.json`) still declared `"license": "ISC"` while `LICENSE` and
  every `package.json` declared BUSL-1.1 — the manifest is what an MJ deployment reads when it
  installs the app, so it was the one declaration that shipped the wrong answer. The scaffold
  snippet in `plans/IMPLEMENTATION_PLAN.md` carried the same `ISC`, which is how the wrong
  value gets copied into the next repo; it is corrected too.

- fe56743: Widen the five `@angular/*` `peerDependencies` from the exact pin `21.1.3` to `^21.1.3`.

  The exact pin was unsatisfiable in any real install: every `@memberjunction/ng-*` package
  at `6.1.0-edge.5` — all of which committees-ng depends on — requires `@angular/core`
  `^21.2.22`, and the MJ Explorer host ships `21.2.22`. No single Angular installation could
  satisfy both `=21.1.3` and `^21.2.22`, so consumers using npm hit a hard `ERESOLVE`
  failure and consumers using pnpm installed on a suppressed peer warning.

  `^21.1.3` matches `@mj-biz-apps/tasks-ng` and `@mj-biz-apps/common-ng`, which committees-ng
  already depends on. The `@angular/compiler` and `@angular/compiler-cli` devDependencies
  remain pinned at `21.1.3`; they are the build toolchain, not part of the published contract.
  No application source changed and the lockfile is unaffected.

- e715a24: feat(committees-ng): add CommitteeGovernanceTreePanel and interactive CommitteeRoster tracker

  - Adds `CommitteeGovernanceTreePanel` to `Committees: Committees` using `@memberjunction/ng-hierarchy-tree` for multi-tier Board $\rightarrow$ Committees $\rightarrow$ Subcommittees hierarchy visualization.
  - Adds `CommitteeRosterComponent` and `CommitteeRosterPanel` featuring:
    - **KPI Ribbon**: Total Active Members, Leadership Officers, Expiring Terms (< 60 days alert), Average Attendance %.
    - **Leadership Segregation**: Distinguishes Officers (Chair, Vice-Chair, Secretary, Treasurer) from general members.
    - **Term Health Tracking**: Live countdowns for active, upcoming, expiring soon (< 60d alert), and expired terms.
    - **Attendance Track Record**: Live attendance percentage and progress bar computed from `Committees: Meeting Attendance`.
    - **Navigation**: Direct links to Person and Membership records.

- 4bab397: Raise every `@memberjunction/*` range to `^6.1.0-edge.5` (the estate-wide edge, matching
  bizapps-tasks and bizapps-common) and move `mj-app.json`'s `mjVersionRange` to
  `>=6.1.0-edge.5 <7.0.0`. Required because `@memberjunction/ng-hierarchy-tree` was pinned at
  `6.1.0-edge.2`, a version that was never published (its first release is `edge.3`), and every
  published version hard-pins MJ core at its own exact version, so it can only be installed
  alongside a matching MJ. Restores `skipLibCheck` and drops the `paths` mapping to a local MJ
  checkout from `tsconfig.angular.json` so the package resolves from npm inside the repo. No
  application source changed. CI publish gates now skip `"private": true` packages.
- Updated dependencies [af1c6e6]
- Updated dependencies [39a6718]
- Updated dependencies [5ca3bf8]
- Updated dependencies [9b25f7f]
- Updated dependencies [0c121a3]
  - @mj-biz-apps/committees-core@1.2.0
  - @mj-biz-apps/committees-entities@1.2.0

## 1.1.1

### Patch Changes

- Updated dependencies [11cdbfd]
  - @mj-biz-apps/committees-entities@1.1.1
  - @mj-biz-apps/committees-core@1.1.1

## 1.1.0

### Minor Changes

- ed6c569: PG migrations
- 4d8112b: MJ core floor raised to 5.45 (SS Metadata_Sync requires the v5.45 spCreateAIAgent signature); PostgreSQL one-shot install hardened against core 5.45 (core maintenance sproc calls stripped from baked migrations, EntityField.Type pinned to the SS-canonical vocabulary). Validated end-to-end on fresh SQL Server and PostgreSQL at core v5.45.0: migrate-only PG install, 25/25 functional suite, codegen no-op on both engines, MJAPI serving.
- fdc959f: Committees v1

### Patch Changes

- Updated dependencies [ed6c569]
- Updated dependencies [4d8112b]
- Updated dependencies [fdc959f]
  - @mj-biz-apps/committees-core@1.1.0
  - @mj-biz-apps/committees-entities@1.1.0
