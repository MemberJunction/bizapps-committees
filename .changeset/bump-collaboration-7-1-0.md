---
"@mj-biz-apps/committees-actions": minor
"@mj-biz-apps/committees-core": minor
"@mj-biz-apps/committees-core-entities-server": minor
"@mj-biz-apps/committees-entities": minor
"@mj-biz-apps/committees-ng": minor
"@mj-biz-apps/committees-server": minor
---

- Bump `@mj-biz-apps/collaboration-*` dependency floor to `7.1.0` (`>=7.1.0 <8.0.0`). **Upgrade note:** hosts must upgrade Collaboration to `>=7.1.0` before upgrading Committees — the app installer enforces the floor and does not upgrade Collaboration automatically.
- Add migration `V202612170140__v7.1.x__Drop_Legacy_RootID_Functions` (SQL Server and PostgreSQL) dropping the two orphaned legacy root-ID functions (`fnAgendaItemParentAgendaItemID_GetRootID` and `fnCommitteeParentCommitteeID_GetRootID`) left behind after `V202611281200` dropped `AgendaItem` and `Committee.ParentCommitteeID`.
