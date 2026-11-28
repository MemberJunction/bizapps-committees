import { describe, it, expect } from 'vitest';
import { type IMetadataProvider, type UserInfo } from '@memberjunction/core';
import type { VotingCreateElectionInput } from '@mj-biz-apps/voting-entities';
import type { mjBizAppsCommitteesMotionEntity } from '@mj-biz-apps/committees-entities';
import {
    MotionService,
    type MotionRow,
    type MeetingRefRow,
    type MembershipRefRow,
    type VotingElectionSummaryRow,
} from '../MotionService.js';

const MOTION_ID = '10000000-0000-4000-8000-000000000001';
const COMMITTEE_ID = '20000000-0000-4000-8000-000000000001';
const TERM_ID = '30000000-0000-4000-8000-000000000001';
const MEETING_ID = '40000000-0000-4000-8000-000000000001';
const ELECTION_ID = '50000000-0000-4000-8000-000000000001';
const CONTEST_ID = '60000000-0000-4000-8000-000000000001';
const OPT_YES_ID = '70000000-0000-4000-8000-000000000001';
const OPT_NO_ID = '70000000-0000-4000-8000-000000000002';
const ROLE_CHAIR_ID = '80000000-0000-4000-8000-000000000001';
const ROLE_MEMBER_ID = '80000000-0000-4000-8000-000000000002';

const MEETINGS: MeetingRefRow[] = [
    { ID: MEETING_ID, CommitteeID: COMMITTEE_ID, Committee: 'Board of Directors', Name: 'Q4 2025 Meeting', StartDateTime: new Date('2025-10-15T18:00:00Z') },
];

const MEMBERSHIPS: MembershipRefRow[] = [
    { ID: 'MEM-1', PersonID: 'P1', Person: 'Sarah Chen', Role: 'Member' },
    { ID: 'MEM-2', PersonID: 'P2', Person: "Catherine O'Brien", Role: 'Member' },
    { ID: 'MEM-3', PersonID: 'P3', Person: 'Christopher Lee', Role: 'Member' },
];

function motion(overrides: Partial<MotionRow>): MotionRow {
    return {
        ID: MOTION_ID,
        CommitteeID: COMMITTEE_ID,
        MeetingID: MEETING_ID,
        AgendaItemID: null,
        VotingElectionID: null,
        Name: 'Approve 2026 Annual Budget',
        Description: 'Approve operating budget for FY2026',
        MovedByMembershipID: 'MEM-1',
        SecondedByMembershipID: 'MEM-2',
        Result: 'Passed',
        ResultSummary: null,
        YesCount: null,
        NoCount: null,
        AbstainCount: null,
        Notes: null,
        __mj_CreatedAt: new Date('2025-10-15T19:00:00Z'),
        ...overrides,
    };
}

describe('MotionService.BuildRegister (C4)', () => {
    it('joins Tasks meeting, committee, people, and BizApps Voting election metadata case-insensitively', () => {
        const elections: VotingElectionSummaryRow[] = [
            { ID: ELECTION_ID, Name: 'Budget Vote', Status: 'Open', SecrecyMode: 'Confidential', ClosesAt: null },
        ];
        const data = MotionService.BuildRegister(
            [motion({ MovedByMembershipID: 'mem-1', MeetingID: MEETING_ID.toLowerCase(), VotingElectionID: ELECTION_ID.toLowerCase() })],
            MEETINGS,
            MEMBERSHIPS,
            elections,
            new Map([[COMMITTEE_ID.toLowerCase(), 'Board of Directors']])
        );
        const row = data.Rows[0];
        expect(row.CommitteeID).toBe(COMMITTEE_ID);
        expect(row.CommitteeName).toBe('Board of Directors');
        expect(row.MeetingTitle).toBe('Q4 2025 Meeting');
        expect(row.MovedByName).toBe('Sarah Chen');
        expect(row.SecondedByName).toBe("Catherine O'Brien");
        expect(row.IsBallotMotion).toBe(false);
        expect(row.VotingElectionID).toBe(ELECTION_ID.toLowerCase());
        expect(row.ElectionStatus).toBe('Open');
        expect(row.SecrecyMode).toBe('Confidential');
    });

    it('meeting-less motions are e-ballot motions that still retain direct Motion.CommitteeID', () => {
        const data = MotionService.BuildRegister(
            [motion({ MeetingID: null, CommitteeID: COMMITTEE_ID })],
            MEETINGS,
            MEMBERSHIPS,
            [],
            new Map([[COMMITTEE_ID.toLowerCase(), 'Board of Directors']])
        );
        expect(data.Rows[0].IsBallotMotion).toBe(true);
        expect(data.Rows[0].MeetingDate).toBeNull();
        expect(data.Rows[0].CommitteeID).toBe(COMMITTEE_ID);
        expect(data.Rows[0].CommitteeName).toBe('Board of Directors');
    });

    it('uses stamped Yes/No/Abstain counts for Tally and returns null when unstamped', () => {
        const stamped = MotionService.BuildRegister([motion({ YesCount: 5, NoCount: 1, AbstainCount: 2 })], MEETINGS, MEMBERSHIPS);
        expect(stamped.Rows[0].Tally).toEqual({ Yes: 5, No: 1, Abstain: 2, Cast: 8, Outstanding: 0 });

        const unstamped = MotionService.BuildRegister([motion({})], MEETINGS, MEMBERSHIPS);
        expect(unstamped.Rows[0].Tally).toBeNull();
    });
});

