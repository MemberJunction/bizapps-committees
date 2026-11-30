# Committees Pluggable Dashboard Widgets

Compiled Angular dashboard widgets in `@mj-biz-apps/committees-ng` (`packages/Angular/src/lib/widgets/`) follow MemberJunction's P13 `BaseDashboardPart` + `@memberjunction/ui-primitives-core/angular` architecture so they render consistently across `home`, `dashboard`, `mobile`, and `tray` surfaces.

## Available Widgets

### `CommitteesUpcomingMeetingsWidget` (`CommitteesUpcomingMeetingsWidgetComponent`)

- **ClassFactory Registration**: `@RegisterClass(BaseDashboardPart, 'CommitteesUpcomingMeetingsWidget')`, retained by `LoadCommitteesWidgets()` inside `LoadCommitteesClient()` (`mj-app.json` `startupExport`).
- **Public Exports**: Exported from `packages/Angular/src/lib/widgets/index.ts` and re-exported from `packages/Angular/src/public-api.ts`.
- **Discovery Metadata (`WidgetDiscoveryMetadata`)**:
  - `Icon` / `icon`: `fa-solid fa-calendar-days`
  - `Kind` / `kind`: `compiled-angular`
  - `SupportedSurfaces` / `surfaces`: `['home', 'dashboard', 'mobile', 'tray']`
  - `sourceApp`: `Committees`
  - `DefaultSizeClass`: `md` (`DefaultColSpan: 4`, `DefaultRowSpan: 2`)

#### Data Loading & RLS Safety

1. **Round Trip 1 (`ResultType: 'simple'`)**: Queries `MJ_BizApps_Tasks: Meetings` for future-dated (`StartsAt >= <nowISO>`), non-cancelled and non-completed rows (`Status NOT IN ('Cancelled', 'Completed')`), ordered by `StartsAt ASC`, with `MaxRows` resolved from widget span (`sm` / `rowSpan <= 1` → `4`, `md` → `6`, `lg` / `wide` / `tall` / `rowSpan >= 3` → `10`, or clamped `maxItems` setting in `[1, 20]`).
2. **Round Trip 2 (`ResultType: 'simple'`)**: When meetings are returned, runs a single batched `RunViews` query against `Committees: Meeting Governances` with validated UUIDs (`MeetingID IN (...)`) to resolve `CommitteeID` and `Committee` names. Empty meeting results short-circuit after Round Trip 1.

#### Primitives-Only Rendering & Token Hygiene

- Root element is a bare, frameless, padding-none `<mj-surface Level="bare" [Frameless]="true" Padding="none" Radius="none">`.
- Composes only `@memberjunction/ui-primitives-core/angular` primitives: `<mj-stat-tile>` (30-day upcoming count), `<mj-card>`, `<mj-row>`, `<mj-icon>`, and `<mj-badge>`, with dedicated loading, empty, and error/retry states.
- Styling uses semantic `--mj-*` CSS custom properties exclusively (zero raw `#hex`, `rgb()`, `rgba()`, `hsl()`, or `hsla()` literals).

## Hygiene Gate (`widgets-hygiene.spec.ts`)

Every file in `packages/Angular/src/lib/widgets/` is verified by `widgets-hygiene.spec.ts` for:
- Zero `any` / `unknown` types or casts
- Zero `.Get(` / `.Set(` entity accessors
- Zero `localStorage` / `sessionStorage` usage
- Solid Font Awesome icons only (`fa-solid`)
- `--mj-*` CSS token compliance
- `@angular/*` `devDependencies` caret range `^21.1.3` in `packages/Angular/package.json`
