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
| `committee-operations` | `OP1`–`OP11` | Verifies `Committees.CreateCommittee` (name unique per organization, type and parent checks, who may act for an organization), that `Committees Staff` saves a committee directly for an organization they do not belong to, holds its owner seat and can add a first member, edit it, add a sub-committee, save a term on that directly and dissolve it, while the same user without the role is refused (OP10), that a `Developer` who belongs to no organization can do the same (OP11), and `Committees.AddCommitteeMember` / end-member (term created on demand, repeat add changes nothing, "Record not found." for a user who may not manage the committee). |
| `organization-scope` | `OS1`–`OS11` | Verifies the organization row filters for `Committees Organization Viewer` and `Committees Organization Manager`: reads and writes stay inside the user's organizations, on Committees, Terms and `MJ_BizApps_Collaboration: Spaces` alike, and Collaboration accepts the committee and term space types. A Manager who also holds `UI` and `Space Participant` still writes nothing to another organization's committee (`OS10`). A row a manager hands over with values of their choosing is judged against the stored row (`OS11`). |
| `seat-holder-writes` | `SW1`–`SW8` | Verifies the row filters on what `Space Participant` creates and changes. A user with no seat on a committee creates and changes none of its memberships, motions, minutes, documents, comments or meeting governance, also when the row is not loaded first, cannot seat themselves, and reads nothing after the next seat sync. A member writes motions and comments on their own committee only and changes nothing on the roster but their own renewal intent. An officer with an admin seat adds and changes ordinary members and no officer role. The Chair, with an owner seat, manages the whole roster of their own committee. A guest seat and a seat that has ended write nothing. Committees staff write without a seat. |

## Host prerequisite

`committees-world` seats people who have no MemberJunction user, and Collaboration invites each of them. The `mj.config.cjs` the harness process loads (found from the directory you run it in) must turn invites on: `magicLink.enabled: true` with `Space Participant` in `magicLink.grantableRoleNames`. This repository's own `mj.config.cjs` has no `magicLink` block, so run the harness from a host folder whose configuration has one. Without it every bundle stops in setup with `Invite refused: magic links are turned off on this host`.

## Running

```bash
# Build & run static/registration Vitest checks
pnpm --filter @mj-biz-apps/committees-integration-tests build
pnpm --filter @mj-biz-apps/committees-integration-tests test

# Live dual-DBMS integration suite (SQL Server default)
node test-harnesses/integration.mjs
node scripts/seed-committees-mj-docs.mjs

# Live PostgreSQL lane (all bundles)
DB_PLATFORM=postgresql node test-harnesses/integration.mjs
DB_PLATFORM=postgresql node scripts/seed-committees-mj-docs.mjs
```
