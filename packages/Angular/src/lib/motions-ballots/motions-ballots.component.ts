import { Component, ChangeDetectionStrategy, ChangeDetectorRef, OnInit, inject } from '@angular/core';
import { Metadata, RunView } from '@memberjunction/core';
import { RegisterClass, UUIDsEqual } from '@memberjunction/global';
import { BaseResourceComponent } from '@memberjunction/ng-shared';
import { ResourceData } from '@memberjunction/core-entities';
import {
    MotionService,
    type MotionRegisterData,
    type MotionRegisterRow,
    type MotionVoteTally,
} from '@mj-biz-apps/committees-core';
import { CommitteesLookupEngine } from '@mj-biz-apps/committees-core/lookup';
import { VotingUpdateElectionOperation } from '@mj-biz-apps/voting-entities';
import { CommitteePermissionHelper } from '../shared/committee-permission-helper';
import { StatusBadgeTone } from '../command-center/status-badge';

/** Strongly-typed KPI summary tile descriptor for `MotionsBallotsComponent`. */
export interface MotionsBallotsStatTile {
    Key: 'open' | 'decided' | 'closed' | 'total';
    Label: string;
    Value: number;
    FormattedDelta: string;
    IconName: string;
    IconTone: StatusBadgeTone;
    BadgeText: string | null;
    BadgeTone: StatusBadgeTone | null;
}

/** Strongly-typed voter status badge descriptor for `<mj-badge>`. */
export interface VoterBadgeDescriptor {
    Tone: StatusBadgeTone;
    Label: string;
    Icon: string | null;
}

interface ElectionRow {
    ID: string;
    CommitteeID: string;
    Committee: string;
    MotionID: string;
    OpensAt: Date;
    ClosesAt: Date;
    ClosedAt: Date | null;
    ThresholdType: 'SimpleMajority' | 'TwoThirds' | 'Unanimous';
    IsSealed: boolean;
    Status: string;
    ResultNotes: string | null;
    __mj_CreatedAt: Date;
}

interface RawElectionQueryRow {
    ID: string;
    Name: string;
    Status: string;
    SecrecyMode: string;
    OpensAt: string | null;
    ClosesAt: string | null;
    __mj_CreatedAt: string;
}

interface RawMotionElectionLinkRow {
    ID: string;
    CommitteeID: string | null;
    Committee: string | null;
    Name: string;
    Description: string | null;
    VotingElectionID: string | null;
}

interface TermRow { ID: string; ParentID: string; Status: string; }
interface RoleRow { ID: string; IsVotingRole: boolean; }
interface MembershipFullRow { ID: string; PersonID: string; Person: string; Role: string; RoleID: string; TermID: string; Status: string; }
interface EligibleVoterRow { ElectionID: string; PersonID: string; HasVoted?: boolean; Status?: string; }

export interface BallotVoterChip {
    MembershipID: string;
    PersonName: string;
    RoleName: string;
    IsVoting: boolean;
    HasVoted: boolean;
    VotedAt: Date | null;
}

export interface BallotAuditEvent {
    Kind: 'system' | 'vote';
    Text: string;
    When: Date | null;
    IsScheduled: boolean;
}

interface DisplayRollCallEntry {
    MembershipID: string;
    PersonName: string;
    VoteValue: string | null;
    VoteNotes: string | null;
}

export interface BallotCountdown {
    IsOverdue: boolean;
    DaysRemaining: number;
}

export interface OutcomeForecast {
    RequiredYes: number;
}

export interface BallotView {
    Ballot: ElectionRow;
    MotionTitle: string;
    MotionText: string | null;
    OpenedByName: string | null;
    VotingMemberCount: number;
    Tally: MotionVoteTally;
    Forecast: OutcomeForecast;
    Countdown: BallotCountdown;
    Sealed: boolean;
    Voters: BallotVoterChip[];
    Audit: BallotAuditEvent[];
    MyElectionID: string | null;
}

export function LoadMotionsBallots(): void { }

/**
 * Staff Motions & Ballots workspace powered by `MotionService` and `MJ_BizApps_Voting: Elections`
 * (using `<mj-voting-explorer-ballot>` for vote casting, zero legacy `Ballots`/`Votes` queries).
 */
