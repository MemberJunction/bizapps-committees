# @mj-biz-apps/committees-core-entities-server

## 7.4.0

### Minor Changes

- 0d8b98e: Register the canonical `COMMITTEE` (`Committee Meeting`) meeting type metadata seed and add browser-safe metadata validation plus server-side transactional governance correlation and direct-write ownership enforcement for `Committees: Meeting Governances`:

  - Added declarative metadata under `metadata/meeting-types/` (and `directoryOrder` entry in `metadata/.mj-sync.json`) seeding `COMMITTEE` (`4E9C34B3-B69F-490B-B5B5-EB24E3BF9541`) with a 60-minute parliamentary `AgendaTemplate` and `ExtensionEntity` omitted from the JSON seed (`pull.excludeFields: ["ExtensionEntity"]`) so `ExtensionEntity` stays SQL `NULL` on Wave 1+ schemas (satisfying MJ Core 6.3 `BaseEntity.validateSubtypeTypeRowFields()` without altering the published v7.x `MeetingGovernance` PK under `PUBLISH_NO_BREAK_POLICY.md`; release `Metadata_Sync` SQL generation notes are documented in `docs/MEETING_GOVERNANCE_CORRELATION.md`).
  - Exported browser-safe `MeetingGovernanceMetadataService`, `EnsureMeetingGovernanceOperation` (`Committees.EnsureMeetingGovernance`), canonical constants, `InspectCommitteeMeetingLinks`, `StripDiagnosticSql`, and `SanitizeCallerErrorMessage` (composing MJ Core's `StripExecutedSQL` + `RedactConstraintValues`) from `@mj-biz-apps/committees-core`.
  - Added browser-safe `MeetingGovernanceEntityCustom` in `@mj-biz-apps/committees-entities` to track and revert silent `null <-> false` `QuorumMet` transitions and route browser `QuorumMet` updates through `Committees.EnsureMeetingGovernance` with `ExpectedGovernanceID` and `ExpectedBaseline` (preserving exact `null`/`false`/`true` concurrency baselines past GraphQL coercion and refusing deleted or replaced rows).
  - Exported server-only `MeetingGovernanceCorrelationService`, `EnsureMeetingGovernanceServerOperation` (with strict runtime wire validation and standalone `@mj-biz-apps/committees-core-entities-server/operations` entity registration), and `MeetingGovernanceEntityServer` (`@RegisterClass(BaseEntity, 'Committees: Meeting Governances')`, registered by `LoadCommitteesServer()` in `@mj-biz-apps/committees-server`) from `@mj-biz-apps/committees-core-entities-server`, using dedicated `CreateIndependentInstance()` / `ReleaseIndependentInstance()` transactions, revocable `AsyncLocalStorage` scope tokens bound to `(provider, MeetingID, CommitteeID, UserID)`, shared per-meeting transaction advisory locks (`sp_getapplock` / `pg_advisory_xact_lock`), mandatory direct-write enforcement (including `SkipAsyncValidation`, `TransactionGroup` refusal, and queued single-pass pre-save entity rollback on postcondition/commit failure), authoritative `SystemUser()` ownership & IS-A subtype checks pre-write and pre-commit without leaking hidden UUIDs, nullable `QuorumMet` (`null <-> false`) persistence with complete full-row baseline drift and field-permission guards, and identity-verified canonical lowercase raw-UUID link normalization.
  - Hardened `CommitteeAuthorization.GetMeetingCommitteeID` in `@mj-biz-apps/committees-server` to inspect bounded committee links via `InspectCommitteeMeetingLinks` and fail closed on truncated, malformed, conflicting, or duplicate links.
  - Updated `meeting-edit-dialog.component.ts` / `.html` in `@mj-biz-apps/committees-ng` to route committee governance and link correlation through `Committees.EnsureMeetingGovernance`, disable committee edits during `IsSaving` and once established, and verify every attendee load/delete/save call cleanly on failure or retry.
  - Added unit and stateful transactional tests in `@mj-biz-apps/committees-core`, `@mj-biz-apps/committees-core-entities-server`, `@mj-biz-apps/committees-entities`, `@mj-biz-apps/committees-server`, and `@mj-biz-apps/committees-ng`, plus documentation in `docs/MEETING_GOVERNANCE_CORRELATION.md`.

- f753082: Migrate `CommitteeNotificationHandler` to `@memberjunction/notifications` (`NotificationEngine.Instance.SendNotification`), eliminating direct `MJ: User Notifications` writes, adding `MJ: User Notification Types` metadata (`Committees: Meeting Scheduled`, `Committees: Comment & Mention`, `Committees: Motion Tally Certified`), deduplicating meeting recipients against `MJ_BizApps_Tasks: Meeting Attendees`, and wiring `Committees: Motion Tally Certified` notifications after final voting tally syncs.

### Patch Changes

- Updated dependencies [6fd5cdc]
- Updated dependencies [0d8b98e]
  - @mj-biz-apps/committees-entities@7.4.0
  - @mj-biz-apps/committees-core@7.4.0

## 7.3.0

### Minor Changes

- 3c1e12c: Who may call the Committees operations is tightened, and staff is decided by role.

  - **Staff by role.** `CommitteeOrganizationAccess.IsCommitteesStaff`, and `CommitteeAuthorization.IsStaffUser` in the server mutations (minutes, succession), no longer accept an `MJ: User Applications` row for `Committee Management`, which any UI user can create for themselves. Staff hold the new `Committees Staff` role (`metadata/security-roles`) or a role the `Committee Management` application grants `CanAdmin` (`Developer` by default). A host that gives `Developer` to people who are not Committees staff sets `CanAdmin = 0` on that one `MJ: Application Roles` row; the baseline writes it once and nothing writes it back.
  - **Acting for an organization needs a write grant.** `CanActForOrganization` admits staff, or a holder of `Committees Organization Manager` whose person belongs to the organization; belonging alone (a Member, Employee, Board Member or Volunteer relationship) no longer lets a user create committees or manage members. A host's `CanActForOrganization` override (Credentialing's `CredentialingCommitteeAccess`) still decides first.
  - **Officer roles.** `SetCommitteeMember` refuses an officer role (`Committees: Roles.IsOfficer`) unless the caller may assign officers (`CanAssignOfficerRoles`: whoever acts for the committee's organization, or staff for a committee with none), `FORBIDDEN`. A committee's own officers still manage its plain members but cannot seat officers.
  - **Ending an officer.** `SetCommitteeMember` with `Active: false` refuses to end the membership of a person who holds an officer role unless the caller may assign officers (the same `CanAssignOfficerRoles` rule), `FORBIDDEN` with `CommitteeOperationRules.OfficerRemovalReason`. A committee's secretary can no longer remove its chair.
  - **The person must belong.** A person seated on an organization's committee must have a current membership-type relationship to that organization (`MaySeatPerson`, a hook a host overrides), else `REFUSED`.
  - **A new `RoleID` for an existing member** changes their role, under the officer rule, instead of being silently ignored. Moving a member who holds an officer role to another role needs `CanAssignOfficerRoles` too (`FORBIDDEN` with `CommitteeOperationRules.OfficerRoleChangeReason`), so one officer cannot demote another; a direct save answers the same reason.
  - **Duplicate names past 1,000 committees.** `CreateCommittee`'s duplicate-name read is narrowed in SQL to the names that can match (`CommitteeOperationRules.NameLikePattern`, escaped) and uncapped (`IgnoreMaxRows`), so it no longer stops at the default row limit.
  - **Direct saves follow the operations' rules.** `Committees Organization Manager` holds filtered create, update and delete on `Committees: Committees` and `Committees: Memberships`, so a row saved directly (a GraphQL mutation, an Explorer form, the roster screens) used to skip what the operations check. Two server-side entity classes, registered by importing `@mj-biz-apps/committees-core-entities-server`, now apply them to a caller whose standing is that role (not the system user, not Committees staff; everyone else saves as before):
    - `MembershipEntityServer`: a new membership, or one moved to another person or term, needs `MaySeatPerson`; giving, replacing or ending (by status or by delete) an officer role needs `CanAssignOfficerRoles`.
    - `CommitteeEntityServer`: a new committee, or one whose name, organization or parent changed, is saved in one transaction under the organization's lock, with the name normalized; it needs `CanActForOrganization`, a name no other committee of the organization that is not Dissolved uses, and a parent of the same organization.
    - A rule that cannot be read refuses the save.
  - **An Organization Manager writes only rows that are wholly the organization's.** The read filters accept a row when any one reference is the organization's, so used for a write they let a manager file a motion or a document under another organization's committee by naming one of their own meetings. Creates and updates of motions, documents, minutes and comments now use `Committees: Organization Motion Writes` (the former `Committees: Organization New Motions`, same record), `... Document Writes`, `... Minute Writes` and `... Comment Writes`: every reference that is set must be the organization's, and a motion, document or minute must name at least one. A motion with no committee and no meeting belongs to no organization and is refused. Two references are not checked: `TaskID` on a document or a comment and `VotingElectionID` on a motion, because a task and an election carry no committee or organization of their own.
  - **Upgrade note: assign `Committees Staff`.** Staff used to be whoever had the Committee Management application in `MJ: User Applications`. Staff is now a holder of the `Committees Staff` role, or of a role the application grants `CanAdmin`. A user who was staff only through `MJ: User Applications` loses the management controls after the upgrade until they are given `Committees Staff`.
  - **`Committees Staff` holds Collaboration's `Administer Spaces of Every Organization`** (`metadata/authorization-roles`), so staff can create a committee for an organization they do not belong to; Collaboration otherwise allows that only to a member of the organization.
  - **A committee always has an owner its creator can act as.** Collaboration gives an owner seat in an organization's committee only to someone who belongs to the organization, unless the system user writes the seat. For a creator who may create for the organization without belonging to it, the committee's server-side save now has the system user create the committee and seat the creator as an owner, in one transaction, so the creator can add terms, members and sub-committees and edit or dissolve it. `Committees.CreateCommittee` seats a `Committees Staff` caller as an owner the same way; an organization's manager is still given no seat. The committee driver no longer ignores a refused owner seat: the committee's save is taken back with the reason. A sub-committee under a parent the system user does not own, and a save inside a transaction group, are refused with Collaboration's reason. A caller the organization rules bind (an organization's manager who is not staff) is not handed to the system user either: their direct save keeps its organization lock and name rule.
  - **Reactivating a membership follows the rules of a new one.** Setting an ended membership back to Active runs `MaySeatPerson` and, for an officer role, `CanAssignOfficerRoles`, as seating the person would.
  - **Two committees with one name in one transaction.** Saved in a single `TransactionGroup`, the second committee of an organization with the same name is refused; the name check used to see neither of them.
  - **Both operations and a manager's direct committee save work on PostgreSQL.** The organization lock is taken with `pg_advisory_xact_lock` after a `lock_timeout` set in its own statement (a busy lock answers the same reason as on SQL Server), and the officer check no longer compares a boolean with `1`.
  - **`CanEditCommittee` is false for an organization's manager** in `CommitteePermissionHelper`: a committee's own details are its Collaboration space's, which the manager cannot change. It was true, for an edit the server refuses.
  - **The organization-scoped row filters work on PostgreSQL.** All twelve carry PostgreSQL text (`PlatformVariants`); they had SQL Server text only, which failed every read and write of the two roles there.
  - `CommitteeAuthorization` reads through the request's provider (`CommitteeAuthorization.RequestProvider`) instead of `Metadata.Provider`. Its public methods take the provider as an optional last argument (`Metadata.Provider` when omitted, for callers outside a request).

  - **The Angular permission helper agrees with the server.** `CommitteePermissionHelper.IsStaffUser` decides staff by the same rule (`Committees Staff`, or a role Committee Management grants `CanAdmin`), from the user's `UserRoles` and `UserInfoEngine`'s application-role catalog, and no longer reads `MJ: User Applications`, so an installer no longer sees management controls the server refuses. A `Committees Organization Manager` who belongs to a committee's organization gets that committee's management permissions (`CanManageMembers`, `CanManageMeetings`, `CanEditCommittee`), not staff.

  `committees-core-entities-server` and `committees-server` gain Vitest suites. The `committee-operations` integration bundle picks its staff user by role and a person who belongs to the organization.

