---
name: refresh-readme-screenshots
description: Deterministically re-seed the International Cheese Federation (More Cheese) governance world, boot the isolated Committees 6.3 stack, capture 8 HiDPI marketing screenshots for README.md, optimize them under 500 KB, and run the visual QA checklist.
---

# Refresh README Screenshots (`bizapps-committees`)

Use this skill whenever UI chrome, dashboard layout, voting controls, MJ Docs studio, or Chief of Staff governance views change in `MemberJunction/bizapps-committees` and the flagship screenshots in `docs/images/readme/` + root `README.md` need a fresh, marketing-grade capture.

This skill implements the reusable **BizApps More Cheese README Showcase** pattern documented in [`docs/README_SCREENSHOTS_PLAYBOOK.md`](../../../docs/README_SCREENSHOTS_PLAYBOOK.md) so every BizApps repository can refresh its own README visuals in minutes with zero hand-cropping and zero PII.

---

## Prerequisites

1. **Isolated workspace & database** (never reuse a developer's active DB or live ports):
   - Dedicated SQL Server database with `READ_COMMITTED_SNAPSHOT ON` (e.g. `MJ_Committees_Showcase_4207`).
   - All MJ core, `bizapps-common`, `bizapps-tasks`, `bizapps-collaboration`, `bizapps-voting`, and `bizapps-committees` migrations applied + `metadata/` pushed via `mj sync push` (always from a staging copy so git working trees never gain `"sync"` diffs).
2. **Live servers running** against the isolated database:
   - `MJAPI` running with local dev auth (`MJ_DEV_AUTH_ENABLED=true`, `MJ_DEV_AUTH_DEFAULT_EMAIL=amith@bluecypress.io`) and active LLM vendor key(s) for Shot 08.
   - `MJExplorer` serving with `AUTH_TYPE: 'local'` pointed at that `MJAPI` port (default example: `http://localhost:4207`).
3. **Playwright CLI** (`playwright-cli`) installed on PATH or in `~/.nvm/versions/node/*/bin/playwright-cli`, plus macOS `sips` / `pngquant` (optional, auto-used by the capture script to enforce `< 500 KB` PNGs).

---

## Step-by-Step Procedure

### Step 1 — Seed (or Re-Seed) the More Cheese (ICF) Governance World

Run the idempotent seed script from the `bizapps-committees` repository root:

```bash
pnpm run seed:showcase
```

This creates/updates the International Cheese Federation (ICF) showcase dataset:
- **8 committees** across every health/lifecycle state (`At risk (HIGH)` Finance with `3/4` quorum forecast, `Watch` Board & Raw-Milk Standards, `Healthy` Ethics & Championship, `Pending` 2027 Congress, `Dissolved` Pandemic Relief, plus nested `Raw-Milk Aging Rule Task Force` subcommittee via `ParentID`).
- **11 multi-year terms**, **10 meetings** with `MeetingGovernance` + video join URLs, **8 tasks**, **8 motions** + **3 live open `mj-bizapps-voting` elections** (`Confidential` & `Open`), and **7 dual-band `MJ Docs`** (`Shared` committee book vs `Team` officer draft).
- **20 ICF personas** including multi-persona RLS accounts (`chair.icf@morecheese.example`, `member.icf@morecheese.example`, `outsider.icf@morecheese.example`) and the auto-login presenter (`amith@bluecypress.io`).

### Step 2 — Run the Automated HiDPI Capture Script

Run the deterministic capture script against your live Explorer URL:

```bash
pnpm run screenshots:refresh -- \
  --url http://localhost:4207 \
  --out docs/images/readme
```

Optional flags:
- `--mirror /abs/path/to/artifact/dir` — mirror every PNG into a second directory (e.g., an Antigravity artifact folder).
- `--skip-chat-llm` — capture Shots 01–07 only when running without live LLM keys (do **not** skip Shot 08 for release README refreshes).

The script drives Chromium via `playwright-cli` at **`1440×900` (`deviceScaleFactor: 2`)**, asserts **`0` console errors** after every frame, optimizes any PNG above `490 KB`, and outputs the canonical 8-shot manifest:

| File | Surface |
|---|---|
| `01-governance-command-center.png` | Portfolio Command Center (`At risk`, `Watch`, `Healthy`, `Pending`, `Dissolved`, Attention Rail) |
| `02-member-home-my-committees.png` | Member Home (`Next Meeting` RSVP, `Things Need You`, Open Ballots, Renewal Intent) |
| `03-committee-space-overview.png` | Committee Space Overview (`IsA Collaboration Space`, Hierarchy, Charter, `Team Band` Risk Radar) |
| `04-motions-and-live-voting.png` | Motions & Live Voting (`mj-bizapps-voting` expanded Confidential Ballot + Roll-Call Tallies) |
| `05-meetings-quorum-governance.png` | Meetings & Quorum Governance (`In progress` + `Scheduled`, Quorum Banner, active `Join` links) |
| `06-dual-band-mj-docs-studio.png` | Dual-Band `MJ Docs` Studio (`Shared` vs `Team-Band Drafts` + wide Document Slideover) |
| `07-roster-terms-seat-sync.png` | Roster, Multi-Year Terms & Automatic Collaboration Seat Sync (`Team` vs `Shared`) |
| `08-chief-of-staff-ai-governance.png` | Live Chief of Staff AI Governance Copilot (`/app/chat` grounded ICF briefing) |

### Step 3 — Mandatory Visual QA Inspection (NEVER Skip!)

Open **every single PNG** (`docs/images/readme/01..08.png`) with your image viewer / `read_file` tool and check all 7 quality gates:

1. **Zero errors or broken states**: No console errors, toast errors, red banners, empty states, or loading skeletons/spinners.
2. **Zero raw UUIDs or unrounded floats**: Every committee, person, motion, meeting, and document shows its human display name; counts and percentages are cleanly formatted.
3. **Zero text clipping or overflow**: Header action bars, date badges, role chips, and tab labels fit inside `1440×900` without horizontal clipping or unintended truncation.
4. **Authentic More Cheese / ICF data density**: Every table/card/rail is populated with realistic ICF committees, creameries, and motions — no `Lorem ipsum`, no `Test 123`, no placeholder `"undefined"`.
5. **Dual-band & voting accuracy**: `Team` vs `Shared` badges are visible; open ballots show live voting controls; finalized motions show clean tallies (`Adopted`/`Failed`) with no spurious `Launch Election` buttons.
6. **Grounded live AI briefing (Shot 08)**: Chief of Staff response cites real seeded ICF committees, open motions, quorum risks, and expiring terms with clean markdown formatting.
7. **File size & HiDPI sharpness**: Every PNG is crisp at `1440×900` and `< 500 KB` so GitHub renders `README.md` instantaneously.

If **any** screenshot fails a gate, fix the underlying Angular/CSS/seed/script issue, rebuild, re-run `pnpm run screenshots:refresh`, and re-inspect until all 8 frames pass.

### Step 4 — Verify README Links & Commit

1. Confirm every `docs/images/readme/*.png` image is referenced in `README.md` with accurate captions and relative paths (`docs/images/readme/...`).
2. Stage explicitly (`git add docs/images/readme/*.png README.md`) — never commit `.env`, `mj.config.cjs`, or `metadata/` `"sync"` diffs.
