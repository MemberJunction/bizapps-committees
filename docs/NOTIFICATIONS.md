# Committees — Unified Inbox & Notifications (`Wave 4B`)

`bizapps-committees` integrates with the MemberJunction Unified Inbox through `@memberjunction/notifications` (`NotificationEngine.Instance.SendNotification(...)`). Every notification sent by Committees honors recipient preferences, scoped notification configs, and multi-channel routing, and passes Edge 10 Unified Inbox fields (`priority`, `needsAction`, `resourceEntityName`, `allowFallbackEmail`) that activate natively once the host upgrades to `@memberjunction/notifications@6.3.0-edge.10` (and are harmlessly ignored on `6.3.0-edge.4`–`edge.8`).

There are **zero** direct writes to `MJ: User Notifications` (`GetEntityObject('MJ: User Notifications', ...)` / `NewEntity('MJ: User Notifications', ...)`) anywhere in production source code.

---

## Notification Types Catalog

Seeded in [`metadata/notification-types/.committees-notification-types.json`](../metadata/notification-types/.committees-notification-types.json) (registered in [`metadata/.mj-sync.json`](../metadata/.mj-sync.json) `directoryOrder` under `"notification-types"`):

| Type Name | Primary Key ID | Trigger Event | Recipients | Priority | Needs Action | Default Channels | Icon & Color | Card Driver |
|---|---|---|---|---|---|---|---|---|
| **Committees: Meeting Scheduled** | `B6B143FE-3111-49A0-97E6-BE4809339A42` | `MJ_BizApps_Tasks: Meeting Links` (`create`) linked to a `Committees: Committees` record whose `MJ_BizApps_Tasks: Meetings` row has `Status = 'Scheduled'` and `Visibility = 'Standard'` | Active committee members in open `Committees: Terms` who are **not** already on `MJ_BizApps_Tasks: Meeting Attendees`, not `Meeting.OrganizerPersonID`, and not the acting user | `Normal` (`10`) | `false` | In-App: `true`, Email: `true`, SMS: `false` (`WrapInBrandKit: true`) | `fa-users-rectangle` `#1F5F99` | Standard |
| **Committees: Comment & Mention** | `09C466B3-040A-4BB5-8B50-70365F236480` | `Committees: Comments` (`create`) | Active committee members who are the parent comment author (same committee) or in `@MentionedPersonIDs`, deduplicated, excluding the comment author, and further restricted to meeting attendees when attached to a non-`Standard` (e.g., `Private`) meeting | `Normal` (`10`) | `false` | In-App: `true`, Email: `false`, SMS: `false` (`WrapInBrandKit: true`) | `fa-comments` `#264FAF` | Standard |
| **Committees: Motion Tally Certified** | `8D1B07A3-E0D0-494B-8CC6-3814C9D0802D` | `MJ_BizApps_Voting: Elections` (`save` in `Closed`, `Tallied`, or `Certified`) after `MotionService.SyncMotionResultsFromVoting` succeeds with `Synced = true`, `Visible = true`, `IsFinal = true` | Active committee members of the owning committee (`Motion.CommitteeID` or authoritative 1:1 `Committees: Meeting Governances`) permitted by `Election.ResultsTiming` and `Election.ResultsAudience` (`HostMembers`/`Public` → all active members; `Eligible` → eligible voters; `Voters` → participating voters; `Administrators`/`AdministratorsOnly` → none) | `Normal` (`10`) | `false` | In-App: `true`, Email: `false`, SMS: `false` (`WrapInBrandKit: true`) | `fa-gavel` `#2E7D32` | Standard |

---

## `ActionCompletedAt` Auto-Completion Hooks

All three Committees notification types have `DefaultNeedsAction: false` (informational standard cards):

- **Meeting RSVP actionability** belongs to `MJ_BizApps_Tasks` (`Meeting Invitation`), not `Committees: Meeting Scheduled`.
- **Ballot casting actionability** belongs to `bizapps-voting` (see delegation boundary below), not `Committees: Motion Tally Certified`.

Accordingly, `bizapps-committees` requires no `ActionCompletedAt` stamping hooks.

---

## Deduplication, Delegation & Privacy Boundaries

### 1. Meeting Invitation Deduplication & Visibility Allow-List (`MJ_BizApps_Tasks`)
- When a `Scheduled` meeting is linked to a committee via `MJ_BizApps_Tasks: Meeting Links`, `handleMeetingLinkSave` checks an explicit visibility allow-list (`meeting.Visibility === 'Standard'`). Any restricted visibility (`Private`, etc.) skips roster broadcast so attendee-only meetings never leak.
- Committee name, open terms, and `MJ_BizApps_Tasks: Meeting Attendees` are fetched in a single batched `RunViews` call. If the attendee lookup fails, the handler fails closed (skips broadcast) rather than risking duplicate floods.
- **Save-ordering contract**: callers creating both `Meeting Attendees` and `Meeting Links` for a scheduled meeting should persist `Meeting Attendees` before creating `Meeting Links` so attendee deduplication sees the complete invitee list.
- Any committee member whose `PersonID` matches an attendee row or `Meeting.OrganizerPersonID`, OR whose resolved `UserID` matches an attendee row's `UserID` or the acting user, is excluded before sending `Committees: Meeting Scheduled` (with `allowFallbackEmail: true` for branded email delivery).
- Result: members already receiving core Tasks' `Meeting Invitation` are never double-notified; uninvited active committee members still learn the meeting was placed on the committee schedule.

