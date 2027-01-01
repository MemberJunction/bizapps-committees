# Canonical Meeting Spine & Committee MeetingGovernance Correlation

This document explains how `bizapps-committees` integrates with the MemberJunction Canonical Meeting Spine (`MJ_BizApps_Tasks: Meetings` and `MJ_BizApps_Tasks: Meeting Types`) while preserving strict `PUBLISH_NO_BREAK_POLICY.md` backwards compatibility across published v7.x schemas and satisfying MJ Core 6.3's IS-A `SubtypeSelector` invariants.

---

## 1. Architectural Relationship: 1:1 FK Extension vs. Shared-PK IS-A Subtype

In `bizapps-committees` v7.x, **`Committees: Meeting Governances`** (`__mj_BizAppsCommittees.MeetingGovernance`) is a published 1:1 foreign-key extension table:

| Column | Type | Constraint |
|---|---|---|
| `ID` | `UNIQUEIDENTIFIER` | `PRIMARY KEY` (independent UUID, **not** shared with `Meetings.ID`) |
| `MeetingID` | `UNIQUEIDENTIFIER` | `NOT NULL UNIQUE` FK -> `__mj_BizAppsTasks.Meeting(ID)` |
| `CommitteeID` | `UNIQUEIDENTIFIER` | `NOT NULL` FK -> `__mj_BizAppsCommittees.Committee(ID)` |

Because `Committees: Meeting Governances` has its own `ID` primary key and `Entity.ParentID = NULL` (`codegen-schema-info.json` has no `ISARelationships` entry between `Committees: Meeting Governances` and `MJ_BizApps_Tasks: Meetings`):

1. **`PUBLISH_NO_BREAK_POLICY.md`** prohibits changing the primary key or converting `MeetingGovernance` to a shared-PK IS-A child inside the v7.x major version.
2. **MJ Core 6.3 `BaseEntity.validateSubtypeTypeRowFields()`** enforces that any non-null value stored in `MJ_BizApps_Tasks: Meeting Types.ExtensionEntity` MUST resolve to a declared IS-A child entity of `MJ_BizApps_Tasks: Meetings` (`Entity.ParentID = <Meetings.ID>`). Setting `ExtensionEntity = 'Committees: Meeting Governances'` on a v7.x schema would fail validation on `mj sync push` and at runtime save time.

Therefore, for v7.x:
- The declarative metadata seed in `metadata/meeting-types/.meeting-types.json` registers the canonical **`COMMITTEE` (`Committee Meeting`)** meeting type with **`ExtensionEntity` omitted** (leaving the column SQL `NULL` on Wave 1+ schemas and avoiding unknown-field errors during `mj sync push` on Tasks `>=7.0.0` schemas that do not yet carry `ExtensionEntity`).
- `metadata/meeting-types/.mj-sync.json` lists `"ExtensionEntity"` in `pull.excludeFields` so pulling from a Wave 1+ deployment does not reintroduce `"ExtensionEntity": null` into the declarative JSON seed.
- **Release `Metadata_Sync` SQL migration compatibility note**: Feature PRs carry metadata JSON only; when a release engineer generates the differential `Metadata_Sync` SQL migration from a database, SQL Server `spCreateMeetingType` parameter lists reflect the generation database's Tasks schema (Wave 1+ adds `@ExtensionEntity` / `@ExtensionEntity_Clear`, which Tasks 7.0.0's `spCreateMeetingType` lacks). Release engineers must generate and verify the release `Metadata_Sync` SQL against the minimum supported `mj-bizapps-tasks` schema version declared in `mj-app.json` (or raise the minimum Tasks version when shipping a Wave-1-generated metadata migration).
- Correlation between `MJ_BizApps_Tasks: Meetings` and `Committees: Meeting Governances` continues to be keyed 1:1 by `MeetingID`, with browser-safe metadata validation in `MeetingGovernanceMetadataService` (`@mj-biz-apps/committees-core`), server-side transactional correlation in `MeetingGovernanceCorrelationService`, and server-wide direct-write enforcement in `MeetingGovernanceEntityServer` (`@mj-biz-apps/committees-core-entities-server`).

