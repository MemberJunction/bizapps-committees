---
"@mj-biz-apps/committees-ng": patch
---

Align Angular with MemberJunction: the root `pnpm.overrides` pinned every `@angular/*` package to `21.1.3`, while MemberJunction's Angular packages require `^21.2.22`. In a linked development workspace (`mj dev workspace`) those overrides won over the lockfile and downgraded Angular for the whole workspace. The overrides now pin the framework packages to `21.2.22` and `@angular/cli` to `21.2.23` (MemberJunction's versions), `@mj-biz-apps/committees-ng` peers on `^21.2.22`, and its compiler dev dependencies are `21.2.22`. The lockfile is regenerated to match.
