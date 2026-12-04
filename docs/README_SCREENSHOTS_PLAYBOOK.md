# README Screenshots Playbook — The More Cheese Showcase Standard

This playbook documents the repeatable, zero-PII, marketing-grade README screenshot pipeline pioneered in `MemberJunction/bizapps-committees` (`v6.3`) and designed to be replicated across every MemberJunction BizApps OpenApp (`bizapps-events`, `bizapps-membership`, `bizapps-voting`, `bizapps-collaboration`, `bizapps-tasks`, `bizapps-fundraising`, etc.).

---

## Why This Pattern Exists

Hand-captured screenshots rot quickly: data drifts, real names sneak in, UI regressions hide until demo day, and refreshing 8 screenshots becomes a two-hour chore nobody volunteers for.

Our **More Cheese Showcase Standard** turns README photography into a deterministic, 3-command engineering pipeline that simultaneously acts as a **full-stack visual regression & UX audit**:

1. **Idempotent Domain Seed (`pnpm run seed:showcase`)** — populates a rich, cohesive fictional world built on **International Cheese Federation (ICF) / More Cheese** personas, creameries, and chapters so every BizApps repo shares a recognizable, charming, PII-free story.
2. **Deterministic Playwright Capture (`pnpm run screenshots:refresh`)** — drives Chromium via `playwright-cli` at `1440×900` (`@2x` HiDPI), asserts `0` console/page errors on every screen, and auto-optimizes every PNG to `< 500 KB`.
3. **Mandatory Visual QA + Fix Loop** — every captured PNG is inspected visually against a strict 7-point rubric; any UX wart (`undefined` labels, clipped buttons, missing join links, weak empty states) is fixed in the real Angular/server code before committing the screenshots.

---

## Pipeline Architecture

```mermaid
flowchart LR
    A["1. Isolated DB + Stack<br/>(MJ_Committees_Showcase_4207<br/>MJAPI :4139 + Explorer :4207)"] --> B["2. Seed More Cheese World<br/>pnpm run seed:showcase"]
    B --> C["3. Live Integration Verification<br/>pnpm run test:integration:live"]
    C --> D["4. Playwright HiDPI Capture<br/>pnpm run screenshots:refresh"]
    D --> E{"5. 7-Point Visual QA<br/>(0 errors, <500KB, crisp UI)"}
    E -- "Bug / Polish Needed" --> F["Fix Angular / Server / Seed<br/>& Rebuild"]
    F --> D
    E -- "All 8 Frames Spotless" --> G["6. Commit docs/images/readme/<br/>& Updated README.md"]
```

---

## Running the Pipeline in `bizapps-committees`

### 1. Boot an Isolated Stack

Never run showcase seeds against a developer's primary database. Use a dedicated SQL Server database (`READ_COMMITTED_SNAPSHOT ON`), local dev auth (`MJ_DEV_AUTH_ENABLED=true`, `MJ_DEV_AUTH_DEFAULT_EMAIL=amith@bluecypress.io`), and dedicated ports (e.g. `:4139` for `MJAPI` and `:4207` for `MJExplorer`).

### 2. Seed the International Cheese Federation (ICF) World

```bash
pnpm run seed:showcase
```

What `scripts/seed-more-cheese-committees.mjs` guarantees:
- **100% Idempotent**: Safe to re-run at any time; uses deterministic UUIDs and upsert logic.
- **Full State Coverage**: Every UI badge and edge state appears naturally on screen:
  - `At risk (HIGH)` (Finance, Audit & Endowment Committee — `3/4` projected quorum)
  - `Watch` (Executive Board + Raw-Milk & Protected Appellation Standards — term expiring in ~39 days)
  - `Healthy` (Master Affineur Ethics & Credentialing + World Cheese Championship)
  - `Pending` (2027 World Cheese Congress Host Committee)
  - `Dissolved` (Pandemic Creamery Relief Task Force — archived history)
  - Nested subcommittee hierarchy (`Raw-Milk Aging Rule Task Force` via `ParentID`)
