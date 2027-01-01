# MemberJunction BizApps — Committees (`v6.3`)

**Association-grade committee governance built natively on MemberJunction 6.3.** Manage boards, standing committees, subcommittees, multi-year terms, parliamentary meetings, verifiable e-voting, dual-band governance documents, and AI-powered executive briefings — all layered cleanly atop **BizApps Common**, **BizApps Collaboration**, **BizApps Tasks**, **BizApps Voting**, and **MJ Docs**.

![Governance Command Center — Portfolio Health, Quorum Forecasts & Attention Rail](docs/images/readme/01-governance-command-center.png)

---

## Why Committees `v6.3` (C4 Architecture)?

Instead of re-inventing spaces, meetings, files, and ballots inside siloed tables, Committees `v6.3` adopts the **C4 clean-sheet architecture**:

| Pillar | Built On | What You Get Out of the Box |
|---|---|---|
| **Dual-Surface Experience** | `Committee Management` & `My Committees` | Portfolio-wide **Governance Command Center** for staff/admins (`At risk`, `Watch`, `Healthy`, `Pending`, `Dissolved` + Quorum Forecast) and focused **Member Home** (`Next Meeting` RSVP, open ballots, renewal intent) for volunteer committee members |
| **Committee & Term Spaces** | `MJ_BizApps_Collaboration: Spaces` (**IsA**) | `Committees: Committees` and `Committees: Terms` are disjoint IsA subtypes of `Collaboration: Spaces` (`committee` / `committee-term`), supporting nested subcommittees (`ParentID`), automatic `SyncCommitteeSeats` roster-to-SpaceMember sync, and max-1-open-term enforcement |
| **Parliamentary Meetings & Quorum** | `MJ_BizApps_Tasks: Meetings` + `MeetingGovernance` | Seeded `COMMITTEE` `MeetingType` with parliamentary `AgendaTemplate`, 1:1 `Committees: Meeting Governances` extension (`QuorumRequired`, `QuorumMet`, gavel timestamps, `HasExecutiveSession`, materialized quorum risk scoring), `MeetingGovernanceCorrelationService`, 9 parliamentary agenda types, attendance tracking, and direct video `Join` links (see [`docs/MEETING_GOVERNANCE_CORRELATION.md`](docs/MEETING_GOVERNANCE_CORRELATION.md)) |
| **Motions & Verifiable E-Voting** | `MJ_BizApps_Voting: Elections` | Formal motions (`CommitteeID`, `VotingElectionID`) launch verifiable `Open`, `Confidential`, or `Secret` elections (`CreateMotionVoteAction`, `SyncMotionResultsAction`), inline ballot casting, roll-call tallies, and open-election close/dissolve guards |
| **Dual-Band `MJ Docs` & Minutes** | `MJ: Artifacts` + `SpaceItem` Delegation | Versioned governance documents and approved minutes (`MJArtifactID` + immutable `ApprovedArtifactVersionID` pinning) split cleanly between **Officer `Team` Band** drafts and **Committee `Shared` Band** publications — rendered inline with `<mj-artifact-viewer-panel>` |
| **Zero-Leak RLS & AI Copilot** | `Collaboration: Data Reach` + `Chief of Staff` | 8 row-level security filters (`C0300001-*`) enforce strict Space & Band boundaries on every GraphQL query and power the **`Committees & Governance` Chief of Staff skill** for grounded executive briefings |

---

## Visual Tour

> All screenshots below are captured automatically at `1440×900` HiDPI from the repeatable **International Cheese Federation (More Cheese)** showcase dataset (`pnpm run seed:showcase` + `pnpm run screenshots:refresh`).

### 1. Portfolio Governance Command Center
Internal governance directors see portfolio-wide health, materialized quorum forecasts (e.g., *Finance, Audit & Endowment Committee* flagged `AT RISK (HIGH)` at `3/4` projected attendance), expiring term countdowns, open elections, and an interactive Attention Rail.

![Governance Command Center](docs/images/readme/01-governance-command-center.png)

### 2. Member Home (`My Committees`)
Volunteer chairs and voting members land on a calm, action-first home showing their next scheduled meeting with one-click RSVP, open e-ballots awaiting their vote, expiring term renewal intent, and every committee they belong to.

![Member Home — My Committees](docs/images/readme/02-member-home-my-committees.png)

### 3. Committee Collaboration Space Overview (IsA `Collaboration: Spaces`)
Every committee is a first-class Collaboration Space with nested subcommittees in the left hierarchy (e.g., *Raw-Milk Aging Rule Task Force* under *Raw-Milk & Protected Appellation Standards Committee*), a Charter summary, Open Elections, Recent Approved Minutes, and an officer-only **`TEAM BAND`** Risk Radar.

