import { Component, ChangeDetectionStrategy, ChangeDetectorRef, OnInit, inject } from '@angular/core';
import { Metadata, RunView } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import { BaseResourceComponent } from '@memberjunction/ng-shared';
import { ResourceData } from '@memberjunction/core-entities';
import { CommitteeTaskService, CommitteeTaskRow, INTENT_ASK_WINDOW_DAYS, RenewalIntentValue } from '@mj-biz-apps/committees-core';
import { CommitteesLookupEngine } from '@mj-biz-apps/committees-core/lookup';
import { mjBizAppsCommitteesMembershipEntity } from '@mj-biz-apps/committees-entities';
import { mjBizAppsTasksMeetingAttendeeEntity, mjBizAppsTasksTaskEntity } from '@mj-biz-apps/tasks-entities';
import { CommitteePermissionHelper } from '../shared/committee-permission-helper';
import { OpenExternalUrl } from '../shared/open-external-url';
import {
    MEMBER_HOME_VIEW_MODE_SETTING_KEY,
    ReadUserStringPreference,
    WriteUserStringPreference,
} from '../minutes/minute-dual-read.model';

export type MemberHomeViewMode = 'home' | 'dashboard';

const COMMITTEES_ENTITY_ID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';

interface TermRow {
    ID: string;
    ParentID: string;
    Parent: string;
    StartedAt: string | null;
    PlannedCloseAt: string | null;
    ClosedAt: string | null;
    Status: string;
}
interface MembershipRow { ID: string; TermID: string; PersonID: string; Role: string; RoleID: string; RenewalIntent: RenewalIntentValue; }
interface RoleRow { ID: string; IsVotingRole: boolean; }
interface MeetingLinkRow { MeetingID: string; RecordID: string; }
interface MeetingRow {
    ID: string;
    CommitteeID: string;
    Committee: string;
    Name: string;
    StartDateTime: string;
    EndDateTime: string | null;
    LocationType: string | null;
    LocationText: string | null;
    VideoJoinURL: string | null;
    Status: string;
}
interface RawTaskMeetingRow {
    ID: string;
    Name: string;
    StartsAt: string;
    EndsAt: string | null;
    LocationType: string | null;
    Location: string | null;
    VideoJoinURL: string | null;
    Status: string;
}
interface AgendaCountRow { ID: string; MeetingID: string; Type: string | null; }
interface OpenMotionRow { ID: string; CommitteeID: string | null; Name: string; VotingElectionID: string | null; }
interface OpenElectionRow { ID: string; Name: string; Status: string; SecrecyMode: string; ClosesAt: string | null; }
interface MinuteRow { ID: string; MeetingID: string | null; ApprovalStatus: string; }
interface AttendanceSummaryRow {
    ID: string;
    MeetingID: string;
    ResponseStatus: string | null;
    AttendanceStatus: string | null;
}
interface MotionRow { ID: string; Name: string; Result: string; YesCount: number | null; NoCount: number | null; AbstainCount: number | null; __mj_CreatedAt: string; }

/** One card in "Your committees". */
export interface MyCommittee {
    MembershipID: string;
    CommitteeID: string;
    CommitteeName: string;
    RoleName: string;
    IsVoting: boolean;
    TermEnd: Date | null;
    AttendanceRate: number | null;
    RenewalIntent: RenewalIntentValue;
    AskIntent: boolean;
    EditingIntent?: boolean;
}

/** One item in the "Needs you" feed. */
export interface NeedsYouItem {
    Kind: 'action' | 'ballot' | 'minutes';
    Key: string;
    Title: string;
    Detail: string;
    Urgent: boolean;
    BallotMotionID?: string;
    ElectionID?: string;
    MyMembershipID?: string;
    Sealed?: boolean;
    MeetingID?: string;
    TaskID?: string;
}

export interface RecentDecision { When: Date; Text: string; MyVote: string; }

export function LoadMemberHome(): void { }

