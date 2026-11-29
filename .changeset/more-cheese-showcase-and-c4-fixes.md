---
"@mj-biz-apps/committees-core-entities-server": minor
"@mj-biz-apps/committees-ng": minor
---

Fix fresh SQL Server migration ordering in `V202611281200`, seal an RLS gap where the `UI` role lacked `Collaboration: Data Reach` `ReadRLSFilterID` bindings on `Memberships`, `Motions`, `Minutes`, `Artifacts`, and `Comments`, prevent ambient-transaction and `UQ_SpaceMember_Space_User` races during `SyncCommitteeSeats`, bind RLS-safe `Get Records`/`Get Record` actions to the `Committees & Governance` Chief of Staff skill, polish Committee Space UI tabs (committee names on Member Home ballots/cards, `Adopted` motion counts, `VideoJoinURL` meeting join buttons, dual-band `Team`/`Shared` MJ Docs `SpaceItem` ID matching, and responsive header layout), and add the More Cheese (ICF) showcase seed script, live GraphQL/RLS/LLM integration test suite, automated README screenshot refresh skill/playbook, and visual README tour.
