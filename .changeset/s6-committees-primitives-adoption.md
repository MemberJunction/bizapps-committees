---
"@mj-biz-apps/committees-ng": minor
---

Wire `@memberjunction/ui-primitives-core` (`^6.3.0-edge.1`) and `@memberjunction/ng-dashboard-viewer` (`^6.3.0-edge.1`) into `@mj-biz-apps/committees-ng` and adopt `@memberjunction/ui-primitives-core/angular` primitives (`<mj-surface>`, `<mj-card>`, `<mj-stat-tile>`, `<mj-metric>`, `<mj-badge>`, `<mj-row>`) across `CommandCenterComponent` (with `CommandCenterStatsComponent`, `HealthGridComponent`, `WeekRailComponent`, `AttentionRailComponent`), `ManagementCommitteeListComponent` (replacing untyped `Record<string, unknown>` / `$any` casts with explicit entity-derived types), and `MotionsBallotsComponent`.
