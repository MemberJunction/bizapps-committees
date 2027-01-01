# `@mj-biz-apps/committees-core-entities-server`

Server-only governance logic, Collaboration Space Type drivers, AI-assisted services, event handlers, and security middleware for the MemberJunction Committees OpenApp.

## Exports

- **Collaboration Space Type Drivers**:
  - **`CommitteeSpaceServerDriver`** (`'committee'` / `'CommitteeSpaceServerDriver'`) — Seat sync (`SyncCommitteeSeats` mapping `Chair`/`Co-Chair` -> `Owner`, `IsOfficer` -> `Admin`, regular members -> `Shared` band with `SyncSource = 'committees:membership'`), manual `SpaceMember` edit blocking on synced seats, max 1 open `committee-term` child space invariant, open `MJ_BizApps_Voting: Elections` guard blocking close/dissolve, ancestor-walk `AdjustRules` / `ValidateChatChange` / `ValidateMessage` read-only enforcement on `Dissolved` committees, and band-aware `BuildAgentContext` redacting officer-only and executive-session data when `Shared` viewers are present.
  - **`TermSpaceServerDriver`** (`'committee-term'` / `'TermSpaceServerDriver'`) — Enforces parent Committee requirement, `InheritsMembership = true`, no nested child spaces, open linked election guard before term completion/closure, ancestor-walk read-only enforcement on `Completed` terms or `Dissolved` ancestor committees, and band-aware `BuildAgentContext`.
  - **`LoadCommitteeSpaceDrivers()`** — Tree-shake-safe bootstrap helper.
- **Event Handlers (`InitCommitteeNotificationHandler`)**:
  - `MJ_BizApps_Tasks: Meeting Links` (create) -> sends `Committees: Meeting Scheduled` via `NotificationEngine` to active committee members not already invited via Tasks `Meeting Attendees` (skips `Private` meetings).
  - `Committees: Memberships` (save/delete) & `Committees: Terms` (save) -> triggers `CommitteeSpaceServerDriver.SyncCommitteeSeats`.
  - `MJ_BizApps_Voting: Elections` (save in `Closed`/`Tallied`/`Certified`) -> triggers `MotionService.SyncMotionResultsFromVoting` on linked motions and sends `Committees: Motion Tally Certified` via `NotificationEngine` to active committee members once a final, visible tally is synced.
  - `Committees: Comments` (create) -> sends `Committees: Comment & Mention` via `NotificationEngine` to deduplicated parent comment author and `@mentioned` people (excluding the author).
- **AI & Governance Services**:
  - **`MinutesService`** — Drafts formal minutes from `MJ_BizApps_Tasks: Meetings`, `Meeting Agenda Items`, `Meeting Attendees`, `Meeting Notes`, `Committees: Meeting Governances`, and `Committees: Motions` (with SSRF-guarded optional transcript URL fetching).
  - **`SuccessionSuggestionService`** — Deterministic candidate evidence (from `Committees: Terms.ParentID` and `MJ_BizApps_Tasks: Meeting Attendees`) with AI ranking.
  - **`BulkImportService`** — AI-analyzed CSV import targeting C4 `Committee` and `Term` Collaboration Space subtypes.
- **Security Middleware & Guards**:
  - **`UploadProxyMiddleware`**, **`ssrf-guard`**, **`upload-proxy-policy`** — Post-auth `/api/upload-proxy` forwarding with storage host allowlisting, pinned DNS lookup, SSRF protection, and size caps.

## Scripts

```bash
pnpm --filter @mj-biz-apps/committees-core-entities-server build
pnpm --filter @mj-biz-apps/committees-core-entities-server test
```
