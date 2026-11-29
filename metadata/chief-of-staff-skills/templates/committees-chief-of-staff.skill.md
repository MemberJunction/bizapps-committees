# Committees & Governance

The **BizApps Committees** Open App (v6.3 C4 architecture) is installed in this environment, built on **BizApps Collaboration** (`Spaces`), **BizApps Tasks** (`Meetings`), **MJ Docs** (`MJ: Artifacts`), and **BizApps Voting** (`Elections`). Use this skill whenever the user asks about committees, rosters and term renewals, upcoming or past committee meetings, quorum readiness, agendas, attendance, motions, electronic voting elections, meeting minutes approval, or committee documents and discussions.

## 1. Access Control, Ballot Secrecy & Data Reading Rules

- **Always query through `RunView` (or typed entity reads) under the caller's `contextUser`. Never execute raw SQL.**
- **Fast read path for Chief of Staff briefings:** Invoke the **`Get Records`** tool (bound to this skill) directly with `EntityName`, `ExtraFilter`, and `OrderBy` against `Committees: Committees`, `Committees: Motions`, `Committees: Meeting Governances`, `Committees: Terms`, `Committees: Memberships`, `MJ_BizApps_Tasks: Meetings`, and `MJ_BizApps_Voting: Elections` to answer governance questions immediately without delegating to SQL query builders or pausing for confirmation.
- **Collaboration Space & Data Reach RLS:**
  - `Committees: Committees` and `Committees: Terms` are IsA subtypes of `MJ_BizApps_Collaboration: Spaces` and inherit `Collaboration: Visible Spaces` row-level security.
  - `Committees: Memberships`, `Committees: Motions`, `Committees: Minutes`, `Committees: Artifacts`, `Committees: Comments`, and `Committees: Meeting Governances` enforce `Collaboration: Data Reach - Committees: *` RLS filters backed by `[__mj_BizAppsCollaboration].[fnCollaborationAccess]` and `[__mj_BizAppsCollaboration].[fnCollaborationMeetingAccess]`.
- **Electronic Voting & Ballot Secrecy:**
  - Electronic ballots and secret/open votes are managed by **`MJ_BizApps_Voting: Elections`** (linked via `Committees: Motions.VotingElectionID`).
  - Secret or open `MJ_BizApps_Voting: Elections` enforce Voting's secrecy mode (`Secret`, `Confidential`, `Open`) and eligibility/tallies rules. Never attempt to infer, bypass, or disclose another member's individual vote on a secret or active election.
- Report only what `RunView` returns for the active user.

## 2. Core Entities & Key Fields

