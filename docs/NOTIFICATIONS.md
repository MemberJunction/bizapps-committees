# Committees — Unified Inbox & Notifications (`Wave 4B`)

`bizapps-committees` integrates with the MemberJunction Unified Inbox through `@memberjunction/notifications` (`NotificationEngine.Instance.SendNotification(...)`). Every notification sent by Committees honors recipient preferences, scoped notification configs, multi-channel routing, and Edge 10 Unified Inbox metadata (`DefaultPriority`, `DefaultNeedsAction`, `WrapInBrandKit`, `resourceEntityName`, `resourceRecordId`, `resourceConfiguration`).

There are **zero** direct writes to `MJ: User Notifications` (`GetEntityObject('MJ: User Notifications', ...)` / `NewEntity('MJ: User Notifications', ...)`) anywhere in production source code.

---

## Notification Types Catalog

Seeded in [`metadata/notification-types/.committees-notification-types.json`](../metadata/notification-types/.committees-notification-types.json) (registered in [`metadata/.mj-sync.json`](../metadata/.mj-sync.json) `directoryOrder` under `"notification-types"`):

| Type Name | Primary Key ID | Trigger Event | Recipients | Priority | Needs Action | Default Channels | Icon & Color | Card Driver |
|---|---|---|---|---|---|---|---|---|
| **Committees: Meeting Scheduled** | `B6B143FE-3111-49A0-97E6-BE4809339A42` | `MJ_BizApps_Tasks: Meeting Links` (`create`) linked to a `Committees: Committees` record whose `MJ_BizApps_Tasks: Meetings` row has `Status = 'Scheduled'` and `Visibility != 'Private'` | Active committee members in open `Committees: Terms` who are **not** already on `MJ_BizApps_Tasks: Meeting Attendees` (and not `Meeting.OrganizerPersonID`) | `Normal` (`10`) | `false` | In-App: `true`, Email: `true`, SMS: `false` (`WrapInBrandKit: true`) | `fa-users-rectangle` `#1F5F99` | Standard |
| **Committees: Comment & Mention** | `09C466B3-040A-4BB5-8B50-70365F236480` | `Committees: Comments` (`create`) | Parent comment author (same committee) + valid `@MentionedPersonIDs`, deduplicated and excluding the comment author | `Normal` (`10`) | `false` | In-App: `true`, Email: `false`, SMS: `false` (`WrapInBrandKit: true`) | `fa-comments` `#264FAF` | Standard |
| **Committees: Motion Tally Certified** | `8D1B07A3-E0D0-494B-8CC6-3814C9D0802D` | `MJ_BizApps_Voting: Elections` (`save` in `Closed`, `Tallied`, or `Certified`) after `MotionService.SyncMotionResultsFromVoting` succeeds with `Synced = true`, `Visible = true`, `IsFinal = true`, and a newly finalized or changed tally | Active committee members in open `Committees: Terms` for the motion's owning committee (via `Motion.CommitteeID` or `MeetingGovernance` / `MeetingLinks` fallback) | `Normal` (`10`) | `false` | In-App: `true`, Email: `false`, SMS: `false` (`WrapInBrandKit: true`) | `fa-gavel` `#2E7D32` | Standard |

---

## `ActionCompletedAt` Auto-Completion Hooks

All three Committees notification types have `DefaultNeedsAction: false` (informational standard cards):

- **Meeting RSVP actionability** belongs to `MJ_BizApps_Tasks` (`Meeting Invitation`), not `Committees: Meeting Scheduled`.
- **Ballot casting actionability** belongs to `bizapps-voting` (see delegation boundary below), not `Committees: Motion Tally Certified`.

Accordingly, `bizapps-committees` requires no `ActionCompletedAt` stamping hooks.

---

## Deduplication, Delegation & Privacy Boundaries

