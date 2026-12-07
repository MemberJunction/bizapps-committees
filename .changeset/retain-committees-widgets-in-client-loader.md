---
"@mj-biz-apps/committees-ng": patch
---

Call `LoadCommitteesWidgets()` inside `LoadCommitteesModule()` (`LoadCommitteesClient`) so both compiled `BaseDashboardPart` dashboard widgets (`CommitteesUpcomingMeetingsWidgetComponent` and `CommitteesOpenMotionsWidgetComponent`) are retained against tree-shaking in host bundles relying on the `mj-app.json` `startupExport`.