describe('MotionService.BuildCreateMotionElectionInput', () => {
    it('builds Voting.CreateElection payload for motion with Motion + Committee anchors, entity-query eligibility, and secrecy mode', () => {
        const input = MotionService.BuildCreateMotionElectionInput({
            MotionID: MOTION_ID,
            CommitteeID: COMMITTEE_ID,
            ActiveTermID: TERM_ID,
            Name: 'Approve FY26 Charter',
            Description: 'Motion to adopt updated committee charter',
            ElectionTypeCode: 'motion',
            SecrecyMode: 'Secret',
            Threshold: 'TwoThirds',
            VotingRoleIDs: [ROLE_CHAIR_ID, ROLE_MEMBER_ID],
            ClosesAt: '2026-12-15T23:59:59Z',
        });

        expect(input.ElectionTypeCode).toBe('motion');
        expect(input.SecrecyMode).toBe('Secret');
        expect(input.ResultsTiming).toBe('AfterClose');
        expect(input.Anchors).toEqual([
            { EntityName: 'Committees: Motions', RecordID: MOTION_ID, IsPrimary: true },
            { EntityName: 'Committees: Committees', RecordID: COMMITTEE_ID },
        ]);
        expect(input.EligibilitySource).toEqual({
            Code: 'entity-query',
            Settings: {
                EntityName: 'Committees: Memberships',
                ExtraFilter: `TermID = '${TERM_ID}' AND Status = 'Active' AND RoleID IN ('${ROLE_CHAIR_ID}','${ROLE_MEMBER_ID}')`,
                PersonIDField: 'PersonID',
            },
        });
        expect(input.Contests).toEqual([
            {
                Name: 'Approve FY26 Charter',
                Description: 'Motion to adopt updated committee charter',
                Kind: 'Motion',
                Seats: 1,
                TallyMethodCode: 'majority',
                Threshold: 'TwoThirds',
                AllowAbstain: true,
            },
        ]);
    });

    it('supports Open parliamentary roll-call secrecy and board-election officer contests', () => {
        const openMotion = MotionService.BuildCreateMotionElectionInput({
            MotionID: MOTION_ID,
            CommitteeID: COMMITTEE_ID,
            ActiveTermID: TERM_ID,
            Name: 'Roll Call Motion',
            SecrecyMode: 'Open',
        });
        expect(openMotion.SecrecyMode).toBe('Open');
        expect(openMotion.ResultsTiming).toBe('Live');

        const officerElection = MotionService.BuildCreateMotionElectionInput({
            MotionID: MOTION_ID,
            CommitteeID: COMMITTEE_ID,
            ActiveTermID: TERM_ID,
            Name: 'Elect 2027 Committee Chair',
            ElectionTypeCode: 'board-election',
            SecrecyMode: 'Confidential',
            Seats: 1,
            CandidateOptions: [
                { Label: 'Alice Smith', CandidatePersonID: 'P1' },
                { Label: 'Bob Jones', CandidatePersonID: 'P2' },
            ],
        });
        expect(officerElection.ElectionTypeCode).toBe('board-election');
        expect(officerElection.Contests[0].Kind).toBe('Office');
        expect(officerElection.Contests[0].TallyMethodCode).toBe('plurality');
        expect(officerElection.Contests[0].Options).toHaveLength(2);
    });

    it('rejects non-UUID IDs before constructing SQL filters', () => {
        expect(() =>
            MotionService.BuildCreateMotionElectionInput({
                MotionID: "bad'; DROP TABLE Motion--",
                CommitteeID: COMMITTEE_ID,
                ActiveTermID: TERM_ID,
                Name: 'Invalid',
            })
        ).toThrow(/valid UUID/);
    });
});

