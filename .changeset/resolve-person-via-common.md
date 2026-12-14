---
"@mj-biz-apps/committees-core": patch
"@mj-biz-apps/committees-core-entities-server": patch
"@mj-biz-apps/committees-ng": patch
"@mj-biz-apps/committees-server": patch
---

Resolve "which Person is this user" (and "which user is this Person") through BizApps Common's resolver instead of the deprecated `People.LinkedUserID`, so a user bound to their Person through `User.LinkedEntityID` / `LinkedEntityRecordID` is recognized as a committee member everywhere:

- `CommitteeAuthorization` (server mutations: minutes, succession) uses `ResolvePersonIDForUser`.
- `CommitteePermissionHelper.GetCurrentPersonID` uses `ResolvePersonIDForUser`; the committee dashboard, the members list and comment threads now resolve through it.
- Comment and meeting notifications find the user of each Person with `ResolveUserIDsForPeople`.

The resolver reads the user's own People link first and falls back to `LinkedUserID`. `@mj-biz-apps/committees-server` now declares `@mj-biz-apps/common-entities` as a peer.
