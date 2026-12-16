# `@mj-biz-apps/committees-actions`

Server-side MemberJunction `BaseAction` subclasses for the Committees OpenApp (C4 architecture).

## Registered Actions

- **`CreateMotionVoteAction`** (`CreateMotionVoteAction` / `Committees.CreateMotionVote`) — Validates motion parameters and delegates to `MotionService.LaunchMotionVote` to launch an `MJ_BizApps_Voting: Elections` record via `Voting.CreateElection` anchored to `Committees: Motions` and `Committees: Committees`, storing `Motion.VotingElectionID`.
- **`SyncMotionResultsAction`** (`SyncMotionResultsAction` / `Committees.SyncMotionResults`) — Syncs tally counts and formal parliamentary outcome (`Passed` / `Failed` / `Pending`) from `Voting.GetResults` onto `Committees: Motions`.
- **`HandoffMeetingNoteToMinuteAction`** (`HandoffMeetingNoteToMinuteAction` / `Committees.HandoffMeetingNoteToMinute`) — Optionally invokes `@mj-biz-apps/tasks-actions` `PublishMeetingNoteAsMJDoc` for a `MJ_BizApps_Tasks: Meeting Notes` record, then binds its `MJ: Artifacts` record into `Committees: Minutes.MJArtifactID` and a Committee `MJ_BizApps_Collaboration: Space Items` delegate via `MinuteArtifactBridgeService.HandoffMeetingNoteToMinute`.

Call `LoadCommitteesActions()` during server bootstrap to retain tree-shake-safe `@RegisterClass(BaseAction, ...)` registrations.

## Scripts

```bash
pnpm --filter @mj-biz-apps/committees-actions build
pnpm --filter @mj-biz-apps/committees-actions test
```