- e9636eb: `Committees.CreateCommittee` takes the parent committee as `ParentID`, the space's own parent column, instead of the dropped `ParentCommitteeID`. The committee dialog, the server operation, the integration checks and `docs/committee-operations.md` use the new name.
- 2d49785: Extract the two hardcoded LLM prompts from `MinutesService` and `SuccessionSuggestionService` into `MJ: AI Prompts` metadata (`metadata/prompts/.draft-meeting-minutes-prompt.json` and `metadata/prompts/.succession-suggestions-prompt.json`) with Nunjucks templates under `metadata/prompts/templates/`, and execute both through `AIPromptRunner` (`@memberjunction/ai-prompts`).

  - Removes the bespoke `aiModel.ts` `CompletionWithFallback` helper in favor of MJ's `AIPromptRunner` model selection, failover (`FailoverStrategy: "NextBestModel"`), retry, and `MJ: AI Prompt Runs` logging/cost tracking.
  - Adds `@memberjunction/ai-prompts` as a bounded peer dependency (`>=6.3.0-edge.4 <6.4.0`) and devDependency (`6.3.0-edge.4`) on `@mj-biz-apps/committees-core-entities-server`.

- e026621: `Space Participant` writes a committee's records under row filters, by the seat the user holds on the committee.

  - **Creates and updates are row-filtered.** Seven new row filters (`Committees: Seat Holder …`, `metadata/row-level-security-filters`, with PostgreSQL text) are attached to `Space Participant`'s create and update grants on `Committees: Memberships`, `Meeting Governances`, `Motions`, `Minutes`, `Artifacts` and `Comments`:
    - **Motions, documents, minutes, comments, meeting governance:** the row belongs to a committee the user holds an Active seat on whose seat role may contribute (`CanContribute`), and every committee, meeting, agenda item, document, mover, seconder and parent comment it names is of such a committee. A guest seat, or a seat that has ended, writes nothing.
    - **Memberships:** adding or changing a member takes an Active owner or admin seat on the committee (the committee's officers). Giving, changing or ending an officer role takes an owner seat (its Chair or Co-Chair). While a membership's term, person, role and status stay as they are, a member still updates their own membership and an officer any membership of their committee, which is what recording a renewal intent or a note does. Only a seat on the committee itself counts, not one inherited from a parent space.
  - **No unfiltered write on a committee's records, except for staff.** Every create, update and delete grant on those six entities carries a row filter, except the staff grant below, so each role's filters hold whatever other roles the user has. A unit test holds the metadata to that.
  - **`Committees Staff` holds create and update on those six entities in its own right** (`metadata/entity-permissions`, no row filter, no read or delete). A staff member who holds no seat on a committee manages its roster, motions, minutes, documents and comments. A host that makes another role staff through `Committee Management`'s `CanAdmin` gives that role the same grants (`Developer` and `Integration` hold them by default).
  - **`Committees Staff` holds Collaboration's `Configure Spaces`** (`metadata/authorization-roles`). Without it Collaboration refused a staff owner a change to a committee's own columns alone (mission, charter URL, `IsPublic`, type, a status other than dissolving), which the docs said staff could make.
  - **Direct saves by an Organization Manager are judged against the stored row.** `MembershipEntityServer` and `CommitteeEntityServer` decided what a save changes from the entity object's own record of its loaded values. They now read the row as stored (past the cache, as the system user) and compare with that, so an object filled with other values before the save is judged the same as one loaded from the database. Moving an officer's membership to another person or term now needs `CanAssignOfficerRoles`, as giving the role does. A saved membership whose stored row cannot be read is refused.
  - **Behavior change for hosts.** `Space Participant` writes these rows by the seat: creating or changing one takes a seat on the committee that may contribute, and adding a member or changing a member's role or status takes an officer's seat. `Committees Staff`, `Developer`, `Integration` and `Committees Organization Manager` write as before, and so do the Committees operations, which write as the system user. A host integration that writes these rows as a plain participant needs a seat on the committee or one of those roles.

  The integration suite gains a `seat-holder-writes` bundle (SW1–SW8) and `organization-scope` gains OS10 and OS11. `committee-operations`, `organization-scope` and `seat-holder-writes` now remove the committees and terms they create when they finish. See `docs/organization-scoped-permissions.md`.

### Patch Changes

- 9ef5f7b: Remote Operations for apps built on Committees, so they stop writing Committees' entities as the system user themselves:

  - `Committees.CreateCommittee` (`CreateCommitteeOperation`): creates a committee for a BizApps Common organization. The name is unique among the organization's committees that are not Dissolved (trimmed, whitespace collapsed, ignoring case), checked under a lock on the organization; the type must exist; a parent must belong to the same organization; the committee is private unless the caller passes `IsPublic: true`.
  - `Committees.SetCommitteeMember` (`SetCommitteeMemberOperation`): adds a person to the committee's Active term with the `Member` role (or a given role), or ends their Active memberships. A committee with no Active term gets one starting today, as long as its type's `DefaultTermMonths`, named for the years it spans (`2026-2027`).

  The contracts and their pure rules (`CommitteeOperationRules`) are in `@mj-biz-apps/committees-core`; the server bodies, and the access rule they apply (`CommitteeOrganizationAccess`: Committees staff, a holder of `Committees Organization Manager` whose person belongs to the organization through a BizApps Common relationship, or an officer of the committee for its members), are in `@mj-biz-apps/committees-core-entities-server`. A host app replaces the access rule by registering a subclass under `COMMITTEE_ORGANIZATION_ACCESS_KEY` with a higher priority. The decisions are written up in `docs/committee-operations.md`. The integration suite gains a `committee-operations` bundle (OP1–OP9) that needs no COM-WORLD, and `test-harnesses/integration.mjs` now builds its pool from the data provider's own `mssql`. The `@mj-biz-apps/common-entities` floor is `^5.66.0` (for `ResolvePersonIDForUser`).

- bc5da09: Two subpath exports, so a host's server code and its unit tests can use Committees' operations without the package entry, which loads `@memberjunction/server` (the upload middleware) and with it MJServer's configuration validation: `@mj-biz-apps/committees-core-entities-server/access` exports only the access rule a host replaces (`CommitteeOrganizationAccess`, `COMMITTEE_ORGANIZATION_ACCESS_KEY`, `CommitteeAccessTarget`), and `@mj-biz-apps/committees-core-entities-server/operations` also exports the server operations (`CreateCommitteeServerOperation`, `SetCommitteeMemberServerOperation`), so naming them registers them wherever the host's code runs.

  The package now declares an `exports` map (`.`, `./access`, `./operations`), so a deep import of one of its files (`@mj-biz-apps/committees-core-entities-server/dist/...`) no longer resolves. Import from the package entry or one of the two subpaths.

- 17aeab5: Resolve "which Person is this user" (and "which user is this Person") through BizApps Common's resolver instead of the deprecated `People.LinkedUserID`, so a user bound to their Person through `User.LinkedEntityID` / `LinkedEntityRecordID` is recognized as a committee member everywhere:

  - `CommitteeAuthorization` (server mutations: minutes, succession) uses `ResolvePersonIDForUser`.
  - `CommitteePermissionHelper.GetCurrentPersonID` uses `ResolvePersonIDForUser`; the committee dashboard, the members list and comment threads now resolve through it.
  - Comment and meeting notifications find the user of each Person with `ResolveUserIDsForPeople`.

  The resolver reads the user's own People link first and falls back to `LinkedUserID`. `@mj-biz-apps/committees-server` now declares `@mj-biz-apps/common-entities` as a peer.

- Updated dependencies [3c1e12c]
- Updated dependencies [9ef5f7b]
- Updated dependencies [e9c17ea]
- Updated dependencies [7cec5af]
- Updated dependencies [b3ce81c]
- Updated dependencies [e9636eb]
- Updated dependencies [6468040]
- Updated dependencies [17aeab5]
- Updated dependencies [e026621]
  - @mj-biz-apps/committees-core@7.3.0
  - @mj-biz-apps/committees-entities@7.3.0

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