![Committee Space Overview](docs/images/readme/03-committee-space-overview.png)

### 4. Motions & Live E-Ballots (`mj-bizapps-voting`)
Open motions surface at the top with live `<mj-voting-explorer-ballot>` drawers for casting `Open`, `Confidential`, or `Secret` ballots, while finalized motions display verified roll-call tallies (`Adopted` / `Failed`) and synced outcome summaries.

![Motions & Live Voting](docs/images/readme/04-motions-and-live-voting.png)

### 5. Meetings & Quorum Governance (`MJ_BizApps_Tasks`)
Meetings track live (`In progress`) and upcoming (`Scheduled`) sessions with one-click virtual `Join` links, real-time quorum requirement banners, structured parliamentary agendas, and threaded prep discussions.

![Meetings & Quorum Governance](docs/images/readme/05-meetings-quorum-governance.png)

### 6. Dual-Band Governance Documents & Minutes (`MJ Docs` Studio)
Draft officer memos and working standards stay private in the **`Team-Band Drafts`** tier until formally published or approved into the **`Shared`** committee book, with crisp inline typography and outline navigation in the MJ Docs slideover.

![Dual-Band MJ Docs Studio](docs/images/readme/06-dual-band-mj-docs-studio.png)

### 7. Roster, Multi-Year Terms & Automatic Collaboration Seat Sync
Track active, upcoming, and historical terms (`Completed` / `Active` / `Upcoming`), voting vs. ex-officio roles, and term-hygiene warnings (`Ending Soon`) while `CommitteeSpaceServerDriver.SyncCommitteeSeats` automatically maintains `Team` (officers) and `Shared` (members) Collaboration seats.

![Roster, Terms & Seat Sync](docs/images/readme/07-roster-terms-seat-sync.png)

### 8. Chief of Staff AI Governance Copilot
Ask natural-language governance questions in `/app/chat` — the **`Committees & Governance`** Chief of Staff skill queries live entities under the caller's exact `Collaboration: Data Reach` RLS scope to report open motions, quorum risks, and expiring terms with zero data leaks.

![Chief of Staff AI Governance Copilot](docs/images/readme/08-chief-of-staff-ai-governance.png)

---

## C4 Architecture

```mermaid
flowchart TB
    subgraph UI["Committees Angular App (@mj-biz-apps/committees-ng)"]
        CC["Governance Command Center"]
        MH["My Committees (Member Home)"]
        SP["CommitteeSpaceUIDriver & 6 BaseSpaceTabs<br/>(Overview · Roster & Terms · Meetings · Motions · Documents · Tasks)"]
    end

    subgraph Core["Committees Domain (@mj-biz-apps/committees-core · server · actions)"]
        DRV["CommitteeSpaceServerDriver & TermSpaceServerDriver<br/>(IsA Sync · SyncCommitteeSeats · Max-1-Open-Term)"]
        ACT["CreateMotionVote · SyncMotionResults · HandoffMeetingNoteToMinute"]
        BRG["MinuteArtifactBridgeService (Dual-Read & Approved Version Pinning)"]
        COS["Chief of Staff Skill: Committees & Governance<br/>(RLS-Safe Get Records / Get Record)"]
    end

    subgraph Upstream["Upstream BizApps OpenApps (mj-app.json Dependencies)"]
        COL["BizApps Collaboration<br/>(Spaces · SpaceMembers · SpaceItems · Team/Shared RLS)"]
        TSK["BizApps Tasks<br/>(Meetings · Agendas · Attendees · MeetingNotes · Tasks)"]
        VOT["BizApps Voting<br/>(Elections · Contests · CastBallot · GetResults · RollCall)"]
        COM["BizApps Common<br/>(People · Organizations)"]
    end

    subgraph MJ["MemberJunction 6.3 Core Platform"]
        DOCS["MJ Docs (MJ: Artifacts & Artifact Versions)"]
        RLS["Row-Level Security · Auth · AI Framework · GraphQL"]
    end

    UI --> Core
    DRV --> COL
    DRV --> COM
    ACT --> VOT
    ACT --> TSK
    BRG --> DOCS
    BRG --> COL
    COS --> RLS
    COL --> RLS
    TSK --> RLS
    VOT --> RLS
```

### Package Map

