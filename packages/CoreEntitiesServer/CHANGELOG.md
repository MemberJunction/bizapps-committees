# @mj-biz-apps/committees-core-entities-server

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
- 7695c1f: Consolidate fresh-install baseline (`B202611251200__v6.3__Committees_Baseline_Metadata_Sync.sql`) with an `IF NOT EXISTS` guard around the shared `"Video Provider OAuth"` credential type (`DAA02013-510D-41F4-BFAA-9250C7BC7D37`) owned by `bizapps-tasks`, and remove the duplicate `credential-types` metadata seed from `bizapps-committees`.
- 33bb016: Fix fresh SQL Server migration ordering in `V202611281200`, seal an RLS gap where the `UI` role lacked `Collaboration: Data Reach` `ReadRLSFilterID` bindings on `Memberships`, `Motions`, `Minutes`, `Artifacts`, and `Comments`, prevent ambient-transaction and `UQ_SpaceMember_Space_User` races during `SyncCommitteeSeats`, bind RLS-safe `Get Records`/`Get Record` actions to the `Committees & Governance` Chief of Staff skill, polish Committee Space UI tabs (committee names on Member Home ballots/cards, `Adopted` motion counts, `VideoJoinURL` meeting join buttons, dual-band `Team`/`Shared` MJ Docs `SpaceItem` ID matching, and responsive header layout), and add the More Cheese (ICF) showcase seed script, live GraphQL/RLS/LLM integration test suite, automated README screenshot refresh skill/playbook, and visual README tour.
- 0b269d6: Implement Record Access Slice 6A for BizApps Committees: maintain dual-DB `RecordHierarchyClosure` (`Containment` and `Membership`) across the Committee/Term space tree (`Space.ParentID`, as Committee IsA Space) and `Comment.ParentCommentID`; project active `Membership` rows into `__mj.PrincipalGroupMember`; declare `MJ: Entity Access Policies`; remove all `bizapps-collaboration` TVF (`fnCollaborationAccess` / `fnCollaborationMeetingAccess`) coupling from Committees RLS filters; emit `Native / Native` dual-dialect RLS filters and atomic backfill-before-flip (`RecordAccessModel = 'RecordGrant'`).

### Patch Changes

- f457bb0: Move `@memberjunction/*` and sibling `@mj-biz-apps/*` packages (`@memberjunction/ng-hierarchy-tree`, `@mj-biz-apps/common-entities`, `@mj-biz-apps/common-ng`, `@mj-biz-apps/tasks-core`, `@mj-biz-apps/tasks-entities`, `@mj-biz-apps/tasks-ng`) out of `dependencies` into `peerDependencies` with caret ranges across published packages so hosts keep a single copy of MemberJunction and each Open App, and enable full repo enforcement of `check-dependency-model.mjs` in `repo-checks.yml`.
- d32ab81: Harden `CommitteesLookupEngine` (active `ProviderToUse` override, user-switch invalidation, `CanRead` gating, `CacheLocal: false` for `Video Providers`, O(1) lookup maps, `@RegisterForStartup()`), collapse `RunView` waterfalls into batched `rv.RunViews([...])` calls across server and Angular packages, replace raw cross-view SQL subqueries with RLS-safe two-step reads, and document the 5-Rule BizApps Performance & Caching Standard in `CLAUDE.md` and `AGENTS.md`.
- 3b18726: Replace removed `VideoProvider` property references on `mjBizAppsTasksMeetingEntity` with `MeetingProvider` in `MinutesService` and its unit test fixture.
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
- Updated dependencies [22be655]
- Updated dependencies [b8218d6]
- Updated dependencies [5296dc1]
- Updated dependencies [670f58a]
  - @mj-biz-apps/committees-core@1.5.0
  - @mj-biz-apps/committees-entities@1.5.0

## 1.4.0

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

### Patch Changes

- af1c6e6: License declarations now agree on BUSL-1.1 everywhere.

  The Open App manifest (`mj-app.json`) still declared `"license": "ISC"` while `LICENSE` and
  every `package.json` declared BUSL-1.1 — the manifest is what an MJ deployment reads when it
  installs the app, so it was the one declaration that shipped the wrong answer. The scaffold
  snippet in `plans/IMPLEMENTATION_PLAN.md` carried the same `ISC`, which is how the wrong
  value gets copied into the next repo; it is corrected too.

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
