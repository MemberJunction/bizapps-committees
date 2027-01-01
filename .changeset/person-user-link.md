---
"@mj-biz-apps/committees-ng": patch
---

Route the remaining Angular `LinkedUserID`-only lookups — user-scoped dashboard widgets (`ResolveScopedCommittees` and `CommitteesMyOverviewWidgetComponent`) and the Collaboration Space SyncSeats preview (`CommitteeSpaceDataService`) — through `@mj-biz-apps/common-entities`'s `ResolvePersonIDForUser` / `ResolvePersonIDsForUsers` / `ResolveUserIDsForPeople` so users bound via `User.LinkedEntityID` / `LinkedEntityRecordID` (including People IS-A subtypes) resolve cleanly without relying on the deprecated `People.LinkedUserID` column.
