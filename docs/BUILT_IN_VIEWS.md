# Built-In Data Explorer Views — BizApps Committees

BizApps Committees ships **5 tenant-agnostic Layer 2 built-in `MJ: User Views`** out of the box so governance directors, committee staff, and board administrators can inspect committee rosters, parliamentary motions, multi-year terms, participation matrices, and quorum risk directly in **MemberJunction Data Explorer** without manual view setup.

> For the 3-layer built-in views architecture, ownership contract, security model, and authoring standard, see the MemberJunction Core guide: **[`guides/BUILT_IN_VIEWS_GUIDE.md`](https://github.com/MemberJunction/MJ/blob/next/guides/BUILT_IN_VIEWS_GUIDE.md)**.

---

## Governance Workflows Covered

1. **Portfolio Roster & Committee Operations (`Committees: Committees`)** — Inspect active, pending, inactive, and dissolved committees in one expandable Master-Detail Grid (or switch to the interactive `Hierarchy` tree) with inline `Committee Overview` and `Active Roster` form panels, nested `Terms → Memberships`, `Motions`, `Meetings & Quorum`, `Governance Artifacts`, and recursive `Subcommittees`.
2. **Parliamentary Decision Pipeline (`Committees: Motions`)** — Track formal motions on a `Kanban` board across `Pending`, `Passed`, `Tabled`, `Failed`, and `Withdrawn` outcomes grouped by committee swimlanes, with linked e-voting elections and tally totals (`Yes`, `No`, `Abstain`).
3. **Multi-Year Term Planning (`Committees: Terms`)** — Visualize overlapping active, upcoming, and completed governance terms on a quarterly `Gantt` timeline and expand into each term's assigned memberships.
4. **Seat & Role Coverage Analytics (`Committees: Memberships`)** — Cross-tabulate `Term → Role × Status` in a heatmap `Pivot` table to audit officer coverage, seat distribution, and renewal readiness, with click-to-drill-down into individual member records.
5. **Quorum Risk & Session Oversight (`Committees: Meeting Governances`)** — Monitor upcoming and historical parliamentary sessions by `PredictedQuorumRiskBand` (`Critical`, `High`, `Medium`, `Low`) and `QuorumMet`, expanding inline into the live `Agenda & Logistics` form panel, session `Motions`, and `Minutes`.

---

## Built-In Views Catalog

Declarative metadata lives in [`metadata/user-views/.builtin-views.json`](../metadata/user-views/.builtin-views.json) with paired `UI`-role read-only permissions in [`metadata/resource-permissions/.builtin-views-permissions.json`](../metadata/resource-permissions/.builtin-views-permissions.json).

| # | Entity | View Name | Primary Modality | Key Capabilities | Stable View ID | Deep Link |
|---|---|---|---|---|---|---|
| 1 | `Committees: Committees` | **Committees — Governance Roster & Master-Detail** | `Grid` (+ `Hierarchy`) | Tabbed 3-tier Master-Detail (`Committee Overview` & `Active Roster` Form Contributions, `Terms → Memberships`, `Motions`, `Meetings & Quorum`, `Governance Artifacts`, `Subcommittees` self-hierarchy), status badges, sticky count footer | `4759B3E7-0EFE-4033-A4D4-EE4BEB2BC906` | `/app/data-explorer/Data?entity=Committees%3A%20Committees&viewId=4759B3E7-0EFE-4033-A4D4-EE4BEB2BC906` |
| 2 | `Committees: Motions` | **Motions — Parliamentary Decision Board** | `Kanban` (+ `Grid`) | Outcome columns (`Pending` → `Passed` → `Tabled` → `Failed` → `Withdrawn`), `Committee` swimlanes, `YesCount` column summaries, linked `VotingElection` badges, plus `Grid` tally totals | `564D8B46-80CD-4061-9BC0-81236B3DB35F` | `/app/data-explorer/Data?entity=Committees%3A%20Motions&viewId=564D8B46-80CD-4061-9BC0-81236B3DB35F` |
| 3 | `Committees: Terms` | **Terms — Governance Term Schedule** | `Gantt` (+ `Grid`) | Quarterly `Gantt` timeline (`StartedAt` → `PlannedCloseAt`, `Status` coloring, today marker), plus `Grid` Master-Detail into `Committees: Memberships` | `A9438C1C-B1A4-4F01-B2D1-499207BF29D3` | `/app/data-explorer/Data?entity=Committees%3A%20Terms&viewId=A9438C1C-B1A4-4F01-B2D1-499207BF29D3` |
| 4 | `Committees: Memberships` | **Memberships — Term & Role Participation Matrix** | `Pivot` | Multi-level `Term → Role × Status` heatmap (`cool-blue`, `dots` icons) showing seat counts and `% of Row` share with drill-down `GridState` | `FEDDE650-F2D6-40BA-99E2-858A814618CE` | `/app/data-explorer/Data?entity=Committees%3A%20Memberships&viewId=FEDDE650-F2D6-40BA-99E2-858A814618CE` |
| 5 | `Committees: Meeting Governances` | **Meeting Governances — Quorum Risk & Session Monitor** | `Grid` | Quorum risk badges (`Critical`/`High`/`Medium`/`Low`), sticky session/quorum summary footer, Master-Detail with `Agenda & Logistics` Form Contribution, `Quorum & Gavel Summary`, `Session Motions`, and `Session Minutes` | `F3D53AB6-02D5-4957-863A-7FC6C524932C` | `/app/data-explorer/Data?entity=Committees%3A%20Meeting%20Governances&viewId=F3D53AB6-02D5-4957-863A-7FC6C524932C` |

---

## Security, Administration & Customization

- **Zero-Leak RLS & Entity Permissions:** Every built-in view is shared read-only with the `UI` role (`PermissionLevel = View`) and owned by the platform `System` user (`not.set@nowhere.com`). All queries, drill-downs, and Master-Detail panels still enforce the viewer's `CanRead` entity permissions, field-level security (FLS), and `Collaboration: Data Reach` row-level security policies.
- **Hide a View Globally:** Administrators (`User.Type = 'Owner'`) can open **Data Explorer → Configure View → Properties** and set **`IsShared = false`** to turn off any built-in view without deleting its record.
- **Restrict to Specific Governance Roles:** Open **Configure View → Sharing** (`MJ: Resource Permissions`), revoke the `UI` role grant, and grant `View` only to designated governance or staff roles.
- **Customize Upgrade-Safely (`Save As`):** Open any built-in view and click **Save As** to create an organization-owned copy with custom columns, filters, or panels while leaving the shipped metadata untouched for future upgrades.
