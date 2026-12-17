---
"@mj-biz-apps/committees-actions": minor
"@mj-biz-apps/committees-core": minor
"@mj-biz-apps/committees-core-entities-server": minor
"@mj-biz-apps/committees-entities": minor
"@mj-biz-apps/committees-ng": minor
"@mj-biz-apps/committees-server": minor
---

Add migration `V202612170140__v7.1.x__Drop_Legacy_RootID_Functions` (SQL Server and PostgreSQL) dropping the two orphaned legacy root-ID functions (`fnAgendaItemParentAgendaItemID_GetRootID` and `fnCommitteeParentCommitteeID_GetRootID`) left behind after `V202611281200` dropped `AgendaItem` and `Committee.ParentCommitteeID`.
