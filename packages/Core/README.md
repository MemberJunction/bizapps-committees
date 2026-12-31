# `@mj-biz-apps/committees-core`

Shared browser- and server-safe domain engines and services for the MemberJunction Committees OpenApp (C4 architecture built on Collaboration Spaces, Tasks Meetings, MJ Docs, and BizApps Voting).

## Exports

- **`CommitteesLookupEngine`** (`@mj-biz-apps/committees-core/lookup` or root) — Singleton `BaseEngine` caching slow-changing taxonomy/lookup entities (`Committees: Roles`, `Committees: Types`, `Committees: Artifact Types`).
- **`MeetingGovernanceMetadataService` & `EnsureMeetingGovernanceOperation`** — Browser- and server-safe canonical constants (`COMMITTEE_MEETING_TYPE_ID`, `COMMITTEE_MEETING_TYPE_CODE`, `MEETING_GOVERNANCE_ENTITY_NAME`), `InspectCommitteeMeetingLinks`, `COMMITTEE` `MeetingType` resolution, `ExtensionEntity` IS-A metadata compatibility validation (`BaseEntity.validateSubtypeTypeRowFields`), and the `Committees.EnsureMeetingGovernance` Remote Operation contract. For server-side transactional correlation (`MeetingGovernanceCorrelationService`, `EnsureMeetingGovernanceServerOperation`) and direct-write ownership enforcement (`MeetingGovernanceEntityServer`), import from `@mj-biz-apps/committees-core-entities-server`.
- **`MinuteArtifactBridgeService`** — Dual-read resolution, batched `RunViews` loading, Collaboration `SpaceItem` delegate binding (`MJ: Artifacts.DelegateEntityID` -> `MJ_BizApps_Collaboration: Space Items`, `DelegateRecordID` -> `SpaceItem.ID`), `Team`-to-`Shared` band promotion with `ApprovedArtifactVersionID` pinning, `MJ_BizApps_Tasks: Meeting Notes` handoff (`HandoffMeetingNoteToMinute`), and opt-in legacy `Minute.Content` bridging.
- **`MotionService`** — Parliamentary quorum & voting threshold math, C4 electronic vote launching via `Voting.CreateElection` (`Motion.VotingElectionID`), result syncing from `Voting.GetResults` & `MJ_BizApps_Voting: Contest Options`, and roll-call queries via `Voting.GetRollCall`.
- **`CommitteeHealthService`**, **`CommitteeTaskService`**, **`SuccessionService`**, **`TermRenewalService`** — Pure domain math and C4 batched governance services querying `MJ_BizApps_Tasks: Meetings` / `Meeting Links` / `Meeting Agenda Items` / `Meeting Attendees` and `Committees: Terms` (`ParentID`, `StartedAt`, `PlannedCloseAt`, `ClosedAt`).

## MJ Docs & Collaboration Delegation (`MinuteArtifactBridgeService`)

### Minute Dual-Read & Promotion Workflow

`MinuteArtifactBridgeService.ResolveMinuteDocument(minute, bundle)` and `LoadAndResolveMinutes(minutes, contextUser?, provider?)` return a strongly typed `ResolvedMinuteDocument` discriminated union:

1. **`'mj-doc-pinned'`** — `MJArtifactID` and `ApprovedArtifactVersionID` are both set and ownership-verified (`version.ArtifactID === minute.MJArtifactID`). Renders the immutable approved version even if newer drafts exist.
2. **`'mj-doc-latest'`** — `MJArtifactID` is set and `ApprovedArtifactVersionID` is `NULL`. Resolves the latest version (`VersionNumber DESC, __mj_CreatedAt DESC`).
3. **`'mj-doc-missing'`** — Surfaces explicit diagnostic reasons (`'artifact-not-found'`, `'pinned-version-not-found'`, `'pinned-version-artifact-mismatch'`, `'orphaned-pinned-version'`) while preserving `LegacyContent` metadata.
4. **`'legacy-content'`** — `MJArtifactID` is `NULL`. Renders legacy `Minute.Content` cleanly and sets `CanBridgeToMJDoc: true` when non-empty legacy text is present.

Use **`ApproveMinuteAndPromoteDoc`** to promote the delegate `MJ_BizApps_Collaboration: Space Items` record from `Team` band to `Shared` band while pinning `Minute.ApprovedArtifactVersionID` and setting `ApprovalStatus = 'Approved'`. Use **`HandoffMeetingNoteToMinute`** to bind an `MJ_BizApps_Tasks: Meeting Notes` artifact (`MeetingNote.ArtifactID`) into `Committees: Minutes.MJArtifactID` and a Committee Collaboration `SpaceItem`.

### Committees.Artifact Classification

`MinuteArtifactBridgeService.ClassifyCommitteeArtifact(artifact, bundle)` and `LoadAndResolveCommitteeArtifacts(artifacts, contextUser?, provider?)` return a `ResolvedCommitteeArtifact` discriminated union:

- **`'mj-doc'`** — `MJArtifactID` is non-null; includes the resolved `MJArtifactSummaryRow` and latest `MJArtifactVersionSummaryRow`.
- **`'external-url'`** — `MJArtifactID` is `NULL`; preserves external cloud-provider and URL fields (`Provider`, `ExternalID`, `URL`, `MimeType`, `FileSize`).

### Batched `RunViews` Loading

`LoadArtifactBundles(artifactIds, pinnedVersionIds, contextUser?, provider?)` validates and deduplicates UUIDs, chunks `IN (...)` filters at 400 IDs per batch, and executes all `MJ: Artifacts` and `MJ: Artifact Versions` queries in a **single** `rv.RunViews([...])` call with `ResultType: 'simple'`.

## Scripts

```bash
pnpm --filter @mj-biz-apps/committees-core build
pnpm --filter @mj-biz-apps/committees-core test
```