/**
 * Member Home ("My Committees") — primary landing surface for committee members
 * and external space participants (`Committees` app, `MemberHomeComponent`).
 */
@Component({
    standalone: false,
    selector: 'committees-member-home',
    templateUrl: './member-home.component.html',
    styleUrls: ['./member-home.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
@RegisterClass(BaseResourceComponent, 'MemberHomeComponent')
export class MemberHomeComponent extends BaseResourceComponent implements OnInit {
    IsLoading = true;
    IsActing = false;
    ErrorMessage = '';

    FirstName = '';
    NextMeeting: MeetingRow | null = null;
    NextMeetingAgendaCount = 0;
    NextMeetingVoteCount = 0;
    MyRsvp: 'Expected' | 'Absent' | null = null;
    Needs: NeedsYouItem[] = [];
    Committees: MyCommittee[] = [];
    Decisions: RecentDecision[] = [];
    MinutesReviewMeetingID: string | null = null;
    ActiveBallotItem: NeedsYouItem | null = null;
    ViewMode: MemberHomeViewMode = 'home';

    private personID: string | null = null;
    private myAttendanceID: string | null = null;
    private cdr = inject(ChangeDetectorRef);

    async GetResourceDisplayName(_data: ResourceData): Promise<string> { return 'My Committees'; }
    async GetResourceIconClass(_data: ResourceData): Promise<string> { return 'fa-solid fa-user'; }

    async ngOnInit(): Promise<void> {
        queueMicrotask(() => this.NotifyLoadStarted());
        this.ViewMode = ReadUserStringPreference<MemberHomeViewMode>(
            MEMBER_HOME_VIEW_MODE_SETTING_KEY,
            ['home', 'dashboard'],
            'home'
        );
        await this.Load();
        this.NotifyLoadComplete();
    }

    SetViewMode(mode: MemberHomeViewMode): void {
        if (this.ViewMode === mode) return;
        this.ViewMode = mode;
        WriteUserStringPreference(MEMBER_HOME_VIEW_MODE_SETTING_KEY, mode);
        this.cdr.markForCheck();
    }

    async Load(): Promise<void> {
        this.IsLoading = true;
        this.ErrorMessage = '';
        this.cdr.detectChanges();
        try {
            this.personID = await CommitteePermissionHelper.GetCurrentPersonID();
            this.FirstName = (new Metadata().CurrentUser?.FirstName ?? '').trim();
            if (!this.personID) {
                this.ErrorMessage = 'Your user is not linked to a Person record — ask staff to link your account.';
                this.IsLoading = false;
                this.cdr.detectChanges();
                return;
            }
            await this.loadEverything(this.personID);
        } catch (err) {
            this.ErrorMessage = err instanceof Error ? err.message : 'Failed to load your committees';
        }
        this.IsLoading = false;
        this.cdr.detectChanges();
    }

    private async loadEverything(personID: string): Promise<void> {
        await CommitteesLookupEngine.Instance.Config();
        const rv = new RunView();
        const [membershipsR, termsR, committeesR] = await rv.RunViews([
            {
                EntityName: 'Committees: Memberships',
                ExtraFilter: `PersonID = '${personID}' AND Status = 'Active'`,
                Fields: ['ID', 'TermID', 'PersonID', 'Role', 'RoleID', 'RenewalIntent'],
                ResultType: 'simple',
            },
            {
                EntityName: 'Committees: Terms',
                Fields: ['ID', 'ParentID', 'Parent', 'StartedAt', 'PlannedCloseAt', 'ClosedAt', 'Status'],
                ResultType: 'simple',
            },
            {
                EntityName: 'Committees: Committees',
                Fields: ['ID', 'Name'],
                ResultType: 'simple',
            },
        ]);
        const memberships: MembershipRow[] = membershipsR.Success ? (membershipsR.Results as MembershipRow[]) : [];
        const terms: TermRow[] = termsR.Success ? (termsR.Results as TermRow[]) : [];
        const committeeRows: Array<{ ID: string; Name: string }> = committeesR.Success
            ? (committeesR.Results as Array<{ ID: string; Name: string }>)
            : [];
        const rawCommitteeNames = new Map(committeeRows.map(c => [c.ID.toLowerCase(), c.Name]));
        const roles: RoleRow[] = CommitteesLookupEngine.Instance.Roles.map(r => ({ ID: r.ID, IsVotingRole: r.IsVotingRole }));

        const now = new Date();
        this.Committees = this.buildCommitteeCards(memberships, terms, roles, rawCommitteeNames, now);

        const committeeIDs = [...new Set(this.Committees.map(c => `'${c.CommitteeID}'`))];
        if (committeeIDs.length === 0) return;
        const committeeFilter = committeeIDs.join(',');
        const committeeNameById = new Map(this.Committees.map(c => [c.CommitteeID.toLowerCase(), c.CommitteeName]));

        const myTasksPromise = new CommitteeTaskService().GetTasks({ AssignedToPersonID: personID });
        const [linksR, motionsR, minutesR, myAttR, recentMotionsR] = await rv.RunViews([
            {
                EntityName: 'MJ_BizApps_Tasks: Meeting Links',
                ExtraFilter: `EntityID = '${COMMITTEES_ENTITY_ID}' AND RecordID IN (${committeeFilter})`,
                Fields: ['MeetingID', 'RecordID'],
                ResultType: 'simple',
            },
            {
                EntityName: 'Committees: Motions',
                ExtraFilter: `CommitteeID IN (${committeeFilter}) AND VotingElectionID IS NOT NULL`,
                Fields: ['ID', 'CommitteeID', 'Name', 'VotingElectionID'],
                ResultType: 'simple',
            },
            {
                EntityName: 'Committees: Minutes',
                ExtraFilter: "ApprovalStatus = 'PendingApproval'",
                Fields: ['ID', 'MeetingID', 'ApprovalStatus'],
                ResultType: 'simple',
            },
            {
                EntityName: 'MJ_BizApps_Tasks: Meeting Attendees',
                ExtraFilter: `PersonID = '${personID}'`,
                Fields: ['ID', 'MeetingID', 'ResponseStatus', 'AttendanceStatus'],
                ResultType: 'simple',
            },
            {
                EntityName: 'Committees: Motions',
                ExtraFilter: `CommitteeID IN (${committeeFilter}) AND Result <> 'Pending'`,
                Fields: ['ID', 'Name', 'Result', 'YesCount', 'NoCount', 'AbstainCount', '__mj_CreatedAt'],
                OrderBy: '__mj_CreatedAt DESC',
                MaxRows: 4,
                ResultType: 'simple',
            },
        ]);

        const links: MeetingLinkRow[] = linksR.Success ? (linksR.Results as MeetingLinkRow[]) : [];
        const motionsWithElections: OpenMotionRow[] = motionsR.Success ? (motionsR.Results as OpenMotionRow[]) : [];
        const minutes: MinuteRow[] = minutesR.Success ? (minutesR.Results as MinuteRow[]) : [];
        const myAttendance: AttendanceSummaryRow[] = myAttR.Success ? (myAttR.Results as AttendanceSummaryRow[]) : [];
        const recentMotions: MotionRow[] = recentMotionsR.Success ? (recentMotionsR.Results as MotionRow[]) : [];

        const meetingIds = [...new Set(links.map(l => l.MeetingID))];
        const electionIds = [...new Set(
            motionsWithElections.map(m => m.VotingElectionID).filter((id): id is string => Boolean(id))
        )];

        const followUpViews = [
            meetingIds.length > 0
                ? {
                    EntityName: 'MJ_BizApps_Tasks: Meetings',
                    ExtraFilter: `ID IN (${meetingIds.map(id => `'${id}'`).join(',')})`,
                    Fields: ['ID', 'Name', 'StartsAt', 'EndsAt', 'LocationType', 'Location', 'VideoJoinURL', 'Status'],
                    OrderBy: 'StartsAt ASC',
                    ResultType: 'simple' as const,
                }
                : { EntityName: 'MJ_BizApps_Tasks: Meetings', ExtraFilter: '1=0', Fields: ['ID'], ResultType: 'simple' as const },
            electionIds.length > 0
                ? {
                    EntityName: 'MJ_BizApps_Voting: Elections',
                    ExtraFilter: `Status = 'Open' AND ID IN (${electionIds.map(id => `'${id}'`).join(',')})`,
                    Fields: ['ID', 'Name', 'Status', 'SecrecyMode', 'ClosesAt'],
                    ResultType: 'simple' as const,
                }
                : { EntityName: 'MJ_BizApps_Voting: Elections', ExtraFilter: '1=0', Fields: ['ID'], ResultType: 'simple' as const },
        ];

        const [followUpResults, actions] = await Promise.all([
            rv.RunViews(followUpViews),
            myTasksPromise,
        ]);
        const [meetingsR, openElectionsR] = followUpResults;

        const rawMeetings: RawTaskMeetingRow[] = meetingsR.Success ? (meetingsR.Results as RawTaskMeetingRow[]) : [];
        const committeeIdByMeeting = new Map(links.map(l => [l.MeetingID.toLowerCase(), l.RecordID]));
        const meetings: MeetingRow[] = rawMeetings.map(m => {
            const committeeId = committeeIdByMeeting.get(m.ID.toLowerCase()) ?? '';
            return {
                ID: m.ID,
                CommitteeID: committeeId,
                Committee: committeeNameById.get(committeeId.toLowerCase()) ?? 'Committee',
                Name: m.Name,
                StartDateTime: m.StartsAt,
                EndDateTime: m.EndsAt,
                LocationType: m.LocationType,
                LocationText: m.Location,
                VideoJoinURL: m.VideoJoinURL,
                Status: m.Status,
            };
        });

        const openElections: OpenElectionRow[] = openElectionsR.Success ? (openElectionsR.Results as OpenElectionRow[]) : [];

        this.pickNextMeeting(meetings, myAttendance, now);
        await this.loadNextMeetingAgenda();
        this.computeAttendanceRates(meetings, myAttendance);
        this.buildNeeds(actions, motionsWithElections, openElections, minutes, meetings, now);
        this.Decisions = recentMotions.map(m => ({
            When: new Date(m.__mj_CreatedAt),
            Text: `${m.Name} — ${m.Result.toLowerCase()}${m.YesCount != null ? ` ${m.YesCount}-${m.NoCount}-${m.AbstainCount}` : ''}`,
            MyVote: m.Result,
        }));
    }

    private buildCommitteeCards(
        memberships: MembershipRow[],
        terms: TermRow[],
        roles: RoleRow[],
        committeeNameById: Map<string, string>,
        now: Date,
    ): MyCommittee[] {
        const termsByID = new Map(terms.map(t => [t.ID.toLowerCase(), t]));
        const votingRoles = new Set(roles.filter(r => r.IsVotingRole).map(r => r.ID.toLowerCase()));
        return memberships
            .map(m => {
                const term = termsByID.get(m.TermID.toLowerCase());
                if (!term) return null;
                const endRaw = term.ClosedAt ?? term.PlannedCloseAt;
                const end = endRaw ? new Date(endRaw) : null;
                const daysLeft = end ? Math.ceil((end.getTime() - now.getTime()) / 86_400_000) : null;
                const resolvedName = committeeNameById.get(term.ParentID.toLowerCase()) || term.Parent || 'Committee';
                return {
                    MembershipID: m.ID,
                    CommitteeID: term.ParentID,
                    CommitteeName: resolvedName,
                    RoleName: m.Role,
                    IsVoting: votingRoles.has(m.RoleID.toLowerCase()),
                    TermEnd: end,
                    AttendanceRate: null,
                    RenewalIntent: m.RenewalIntent ?? null,
                    AskIntent: daysLeft != null && daysLeft > 0 && daysLeft <= INTENT_ASK_WINDOW_DAYS,
                } as MyCommittee;
            })
            .filter((c): c is MyCommittee => c !== null);
    }

    private pickNextMeeting(meetings: MeetingRow[], myAttendance: AttendanceSummaryRow[], now: Date): void {
        this.NextMeeting = meetings.find(m =>
            new Date(m.StartDateTime) >= now && (m.Status === 'Scheduled' || m.Status === 'InProgress')) ?? null;
        if (this.NextMeeting) {
            const mine = myAttendance.find(a => a.MeetingID.toLowerCase() === this.NextMeeting!.ID.toLowerCase());
            this.myAttendanceID = mine?.ID ?? null;
            this.MyRsvp = mine?.ResponseStatus === 'Declined' ? 'Absent'
                : mine?.ResponseStatus === 'Accepted' || mine?.AttendanceStatus === 'Present' ? 'Expected'
                : null;
        }
    }

    private async loadNextMeetingAgenda(): Promise<void> {
        if (!this.NextMeeting) return;
        const rv = new RunView();
        const result = await rv.RunView<AgendaCountRow>({
            EntityName: 'MJ_BizApps_Tasks: Meeting Agenda Items',
            ExtraFilter: `MeetingID = '${this.NextMeeting.ID}'`,
            Fields: ['ID', 'MeetingID', 'Type'],
            ResultType: 'simple',
        });
        const items: AgendaCountRow[] = result.Success ? (result.Results ?? []) : [];
        this.NextMeetingAgendaCount = items.length;
        this.NextMeetingVoteCount = items.filter(i => (i.Type ?? '').toLowerCase() === 'vote').length;
    }

    private computeAttendanceRates(meetings: MeetingRow[], myAttendance: AttendanceSummaryRow[]): void {
        const completedByCommittee = new Map<string, Set<string>>();
        for (const m of meetings.filter(m => m.Status === 'Completed')) {
            const key = m.CommitteeID.toLowerCase();
            (completedByCommittee.get(key) ?? completedByCommittee.set(key, new Set()).get(key)!).add(m.ID.toLowerCase());
        }
        for (const c of this.Committees) {
            const meetingIDs = completedByCommittee.get(c.CommitteeID.toLowerCase());
            if (!meetingIDs || meetingIDs.size === 0) continue;
            const mine = myAttendance.filter(a => meetingIDs.has(a.MeetingID.toLowerCase()));
            if (mine.length === 0) continue;
            const present = mine.filter(a =>
                a.AttendanceStatus === 'Present' || a.AttendanceStatus === 'Late' || a.AttendanceStatus === 'LeftEarly'
            ).length;
            c.AttendanceRate = present / mine.length;
        }
    }

    private buildNeeds(
        actions: CommitteeTaskRow[],
        motions: OpenMotionRow[],
        openElections: OpenElectionRow[],
        minutes: MinuteRow[],
        meetings: MeetingRow[],
        now: Date
    ): void {
        const needs: NeedsYouItem[] = [];
        for (const a of actions) {
            const due = a.DueAt ? new Date(a.DueAt) : null;
            const overdue = due != null && due < now;
            const dueTxt = due ? (overdue
                ? `${Math.ceil((now.getTime() - due.getTime()) / 86_400_000)} days overdue`
                : `due ${due.toLocaleDateString([], { month: 'short', day: 'numeric', timeZone: 'UTC' })}`) : 'no due date';
            needs.push({
                Kind: 'action', Key: `a-${a.ID}`, TaskID: a.ID,
                Title: a.Name, Detail: `${a.CommitteeNames[0] ?? 'Committee'} · ${dueTxt}`, Urgent: overdue,
            });
        }

        const electionById = new Map(openElections.map(e => [e.ID.toLowerCase(), e]));
        for (const motion of motions) {
            if (!motion.VotingElectionID || !motion.CommitteeID) continue;
            const election = electionById.get(motion.VotingElectionID.toLowerCase());
            if (!election) continue;
            const myCommittee = this.Committees.find(c => c.CommitteeID.toLowerCase() === motion.CommitteeID!.toLowerCase());
            if (!myCommittee?.IsVoting) continue;
            const closes = election.ClosesAt ? new Date(election.ClosesAt) : null;
            needs.push({
                Kind: 'ballot',
                Key: `b-${election.ID}`,
                BallotMotionID: motion.ID,
                ElectionID: election.ID,
                MyMembershipID: myCommittee.MembershipID,
                Sealed: election.SecrecyMode !== 'Open',
                Title: `Vote: ${motion.Name}`,
                Detail: closes
                    ? `${myCommittee.CommitteeName} · ${election.SecrecyMode} e-ballot closes ${closes.toLocaleDateString([], { month: 'short', day: 'numeric' })}`
                    : `${myCommittee.CommitteeName} · ${election.SecrecyMode} e-ballot open`,
                Urgent: closes !== null && (closes.getTime() - now.getTime()) < 2 * 86_400_000,
            });
        }

        const meetingById = new Map(meetings.map(m => [m.ID.toLowerCase(), m]));
        const myCommitteeIDs = new Set(this.Committees.map(c => c.CommitteeID.toLowerCase()));
        for (const mi of minutes) {
            if (!mi.MeetingID) continue;
            const meeting = meetingById.get(mi.MeetingID.toLowerCase());
            if (!meeting || !myCommitteeIDs.has(meeting.CommitteeID.toLowerCase())) continue;
            needs.push({
                Kind: 'minutes', Key: `m-${mi.ID}`, MeetingID: mi.MeetingID,
                Title: `Read the minutes: ${meeting.Name}`,
                Detail: 'You may vote on approving them at an upcoming meeting', Urgent: false,
            });
        }
        this.Needs = needs.sort((a, b) => Number(b.Urgent) - Number(a.Urgent));
    }

    get NeedsCount(): number { return this.Needs.length; }

    get NextMeetingDay(): string {
        return this.NextMeeting
            ? new Date(this.NextMeeting.StartDateTime).toLocaleDateString([], { weekday: 'long' })
            : '';
    }

    get JoinEnabled(): boolean {
        if (!this.NextMeeting?.VideoJoinURL) return false;
        const start = new Date(this.NextMeeting.StartDateTime).getTime();
        return Date.now() >= start - 15 * 60_000;
    }

    async OnRsvp(attending: boolean): Promise<void> {
        if (!this.NextMeeting || !this.personID || this.IsActing) return;
        this.IsActing = true;
        try {
            const md = new Metadata();
            const att = await md.GetEntityObject<mjBizAppsTasksMeetingAttendeeEntity>('MJ_BizApps_Tasks: Meeting Attendees');
            if (this.myAttendanceID) {
                if (!await att.Load(this.myAttendanceID)) throw new Error('Attendance record not found');
            } else {
                att.MeetingID = this.NextMeeting.ID;
                att.PersonID = this.personID;
            }
            att.ResponseStatus = attending ? 'Accepted' : 'Declined';
            att.RespondedAt = new Date();
            if (!await att.Save()) throw new Error(att.LatestResult?.CompleteMessage ?? 'RSVP failed');
            this.myAttendanceID = att.ID;
            this.MyRsvp = attending ? 'Expected' : 'Absent';
        } catch (err) {
            this.ErrorMessage = err instanceof Error ? err.message : 'RSVP failed';
        }
        this.IsActing = false;
        this.cdr.detectChanges();
    }

    async OnCompleteAction(item: NeedsYouItem): Promise<void> {
        if (!item.TaskID || this.IsActing) return;
        this.IsActing = true;
        try {
            const md = new Metadata();
            const task = await md.GetEntityObject<mjBizAppsTasksTaskEntity>('MJ_BizApps_Tasks: Tasks');
            if (!await task.Load(item.TaskID)) throw new Error('Task not found');
            task.Status = 'Completed';
            task.CompletedAt = new Date();
            task.PercentComplete = 100;
            if (!await task.Save()) throw new Error(task.LatestResult?.CompleteMessage ?? 'Update failed');
            this.Needs = this.Needs.filter(n => n.Key !== item.Key);
        } catch (err) {
            this.ErrorMessage = err instanceof Error ? err.message : 'Failed to complete';
        }
        this.IsActing = false;
        this.cdr.detectChanges();
    }

    OnOpenBallot(item: NeedsYouItem): void {
        this.ActiveBallotItem = item;
        this.cdr.detectChanges();
    }

    OnCloseBallot(): void {
        this.ActiveBallotItem = null;
        this.cdr.detectChanges();
    }

    OnBallotCast(receiptCode: string): void {
        if (this.ActiveBallotItem) {
            this.Needs = this.Needs.filter(n => n.Key !== this.ActiveBallotItem!.Key);
            this.ActiveBallotItem = null;
        }
        void receiptCode;
        this.cdr.detectChanges();
    }

    OnReadMinutes(item: NeedsYouItem): void {
        this.MinutesReviewMeetingID = item.MeetingID ?? null;
        this.cdr.detectChanges();
    }

    async OnMinutesExited(): Promise<void> {
        this.MinutesReviewMeetingID = null;
        this.cdr.detectChanges();
        await this.Load();
    }

    async OnIntent(committee: MyCommittee, value: 'Yes' | 'No' | 'Undecided'): Promise<void> {
        if (this.IsActing) return;
        this.IsActing = true;
        try {
            const md = new Metadata();
            const membership = await md.GetEntityObject<mjBizAppsCommitteesMembershipEntity>('Committees: Memberships');
            if (!await membership.Load(committee.MembershipID)) throw new Error('Membership not found');
            membership.RenewalIntent = value;
            if (!await membership.Save()) throw new Error(membership.LatestResult?.CompleteMessage ?? 'Save failed');
            committee.RenewalIntent = value;
            committee.EditingIntent = false;
        } catch (err) {
            this.ErrorMessage = err instanceof Error ? err.message : 'Failed to save your answer';
        }
        this.IsActing = false;
        this.cdr.detectChanges();
    }

    IntentAnsweredText(committee: MyCommittee): string {
        switch (committee.RenewalIntent) {
            case 'Yes': return "You've said you'll serve another term.";
            case 'No': return "You've said you won't return next term.";
            default: return "You've answered: undecided for now.";
        }
    }

    OnAddToCalendar(): void {
        const m = this.NextMeeting;
        if (!m) return;
        const dt = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
        const start = new Date(m.StartDateTime);
        const end = m.EndDateTime ? new Date(m.EndDateTime) : new Date(start.getTime() + 3600_000);
        const ics = [
            'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Committees//EN', 'BEGIN:VEVENT',
            `UID:${m.ID}@committees`, `DTSTART:${dt(start)}`, `DTEND:${dt(end)}`,
            `SUMMARY:${m.Name}`, `DESCRIPTION:${m.Committee}`,
            m.VideoJoinURL ? `URL:${m.VideoJoinURL}` : '',
            'END:VEVENT', 'END:VCALENDAR',
        ].filter(Boolean).join('\r\n');
        const blob = new Blob([ics], { type: 'text/calendar' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${m.Name.replace(/[^\w ]/g, '')}.ics`;
        a.click();
        URL.revokeObjectURL(a.href);
    }

    OnJoin(): void {
        OpenExternalUrl(this.NextMeeting?.VideoJoinURL);
    }

    IntentButtons(): Array<'Yes' | 'No' | 'Undecided'> { return ['Yes', 'No', 'Undecided']; }

    SealNote(item: NeedsYouItem): string {
        return item.Sealed ? 'Your choice is protected according to election secrecy rules' : '';
    }
}
