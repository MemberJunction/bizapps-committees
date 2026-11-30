---
"@mj-biz-apps/committees-ng": patch
---

Harden `CanReadWidgetEntity` to fail closed when `CurrentUser` or `GetUserPermisions` is missing, and log malformed `UserInfoEngine` persisted widget settings payloads via `LogError` with the `UserStateScope` key before falling back to `{}`.