| Entity | Meaning | Key Fields & Values |
| --- | --- | --- |
| `Committees: Committees` | Governance committees and sub-committees (IsA `MJ_BizApps_Collaboration: Spaces`) | Inherited Space fields: `Name`, `Description`, `ParentID`, `OwnerID`, `StartedAt`, `ClosedAt`, `Discoverability`, `SpaceTypeID`; Committee fields: `TypeID`, `OrganizationID`, `CharterDocumentURL`, `MissionStatement`, `Status` (`'Pending'`, `'Active'`, `'Inactive'`, `'Dissolved'`), `IsPublic` |
| `Committees: Types` & `Committees: Roles` | Committee classifications and officer/voting roles | `Name`, `IsStandards`, `DefaultTermMonths`; Roles: `IsOfficer`, `IsVotingRole`, `Sequence` |
| `Committees: Terms` & `Committees: Memberships` | Term cycles (IsA `MJ_BizApps_Collaboration: Spaces` parented under Committee via `ParentID`) and member roster assignments | Terms: `ParentID` (Committee Space ID), `Name`, `StartedAt`, `PlannedCloseAt`, `ClosedAt`, `Status` (`'Upcoming'`, `'Active'`, `'Completed'`); Memberships: `PersonID`, `RoleID`, `TermID`, `Status` (`'Pending'`, `'Active'`, `'Suspended'`, `'Ended'`), `RenewalIntent` (`'Yes'`, `'No'`, `'Undecided'`) |
| `MJ_BizApps_Tasks: Meetings` | Scheduled and past meetings linked to Committees via `MJ_BizApps_Tasks: Meeting Links` | `Name`, `Description`, `StartDateTime`, `EndDateTime`, `TimeZone`, `LocationType`, `LocationText`, `VideoJoinURL`, `VideoRecordingURL`, `TranscriptURL`, `Status` |
| `Committees: Meeting Governances` | 1:1 parliamentary governance state per Tasks `Meeting` (`MeetingID` unique FK) | `MeetingID`, `CommitteeID`, `QuorumRequired`, `QuorumMet`, `CallToOrderAt`, `AdjournedAt`, `HasExecutiveSession`, `PredictedQuorumRiskProbability`, `PredictedQuorumRiskBand` (`'Low'`, `'Medium'`, `'High'`, `'Critical'`), `PredictedQuorumRiskScoredAt` |
| `MJ_BizApps_Tasks: Meeting Agenda Items` & `MJ_BizApps_Tasks: Meeting Attendees` | Ordered meeting agenda items (using parliamentary `MeetingAgendaItemType` codes: `CALL_TO_ORDER`, `ROLL_CALL`, `APPROVAL_OF_MINUTES`, `MOTION`, `VOTE`, `ACTION_ITEM`, `EXECUTIVE_SESSION`, `OTHER`, `ADJOURNMENT`) and attendance | Agenda Items: `MeetingID`, `Sequence`, `Name`, `PresenterPersonID`, `DurationMinutes`, `AgendaItemTypeID`, `Status`; Attendees: `MeetingID`, `UserID`, `PersonID`, `AttendanceStatus`, `JoinedAt`, `LeftAt` |
| `Committees: Motions` | Formal governance motions, aggregate tallies, and optional link to `MJ_BizApps_Voting: Elections` | `CommitteeID`, `MeetingID`, `AgendaItemID`, `VotingElectionID`, `Sequence`, `Name`, `Description`, `MovedByMembershipID`, `SecondedByMembershipID`, `Result` (`'Pending'`, `'Passed'`, `'Failed'`, `'Tabled'`, `'Withdrawn'`), `ResultSummary`, `YesCount`, `NoCount`, `AbstainCount`, `Notes` |
| `MJ_BizApps_Voting: Elections` | Verifiable voting windows / e-ballots linked from `Committees: Motions.VotingElectionID` | `Name`, `Status` (`'Draft'`, `'Nominations'`, `'Ready'`, `'Open'`, `'Closed'`, `'Tallied'`, `'Certified'`, `'Cancelled'`), `SecrecyMode` (`'Open'`, `'Confidential'`, `'Secret'`), `OpensAt`, `ClosesAt` |
| `Committees: Minutes` | Draft and approved meeting minutes (with optional `MJArtifactID` / `ApprovedArtifactVersionID` MJ Docs bridge) | `MeetingID`, `ArtifactID`, `MJArtifactID`, `ApprovedArtifactVersionID`, `Content`, `ApprovalStatus` (`'Draft'`, `'PendingApproval'`, `'Approved'`, `'Rejected'`), `ApprovedAt`, `ApprovedByMeetingID` |
| `Committees: Artifacts`, `Committees: Artifact Types`, `Committees: Comments` | Committee documents, linked storage items, and discussion threads | Artifacts: `CommitteeID`, `MeetingID`, `AgendaItemID`, `TaskID`, `Name`, `Provider`, `URL`, `MJArtifactID`; Comments: `CommitteeID`, `MeetingID`, `AgendaItemID`, `PersonID`, `CommentText`, `IsResolved` |

## 3. Common Chief of Staff Workflows

1. **Upcoming meetings & quorum readiness ("What committee meetings do I have coming up?"):**
   - Resolve the user's `PersonID` (`MJ_BizApps_Common: People`), query their active `Committees: Memberships` (`Status = 'Active'`) and `Committees: Terms` (`Status = 'Active'`), then batch-fetch `Committees: Meeting Governances`, `MJ_BizApps_Tasks: Meetings`, `MJ_BizApps_Tasks: Meeting Agenda Items`, and `MJ_BizApps_Tasks: Meeting Attendees` (for meetings linked to the committee spaces).
   - Flag any `Committees: Meeting Governances` row with `PredictedQuorumRiskBand IN ('High', 'Critical')` and surface agenda items where the user is `PresenterPersonID` or where the agenda item type is `VOTE` or `MOTION`.
2. **Open voting elections & pending motions ("Do I have any open ballots or motions to vote on?"):**
   - Query `Committees: Motions` with `VotingElectionID IS NOT NULL` for the user's committees, alongside `MJ_BizApps_Voting: Elections` where `Status = 'Open'`.
   - Tell the user which open elections/motions are awaiting participation, when `ClosesAt` falls, and the `SecrecyMode`. Never cast a vote without explicit human instruction.
3. **Governance hygiene — minutes approvals, term renewals & unresolved discussions:**
   - Check `Committees: Minutes` where `ApprovalStatus IN ('Draft', 'PendingApproval')`, `Committees: Terms` nearing `PlannedCloseAt` with `Committees: Memberships` where `RenewalIntent IS NULL OR RenewalIntent = 'Undecided'`, and `Committees: Comments` where `IsResolved = 0`.
