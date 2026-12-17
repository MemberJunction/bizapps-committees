---
"@mj-biz-apps/committees-entities": minor
---

**Breaking for raw SQL: `[__mj_BizAppsCommittees].[Committee].[OrganizationID]` is dropped** (`V202612170340__v6.3.x__Committee_Organization_From_Space`). The column has been in the schema since the 1.x baseline. A committee's organization is now its space's: `[__mj_BizAppsCollaboration].[Space].[OrganizationID]`, on the row with the committee's `ID`.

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
