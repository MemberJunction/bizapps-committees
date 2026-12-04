---
"@mj-biz-apps/committees-ng": patch
---

Migrate the read-only Committee and Meeting form header/overview panels (`CommitteeHeaderPanel`, `CommitteeOverviewPanel`, `MeetingHeaderPanel`, `MeetingOverviewPanel`) to `@memberjunction/ui-primitives-core/angular` primitives (`<mj-surface>`, `<mj-row>`, `<mj-metric>`, `<mj-card>`, `<mj-badge>`, `<mj-icon>`) with zero layout drift and fail-closed `RunViews` + `LogError` guards.
