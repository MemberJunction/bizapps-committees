---
"@mj-biz-apps/committees-entities": major
---

**Breaking for raw SQL: `[__mj_BizAppsCommittees].[Committee].[OrganizationID]` is dropped** (`V202612161850__v6.3.x__Committee_Organization_From_Space`). The column has been in the schema since the 1.x baseline. A committee's organization is now its space's: `[__mj_BizAppsCollaboration].[Space].[OrganizationID]`, on the row with the committee's `ID`.

- Entity readers and writers are unchanged: `Committees: Committees.OrganizationID` is still a field, inherited from `Collaboration: Spaces`, and `vwCommittees` still returns it.
- SQL that reads or writes `[Committee].[OrganizationID]` on the table breaks. Read `vwCommittees.OrganizationID`, or join `Space` on `ID`.
- The migration copies each committee's organization onto its space, and down the committee's tree, before it drops the column, so no value is lost.
- The migration needs BizApps Collaboration's `Space.OrganizationID` (its `V202612161700`). On a database without it, the first batch stops with a message that says so.