@Component({
    standalone: false,
    selector: 'committees-motions-ballots',
    templateUrl: './motions-ballots.component.html',
    styleUrls: ['../command-center/command-center-shared.css', './motions-ballots.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
@RegisterClass(BaseResourceComponent, 'MotionsBallotsComponent')
export class MotionsBallotsComponent extends BaseResourceComponent implements OnInit {
    IsLoading = true;
    ErrorMessage = '';
    SearchText = '';

    OpenBallots: BallotView[] = [];
    ClosedBallotCount = 0;
    Register: MotionRegisterData = { Rows: [], MembershipsByID: new Map(), ElectionsByID: new Map() };
    private ballotCommitteeByMotion = new Map<string, { CommitteeID: string; Name: string }>();
    private sealedByMotion = new Map<string, boolean>();
    ExpandedMotionID: string | null = null;
    ExpandedRollCall: DisplayRollCallEntry[] = [];
    ActiveBallotElectionID: string | null = null;

    ShowNewBallotDialog = false;
    IsActing = false;
    ExtendTarget: BallotView | null = null;
    DecidedThisQuarter = 0;

    CloseTarget: BallotView | null = null;
    RemindResults = new Map<string, string>();
    RemindingBallotID: string | null = null;

    private readonly cdr = inject(ChangeDetectorRef);
    private readonly motionService = new MotionService();

    async GetResourceDisplayName(_data: ResourceData): Promise<string> { return 'Motions & Ballots'; }
    async GetResourceIconClass(_data: ResourceData): Promise<string> { return 'fa-solid fa-gavel'; }

    async ngOnInit(): Promise<void> {
        queueMicrotask(() => this.NotifyLoadStarted());
        await this.Load();
        this.NotifyLoadComplete();
    }

    async Load(): Promise<void> {
        this.IsLoading = true;
        this.ErrorMessage = '';
        this.cdr.detectChanges();
        try {
            await CommitteesLookupEngine.Instance.Config();
            const rv = new RunView();
            const [register, batchResults, currentPersonID] = await Promise.all([
                this.motionService.GetRegister(),
                rv.RunViews([
                    {
                        EntityName: 'Committees: Motions',
                        ExtraFilter: 'VotingElectionID IS NOT NULL',
                        Fields: ['ID', 'CommitteeID', 'Committee', 'Name', 'Description', 'VotingElectionID'],
                        ResultType: 'simple',
                    },
                    {
                        EntityName: 'Committees: Terms',
                        Fields: ['ID', 'ParentID', 'Status'],
                        ResultType: 'simple',
                    },
                    {
                        EntityName: 'Committees: Memberships',
                        ExtraFilter: "Status = 'Active'",
                        Fields: ['ID', 'PersonID', 'Person', 'Role', 'RoleID', 'TermID', 'Status'],
                        ResultType: 'simple',
                    },
                ]),
                CommitteePermissionHelper.GetCurrentPersonID(),
            ]);

            const [motionsResult, termsResult, membershipsResult] = batchResults;
            const linkedMotions: RawMotionElectionLinkRow[] = motionsResult.Success
                ? (motionsResult.Results as RawMotionElectionLinkRow[])
                : [];
            const electionIDs = [...new Set(linkedMotions.map(m => m.VotingElectionID).filter((id): id is string => Boolean(id)))];

            let elections: RawElectionQueryRow[] = [];
            let eligibleVoters: EligibleVoterRow[] = [];
            if (electionIDs.length > 0) {
                const filterIds = electionIDs.map(id => `'${id}'`).join(',');
                const [elRes, evRes] = await rv.RunViews([
                    {
                        EntityName: 'MJ_BizApps_Voting: Elections',
                        ExtraFilter: `ID IN (${filterIds})`,
                        Fields: ['ID', 'Name', 'Status', 'SecrecyMode', 'OpensAt', 'ClosesAt', '__mj_CreatedAt'],
                        OrderBy: 'ClosesAt ASC',
                        ResultType: 'simple',
                    },
                    {
                        EntityName: 'MJ_BizApps_Voting: Eligible Voters',
                        ExtraFilter: `ElectionID IN (${filterIds})`,
                        Fields: ['ElectionID', 'PersonID', 'HasVoted'],
                        ResultType: 'simple',
                    },
                ]);
                elections = elRes.Success ? (elRes.Results as RawElectionQueryRow[]) : [];
                eligibleVoters = evRes.Success ? (evRes.Results as EligibleVoterRow[]) : [];
            }

            const roles: RoleRow[] = CommitteesLookupEngine.Instance.Roles
                .map(r => ({ ID: r.ID, IsVotingRole: r.IsVotingRole }));

            this.assemble(
                register,
                linkedMotions,
                elections,
                eligibleVoters,
                (termsResult.Success ? termsResult.Results : []) as TermRow[],
                (membershipsResult.Success ? membershipsResult.Results : []) as MembershipFullRow[],
                roles,
                currentPersonID?.toLowerCase() ?? null,
            );
        } catch (err) {
            this.ErrorMessage = err instanceof Error ? err.message : 'Failed to load motions and ballots';
        }
        this.IsLoading = false;
        this.cdr.detectChanges();
    }

    private assemble(
        register: MotionRegisterData,
        linkedMotions: RawMotionElectionLinkRow[],
        elections: RawElectionQueryRow[],
        eligibleVoters: EligibleVoterRow[],
        terms: TermRow[],
        memberships: MembershipFullRow[],
        roles: RoleRow[],
        myPersonID: string | null,
    ): void {
        this.Register = register;
        const votingRoleIDs = new Set(roles.filter(r => r.IsVotingRole).map(r => r.ID.toLowerCase()));
        const activeTermsByCommittee = new Map<string, Set<string>>();
        for (const t of terms.filter(t => t.Status === 'Active')) {
            const key = t.ParentID.toLowerCase();
            const set = activeTermsByCommittee.get(key) ?? new Set<string>();
            set.add(t.ID.toLowerCase());
            activeTermsByCommittee.set(key, set);
        }

        const motionByElection = new Map<string, RawMotionElectionLinkRow>();
        this.ballotCommitteeByMotion.clear();
        this.sealedByMotion.clear();
        for (const m of linkedMotions) {
            if (!m.VotingElectionID) continue;
            motionByElection.set(m.VotingElectionID.toLowerCase(), m);
            if (m.CommitteeID) {
                this.ballotCommitteeByMotion.set(m.ID.toLowerCase(), {
                    CommitteeID: m.CommitteeID,
                    Name: m.Committee ?? 'Committee',
                });
            }
        }

        const open: BallotView[] = [];
        let closed = 0;
        const now = new Date();

        for (const el of elections) {
            const motion = motionByElection.get(el.ID.toLowerCase());
            if (!motion || !motion.CommitteeID) continue;
            const sealed = el.SecrecyMode !== 'Open';
            this.sealedByMotion.set(motion.ID.toLowerCase(), sealed);

            if (el.Status === 'Closed' || el.Status === 'Certified') {
                closed++;
                continue;
            }
            if (el.Status !== 'Open') continue;

            const termIDs = activeTermsByCommittee.get(motion.CommitteeID.toLowerCase()) ?? new Set<string>();
            const committeeMembers = memberships.filter(m => termIDs.has(m.TermID.toLowerCase()));
            const votingMembers = committeeMembers.filter(m => votingRoleIDs.has(m.RoleID.toLowerCase()));
            const votersForElection = eligibleVoters.filter(ev => ev.ElectionID.toLowerCase() === el.ID.toLowerCase());
            const votedPersonIds = new Set(
                votersForElection.filter(ev => ev.HasVoted).map(ev => ev.PersonID.toLowerCase())
            );
            const castCount = votedPersonIds.size;
            const closesAt = el.ClosesAt ? new Date(el.ClosesAt) : new Date(now.getTime() + 7 * 86_400_000);
            const msRemaining = closesAt.getTime() - now.getTime();

            const voters: BallotVoterChip[] = committeeMembers.map(m => ({
                MembershipID: m.ID,
                PersonName: m.Person,
                RoleName: m.Role,
                IsVoting: votingRoleIDs.has(m.RoleID.toLowerCase()),
                HasVoted: votedPersonIds.has(m.PersonID.toLowerCase()),
                VotedAt: null,
            })).sort((a, b) => Number(b.IsVoting) - Number(a.IsVoting));

            const iAmEligibleNotVoted = Boolean(
                myPersonID &&
                votersForElection.some(ev => ev.PersonID.toLowerCase() === myPersonID && !ev.HasVoted)
            );

            const ballotRow: ElectionRow = {
                ID: el.ID,
                CommitteeID: motion.CommitteeID,
                Committee: motion.Committee ?? 'Committee',
                MotionID: motion.ID,
                OpensAt: el.OpensAt ? new Date(el.OpensAt) : new Date(el.__mj_CreatedAt),
                ClosesAt: closesAt,
                ClosedAt: null,
                ThresholdType: 'SimpleMajority',
                IsSealed: sealed,
                Status: el.Status,
                ResultNotes: null,
                __mj_CreatedAt: new Date(el.__mj_CreatedAt),
            };

            open.push({
                Ballot: ballotRow,
                MotionTitle: motion.Name,
                MotionText: motion.Description,
                OpenedByName: null,
                VotingMemberCount: votingMembers.length,
                Tally: {
                    Yes: 0,
                    No: 0,
                    Abstain: 0,
                    Cast: castCount,
                    Outstanding: Math.max(0, votingMembers.length - castCount),
                },
                Forecast: { RequiredYes: Math.floor(votingMembers.length / 2) + 1 },
                Countdown: {
                    IsOverdue: msRemaining <= 0,
                    DaysRemaining: Math.max(0, Math.ceil(msRemaining / 86_400_000)),
                },
                Sealed: sealed,
                Voters: voters,
                Audit: [
                    {
                        Kind: 'system',
                        IsScheduled: false,
                        When: ballotRow.OpensAt,
                        Text: `Election opened (${el.SecrecyMode})`,
                    },
                    {
                        Kind: 'system',
                        IsScheduled: true,
                        When: closesAt,
                        Text: 'Scheduled close',
                    },
                ],
                MyElectionID: iAmEligibleNotVoted ? el.ID : null,
            });
        }

        this.OpenBallots = open;
        this.ClosedBallotCount = closed;
        this.DecidedThisQuarter = this.countDecidedThisQuarter(register.Rows);
    }

    private countDecidedThisQuarter(rows: MotionRegisterRow[]): number {
        const now = new Date();
        const qStart = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1);
        return rows.filter(r => r.Result !== 'Pending' && r.MeetingDate != null && r.MeetingDate >= qStart).length;
    }

    get FilteredRows(): MotionRegisterRow[] {
        const q = this.SearchText.trim().toLowerCase();
        if (!q) return this.Register.Rows;
        return this.Register.Rows.filter(r =>
            r.Name.toLowerCase().includes(q)
            || (this.CommitteeNameFor(r) ?? '').toLowerCase().includes(q)
            || (r.MovedByName ?? '').toLowerCase().includes(q));
    }

    CommitteeNameFor(row: MotionRegisterRow): string | null {
        return row.CommitteeName ?? this.ballotCommitteeByMotion.get(row.MotionID.toLowerCase())?.Name ?? null;
    }

    IsSealedRow(row: MotionRegisterRow): boolean {
        return this.sealedByMotion.get(row.MotionID.toLowerCase()) ?? false;
    }

    async ToggleRollCall(row: MotionRegisterRow): Promise<void> {
        if (UUIDsEqual(this.ExpandedMotionID, row.MotionID)) {
            this.ExpandedMotionID = null;
            this.ExpandedRollCall = [];
            return;
        }
        this.ExpandedMotionID = row.MotionID;
        const rollCall = await this.motionService.GetMotionRollCall(row.MotionID, undefined, Metadata.Provider);
        const nameByPerson = new Map<string, string>();
        for (const m of this.Register.MembershipsByID.values()) {
            nameByPerson.set(m.PersonID.toLowerCase(), m.Person);
        }
        this.ExpandedRollCall = rollCall.Success && rollCall.Contests?.length
            ? rollCall.Contests.flatMap(c =>
                c.Entries.map(e => ({
                    MembershipID: e.PersonID,
                    PersonName: nameByPerson.get(e.PersonID.toLowerCase()) ?? e.PersonID,
                    VoteValue: e.Abstain ? 'Abstain' : (e.HasVoted ? `${e.Selections.length} selection(s)` : null),
                    VoteNotes: null,
                }))
            )
            : [];
        this.cdr.detectChanges();
    }

    TallyLabel(t: MotionVoteTally | null): string {
        return t ? `${t.Yes}-${t.No}-${t.Abstain}` : '—';
    }

    ResultTone(result: string): StatusBadgeTone {
        switch (result) {
            case 'Passed': return 'success';
            case 'Failed': return 'error';
            case 'Pending': return 'warning';
            default: return 'neutral';
        }
    }

    get BallotSummaryTiles(): MotionsBallotsStatTile[] {
        return [
            {
                Key: 'open',
                Label: 'Open e-ballots',
                Value: this.OpenBallots.length,
                FormattedDelta: this.OpenBallots.length > 0 ? 'voting active' : 'none open',
                IconName: 'activity',
                IconTone: this.OpenBallots.length > 0 ? 'info' : 'neutral',
                BadgeText: this.OpenBallots.length > 0 ? 'Active' : null,
                BadgeTone: this.OpenBallots.length > 0 ? 'info' : null,
            },
            {
                Key: 'decided',
                Label: 'Decided this quarter',
                Value: this.DecidedThisQuarter,
                FormattedDelta: 'motions resolved',
                IconName: 'check',
                IconTone: 'success',
                BadgeText: null,
                BadgeTone: null,
            },
            {
                Key: 'closed',
                Label: 'Closed ballots',
                Value: this.ClosedBallotCount,
                FormattedDelta: 'certified or closed',
                IconName: 'circle',
                IconTone: 'neutral',
                BadgeText: null,
                BadgeTone: null,
            },
            {
                Key: 'total',
                Label: 'Motion register',
                Value: this.Register.Rows.length,
                FormattedDelta: 'recorded motions',
                IconName: 'chart-line',
                IconTone: 'neutral',
                BadgeText: null,
                BadgeTone: null,
            },
        ];
    }

    ParticipationPercent(view: BallotView): number {
        return view.VotingMemberCount > 0
            ? Math.round((view.Tally.Cast / view.VotingMemberCount) * 100)
            : 0;
    }

    VoterStatusBadge(voter: BallotVoterChip): VoterBadgeDescriptor {
        if (!voter.IsVoting) {
            return { Tone: 'neutral', Label: 'Observer', Icon: null };
        }
        if (voter.HasVoted) {
            return { Tone: 'success', Label: 'Voted', Icon: 'check' };
        }
        return { Tone: 'warning', Label: 'Not yet voted', Icon: null };
    }

    ThresholdLabel(t: 'SimpleMajority' | 'TwoThirds' | 'Unanimous'): string {
        switch (t) {
            case 'SimpleMajority': return 'simple majority';
            case 'TwoThirds': return '2/3 of voting members';
            case 'Unanimous': return 'unanimous';
        }
    }

    OpenMyBallot(view: BallotView): void {
        this.ActiveBallotElectionID = view.Ballot.ID;
        this.cdr.detectChanges();
    }

    OnBallotCast(): void {
        this.ActiveBallotElectionID = null;
        void this.Load();
    }

    ConfirmExtend(view: BallotView, value: string): void {
        if (!value) return;
        const newClose = new Date(value);
        if (isNaN(newClose.getTime()) || newClose <= new Date()) {
            this.ErrorMessage = 'New close must be a future date/time';
            this.cdr.detectChanges();
            return;
        }
        this.ExtendTarget = null;
        void this.OnExtendDeadline(view, newClose);
    }

    async OnExtendDeadline(view: BallotView, newClose: Date): Promise<void> {
        if (this.IsActing) return;
        this.IsActing = true;
        try {
            const res = await new VotingUpdateElectionOperation().Execute(
                { ElectionID: view.Ballot.ID, ClosesAt: newClose.toISOString() },
                { provider: Metadata.Provider }
            );
            if (!res.Success || !res.Output?.Success) {
                throw new Error(res.Output?.Message ?? res.ErrorMessage ?? 'Extend failed');
            }
            await this.Load();
        } catch (err) {
            this.ErrorMessage = err instanceof Error ? err.message : 'Failed to extend deadline';
            this.cdr.detectChanges();
        }
        this.IsActing = false;
    }

    OnCloseBallot(view: BallotView): void {
        this.CloseTarget = view;
        this.cdr.detectChanges();
    }

    async OnCloseDialogExited(changed: boolean): Promise<void> {
        this.CloseTarget = null;
        this.cdr.detectChanges();
        if (changed) await this.Load();
    }

    OnRemind(view: BallotView): void {
        const pending = view.Voters.filter(v => v.IsVoting && !v.HasVoted).length;
        this.RemindResults.set(
            view.Ballot.ID,
            pending === 0
                ? 'Everyone has voted — nothing to remind.'
                : `${pending} voting member(s) pending; manage notifications in Voting distributions.`
        );
        this.cdr.detectChanges();
    }

    OnNewBallotClosed(created: boolean): void {
        this.ShowNewBallotDialog = false;
        if (created) void this.Load();
        else this.cdr.detectChanges();
    }
}
