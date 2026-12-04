# `@mj-biz-apps/committees-entities`

Strongly typed MemberJunction `BaseEntity` subclasses and Zod schemas for the `__mj_BizAppsCommittees` schema (v6.3 C4 architecture on BizApps Collaboration, BizApps Tasks, MJ Docs, and BizApps Voting).

## Architecture Overview (6.3 C4)

In the 6.3 C4 architecture, Committees delegates shared primitives to upstream Open Apps rather than duplicating them:

- **`Committees: Committees` & `Committees: Terms`** are true MJ **IsA subtypes** of `MJ_BizApps_Collaboration: Spaces` (`PK = FK [ID] -> [__mj_BizAppsCollaboration].[Space]([ID])`). Legacy shadow columns (`Name`, `Description`, `ParentCommitteeID`, `FormationDate`, `DissolutionDate`, `CommitteeID`, `StartDate`, `EndDate`) were dropped in favor of inherited Space fields (`Name`, `Description`, `ParentID`, `StartedAt`, `PlannedCloseAt`, `ClosedAt`, `OwnerID`, `SpaceTypeID`).
- **Meetings, Agendas, Attendance & Video Conferencing** live in `MJ_BizApps_Tasks` (`Meetings`, `Meeting Agenda Items`, `Meeting Attendees`, `Meeting Links`, `Video Providers`) paired with the lean 1:1 **`Committees: Meeting Governances`** (`MeetingGovernance`) extension table (`QuorumRequired`, `QuorumMet`, `CallToOrderAt`, `AdjournedAt`, `HasExecutiveSession`, and materialized `PredictedQuorumRiskProbability` / `PredictedQuorumRiskBand` / `PredictedQuorumRiskScoredAt` columns with zero active ML model bindings).
- **Electronic Ballots & Votes** live in **`MJ_BizApps_Voting`** (`Elections`), linked from `Committees: Motions.VotingElectionID` (alongside `Committees: Motions.CommitteeID` for between-meeting motions).
- **Legacy tables removed:** `Meeting`, `AgendaItem`, `Attendance`, `VideoProvider`, `Ballot`, and `Vote` were dropped.

## Custom Entity Classes

- `src/generated/entity_subclasses.ts` — CodeGen-managed entity subclasses and Zod schemas (never edit by hand; regenerate via workspace `mj codegen`).
- `src/custom/CommitteeEntity.ts` — `CommitteeEntityCustom` (`Committees: Committees`) defaulting `SpaceTypeID` (`5FABEBE3-0207-4DB2-8B4C-8DAF0178A3C6`), `OwnerID`, `InheritsMembership = false`, syncing `Dissolved` <-> `Space.ClosedAt`, providing `FormationDate`/`ParentCommitteeID` aliases, and ensuring an active owner seat in `MJ_BizApps_Collaboration: Space Members`.
- `src/custom/TermEntity.ts` — `TermEntityCustom` (`Committees: Terms`) defaulting `SpaceTypeID` (`B7CA4E22-91F3-4E04-A812-3C9F08D42E11`), `OwnerID`, `InheritsMembership = true`, syncing `Completed` <-> `Space.ClosedAt`, and providing `CommitteeID`/`StartDate`/`EndDate` aliases.
- `src/custom/MembershipEntity.ts` — `MembershipEntityCustom` (`Committees: Memberships`) enforcing active-role, date-order, `Ended` end-date defaulting, and duplicate-active-membership checks.
- `src/custom/MinuteEntity.ts` — `MinuteEntityCustom` (`Committees: Minutes`) enforcing MJ Docs artifact-version referential integrity.

## Additive MJ Docs Columns (v6.3.x)

To bridge Committee Minutes and Artifacts with native MemberJunction MJ Docs (`MJ: Artifacts` / `MJ: Artifact Versions`) without breaking existing consumers:

| Entity | Column | Type | Target | Semantics |
|---|---|---|---|---|
| `Committees: Minutes` | `MJArtifactID` | `UNIQUEIDENTIFIER NULL` | `__mj.Artifact(ID)` (`ON DELETE NO ACTION`) | Optional link to a native MJ Docs document. When `NULL`, legacy `Minute.Content` is rendered. |
| `Committees: Minutes` | `ApprovedArtifactVersionID` | `UNIQUEIDENTIFIER NULL` | `__mj.ArtifactVersion(ID)` (`ON DELETE NO ACTION`) | Optional immutable version pin captured upon minute approval. Must belong to `MJArtifactID` and cannot be set when `MJArtifactID` is `NULL`. |
| `Committees: Artifacts` | `MJArtifactID` | `UNIQUEIDENTIFIER NULL` | `__mj.Artifact(ID)` (`ON DELETE NO ACTION`) | Optional link to a native MJ Docs document. When `NULL`, the record represents an external URL or cloud-provider link. |

### Backward Compatibility

- `Minute.Content`, `Minute.ArtifactID`, `Artifact.URL`, `Artifact.Provider`, and `Artifact.ExternalID` remain intact and unmodified.
- Relational quick-note columns (`Motion.Notes`) remain strictly relational (Category C).

## Scripts

```bash
pnpm --filter @mj-biz-apps/committees-entities build
pnpm --filter @mj-biz-apps/committees-entities test
```
