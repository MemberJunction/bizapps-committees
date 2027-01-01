# @mj-biz-apps/committees-entities

## 7.4.0

### Minor Changes

- 6fd5cdc: Add 5 Layer 2 built-in Data Explorer views (`metadata/user-views/.builtin-views.json`) with paired `UI`-role permissions (`metadata/resource-permissions/.builtin-views-permissions.json`) covering Committees Master-Detail Roster & Hierarchy, Motions Parliamentary Decision Board (Kanban), Terms Governance Schedule (Gantt), Memberships Participation Matrix (Pivot Heatmap), and Meeting Governances Quorum Risk Monitor, along with the domain documentation guide (`docs/BUILT_IN_VIEWS.md`).
- 0d8b98e: Register the canonical `COMMITTEE` (`Committee Meeting`) meeting type metadata seed and add browser-safe metadata validation plus server-side transactional governance correlation and direct-write ownership enforcement for `Committees: Meeting Governances`:

  - Added declarative metadata under `metadata/meeting-types/` (and `directoryOrder` entry in `metadata/.mj-sync.json`) seeding `COMMITTEE` (`4E9C34B3-B69F-490B-B5B5-EB24E3BF9541`) with a 60-minute parliamentary `AgendaTemplate` and `ExtensionEntity` omitted from the JSON seed (`pull.excludeFields: ["ExtensionEntity"]`) so `ExtensionEntity` stays SQL `NULL` on Wave 1+ schemas (satisfying MJ Core 6.3 `BaseEntity.validateSubtypeTypeRowFields()` without altering the published v7.x `MeetingGovernance` PK under `PUBLISH_NO_BREAK_POLICY.md`; release `Metadata_Sync` SQL generation notes are documented in `docs/MEETING_GOVERNANCE_CORRELATION.md`).
  - Exported browser-safe `MeetingGovernanceMetadataService`, `EnsureMeetingGovernanceOperation` (`Committees.EnsureMeetingGovernance`), canonical constants, `InspectCommitteeMeetingLinks`, `StripDiagnosticSql`, and `SanitizeCallerErrorMessage` (composing MJ Core's `StripExecutedSQL` + `RedactConstraintValues`) from `@mj-biz-apps/committees-core`.
  - Added browser-safe `MeetingGovernanceEntityCustom` in `@mj-biz-apps/committees-entities` to track and revert silent `null <-> false` `QuorumMet` transitions and route browser `QuorumMet` updates through `Committees.EnsureMeetingGovernance` with `ExpectedGovernanceID` and `ExpectedBaseline` (preserving exact `null`/`false`/`true` concurrency baselines past GraphQL coercion and refusing deleted or replaced rows).
  - Exported server-only `MeetingGovernanceCorrelationService`, `EnsureMeetingGovernanceServerOperation` (with strict runtime wire validation and standalone `@mj-biz-apps/committees-core-entities-server/operations` entity registration), and `MeetingGovernanceEntityServer` (`@RegisterClass(BaseEntity, 'Committees: Meeting Governances')`, registered by `LoadCommitteesServer()` in `@mj-biz-apps/committees-server`) from `@mj-biz-apps/committees-core-entities-server`, using dedicated `CreateIndependentInstance()` / `ReleaseIndependentInstance()` transactions, revocable `AsyncLocalStorage` scope tokens bound to `(provider, MeetingID, CommitteeID, UserID)`, shared per-meeting transaction advisory locks (`sp_getapplock` / `pg_advisory_xact_lock`), mandatory direct-write enforcement (including `SkipAsyncValidation`, `TransactionGroup` refusal, and queued single-pass pre-save entity rollback on postcondition/commit failure), authoritative `SystemUser()` ownership & IS-A subtype checks pre-write and pre-commit without leaking hidden UUIDs, nullable `QuorumMet` (`null <-> false`) persistence with complete full-row baseline drift and field-permission guards, and identity-verified canonical lowercase raw-UUID link normalization.
  - Hardened `CommitteeAuthorization.GetMeetingCommitteeID` in `@mj-biz-apps/committees-server` to inspect bounded committee links via `InspectCommitteeMeetingLinks` and fail closed on truncated, malformed, conflicting, or duplicate links.
  - Updated `meeting-edit-dialog.component.ts` / `.html` in `@mj-biz-apps/committees-ng` to route committee governance and link correlation through `Committees.EnsureMeetingGovernance`, disable committee edits during `IsSaving` and once established, and verify every attendee load/delete/save call cleanly on failure or retry.
  - Added unit and stateful transactional tests in `@mj-biz-apps/committees-core`, `@mj-biz-apps/committees-core-entities-server`, `@mj-biz-apps/committees-entities`, `@mj-biz-apps/committees-server`, and `@mj-biz-apps/committees-ng`, plus documentation in `docs/MEETING_GOVERNANCE_CORRELATION.md`.

## 7.3.0

### Minor Changes

- e9c17ea: **Breaking for raw SQL: `[__mj_BizAppsCommittees].[Committee].[OrganizationID]` is dropped** (`V202612170340__v6.3.x__Committee_Organization_From_Space`). The column has been in the schema since the 1.x baseline. A committee's organization is now its space's: `[__mj_BizAppsCollaboration].[Space].[OrganizationID]`, on the row with the committee's `ID`.

  This ships as a minor inside app major 7, which is the 6.3 line's major (`release-lines.json`), although dropping a column is a break under the no-breaking-changes policy. The release owner approved that exception on the pull request (MemberJunction/bizapps-committees#121); the alternative is a new major, which the line does not have.

  - **Entity readers are unchanged.** `Committees: Committees.OrganizationID` is still a field, inherited from `Collaboration: Spaces`, and `vwCommittees` still returns it.
  - **Entity writers are not.** The field is the space's, and Collaboration fixes a space's organization when the space is created:
    - A committee's organization is chosen when the committee is created and **cannot be changed afterwards**. The committee dialog shows it read-only on a saved committee.
    - Naming an organization on a new top-level committee needs membership of that organization or Collaboration's `Administer Spaces of Every Organization` authorization. `Committees Staff` now holds it (`metadata/authorization-roles`), so staff create committees for any organization as before. A user confined to an organization creates through `Committees.CreateCommittee`.
  - **Before upgrading, give every committee that should have an organization its organization.** After the upgrade the value cannot be set through the application. To list the committees without one: `SELECT ID FROM [__mj_BizAppsCommittees].[Committee] WHERE OrganizationID IS NULL`.
  - SQL that reads or writes `[Committee].[OrganizationID]` on the table breaks. Read `vwCommittees.OrganizationID`, or join `Space` on `ID`.
  - The migration copies each committee's organization onto its space, and down the committee's tree, before it drops the column. A space in the tree that names its own organization keeps it and passes it to what is beneath it.
  - **One case loses a value:** a committee whose space already names a different organization keeps the space's, and the committee's own value goes with the column. The migration counts those committees before it changes anything and reports the number as a message (SQL Server) or a warning (PostgreSQL). To see them beforehand: `SELECT c.ID FROM [__mj_BizAppsCommittees].[Committee] c JOIN [__mj_BizAppsCollaboration].[Space] s ON s.ID = c.ID WHERE s.OrganizationID <> c.OrganizationID`.
  - **Needs BizApps Collaboration 7.2.0 or later**, the release that added `Space.OrganizationID` (its `V202612161700`) and the `Administer Spaces of Every Organization` authorization. `mj-app.json` and the packages' ranges now start at 7.2.0. On a database without the column, the migration's first batch stops with a message that says so.
  - **PostgreSQL:** the migration rebuilds the views over `vwCommittees` and puts back each one with its options, owner, comments and grants, and the functions over them. It stops before changing anything, naming the objects, if a host has a materialized view over those views, a rule or trigger on one of them, or a view that reads `Committee."OrganizationID"` itself: drop those, upgrade, and create them again.

- 7cec5af: `Committees: Committees.OrganizationID` and `Committees: Terms.OrganizationID` are writable fields inherited from `Collaboration: Spaces`. `V202612170340` moves a committee's organization onto its Space, and its CodeGen section (MemberJunction CodeGen 6.3.0-edge.4) turns the old `Committees: Committees.OrganizationID` field row into the inherited field (`IsVirtual = 1`, `AllowUpdateAPI = 1`) and adds the field to Terms, which is also a space. Without that, a committee created over GraphQL or from the client lost its organization without an error.

  The same CodeGen run catches both entities up with BizApps Collaboration 7.0.0, which added seven fields to Spaces: `PriorityLevel`, `ObjectiveSummary`, `KpiTargetSummary`, `CalendarSyncProvider`, `CalendarSyncBindingID`, `AssistantIndexingPolicy` and `ContactPrivacyLevel`. Committees and Terms now carry them in their views, entity classes, GraphQL types and generated forms.

  **GraphQL: the per-entity read operations are gone.** CodeGen 6.3.0-edge.4 no longer emits `Run<Entity>ViewByID`, `Run<Entity>ViewByName`, `Run<Entity>DynamicView`, the single-record `<Entity>(ID)` query or the `Run<Entity>ViewResult` types, so the regenerated resolver file drops them for all eleven Committees entities. Reads go through MemberJunction's generic `RunViewByID`, `RunViewByName`, `RunDynamicView`, `RunViews` and `GetEntityRecord` resolvers, which is what the MemberJunction 6.3 client already calls. The create, update and delete mutations are unchanged.

- b3ce81c: Add `V202612211625__v7.3.x__Metadata_Sync.sql` (and its PostgreSQL split-bake counterpart) to ship the metadata changes added since v7.2.0: organization-scoped security roles, authorization roles, row-level security filters, entity permissions, dashboard widget components, and extracted AI prompts (`Committees - Draft Meeting Minutes` and `Committees - Succession Suggestions`).

## 7.2.0

### Minor Changes

- 1a23a0b: Add migration `V202612170330__v7.2.x__Drop_Legacy_Hierarchy_Functions` (SQL Server and PostgreSQL) dropping the six remaining orphaned legacy hierarchy functions (`fnAgendaItemParentAgendaItemID_{GetHierarchyMeta,GetDescendants,GetAncestors}` and `fnCommitteeParentCommitteeID_{GetHierarchyMeta,GetDescendants,GetAncestors}`, plus their PostgreSQL snake_case counterparts) left behind after `V202611281200` dropped `AgendaItem` and `Committee.ParentCommitteeID`.

## 7.1.0

### Minor Changes

- ea6c66f: Add migration `V202612170140__v7.1.x__Drop_Legacy_RootID_Functions` (SQL Server and PostgreSQL) dropping the two orphaned legacy root-ID functions (`fnAgendaItemParentAgendaItemID_GetRootID` and `fnCommitteeParentCommitteeID_GetRootID`) left behind after `V202611281200` dropped `AgendaItem` and `Committee.ParentCommitteeID`.

## 7.0.0

### Major Changes

- 6e51649: Release v7.0.0 for MemberJunction 6.3 (`6.3.0-edge.4`) with full PostgreSQL migration parity and updated v7.x BizApp dependencies (`common@7.0.2`, `tasks@7.0.0`, `collaboration@7.0.0`, `voting@7.0.0`).

### Minor Changes

- d91ca92: Clean-sheet 6.3 C4 foundation: rebuild Committees on Collaboration Spaces (IsA subtypes), Tasks Meetings, MJ Docs, and BizApps Voting, add MeetingGovernance, parliamentary agenda item types, and Collaboration RLS filters.
- 3984dca: Add strictly additive `MJArtifactID` and `ApprovedArtifactVersionID` foreign keys to `Committees: Minutes` and `MJArtifactID` to `Committees: Artifacts` (with deterministic PostgreSQL `split-bake v1` parity), regenerate CodeGen entities/resolvers/forms with `MinuteEntityCustom` ownership validation, implement `MinuteArtifactBridgeService` dual-read/pinning/opt-in bridging helpers, integrate `@memberjunction/ng-artifacts` (`<mj-artifact-viewer-panel>`) into Minutes viewing/review and Artifact previews while preserving legacy `Minute.Content` and external URL links, and add dual-DBMS integration checks and the MJ Docs vs. Comments vs. Quick Notes architectural rubric.
- 7695c1f: Consolidate fresh-install baseline (`B202611251200__v6.3__Committees_Baseline_Metadata_Sync.sql`) with an `IF NOT EXISTS` guard around the shared `"Video Provider OAuth"` credential type (`DAA02013-510D-41F4-BFAA-9250C7BC7D37`) owned by `bizapps-tasks`, and remove the duplicate `credential-types` metadata seed from `bizapps-committees`.
- 0b269d6: Implement Record Access Slice 6A for BizApps Committees: maintain dual-DB `RecordHierarchyClosure` (`Containment` and `Membership`) across the Committee/Term space tree (`Space.ParentID`, as Committee IsA Space) and `Comment.ParentCommentID`; project active `Membership` rows into `__mj.PrincipalGroupMember`; declare `MJ: Entity Access Policies`; remove all `bizapps-collaboration` TVF (`fnCollaborationAccess` / `fnCollaborationMeetingAccess`) coupling from Committees RLS filters; emit `Native / Native` dual-dialect RLS filters and atomic backfill-before-flip (`RecordAccessModel = 'RecordGrant'`).

### Patch Changes

- cda0eaa: Consolidated security hardening:
  - Guard all programmatic `window.open` calls of record-stored URLs (`MJ: Files.ProviderKey`, `Meeting.VideoJoinURL`) through `OpenExternalUrl`, enforcing `http:`/`https:` schemes and `noopener,noreferrer` to prevent stored XSS and reverse tabnabbing.
  - UUID-validate `AssignedToPersonID` (and entity/assignee IDs) in `CommitteeTaskService` before SQL `ExtraFilter` interpolation.
  - Centralize email literal escaping in `BulkImportService` through `@memberjunction/global`'s `EscapeSQLString`.
  - Restrict `/api/upload-proxy` targets to known storage-provider host suffixes (extensible via `COMMITTEES_UPLOAD_PROXY_ALLOWED_HOSTS`), respect host-configured CORS headers instead of unconditionally overwriting with `*`, set `Connection: close` on 413 rejections, and close DNS-rebinding TOCTOU and hex IPv4-mapped IPv6 bypasses in `ssrf-guard` by pinning outbound HTTPS requests (`UploadProxyMiddleware`, `MinutesService`) to vetted public IPs.
  - Allow empty `ID` on unsaved `MembershipEntity` records during UUID-guarded duplicate-membership validation while still rejecting any non-UUID `ID`, `PersonID`, or `TermID`.

## 1.6.0

### Minor Changes

- 3bc2c79: Add PostgreSQL migration counterparts for `V202609181200__v1.3.x__Metadata_Sync` and `V202609202356__v1.4.0__Predictive_Meeting_Quorum_Fields` (100% T-SQL ↔ PostgreSQL migration parity).

## 1.5.0

### Minor Changes

- b8218d6: Release seed for 1.5: `V202610231900__v1.5.x__Metadata_Sync.sql` and its PostgreSQL counterpart carry this release's metadata to hosts, which install by migration and never read `metadata/`: the "Committees: Visible Votes" row filter and the UI role's read-only permission on Votes through it (ballot sealing), and the Quorum Risk scoring set for Meetings (its record process, training pipeline, three Draft models and scoring binding). Every create is guarded and the permission is matched by entity, role and type, so a host that already pushed this metadata is unchanged.

### Patch Changes

- 22be655: Ballot sealing is enforced on the server (C0). The UI role reads Votes through the new "Committees: Visible Votes" row filter: a member sees their own vote, roll-call votes on meeting motions, and every vote on a closed or cancelled ballot that is not sealed. Closing a ballot moves to the `CloseBallot` mutation, which tallies as the system user and stamps the motion; `BallotProgress` gives open ballots their participation counts. The custom Membership and Meeting entity classes now register under their entity names ("Committees: Memberships", "Committees: Meetings"), so their validation rules run.
- 5296dc1: `mj-app.json` now lists `@mj-biz-apps/committees-core-entities-server`, `@mj-biz-apps/committees-actions` under `server` instead of `shared`. They use server-only code (Node built-ins, or MemberJunction's actions, AI engine, storage or server packages), and `shared` installs a package into MJExplorer too. The Open App client bootstrap imports every `shared` package, so Explorer's browser build failed on a host with this app installed (`Could not resolve "node:crypto"`, `"node:net"`, `"stream"`). The server still loads them exactly as before.
- 670f58a: `mj sync push --dir metadata` now succeeds on a fresh database.

  - `metadata/.mj-sync.json` lists every metadata folder in `directoryOrder`, ending with `record-processes`, `ml-training-pipelines`, `ml-models` and `ml-model-scoring-bindings`. Folders left out of the list are pushed afterwards in alphabetical order, so `ml-model-scoring-bindings` was pushed before the model and record process it references and the push rolled back on `FK_MLModelScoringBinding_MLModel`.
  - The shipped ML models no longer carry `"ArtifactFileID": null`. Push sets nulls too, so every push cleared the trained artifact link on the host that trained the models. A fresh database still gets null; a trained host keeps its value.

## 1.4.0

### Minor Changes

- 476e117: Add predictive meeting quorum risk outcome columns, layered base views (vwMeetingsGenerated and vwMeetings), and scoring binding write-back.

  - Materializes `PredictedQuorumRiskProbability`, `PredictedQuorumRiskBand`, and `PredictedQuorumRiskScoredAt` on `Meeting`.
  - Updates layered base view `vwMeetings` to compute engineered quorum features (`QuorumRiskOutcome`, `MeetingDurationMinutes`, `DaysUntilMeeting`, `IsVirtualFlag`, `IsHybridFlag`, `IsInPersonFlag`, `HasVideoLink`, `AgendaItemCount`, `TotalAttendees`, `ExpectedAttendees`, `PresentAttendees`, `AbsentAttendees`).
  - Configures ML training pipeline, model candidates (XGBoost, LightGBM, Random Forest), and scheduled scoring binding targeting `PredictedQuorumRiskProbability`.

## 1.3.0

### Minor Changes

- dbb0270: Add the SQL Server Metadata_Sync migration that v1.2.0 shipped without (`V202609181200__v1.3.x__Metadata_Sync.sql`). A fresh SQL Server install now gets the seed data and entity configuration from `metadata/`: committee types, roles, artifact types, the Video Provider OAuth credential type, the External URL file storage provider, the Committee Importer prompt and agent, and the entity / field / relationship form and search settings. It replaces `V202607080009`, removed in v1.2.0, and is a full capture rather than a delta on top of it.

  Raise the MemberJunction floor to `>=6.1.0-edge.6`. The migration's full-row core procedure calls need `spUpdateEntity @SubtypeSelector` and the restored `spCreateFileStorageProvider @SupportsSearch / @RequiresOAuth`, both first shipped in 6.1.0-edge.6.

  Fix the publish workflow so it no longer lowers a hand-set prerelease `mjVersionRange` floor back to the `@memberjunction/core` dependency's version.

## 1.2.0

### Minor Changes

- 9b25f7f: Person and Organization committee chrome: Memberships and sponsored Committees are Primary; attendance is More; comments, votes, presenter, and uploader are None.
- 0c121a3: Committee, Meeting, Term, and Motion forms use left-nav. Dual-FK Minutes.ApprovedByMeetingID and Committee-level Ballots are None. Meeting comments sit in More; Term memberships and Motion votes/ballots stay Primary.

### Patch Changes

- af1c6e6: License declarations now agree on BUSL-1.1 everywhere.

  The Open App manifest (`mj-app.json`) still declared `"license": "ISC"` while `LICENSE` and
  every `package.json` declared BUSL-1.1 — the manifest is what an MJ deployment reads when it
  installs the app, so it was the one declaration that shipped the wrong answer. The scaffold
  snippet in `plans/IMPLEMENTATION_PLAN.md` carried the same `ISC`, which is how the wrong
  value gets copied into the next repo; it is corrected too.

- 39a6718: Remove stale Metadata_Sync Flyway. It calls core SPs with a snapshot of argument lists from July 2026 and fails on current MJ (spCreateFileStorageProvider arity). Metadata lives in metadata/ and is applied with mj sync push.
- 5ca3bf8: Drop the Person→Votes form-chrome overlay. Vote has MembershipID, not PersonID, so that EntityRelationship never exists and mj sync push fails looking it up.

## 1.1.1

### Patch Changes

- 11cdbfd: Upgrade to MemberJunction 6.x, migrate the repo to pnpm, and remove the private
  MJAPI/MJExplorer dev harness.

  **Hosts must be on a MemberJunction 6.x environment.** No application source changed, so
  this is a `patch` — the convention reserves `minor` for migration and metadata changes and
  this branch carries neither. Every `@memberjunction/*` range moves to `^6.1.0-edge.2`, the
  estate-wide floor, and `mj-app.json`'s `mjVersionRange` becomes `>=6.1.0-edge.2 <7.0.0`.
  The prerelease-tagged lower bound is required: node-semver will not match a prerelease
  against a plain `>=6.1.0`. The ranges are carets rather than exact pins because an exact
  pin does not satisfy a local sibling's version under pnpm, so workspace links silently fall
  back to the registry — and `.npmrc`'s `save-exact=true` is dropped for the same reason.

  `@mj-biz-apps/common-*` moves to `^5.34.0` and `tasks-*` to `^1.2.3`. Neither is cosmetic:

  - common 5.33.x imports `UserCache` from `@memberjunction/sqlserver-dataprovider`, which MJ
    6.x moved to `@memberjunction/generic-database-provider`, so Open App bootstrap dies on a
    6.x host with `does not provide an export named 'UserCache'`. 5.34.0 is the first build
    that loads.
  - tasks 1.2.2 peer-declared `@memberjunction/ng-gantt` and `ng-kanban` at `^6.1.0-edge.1`.
    Peer ranges are part of a package's published contract, so consumers resolved an edge.1
    tree even after moving to edge.2 themselves; in a sibling repo that produced 244
    `@memberjunction` packages at edge.1 alongside the edge.2 set. 1.2.3 fixes the ranges.

  Also declares `@mj-biz-apps/committees-core-entities-server` in `mj-app.json`, which was
  published but absent from the manifest.

## 1.1.0

### Minor Changes

- ed6c569: PG migrations
- 4d8112b: MJ core floor raised to 5.45 (SS Metadata_Sync requires the v5.45 spCreateAIAgent signature); PostgreSQL one-shot install hardened against core 5.45 (core maintenance sproc calls stripped from baked migrations, EntityField.Type pinned to the SS-canonical vocabulary). Validated end-to-end on fresh SQL Server and PostgreSQL at core v5.45.0: migrate-only PG install, 25/25 functional suite, codegen no-op on both engines, MJAPI serving.
- fdc959f: Committees v1
