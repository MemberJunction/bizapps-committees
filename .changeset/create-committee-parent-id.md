---
"@mj-biz-apps/committees-core": minor
"@mj-biz-apps/committees-core-entities-server": minor
"@mj-biz-apps/committees-ng": minor
"@mj-biz-apps/committees-integration-tests": minor
---

`Committees.CreateCommittee` takes the parent committee as `ParentID`, the space's own parent column, instead of the dropped `ParentCommitteeID`. The committee dialog, the server operation, the integration checks and `docs/committee-operations.md` use the new name.
