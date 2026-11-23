---
"@mj-biz-apps/committees-core": minor
"@mj-biz-apps/committees-integration-tests": minor
---

Organization-scoped roles for apps that isolate organizations and do not give their users `UI`: `Committees Organization Manager` (create, read, update, delete) and `Committees Organization Viewer` (read) on committees, terms, memberships, meetings, agenda items, attendance, motions, ballots, votes, documents, minutes and comments, every grant row-filtered to the committees of the BizApps Common organizations the user belongs to (an Active, unended `Member`, `Employee`, `Board Member` or `Volunteer` relationship of their person, found through the user's own People link or the deprecated `LinkedUserID`). Votes keep the `Committees: Visible Votes` rule. Ships as metadata JSON (`metadata/security-roles`, ten new `Committees: Organization …` row filters, 32 entity permissions); see `docs/organization-scoped-permissions.md`. The integration suite gains an `organization-scope` bundle (OS1–OS5) that needs no COM-WORLD, and `test-harnesses/integration.mjs` now builds its pool from the data provider's own `mssql`.
