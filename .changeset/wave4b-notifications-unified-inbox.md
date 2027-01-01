---
"@mj-biz-apps/committees-core-entities-server": minor
---

Migrate `CommitteeNotificationHandler` to `@memberjunction/notifications` (`NotificationEngine.Instance.SendNotification`), eliminating direct `MJ: User Notifications` writes, adding `MJ: User Notification Types` metadata (`Committees: Meeting Scheduled`, `Committees: Comment & Mention`, `Committees: Motion Tally Certified`), deduplicating meeting recipients against `MJ_BizApps_Tasks: Meeting Attendees`, and wiring `Committees: Motion Tally Certified` notifications after final voting tally syncs.