### 2. Comment & Mention Authorization & Deduplication
- `handleCommentSave` merges the parent comment's `PersonID` (verified to belong to the same `CommitteeID`) with valid GUIDs from `MentionedPersonIDs`, deduplicates case-insensitively at both the `PersonID` and resolved `UserID` layers (normalizing DB GUID casing), and excludes the comment author (even if self-mentioned or mapped via another `Person` record to the same `UserID`).
- **Committee & private-meeting privacy invariant**: candidate recipients are intersected with active members of the owning committee so arbitrary `@MentionedPersonIDs` never leak discussion previews to outsiders. When `Comment.MeetingID` is set and the meeting's `Visibility !== 'Standard'` (e.g., `Private`), recipients are further intersected with `MJ_BizApps_Tasks: Meeting Attendees` (failing closed on lookup failure).
- Uses the per-app `Committees: Comment & Mention` type so committee discussion preferences stay independent of other apps.

### 3. Voting Ballot Delegation, `ResultsAudience` Enforcement & Tally Anonymity (`bizapps-voting`)
- Opening a motion vote (`MotionService.LaunchMotionVote` / `MJ_BizApps_Voting: Elections` entering `Open`) emits **zero** Committees notifications — ballot-open and reminder notices remain delegated exclusively to `bizapps-voting`.
- `handleVotingElectionSave` snapshots immutable election state, serializes per `ElectionID`, runs `MotionService.SyncMotionResultsFromVoting`, and only sends `Committees: Motion Tally Certified` when:
  1. `sync.Success && sync.Synced && sync.Visible && sync.IsFinal`,
  2. `Election.ResultsTiming` is explicitly allowed for `Election.Status` (`AfterClose` / `AfterVoting` / `Live` at `Closed` / `Tallied` / `Certified`; `AfterCertification` at `Certified` only; `AdministratorsOnly` and unknown values always blocked) AND `Election.ResultsAudience` is explicitly allowed (`HostMembers`, `Public`, `Eligible`, or `Voters` — failing closed on `Administrators` or unknown values), with recipients strictly intersected against `MJ_BizApps_Voting: Eligible Voters` / `Participations` when required, AND
  3. Committee ownership resolves exclusively from `Motion.CommitteeID` or the authoritative 1:1 `Committees: Meeting Governances` table (never lower-privilege `Meeting Links`), AND
  4. Batched per-motion `MaxRows: 1` cross-instance deduplication (`RunViews` on `MJ: User Notifications` as the System user, failing closed if the System user is unavailable on non-`Pending` motions) plus a bounded in-process cache confirms no notification has been sent for this finalized tally (still notifying on recount changes or when `Motion.Result` was pre-written by `syncWhileRunning`).
- **Anonymity invariant**: `Committees: Motion Tally Certified` includes aggregate counts and outcome summary only (`YesCount`, `NoCount`, `AbstainCount`, `Result`) — never individual voter identities or roll-call attributions, preserving `Confidential` and `Secret` ballot anonymity.

### 4. Direct-Write Elimination & Bounded Fan-Out
- Previously, `CommitteeNotificationHandler.ts` created rows directly via `md.GetEntityObject<MJUserNotificationEntity>('MJ: User Notifications', contextUser)` in `createNotificationsForUsers(...)`.
- That helper has been replaced by `sendCommitteeNotifications(...)`, which resolves the System user (preventing first-caller preference-cache latching and ensuring recipient preferences are respected), initializes `NotificationEngine.Instance.Config(false, engineUser, md)`, and dispatches each deduplicated recipient in bounded concurrency batches (10 concurrent sends) through `NotificationEngine.Instance.SendNotification(...)` with `Promise.allSettled` error isolation.
- **Edge 10 metadata note**: `metadata/notification-types/.committees-notification-types.json` seeds Edge 10 Unified Inbox columns (`DefaultPriority`, `DefaultNeedsAction`, `WrapInBrandKit`); target host databases must have Edge 10 migrations applied before running `mj sync push` on `notification-types`.

---

## Source Links

- **Notification & Governance Event Handler**: [`packages/CoreEntitiesServer/src/event-handlers/CommitteeNotificationHandler.ts`](../packages/CoreEntitiesServer/src/event-handlers/CommitteeNotificationHandler.ts)
- **Server Package Exports**: [`packages/CoreEntitiesServer/src/index.ts`](../packages/CoreEntitiesServer/src/index.ts)
- **Server Startup Registration**: [`packages/Server/src/index.ts`](../packages/Server/src/index.ts)
- **Motion Tally Sync Service**: [`packages/Core/src/services/MotionService.ts`](../packages/Core/src/services/MotionService.ts)
- **Notification Type Metadata**: [`metadata/notification-types/.committees-notification-types.json`](../metadata/notification-types/.committees-notification-types.json)
- **Metadata Sync Config**: [`metadata/notification-types/.mj-sync.json`](../metadata/notification-types/.mj-sync.json) and [`metadata/.mj-sync.json`](../metadata/.mj-sync.json)
- **Unit Tests & Direct-Write Guard**: [`packages/CoreEntitiesServer/src/event-handlers/__tests__/CommitteeNotificationHandler.test.ts`](../packages/CoreEntitiesServer/src/event-handlers/__tests__/CommitteeNotificationHandler.test.ts)
