---
"@mj-biz-apps/committees-entities": minor
"@mj-biz-apps/committees-server": minor
"@mj-biz-apps/committees-ng": minor
"@mj-biz-apps/committees-integration-tests": minor
---

An agenda item can name a record outside Committees: new optional `AgendaItem.EntityID` (FK to `MJ: Entities`) and `AgendaItem.RecordID` (`NVARCHAR(450)`, a bare primary-key value or MJ's `Field|Value` form), set together or not at all (`CK_AgendaItem_RecordLink`), as MemberJunction's own record links do. `RecordID` is declared a polymorphic foreign key (`EntityIDFieldName = EntityID`, `metadata/entities/.polymorphic-fk-entity-fields.json`), so generated forms and grids resolve and link it. The meeting detail agenda, the agenda builder, Live Meeting and the agenda item dialog show the link through the new standalone `committees-agenda-record-link` component (entity name and record name, MJ's hover preview, opens the record in Explorer); the agenda item stays governed by Committees' permissions, and opening the record by that record's own. Migration `V202611231141__v1.6.x__AgendaItem_Record_Link.sql`, with its CodeGen output in `migrations/codegen/CodeGen_Run_2026-11-23_16-42-32.sql` (the run also regenerated other Committees objects with the current CodeGen: hierarchy functions and fields, unique keys, views and procedures) and the regenerated entity, server and form code. The PostgreSQL counterpart is left to the release build. The integration suite gains an `agenda-record-link` bundle (RL1–RL3).
