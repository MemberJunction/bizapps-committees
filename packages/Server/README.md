# `@mj-biz-apps/committees-server`

Server bootstrap, GraphQL entity schemas, committee-scoped authorization, and custom resolvers for the MemberJunction Committees OpenApp.

## Exports & Bootstrap

- **`LoadCommitteesServer()`** — Invokes `LoadCommitteeSpaceDrivers()`, `LoadCommitteesActions()`, and `InitCommitteeNotificationHandler()` so all C4 entities, Collaboration Space drivers, Actions, Upload Proxy middleware, and Voting/Space event handlers register cleanly at server startup.
- **`RESOLVER_PATHS`** — TypeGraphQL schema paths for generated C4 entity resolvers (`__mj_BizAppsCommittees.ts` covering the 11 C4 entities including `MeetingGovernance`) and custom resolvers (`MinutesResolver`, `SuccessionResolver`, `BulkImportResolver`).
- **`CommitteeAuthorization`** — Fail-closed committee-scoped authorization (`CanActOnCommittee`, `CanViewCommittee`, `GetMeetingCommitteeID` via `Committees: Meeting Governances` & `MJ_BizApps_Tasks: Meeting Links`, `GetMotionCommitteeID`, and `Terms.ParentID` membership resolution).

## Scripts

```bash
pnpm --filter @mj-biz-apps/committees-server build
pnpm --filter @mj-biz-apps/committees-server test
```
