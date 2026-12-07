---
"@mj-biz-apps/committees-core": minor
"@mj-biz-apps/committees-integration-tests": minor
---

Organization-scoped roles for apps that isolate organizations and do not give their users `UI`: `Committees Organization Manager` (create, read, update, delete) and `Committees Organization Viewer` (read) on committees, terms, memberships, meeting governance, motions, documents, minutes and comments, every grant row-filtered to the committees of the BizApps Common organizations the user belongs to (an Active, unended `Member`, `Employee`, `Board Member` or `Volunteer` relationship of their person, found through the user's own People link or the deprecated `LinkedUserID`). Terms are matched through their Space `ParentID`, a committee's meetings through `Committees: Meeting Governances`. Ships as metadata JSON (`metadata/security-roles`, eight `Committees: Organization …` row filters, entity permissions); see `docs/organization-scoped-permissions.md`. The integration suite gains an `organization-scope` bundle (OS1–OS5) that needs no COM-WORLD.
