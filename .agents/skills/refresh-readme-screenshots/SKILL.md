---
name: refresh-readme-screenshots
description: Deterministically re-seed the International Cheese Federation (More Cheese) governance world, boot the isolated Committees 6.3 stack, capture 8 HiDPI marketing screenshots for README.md, optimize them under 500 KB, and run the visual QA checklist.
---

# Refresh README Screenshots (`bizapps-committees`)

Canonical instructions live in [`.claude/skills/refresh-readme-screenshots/SKILL.md`](../../../.claude/skills/refresh-readme-screenshots/SKILL.md) and [`docs/README_SCREENSHOTS_PLAYBOOK.md`](../../../docs/README_SCREENSHOTS_PLAYBOOK.md).

## Quick Command Sequence

```bash
# 1. Seed / refresh the idempotent More Cheese (ICF) governance dataset
pnpm run seed:showcase

# 2. Capture all 8 HiDPI (1440x900 @2x) screenshots with 0-console-error assertions
pnpm run screenshots:refresh -- --url http://localhost:4207 --out docs/images/readme

# 3. Visually inspect every PNG in docs/images/readme/ (01..08) before committing!
```

Always read [`.claude/skills/refresh-readme-screenshots/SKILL.md`](../../../.claude/skills/refresh-readme-screenshots/SKILL.md) for the full 7-point visual QA checklist, isolation rules, and troubleshooting steps.
