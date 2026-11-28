# Committees App

A unified governance platform for managing committees, memberships, terms, meetings, minutes, motions, electronic voting, and action tracking. Built as an [OpenApp](https://github.com/MemberJunction/MJ) on **MemberJunction 6.3**, layered on **BizApps Common** (`People`, `Organizations`), **BizApps Collaboration** (`Spaces`, `SpaceTypes`, `SpaceMembers`, `SpaceItems`, RLS), **BizApps Tasks** (`Meetings`, `MeetingAgendaItems`, `MeetingAttendees`, `MeetingLinks`, `MeetingNotes`), **BizApps Voting** (`Elections`, `Contests`, `CastBallot`, `GetResults`, `GetRollCall`), and **MJ Docs** (`MJ: Artifacts`, `MJ: Artifact Versions`).

## What This App Does

| Capability | Description |
|---|---|
| **Dual-Surface Landing (`Command Center` & `My Committees`)** | Portfolio-wide Command Center for internal governance staff/admins (`Committee Admin`, `Developer`, `Owner`, or `Committee Management` app access) and Collaboration Space home (`My Committees`) for external `Space Participant` members |
| **Committee & Term Collaboration Spaces** | `Committees: Committees` and `Committees: Terms` are disjoint IsA subtypes of `MJ_BizApps_Collaboration: Spaces` (`SpaceType` codes `'committee'` and `'committee-term'`) with automated `SyncCommitteeSeats` roster-to-SpaceMember synchronization and max-1-open-term enforcement |
| **Tasks Meetings & Parliamentary Governance** | Meetings, agendas, attendance, video links, and meeting notes live in `MJ_BizApps_Tasks`, paired 1:1 with `Committees: Meeting Governances` (`QuorumRequired`, `QuorumMet`, `CallToOrderAt`, `AdjournedAt`, `HasExecutiveSession`, and materialized quorum risk scoring) and 9 parliamentary `MeetingAgendaItemTypes` |
| **Motions & BizApps Voting** | Formal motions (`Committees: Motions`) with `CommitteeID` and `VotingElectionID` linking directly to verifiable `MJ_BizApps_Voting: Elections` (`CreateMotionVoteAction`, `SyncMotionResultsAction`, `Open`/`Confidential`/`Secret` secrecy modes, and open-election close/dissolve guards) |
| **MJ Docs Minutes & Artifact Bridge** | `Committees: Minutes` (`MJArtifactID` + immutable `ApprovedArtifactVersionID` pinning) and `Committees: Artifacts` integrate with `<mj-artifact-viewer-panel>`, `SpaceItem` delegation (`Team` draft -> `Shared` approved), and `HandoffMeetingNoteToMinuteAction` (`PublishMeetingNoteAsMJDoc`) |
| **AI & Chief of Staff Skill** | AI minutes drafting (`MinutesService` with SSRF guard), succession suggestions (`SuccessionSuggestionService`), and the `Committees & Governance` Chief of Staff skill scoped strictly by `Collaboration: Data Reach` RLS |

## Form Chrome

Committee, Term, and Motion forms use MJ's **left-nav** layout:

- **Committee** — Child Committees (`Spaces`), Terms, Tasks Meetings (`MJ_BizApps_Tasks: Meetings`), and Memberships. Artifacts and comments sit in More.
- **Term** — Memberships (`Committees: Memberships`).
- **Motion** — Linked `MJ_BizApps_Voting: Elections` (`VotingElectionID`) and aggregate tallies (`YesCount`, `NoCount`, `AbstainCount`, `ResultSummary`).

## Schema Overview (v6.3 C4 Architecture)

All tables live in the `__mj_BizAppsCommittees` SQL schema (11 tables across SQL Server and deterministic `split-bake v1` PostgreSQL), layered on **MemberJunction 6.3**, **BizApps Common**, **BizApps Tasks**, **BizApps Collaboration**, and **BizApps Voting**:

- **Structure (IsA `MJ_BizApps_Collaboration: Spaces`)** — `Type`, `Committee` (`PK = FK -> __mj_BizAppsCollaboration.Space.ID`), `Term` (`PK = FK -> __mj_BizAppsCollaboration.Space.ID`)
- **People** — `Role`, `Membership`
- **Operations (`MJ_BizApps_Tasks: Meetings` + Extension)** — `MeetingGovernance` (1:1 parliamentary quorum, gavel timestamps, executive session, and materialized quorum risk columns referencing `__mj_BizAppsTasks.Meeting`)
- **Governance & Outcomes** — `Motion` (with `CommitteeID` and optional `VotingElectionID -> __mj_BizAppsVoting.Election`), `Artifact`, `ArtifactType`, `Minute`, `Comment`
- **Dropped Legacy C3 Tables** — `Meeting`, `AgendaItem`, `Attendance`, `VideoProvider`, `Ballot`, and `Vote` were retired and replaced by Tasks, Collaboration, and BizApps Voting.

> **MJ Docs & SpaceItem Delegation**: `Committees: Minutes` carries nullable `MJArtifactID` and `ApprovedArtifactVersionID` FKs (`__mj.Artifact` / `__mj.ArtifactVersion`) and `Committees: Artifacts` carries nullable `MJArtifactID` while preserving legacy `Minute.Content` and external URL columns. `MinuteArtifactBridgeService` (`@mj-biz-apps/committees-core`) batches dual-read lookups via `RunViews` and delegates permissions to `MJ_BizApps_Collaboration: Space Items` (`DelegateEntityID`/`DelegateRecordID`), promoting `Team` -> `Shared` on formal minute approval.

## Prerequisites

- **MemberJunction** `>=6.3.0-edge.1 <7.0.0`
- **Upstream OpenApps**: `mj-bizapps-common`, `mj-bizapps-tasks`, `mj-bizapps-collaboration`, `mj-bizapps-voting` (`>=6.3.0-edge.1 <7.0.0`)
- **Node.js** 22+ & **pnpm** 10.33+
- **SQL Server** 2022+ and/or **PostgreSQL** 16+

## Quick Start

```bash
# 1. Build all 7 packages
pnpm run build:packages

# 2. Run unit tests across all packages
pnpm run test

# 3. Apply migrations & metadata (via MJ CLI / Skyway)
pnpm run mj:migrate
npx mj sync push --dir ./metadata --ci

# 4. Run dual-DBMS integration suite (SQL Server default, or DB_PLATFORM=postgresql)
node test-harnesses/integration.mjs
DB_PLATFORM=postgresql node test-harnesses/integration.mjs
```

## Architecture

```
Committees OpenApp (this repo)                    @mj-biz-apps/committees-*
    ├── Angular/               → committees-ng                 (Command Center, Space UI driver & 6 BaseSpaceTab views)
    ├── Entities/              → committees-entities           (CodeGen + custom IsA Space entities & Minute validation)
    ├── Actions/               → committees-actions            (CreateMotionVote, SyncMotionResults, HandoffMeetingNoteToMinute)
    ├── Core/                  → committees-core               (CommitteesLookupEngine, Health, Motion, Bridge, Succession, Renewal)
    ├── CoreEntitiesServer/    → committees-core-entities-server (CommitteeSpaceServerDriver, TermSpaceServerDriver, AI services)
    ├── Server/                → committees-server             (bootstrap, CommitteeAuthorization, resolvers)
    └── IntegrationTests/      → committees-integration-tests  (COM-WORLD + 5 dual-DBMS integration bundles)

Installs into ↓

Upstream OpenApps (Hard Dependencies in mj-app.json)
    ├── @mj-biz-apps/common-*         (People, Organizations)
    ├── @mj-biz-apps/tasks-*          (Tasks, Meetings, Agenda Items, Attendees, Meeting Notes)
    ├── @mj-biz-apps/collaboration-*  (Spaces, SpaceTypes, SpaceMembers, SpaceItems, fnCollaborationAccess RLS)
    └── @mj-biz-apps/voting-*         (Elections, Contests, Ballots, Secret/Confidential/Open Tallies)

Runs on ↓

MemberJunction Core (>=6.3.0-edge.1 <7.0.0)
    ├── Auth, RBAC, Notifications, AI Framework, MJ Docs (MJ: Artifacts)
    ├── Record Changes, Collaboration Data Reach RLS filters, Chief of Staff Skills
    └── Angular Explorer shell + generated forms
```

## Seed Data & Metadata

Managed via `metadata/` using `mj-sync` (14 folders in `directoryOrder`):

- **5 Committee Types**: Board of Directors, Standing Committee, Ad Hoc Committee, Workgroup, Standards Working Group
- **7 Roles**: Chair, Vice Chair, Secretary, Member, Non-Voting Member, Liaison, Advisor
- **9 Artifact Types**: Document, Spreadsheet, Presentation, Minutes, Agenda, Recording, Transcript, Image, Other
- **2 Collaboration SpaceTypes**: `committee` (`CommitteeSpaceServerDriver` / `CommitteeSpaceUIDriver`) & `committee-term` (`TermSpaceServerDriver` / `TermSpaceUIDriver`)
- **9 Parliamentary `MeetingAgendaItemTypes`**: `CALL_TO_ORDER`, `ROLL_CALL`, `APPROVAL_OF_MINUTES`, `MOTION`, `VOTE`, `ACTION_ITEM`, `EXECUTIVE_SESSION`, `OTHER`, `ADJOURNMENT`
- **8 `Collaboration: Data Reach` RLS Filters (`C0300001-*`)** + **Chief of Staff Skill (`Committees & Governance`)**

## License

Business Source License 1.1 — see [LICENSE](./LICENSE) for details.
