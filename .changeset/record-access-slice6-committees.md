---
"@mj-biz-apps/committees-core": minor
"@mj-biz-apps/committees-core-entities-server": minor
"@mj-biz-apps/committees-entities": minor
---

Implement Record Access Slice 6A for BizApps Committees: maintain dual-DB `RecordHierarchyClosure` (`Containment` and `Membership`) across the Committee/Term space tree (`Space.ParentID`, as Committee IsA Space) and `Comment.ParentCommentID`; project active `Membership` rows into `__mj.PrincipalGroupMember`; declare `MJ: Entity Access Policies`; remove all `bizapps-collaboration` TVF (`fnCollaborationAccess` / `fnCollaborationMeetingAccess`) coupling from Committees RLS filters; emit `Native / Native` dual-dialect RLS filters and atomic backfill-before-flip (`RecordAccessModel = 'RecordGrant'`).