> **Future v8.0 Path**: If a future major version introduces a true shared-PK IS-A child entity of `MJ_BizApps_Tasks: Meetings` (`Entity.ParentID = <Meetings.ID>`), `MeetingGovernanceMetadataService.ValidateMeetingTypeExtensionCompatibility()` automatically permits `ExtensionEntity` to reference that declared IS-A subtype.

---

## 2. Declarative Metadata Seed (`metadata/meeting-types/`)

- **Sync config**: `metadata/meeting-types/.mj-sync.json` (`MJ_BizApps_Tasks: Meeting Types`, filtered to the canonical Committee Meeting ID, with `pull.excludeFields: ["ExtensionEntity"]`).
- **Directory order**: Listed in `metadata/.mj-sync.json` immediately after `meeting-agenda-item-types` so all parliamentary `AgendaItemTypeCode` values exist before the `COMMITTEE` `AgendaTemplate` is synced.
- **Canonical record** (`metadata/meeting-types/.meeting-types.json`):
  - `ID`: `4E9C34B3-B69F-490B-B5B5-EB24E3BF9541` (`COMMITTEE_MEETING_TYPE_ID`)
  - `Code`: `COMMITTEE` (`COMMITTEE_MEETING_TYPE_CODE`)
  - `Name`: `Committee Meeting` (`COMMITTEE_MEETING_TYPE_NAME`)
  - `IconClass`: `fa-solid fa-gavel`
  - `Sequence`: `600`
  - `DefaultDurationMinutes`: `60` (`Virtual`, `Standard`)
  - `ExtensionEntity`: omitted (SQL `NULL` on Wave 1+ schemas)
  - `AgendaTemplate`: 6 parliamentary items summing to 60 minutes (`CALL_TO_ORDER`, `ROLL_CALL`, `APPROVAL_OF_MINUTES`, `MOTION`, `ACTION_ITEM`, `ADJOURNMENT`)

---

## 3. Metadata Validation, Server Correlation & Direct-Write Enforcement

### Browser-Safe Metadata Validation (`@mj-biz-apps/committees-core`)

`MeetingGovernanceMetadataService` exports canonical constants (`COMMITTEE_MEETING_TYPE_ID`, `COMMITTEE_MEETING_TYPE_CODE`, `COMMITTEE_MEETING_TYPE_NAME`, `MEETING_GOVERNANCE_ENTITY_NAME`, `TASKS_*`, `COMMITTEES_ENTITY_NAME`), `InspectCommitteeMeetingLinks`, `NormalizeMeetingLinkRecordUuid`, and read-only validators safe for both browser and server bundles:

- `BuildMeetingTypeFields(provider?)`: requests `ExtensionEntity` only when populated metadata for `MJ_BizApps_Tasks: Meeting Types` explicitly declares it.
- `ValidateMeetingTypeExtensionCompatibility(meetingType, provider?)`: validates active status, UUID PK, `COMMITTEE` code, and IS-A `ExtensionEntity` compatibility, distinguishing confirmed legacy Tasks 7.0.x schemas from Wave 1+ schemas (failing closed with `EXTENSION_ENTITY_UNAVAILABLE` if `ExtensionEntity` is omitted from a Wave 1+ or unpopulated-metadata projection).
- `ValidateCommitteeMeetingTypeMetadata(contextUser?, provider?)` and `ResolveCommitteeMeetingTypeID(contextUser?, provider?)`.

### Server-Side Transactional Correlation & Entity Enforcement (`@mj-biz-apps/committees-core-entities-server`)