```text
MemberJunction/bizapps-committees (@mj-biz-apps/committees-*)
├── packages/
│   ├── Entities/              → @mj-biz-apps/committees-entities            (CodeGen + IsA Space entities & Minute validation)
│   ├── Core/                  → @mj-biz-apps/committees-core                (CommitteesLookupEngine, Health, Motion, Bridge, Succession)
│   ├── CoreEntitiesServer/    → @mj-biz-apps/committees-core-entities-server (Space server drivers, seat sync, notifications, AI services)
│   ├── Actions/               → @mj-biz-apps/committees-actions             (CreateMotionVote, SyncMotionResults, HandoffMeetingNoteToMinute)
│   ├── Server/                → @mj-biz-apps/committees-server              (Bootstrap, CommitteeAuthorization, GraphQL resolvers)
│   ├── Angular/               → @mj-biz-apps/committees-ng                  (Command Center, Member Home, Space UI driver & 6 tabs)
│   └── IntegrationTests/      → @mj-biz-apps/committees-integration-tests   (COM-WORLD + 5 dual-DBMS integration bundles)
├── migrations/                → SQL Server migrations (__mj_BizAppsCommittees)
├── migrations-pg/             → Deterministic split-bake v1 PostgreSQL migrations
├── metadata/                  → 14 mj-sync metadata folders (Types, Roles, SpaceTypes, RLS, Chief of Staff skill)
├── scripts/                   → Showcase seeder (More Cheese ICF) & Playwright README screenshot capture
└── test-harnesses/            → Dual-DBMS integration runner & live full-stack CRUD/RLS/LLM suite
```

---

## Schema Overview (`__mj_BizAppsCommittees`)

All 11 tables live in `__mj_BizAppsCommittees` (both SQL Server and PostgreSQL) layered directly on MemberJunction 6.3 and upstream OpenApps:

- **Structure (IsA `MJ_BizApps_Collaboration: Spaces`)** — `Type`, `Committee` (`PK = FK -> __mj_BizAppsCollaboration.Space.ID`), `Term` (`PK = FK -> __mj_BizAppsCollaboration.Space.ID`)
- **People** — `Role`, `Membership`
- **Parliamentary Operations** — `MeetingGovernance` (1:1 extension of `__mj_BizAppsTasks.Meeting` holding `QuorumRequired`, `QuorumMet`, gavel timestamps, `HasExecutiveSession`, and materialized quorum risk metrics)
- **Governance & Outcomes** — `Motion` (`CommitteeID` + optional `VotingElectionID -> __mj_BizAppsVoting.Election`), `Artifact`, `ArtifactType`, `Minute` (`MJArtifactID` + immutable `ApprovedArtifactVersionID`), `Comment`
- **Retired Legacy C3 Tables** — Legacy `Meeting`, `AgendaItem`, `Attendance`, `VideoProvider`, `Ballot`, and `Vote` tables were cleanly replaced by **BizApps Tasks**, **BizApps Collaboration**, and **BizApps Voting**.

### Form Chrome
Committee, Term, and Motion forms use MJ's **left-nav** layout:
- **Committee** — Child Committees (`Spaces`), Terms, Tasks Meetings (`MJ_BizApps_Tasks: Meetings`), and Memberships (`Artifacts` and `Comments` sit in More).
- **Term** — Memberships (`Committees: Memberships`).
- **Motion** — Linked `MJ_BizApps_Voting: Elections` (`VotingElectionID`) and aggregate tallies (`YesCount`, `NoCount`, `AbstainCount`, `ResultSummary`).

---

## Prerequisites

- **MemberJunction** `>=6.3.0-edge.1 <7.0.0`
- **Upstream OpenApps**: `mj-bizapps-common`, `mj-bizapps-tasks`, `mj-bizapps-collaboration`, `mj-bizapps-voting` (`>=6.3.0-edge.1 <7.0.0`)
- **Node.js** `22+` & **pnpm** `10.33+`
- **SQL Server** `2022+` and/or **PostgreSQL** `16+`

---

## Quick Start

```bash
# 1. Build all packages
pnpm run build:packages

# 2. Run unit tests across all packages
pnpm run test

# 3. Apply migrations & push metadata (via MJ@next CLI / Skyway)
pnpm run mj:migrate
npx mj sync push --dir ./metadata --ci

# 4. Seed the More Cheese (International Cheese Federation) showcase dataset
pnpm run seed:showcase
```

---

## Testing & Verification

