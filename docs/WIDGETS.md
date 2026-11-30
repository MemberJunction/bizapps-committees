# Committees Pluggable Dashboard Widgets

`@mj-biz-apps/committees-ng` ships standalone, ClassFactory-registered compiled Angular widgets implementing MemberJunction's `BaseDashboardPart` + `CompiledWidgetComponentInstance` + `WidgetHostProps` contract.

## Registered Widgets

| Widget | ClassFactory Key | Icon | `supportedSurfaces` (`WIDGET_SURFACES`) | `defaultSpan` | Source Entity (`ResultType: 'simple'`) |
|---|---|---|---|---|---|
| `CommitteesUpcomingMeetingsWidgetComponent` | `CommitteesUpcomingMeetingsWidget` | `fa-solid fa-calendar-days` | `['home', 'dashboard', 'tray', 'companion']` | `{ colSpan: 4, rowSpan: 2 }` (`md`) | `MJ_BizApps_Tasks: Meetings` (`StartsAt >= <now>` and `Status NOT IN ('Cancelled', 'Completed')`, `OrderBy: 'StartsAt ASC'`) |
| `CommitteesOpenMotionsWidgetComponent` | `CommitteesOpenMotionsWidget` | `fa-solid fa-gavel` | `['home', 'dashboard', 'desktop-widget']` | `{ colSpan: 4, rowSpan: 2 }` (`md`) | `Committees: Motions` (`Result IN ('Pending', 'Tabled')`, `OrderBy: '__mj_CreatedAt DESC'`) |

> **Responsive Mobile Layout**: Neither widget registers a `'mobile'` surface (which is absent from `WIDGET_SURFACES`). Mobile rendering comes from responsive layout via CSS grid/flex wrapping and compact density at narrow viewports.

## Discovery & Tree-Shaking Retention

- **Registration**: Both widgets are decorated with `@RegisterClass(BaseDashboardPart, '<Key>')` and declare `static readonly WidgetDiscoveryMetadata` built via `BuildWidgetDiscoveryFromCompiledClass` (`Kind: 'compiled-angular'`, `kind: 'compiled-angular'`, `sourceApp: 'Committees'`, `SupportedSurfaces` / `supportedSurfaces` strict subset of `WIDGET_SURFACES` with no `'mobile'` entry).
- **Retention**: `LoadCommitteesWidgets()` in `packages/Angular/src/lib/widgets/index.ts` retains both components and is invoked by `LoadCommitteesClient()` (`mj-app.json` `startupExport`). Neither standalone component is added to `CommitteesModule` `declarations` or `exports`.
- **Public Exports**: Both components, metadata constants, typed row/summary interfaces, and query/filter helpers are exported from `packages/Angular/src/public-api.ts` via `./lib/widgets/index`.

## Data Access & UI Primitives Rules

1. **Single `RunView` Simple Query with Decoupled Display Cap & Server Aggregates**: Each widget checks `CanRead` on `ProviderToUse` and issues exactly one `RunView.FromMetadataProvider(provider).RunView(...)` call with `ResultType: 'simple'`, explicit `Fields`, and an aggregate safety ceiling (`UPCOMING_MEETINGS_AGGREGATE_MAX_ROWS` / `OPEN_MOTIONS_AGGREGATE_MAX_ROWS` = `500`), while slicing only the visible list to the resolved display `maxRows` (clamped `[1, 20]`, default `6`, configurable via `userSettings.maxRows`, `Panel.config.props.maxRows`, or `MaxRows`).
   - `CommitteesUpcomingMeetingsWidgetComponent` binds its headline `<mj-stat-tile>` to `Summary.UpcomingCount` (falling back to `TotalRowCount` when matches exceed `500`), while the `Next 7 Days` `<mj-metric>` summarizes upcoming sessions within 7 days across the ascending fetched window.
   - `CommitteesOpenMotionsWidgetComponent` includes `OPEN_MOTIONS_AGGREGATES` (`PendingCount`, `TabledCount`, `ActiveBallotCount`) on its single `RunView` call so the headline `<mj-stat-tile>`, per-status `<mj-badge>` chips, and `Active E-Ballots` `<mj-metric>` reflect full server-side totals even when open motions exceed `500` (falling back to the fetched batch only if `AggregateResults` is unavailable).
2. **UI Primitives Only**: Each template is rooted in `<mj-surface Level="bare" [Frameless]="true" Padding="none">` and composes only `<mj-card>`, `<mj-stat-tile>`, `<mj-metric>`, `<mj-badge>`, `<mj-row>`, and `<mj-icon>` from `@memberjunction/ui-primitives-core/angular`.
3. **Explicit View States**: Loading, empty (`data-state="empty"`), error (`role="alert"` with retry `<mj-badge>`), and populated states are explicitly rendered with `ChangeDetectionStrategy.OnPush`.
4. **Tokens & Strict TypeScript**: Styles use semantic `--mj-*` design tokens exclusively (zero raw `#hex`/`rgb()`/`rgba()`/`hsl()` literals, zero colored left borders) and TypeScript files use zero `any`, zero `unknown`, and zero `.Get()`/`.Set()` calls.

## Verification

```bash
pnpm --filter @mj-biz-apps/committees-ng build
pnpm --filter @mj-biz-apps/committees-ng test
```
