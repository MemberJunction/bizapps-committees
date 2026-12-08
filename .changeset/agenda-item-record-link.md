---
"@mj-biz-apps/committees-ng": minor
---

A standalone `committees-agenda-record-link` component (and the pure `AgendaRecordLink` rules) shows a record outside Committees, named by `EntityID` + `RecordID` as MemberJunction's own record links do, as a link (entity name and record name, MJ's hover preview, opens the record in Explorer). No migration: the C4 rebuild dropped `Committees: Agenda Items` in favor of `MJ_BizApps_Tasks: Meeting Agenda Items`, which has no such columns yet, so no Committees screen binds the component until Tasks agenda items can name a record.