### 1. Meeting Invitation Deduplication (`MJ_BizApps_Tasks`)
- When a `Scheduled` meeting is linked to a committee via `MJ_BizApps_Tasks: Meeting Links`, `handleMeetingLinkSave` loads `MJ_BizApps_Tasks: Meeting Attendees` for that `MeetingID`.
- Any committee member whose `PersonID` matches an attendee row or `Meeting.OrganizerPersonID`, OR whose resolved `UserID` matches an attendee row's `UserID`, is excluded before sending `Committees: Meeting Scheduled`.
- Result: members already receiving core Tasks' `Meeting Invitation` are never double-notified; uninvited active committee members still learn the meeting was placed on the committee schedule.
- **Privacy invariant**: meetings with `Visibility = 'Private'` are never broadcast to the committee roster — only explicitly invited attendees receive Tasks' `Meeting Invitation`.

### 2. Comment & Mention Deduplication
- `handleCommentSave` merges the parent comment's `PersonID` (only when the parent comment belongs to the same `CommitteeID`) with valid GUIDs from `MentionedPersonIDs`, deduplicates case-insensitively at both the `PersonID` and resolved `UserID` layers, and excludes the comment author (even if self-mentioned or mapped via another `Person` record to the same `UserID`).
- Uses the per-app `Committees: Comment & Mention` type so committee discussion preferences stay independent of other apps.

### 3. Voting Ballot Delegation & Tally Anonymity (`bizapps-voting`)
- Opening a motion vote (`MotionService.LaunchMotionVote` / `MJ_BizApps_Voting: Elections` entering `Open`) emits **zero** Committees notifications — ballot-open and reminder notices remain delegated exclusively to `bizapps-voting`.
- `handleVotingElectionSave` serializes per `ElectionID` to prevent race conditions across rapid `Closed` → `Tallied` → `Certified` saves, runs `MotionService.SyncMotionResultsFromVoting`, and only sends `Committees: Motion Tally Certified` when:
  1. `sync.Success && sync.Synced && sync.Visible && sync.IsFinal` (strictly respecting Voting's `ResultsTiming`, `ResultsAudience`, and `ResultsMinCast` visibility gates), AND
  2. The motion's `Result` transitioned from `Pending` or its `Result` / `ResultSummary` changed (preventing duplicate notices across `Closed` → `Tallied` → `Certified` or unrelated edits).
- **Anonymity invariant**: `Committees: Motion Tally Certified` includes aggregate counts and outcome summary only (`YesCount`, `NoCount`, `AbstainCount`, `Result`) — never individual voter identities or roll-call attributions, preserving `Confidential` and `Secret` ballot anonymity.

### 4. Direct-Write Elimination Migration
- Previously, `CommitteeNotificationHandler.ts` created rows directly via `md.GetEntityObject<MJUserNotificationEntity>('MJ: User Notifications', contextUser)` in `createNotificationsForUsers(...)`.
- That helper has been replaced by `sendCommitteeNotifications(...)`, which initializes `NotificationEngine.Instance.Config(false, contextUser, md)` and dispatches each deduplicated recipient through `NotificationEngine.Instance.SendNotification(...)` with `Promise.allSettled` error isolation so a single recipient failure never blocks other recipients or domain sync work.

---

## Source Links

- **Notification & Governance Event Handler**: [`packages/CoreEntitiesServer/src/event-handlers/CommitteeNotificationHandler.ts`](../packages/CoreEntitiesServer/src/event-handlers/CommitteeNotificationHandler.ts)
- **Server Package Exports**: [`packages/CoreEntitiesServer/src/index.ts`](../packages/CoreEntitiesServer/src/index.ts)
- **Server Startup Registration**: [`packages/Server/src/index.ts`](../packages/Server/src/index.ts)
- **Motion Tally Sync Service**: [`packages/Core/src/services/MotionService.ts`](../packages/Core/src/services/MotionService.ts)
- **Notification Type Metadata**: [`metadata/notification-types/.committees-notification-types.json`](../metadata/notification-types/.committees-notification-types.json)
- **Metadata Sync Config**: [`metadata/notification-types/.mj-sync.json`](../metadata/notification-types/.mj-sync.json) and [`metadata/.mj-sync.json`](../metadata/.mj-sync.json)
- **Unit Tests & Direct-Write Guard**: [`packages/CoreEntitiesServer/src/event-handlers/__tests__/CommitteeNotificationHandler.test.ts`](../packages/CoreEntitiesServer/src/event-handlers/__tests__/CommitteeNotificationHandler.test.ts)