1. **`MeetingGovernanceEntityServer`** (`@RegisterClass(BaseEntity, 'Committees: Meeting Governances')`, registered automatically by `LoadCommitteesServer()` in `@mj-biz-apps/committees-server`):
   - Enforces mandatory ownership invariants on **every direct server-side save** of `Committees: Meeting Governances` (including GraphQL mutations and Explorer dialogs such as `meeting-edit-dialog.component.ts`), even if `SkipAsyncValidation: true` is passed.
   - Explicitly refuses deferred `TransactionGroup` saves (whose SQL executes at `Submit()` outside the per-meeting lock) and resolves the acting user via `this.ActiveUser`.
   - Acquires the shared transaction-scoped exclusive lock `committees:meeting:<meetingId>` (`sp_getapplock` on SQL Server / `pg_advisory_xact_lock` on PostgreSQL) and runs batched `RunViews()` authoritative `CommitteeOperationSupport.SystemUser()` (`BypassCache: true`) checks both pre-write and pre-commit to block `MeetingID` / `CommitteeID` reassignment, malformed or truncated (`> 50`) committee links, and cross-committee link conflicts without leaking SQL diagnostics or inaccessible UUIDs.

2. **`MeetingGovernanceCorrelationService`** & **`Committees.EnsureMeetingGovernance` Remote Operation** (`EnsureMeetingGovernanceOperation` in `@mj-biz-apps/committees-core`, `EnsureMeetingGovernanceServerOperation` in `@mj-biz-apps/committees-core-entities-server`, registered automatically by `LoadCommitteesServer()`):
   - Provides the explicit server-side transactional correlation boundary for services and browser dialogs. `meeting-edit-dialog.component.ts` routes committee governance and canonical link correlation through `Committees.EnsureMeetingGovernance` instead of performing client-side multi-entity read-then-write sequences, locks established committee ownership (and during `IsSaving`), and checks every attendee load/delete/save return value cleanly.
   - `CommitteeAuthorization.GetMeetingCommitteeID` inspects bounded (`MaxRows: 51`) committee links via `InspectCommitteeMeetingLinks` and fails closed (`null`) on truncated, malformed, conflicting, or ambiguously duplicated links.

```typescript
import { MeetingGovernanceMetadataService } from '@mj-biz-apps/committees-core';
import { MeetingGovernanceCorrelationService } from '@mj-biz-apps/committees-core-entities-server';

const metadataService = new MeetingGovernanceMetadataService();
const validation = await metadataService.ValidateCommitteeMeetingTypeMetadata(contextUser, dbProvider);
if (!validation.Valid) {
    throw new Error(validation.Issues.map((i) => i.Message).join('; '));
}

const correlationService = new MeetingGovernanceCorrelationService();
const result = await correlationService.EnsureMeetingGovernance(
    {
        MeetingID: meetingId,
        CommitteeID: committeeId,
        QuorumRequired: 5,
        EnsureCommitteeLink: true,          // ensures canonical lowercase raw-UUID Meeting Link
        EnsureCommitteeMeetingType: true,   // assigns COMMITTEE only when Meeting.TypeID is unset & has no IS-A child
    },
    contextUser,
    dbProvider
);

if (!result.Success) {
    throw new Error(result.ErrorMessage ?? 'Failed to correlate committee meeting governance.');
}
```

### Runtime Safety Guarantees

