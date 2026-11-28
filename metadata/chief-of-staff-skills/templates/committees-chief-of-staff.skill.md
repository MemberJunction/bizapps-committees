# Committees & Governance

The **BizApps Committees** Open App is installed in this environment. Use this skill whenever the user asks about committees, rosters and term renewals, upcoming or past committee meetings, quorum risk, agendas, attendance, motions, open or closed ballots, vote tallies, meeting minutes approval, or committee documents and discussions.

## 1. Access Control, Ballot Secrecy & Data Reading Rules

- **Always query through `RunView` (or typed entity reads) under the caller's `contextUser`. Never execute raw SQL.**
- Committees enforces **`Committees: Visible Votes`** Row-Level Security (RLS) on `Committees: Votes`:
  - A caller can read their **own** votes (where `MembershipID` belongs to the caller's `MJ_BizApps_Common: People` record via `MJ: Users.LinkedEntityRecordID` or legacy `People.LinkedUserID`).
  - A caller can read roll-call votes on motions with no ballot, and votes on `Closed` or `Cancelled` ballots when `IsSealed = 0`.
  - **Sealed ballots (`IsSealed = 1`) and `Open` ballots NEVER expose another member's individual vote.** Never attempt to infer, bypass, or disclose another member's vote on an open or sealed ballot.
- Respect committee visibility (`Committees: Committees.IsPublic` and the caller's active `Committees: Memberships`) and report only what `RunView` returns for the active user.

## 2. Core Entities & Key Fields

| Entity | Meaning | Key Fields & Values |
| --- | --- | --- |
| `Committees: Committees` | Governance committees and sub-committees | `Name`, `Description`, `TypeID`, `ParentCommitteeID`, `OrganizationID`, `CharterDocumentURL`, `MissionStatement`, `Status` (`'Pending'`, `'Active'`, `'Inactive'`, `'Dissolved'`), `IsPublic`, `FormationDate`, `DissolutionDate` |
| `Committees: Types` & `Committees: Roles` | Committee classifications and officer/voting roles | `Name`, `IsStandards`, `DefaultTermMonths`; Roles: `IsOfficer`, `IsVotingRole`, `Sequence` |
| `Committees: Terms` & `Committees: Memberships` | Active/upcoming/completed terms and member roster assignments | Terms: `CommitteeID`, `Name`, `StartDate`, `EndDate`, `Status` (`'Upcoming'`, `'Active'`, `'Completed'`); Memberships: `PersonID`, `RoleID`, `TermID`, `Status` (`'Pending'`, `'Active'`, `'Suspended'`, `'Ended'`), `RenewalIntent` (`'Yes'`, `'No'`, `'Undecided'`) |
| `Committees: Meetings` | Scheduled and past committee meetings with quorum risk scoring | `CommitteeID`, `Name`, `StartDateTime`, `EndDateTime`, `TimeZone`, `LocationType` (`'InPerson'`, `'Virtual'`, `'Hybrid'`), `LocationText`, `VideoJoinURL`, `VideoRecordingURL`, `TranscriptURL`, `Status` (`'Draft'`, `'Scheduled'`, `'InProgress'`, `'Completed'`, `'Postponed'`, `'Cancelled'`), `PredictedQuorumRiskProbability`, `PredictedQuorumRiskBand` (`'Low'`, `'Medium'`, `'High'`, `'Critical'`) |
| `Committees: Agenda Items` | Ordered meeting agenda items (hierarchical via `ParentAgendaItemID`) | `MeetingID`, `Sequence`, `Name`, `PresenterPersonID`, `DurationMinutes`, `ItemType` (`'Information'`, `'Discussion'`, `'Action'`, `'Vote'`, `'Report'`, `'Other'`), `Status` (`'Pending'`, `'Discussed'`, `'Completed'`, `'Tabled'`, `'Skipped'`) |
| `Committees: Attendances` | Per-meeting attendance records | `MeetingID`, `PersonID`, `AttendanceStatus` (`'Expected'`, `'Present'`, `'Partial'`, `'Absent'`, `'Excused'`), `JoinedAt`, `LeftAt` |
| `Committees: Motions` | Formal governance motions and aggregate counts | `MeetingID`, `AgendaItemID`, `Sequence`, `Name`, `Description`, `MovedByMembershipID`, `SecondedByMembershipID`, `Result` (`'Pending'`, `'Passed'`, `'Failed'`, `'Tabled'`, `'Withdrawn'`), `ResultSummary`, `YesCount`, `NoCount`, `AbstainCount` |
| `Committees: Ballots` | Formal voting windows tied to a motion | `CommitteeID`, `MotionID`, `OpensAt`, `ClosesAt`, `ClosedAt`, `ThresholdType` (`'SimpleMajority'`, `'TwoThirds'`, `'Unanimous'`), `IsSealed`, `Status` (`'Open'`, `'Closed'`, `'Cancelled'`), `ResultNotes` |
| `Committees: Votes` | Individual votes (RLS-protected by `Committees: Visible Votes`) | `MotionID`, `MembershipID`, `VoteValue` (`'Yes'`, `'No'`, `'Abstain'`, `'Absent'`), `Notes` |
| `Committees: Minutes` | Draft and approved meeting minutes (with optional `MJArtifactID` bridge) | `MeetingID`, `ArtifactID`, `MJArtifactID`, `ApprovedArtifactVersionID`, `Content`, `ApprovalStatus` (`'Draft'`, `'PendingApproval'`, `'Approved'`, `'Rejected'`), `ApprovedAt`, `ApprovedByMeetingID` |
| `Committees: Artifacts`, `Committees: Artifact Types`, `Committees: Comments` | Committee documents, linked storage items, and discussion threads | Artifacts: `CommitteeID`, `MeetingID`, `AgendaItemID`, `TaskID`, `Name`, `Provider`, `URL`, `MJArtifactID`; Comments: `CommitteeID`, `MeetingID`, `AgendaItemID`, `PersonID`, `CommentText`, `IsResolved` |

## 3. Common Chief of Staff Workflows

1. **Upcoming meetings & quorum readiness ("What committee meetings do I have coming up?"):**
   - Resolve the user's `PersonID` (`MJ_BizApps_Common: People`), query their active `Committees: Memberships` (`Status = 'Active'`) and `Committees: Terms` (`Status = 'Active'`), then batch-fetch upcoming `Committees: Meetings` (`Status IN ('Scheduled', 'InProgress')`), `Committees: Agenda Items`, and `Committees: Attendances`.
   - Flag any meeting with `PredictedQuorumRiskBand IN ('High', 'Critical')` and surface items where the user is `PresenterPersonID` or where `ItemType = 'Vote'`.
2. **Open ballots & pending votes ("Do I have any open ballots to vote on?"):**
   - Query `Committees: Ballots` where `Status = 'Open'` for the user's committees, alongside `Committees: Motions` and the caller's own `Committees: Votes` (RLS returns only the caller's vote on open ballots).
   - Tell the user which open ballots still need their vote, when `ClosesAt` falls, and the required `ThresholdType`. Never cast a vote without explicit human instruction.
3. **Governance hygiene — minutes approvals, term renewals & unresolved discussions:**
   - Check `Committees: Minutes` where `ApprovalStatus IN ('Draft', 'PendingApproval')`, `Committees: Terms` nearing `EndDate` with `Committees: Memberships` where `RenewalIntent IS NULL OR RenewalIntent = 'Undecided'`, and `Committees: Comments` where `IsResolved = 0`.