- **Multi-Persona RLS Accounts**: Seeds Chair (`chair.icf@morecheese.example`), Voting Member (`member.icf@morecheese.example`), and Unaffiliated External User (`outsider.icf@morecheese.example`) so `pnpm run test:integration:live` verifies real wire RLS on the exact same dataset.

### 3. Capture & Optimize All 8 Marketing Screenshots

```bash
pnpm run screenshots:refresh -- \
  --url http://localhost:4207 \
  --out docs/images/readme
```

Key implementation details in `scripts/capture-readme-screenshots.mjs`:
- **Viewport**: `1440×900` logical pixels (`deviceScaleFactor: 2` on Retina displays, downscaled cleanly with `sips` / `pngquant` whenever a PNG exceeds `490 KB`).
- **Wait Strategy**: Never uses `waitForLoadState('networkidle')` because MJExplorer maintains an open GraphQL WebSocket (`ws://...`). Uses explicit element visibility checks (`waitForSelector` / `waitForFunction`) + settle delays.
- **Zero-Error Gate**: Queries `playwright-cli console error` after **every** screenshot and fails immediately if any console error occurred.
- **Mirror Support**: Pass `--mirror /path/to/dir` to copy every PNG into an external review or artifact directory in the same run.

---

## The 7-Point Visual QA Rubric

Every screenshot must pass all 7 checks before it enters `docs/images/readme/`:

| # | Gate | What to Reject Immediately |
|---|---|---|
| 1 | **Zero Console & Runtime Errors** | Any red toast, GraphQL error banner, or non-zero `console error` count |
| 2 | **Zero Raw UUIDs / Placeholder Strings** | GUIDs rendered instead of names, `"undefined"`, `"null"`, `"NaN"`, `Test 123` |
| 3 | **Zero Clipping or Overflow** | Cropped buttons at the right edge of `1440px`, broken multi-line badges (`NOVEMBER` wrapping awkwardly), overflowing cards |
| 4 | **Rich, Realistic Density** | Empty tables, blank charts, or single-row toy lists that hide how the UI scales |
| 5 | **Accurate State Semantics** | Counts mismatching badges (e.g. `Adopted (0)` next to a `Passed` motion), active `Launch Election` buttons on closed motions, missing `Join` URLs on virtual meetings |
| 6 | **Crisp Typography & Spacing** | Cramped narrow slideovers, unreadable code/markdown blocks, overlapping overlays |
| 7 | **Fast GitHub Rendering (`< 500 KB`)** | Bloated multi-megabyte raw Retina PNGs that slow down `README.md` page loads |

---

## Replicating Across Other BizApps Repositories

To adopt this playbook in another MemberJunction BizApps repo (e.g., `bizapps-events`, `bizapps-membership`, `bizapps-voting`):

1. **Create `scripts/seed-more-cheese-<app>.mjs`** using the shared ICF / More Cheese organizations and personas (`amith@bluecypress.io` presenter + 3 RLS personas + 15+ ICF leaders) and wire `"seed:showcase"` in root `package.json`.
2. **Create `scripts/capture-readme-screenshots.mjs`** modeled on this repository's script, targeting the app's 6–8 flagship user journeys (portfolio landing, member home, primary workspace/entity view, interactive workflow, collaboration/docs surface, and Chief of Staff AI copilot), and wire `"screenshots:refresh"` in root `package.json`.
3. **Add `.claude/skills/refresh-readme-screenshots/SKILL.md`** (and `.agents/skills/refresh-readme-screenshots/SKILL.md`) so coding agents can refresh screenshots in one slash-skill workflow after any UI PR.
4. **Commit optimized `< 500 KB` PNGs to `docs/images/readme/`** and embed them directly in root `README.md` with relative links so GitHub renders the visual tour natively.