- **Isolated independent transaction ownership**: `EnsureMeetingGovernance` refuses callers already inside an ambient transaction (`IsInTransaction || TransactionDepth > 0`) or reentrant call chains (detected via a revocable `AsyncLocalStorage` scope token that expires in `finally` before any post-commit callback runs), allocates a dedicated independent transaction provider via `DatabaseProviderBase.CreateIndependentInstance()`, releases it via `ReleaseIndependentInstance()` in `finally`, and sets `AtomicTransaction: false` if transaction establishment fails or is refused.
- **Database atomicity vs. external side effects & Tasks link boundary**: Governance writes, link creation/normalization, `Meeting.TypeID` updates (guarded by authoritative IS-A child existence checks past caller RLS, rechecked pre-commit), and batched pre-commit ownership/postcondition checks (pinning governance ID, canonical link ID, and `QuorumMet`) commit or roll back atomically inside the isolated database transaction. External side effects scheduled by Tasks after commit (such as calendar or video notifications) remain outside the database transaction boundary. Likewise, while `MeetingGovernanceEntityServer` and `MeetingGovernanceCorrelationService` serialize all Committees governance writers on `committees:meeting:<meetingId>` and verify pre-write and pre-commit link exclusivity, external direct writers to `MJ_BizApps_Tasks: Meeting Links` outside `bizapps-committees` do not participate in the Committees advisory lock (they are governed by Tasks' `MeetingLinkEntityServer` and its `(MeetingID, EntityID, RecordID)` unique index), so pre-commit verification cannot prevent an external Tasks link writer from committing a change after the final pre-commit read.
- **Authoritative ownership past RLS without leakage**: Caller visibility on both the target Meeting and Committee is verified as `contextUser` and all entity writes execute as `contextUser`. Authoritative ownership reads on `Committees: Meeting Governances` and `MJ_BizApps_Tasks: Meeting Links` (`MaxRows: 51`, failing closed on `> 50` or malformed `RecordID`) run as `SystemUser()` both pre-write and pre-commit, withholding inaccessible committee, link, and governance UUIDs from caller-facing error messages and returning `MeetingLinkID` only when caller visibility is confirmed.
- **Nullable `QuorumMet` persistence (browser + server)**: Because MJ Core's `EntityField.Dirty` treats `null` and `false` identically for nullable `BIT` fields and MJServer's `ClientOldValueToFieldValue` coerces `OldValues___` `null` to `false`, `MeetingGovernanceEntityCustom` (`@mj-biz-apps/committees-entities`) dispatches browser saves carrying silent `null <-> false` transitions through `Committees.EnsureMeetingGovernance` with an explicit `ExpectedBaseline` (preserving exact `null` vs `false` concurrency detection past GraphQL coercion). On the server, `AnalyzeNullableQuorumMetTransition` forces `IgnoreDirtyState = true` strictly for silent `null <-> false` transitions, aligns `ConcurrencyBaseline: { QuorumMet: false }` for verified `null -> true` transitions under `ConcurrencyCheck: 'enforce'`, enforces update/field-level permissions, validates complete writable column baselines (including `PredictedQuorumRisk*`) on every full-row update (forced, `IgnoreDirtyState`, `ReplayOnly`, `DeltaUpdates = false`, or non-generated custom `spUpdate`), and verifies the stored `QuorumMet` value pre-commit under the exclusive meeting lock.
- **Canonical raw-UUID link contract**: When a single non-canonical link for the same committee (`ID|<uuid>` or standalone uppercase UUID) exists, its full loaded identity (`MeetingID`, `EntityID`, `RecordID`) is verified before normalizing `RecordID` in-place (`ConcurrencyCheck: 'enforce'`) to canonical lowercase raw UUID. Multiple duplicate equivalent links fail closed requiring deduplication so raw-UUID readers never encounter inconsistent rows.
- **Sanitized caller errors & unified race classification**: Shared `SanitizeCallerErrorMessage` composes MJ Core's `StripExecutedSQL` and `RedactConstraintValues` across `MeetingGovernanceMetadataService`, `MeetingGovernanceEntityServer`, and `MeetingGovernanceCorrelationService`. Unique-constraint insert races are retried at most once after unified cycle-safe traversal of `LatestResult.Message`, `LatestResult.CompleteMessage`, `LatestResult.Error`, `LatestResult.Errors`, and thrown exceptions, with explicit rejection codes and phrases always taking precedence.
- **Fail-closed organizer postcondition**: When `EnsureCommitteeMeetingType: true` saves `Meeting.TypeID`, the transaction verifies fail-closed that `Meeting.OrganizerPersonID` is a valid UUID and that exactly one matching `Role = 'Organizer'` attendee row exists before commit.