| Command | What It Verifies |
|---|---|
| `pnpm run test` | Fast Vitest + `node:test` unit suites across `Core`, `CoreEntitiesServer`, `Angular`, `Entities`, `Actions`, and `Server` |
| `pnpm run test:integration` | Dual-DBMS integration harness (`COM-WORLD` + 6 governance bundles on SQL Server; pass `DB_PLATFORM=postgresql` for PostgreSQL) |
| `pnpm run test:integration:live` | End-to-end live full-stack suite against a running `MJAPI` + seeded More Cheese DB: **(1)** C4 Committee/Term IsA CRUD, Seat Sync, `MeetingGovernance`, `mj-bizapps-voting` election lifecycle & dual-band `MJ Docs`; **(2)** real HTTP GraphQL wire RLS across Chair (`Team + Shared`), Member (`Shared` only), and Outsider (`0` private rows); **(3)** live-LLM `Chief of Staff` execution verifying `Committees & Governance` skill activation, grounded ICF answers, and zero mutations |

---

## Refreshing README Screenshots (Reusable Skill & Playbook)

Whenever UI views, chrome, or governance features evolve, refresh every screenshot in `docs/images/readme/` deterministically in two commands:

```bash
# 1. Re-seed the idempotent International Cheese Federation (More Cheese) world
pnpm run seed:showcase

# 2. Capture & optimize all 8 HiDPI (1440x900 @2x, < 500 KB) PNGs with 0-console-error assertions
pnpm run screenshots:refresh -- --url http://localhost:4207 --out docs/images/readme
```

- **Agent Skill**: [`.claude/skills/refresh-readme-screenshots/SKILL.md`](.claude/skills/refresh-readme-screenshots/SKILL.md) (also in [`.agents/skills/refresh-readme-screenshots/SKILL.md`](.agents/skills/refresh-readme-screenshots/SKILL.md))
- **Fleet Playbook**: [`docs/README_SCREENSHOTS_PLAYBOOK.md`](docs/README_SCREENSHOTS_PLAYBOOK.md) — step-by-step guide and 7-point visual QA rubric designed for adoption across all MemberJunction BizApps repositories.

---

## Seed Data & Metadata

Managed via `metadata/` using `mj-sync` (23 folders in `directoryOrder`; `meeting-types` follows `meeting-agenda-item-types`, and `space-types` comes after the row filters and entity permissions that Collaboration checks a space type's subtype against):

- **3 Unified Inbox Notification Types** (`metadata/notification-types/.committees-notification-types.json`): `Committees: Meeting Scheduled`, `Committees: Comment & Mention`, and `Committees: Motion Tally Certified` routed exclusively via `@memberjunction/notifications` (`NotificationEngine`) — see **[`docs/NOTIFICATIONS.md`](docs/NOTIFICATIONS.md)**
- **5 Committee Types**: Board of Directors, Standing Committee, Ad Hoc Committee, Workgroup, Standards Working Group
- **7 Roles**: Chair, Vice Chair, Secretary, Member, Non-Voting Member, Liaison, Advisor
- **9 Artifact Types**: Document, Spreadsheet, Presentation, Minutes, Agenda, Recording, Transcript, Image, Other
- **2 Collaboration SpaceTypes**: `committee` (`CommitteeSpaceServerDriver` / `CommitteeSpaceUIDriver`) & `committee-term` (`TermSpaceServerDriver` / `TermSpaceUIDriver`)
- **9 Parliamentary `MeetingAgendaItemTypes`**: `CALL_TO_ORDER`, `ROLL_CALL`, `APPROVAL_OF_MINUTES`, `MOTION`, `VOTE`, `ACTION_ITEM`, `EXECUTIVE_SESSION`, `OTHER`, `ADJOURNMENT`
- **1 Canonical `MeetingType` (`COMMITTEE` / `Committee Meeting`)**: parliamentary 60-minute `AgendaTemplate` with `ExtensionEntity` omitted from the JSON seed (`NULL` on Wave 1+ schemas and excluded on pull) to satisfy MJ Core 6.3 `BaseEntity.validateSubtypeTypeRowFields()` while `Committees: Meeting Governances` remains a published 1:1 `MeetingID`-keyed extension table enforced server-side by `MeetingGovernanceEntityServer` & `MeetingGovernanceCorrelationService` — see **[`docs/MEETING_GOVERNANCE_CORRELATION.md`](docs/MEETING_GOVERNANCE_CORRELATION.md)**
- **8 `Collaboration: Data Reach` RLS Filters (`C0300001-*`)** + **`Committees & Governance` Chief of Staff Skill** (with RLS-safe `Get Records` / `Get Record` action bindings)
- **5 Built-In Data Explorer Views** (`metadata/user-views/.builtin-views.json` + `metadata/resource-permissions/.builtin-views-permissions.json`) — see **[`docs/BUILT_IN_VIEWS.md`](docs/BUILT_IN_VIEWS.md)** for the full catalog, modalities, stable View IDs, deep links, and admin governance controls

---

## License

Business Source License 1.1 — see [LICENSE](./LICENSE) for details.
