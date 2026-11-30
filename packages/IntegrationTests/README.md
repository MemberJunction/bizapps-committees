# `@mj-biz-apps/committees-integration-tests`

Cross-stack, dual-DBMS (SQL Server & PostgreSQL) integration check bundles and realistic multi-entity governance seed fixtures (`COM-WORLD`) for the **MemberJunction Committees OpenApp (v6.3 C4)**.

## Check Bundles

| Bundle | Checks | Coverage |
|---|---|---|
| `committees-world` | `CW1`–`CW11` | Idempotently seeds `COM-WORLD` through typed `BaseEntity` subclasses: 1 organization, 9 IsA Committee Spaces, 36 people, 6 sign-in personas (`admin`, `marcus`, `priya`, `alex`, `ruth`, `jamie`), 4 committee types, 5 roles (including `Non-Voting Member`), 16 IsA Term Spaces, synced Collaboration `SpaceMembers`, 13 Tasks meetings + `MeetingGovernance` + parliamentary `MeetingAgendaItemTypes` + `MeetingAttendees` + `MeetingNotes`, 6 motions + 1 open `MJ_BizApps_Voting: Elections` ballot, 6 minutes (legacy, pinned approved MJ Doc v1, live draft), and 6 mixed external/native MJ Docs artifacts. |
| `c4-collaboration-meetings` | `C4_1`–`C4_7` | Verifies `Committee` & `Term` IsA `Collaboration: Spaces` subtypes (`SpaceTypeID`, `InheritsMembership`, `ClosedAt`), `SyncCommitteeSeats` role/band mapping, synced-seat edit/removal refusal, max-1-open-term & dissolved-parent invariants, Tasks Meetings + parliamentary `MeetingAgendaItemTypes` + `MeetingGovernance` + `CommitteeHealthService`, read-only dissolved/completed chat rules, and `CommitteeAuthorization` / `ClassFactory` parity. |
| `voting-motion-ballots` | `VM1`–`VM5` | Verifies `CreateMotionVoteAction` -> `Voting.CreateElection` (Motion + Committee anchors, `entity-query` eligibility excluding non-voting roles, `SecrecyMode`), open-election close/dissolve refusal on Committee & Term drivers, full ballot lifecycle (`OpenElection` -> `GetMyBallot` -> `CastBallot` -> `CloseElection` -> `Tally`), `SyncMotionResultsAction`, `LinkedEntityRecordID` voter binding (`jamie`), and `Open` vs `Confidential` roll-call isolation. |
| `minute-artifact-dual-read` | `DR1`–`DR7` | Verifies pinned approved MJ Docs minute resolution (`ApprovedArtifactVersionID`), live unpinned draft resolution, legacy `Minute.Content` fallback, opt-in idempotent `BridgeLegacyMinuteToMJDoc` (`SpaceItem` `Team` -> `Shared` promotion + preserved `Minute.Content`), batched `RunViews` artifact classification, `>=20` multi-entity seed density, and `HandoffMeetingNoteToMinuteAction` (`PublishMeetingNoteAsMJDoc` -> `DelegateEntityID`/`DelegateRecordID` -> `SpaceItem`). |
| `pg-parity-and-boundary` | `PB1`–`PB9` | Verifies adversarial `MinuteEntityCustom` validation boundaries, Category C relational `Notes` (`Motion`, `Tasks: Meeting Attendees`), live SQL Server & PostgreSQL catalog parity (zero dropped C3 tables, C4 FKs & indexes), two-user RLS isolation across `C0300001` filters (`fnCollaborationAccess` / `fnCollaborationMeetingAccess`), Shared vs Team `BuildAgentContext` redaction, Chief of Staff skill query boundaries, and Command Center internal-only gate + `SpaceType` metadata parity. |
| `pluggable-widgets` | `PW1`–`PW3` | Verifies `CommitteesUpcomingMeetingsWidget` (`StartsAt >= <now> AND Status NOT IN ('Cancelled', 'Completed')`, ascending sort, future-cancelled exclusion) and `CommitteesOpenMotionsWidget` (`Result IN ('Pending', 'Tabled')`, `PendingCount`/`TabledCount`/`ActiveBallotCount` aggregates, closed-status exclusion) plus multi-persona cross-committee RLS and `CanRead` boundaries against `COM-WORLD`. |

## Running

```bash
# Build & run static/registration Vitest checks
pnpm --filter @mj-biz-apps/committees-integration-tests build
pnpm --filter @mj-biz-apps/committees-integration-tests test

# Live dual-DBMS integration suite (SQL Server default)
node test-harnesses/integration.mjs
node scripts/seed-committees-mj-docs.mjs

# Live PostgreSQL lane (all 5 bundles)
DB_PLATFORM=postgresql node test-harnesses/integration.mjs
DB_PLATFORM=postgresql node scripts/seed-committees-mj-docs.mjs
```