describe('MotionService.LaunchMotionVote & SyncMotionResultsFromVoting', () => {
    it('launches Voting.CreateElection, persists Motion.VotingElectionID, and syncs tallies from Voting.GetResults', async () => {
        let savedMotionRecord: Record<string, unknown> | null = null;
        const motionEntity = {
            ID: MOTION_ID,
            CommitteeID: COMMITTEE_ID,
            MeetingID: MEETING_ID,
            Name: 'Approve Policy',
            Description: 'Adopt policy v2',
            VotingElectionID: null as string | null,
            Result: 'Pending',
            YesCount: null as number | null,
            NoCount: null as number | null,
            AbstainCount: null as number | null,
            ResultSummary: null as string | null,
            LatestResult: { Message: '' },
            Load: async (id: string) => id === MOTION_ID,
            Save: async () => {
                savedMotionRecord = {
                    ID: motionEntity.ID,
                    VotingElectionID: motionEntity.VotingElectionID,
                    Result: motionEntity.Result,
                    YesCount: motionEntity.YesCount,
                    NoCount: motionEntity.NoCount,
                    AbstainCount: motionEntity.AbstainCount,
                };
                return true;
            },
        };

        const provider: Partial<IMetadataProvider> & {
            RunView: (p: { EntityName: string }) => Promise<{ Success: boolean; Results: unknown[] }>;
            RunViews: (queries: Array<{ EntityName: string }>) => Promise<Array<{ Success: boolean; Results: unknown[] }>>;
        } = {
            CurrentUser: { ID: 'user-1' } as UserInfo,
            EntityByName: () => ({ GetUserPermisions: () => ({ CanRead: true }) }) as ReturnType<IMetadataProvider['EntityByName']>,
            GetEntityObject: (async () => motionEntity) as NonNullable<IMetadataProvider['GetEntityObject']>,
            RunView: async (p: { EntityName: string }) => {
                if (p.EntityName === 'Committees: Terms') {
                    return { Success: true, Results: [{ ID: TERM_ID, StartedAt: '2026-01-01' }] };
                }
                if (p.EntityName === 'MJ_BizApps_Voting: Contest Options') {
                    return {
                        Success: true,
                        Results: [
                            { ID: OPT_YES_ID, Label: 'Yes', Sequence: 1 },
                            { ID: OPT_NO_ID, Label: 'No', Sequence: 2 },
                        ],
                    };
                }
                return { Success: true, Results: [] };
            },
            RunViews: async (queries: Array<{ EntityName: string }>) =>
                queries.map(q => {
                    if (q.EntityName === 'Committees: Roles') {
                        return { Success: true, Results: [{ ID: ROLE_CHAIR_ID, Name: 'Chair', IsVotingRole: true, IsOfficer: true }] };
                    }
                    return { Success: true, Results: [] };
                }),
        };

        let capturedInput: VotingCreateElectionInput | null = null;
        const service = new MotionService({
            createElection: async (input) => {
                capturedInput = input;
                return { Success: true, ElectionID: ELECTION_ID };
            },
            getResults: async () => ({
                Success: true,
                Output: {
                    Success: true,
                    Visible: true,
                    IsFinal: true,
                    BallotCount: 7,
                    Contests: [
                        {
                            ContestID: CONTEST_ID,
                            Outcome: 'Passed',
                            VotesCast: 7,
                            Abstentions: 1,
                            Options: [
                                { OptionID: OPT_YES_ID, Votes: 5, Position: 1, Outcome: 'Elected' },
                                { OptionID: OPT_NO_ID, Votes: 1, Position: 2, Outcome: 'Defeated' },
                            ],
                        },
                    ],
                },
            }),
        });

        const launchRes = await service.LaunchMotionVote(
            { MotionID: MOTION_ID, TermID: TERM_ID, SecrecyMode: 'Confidential', Threshold: 'Majority' },
            { ID: 'user-1' } as UserInfo,
            provider as IMetadataProvider
        );

        expect(launchRes.Success).toBe(true);
        expect(launchRes.ElectionID).toBe(ELECTION_ID);
        expect(motionEntity.VotingElectionID).toBe(ELECTION_ID);
        expect(capturedInput).not.toBeNull();

        const syncRes = await service.SyncMotionResultsFromVoting(
            MOTION_ID,
            { ID: 'user-1' } as UserInfo,
            provider as IMetadataProvider
        );

        expect(syncRes.Success).toBe(true);
        expect(syncRes.Synced).toBe(true);
        expect(syncRes.Result).toBe('Passed');
        expect(syncRes.YesCount).toBe(5);
        expect(syncRes.NoCount).toBe(1);
        expect(syncRes.AbstainCount).toBe(1);
        expect(savedMotionRecord).toEqual({
            ID: MOTION_ID,
            VotingElectionID: ELECTION_ID,
            Result: 'Passed',
            YesCount: 5,
            NoCount: 1,
            AbstainCount: 1,
        });
    });
});
