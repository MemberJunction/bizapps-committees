import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RunView, UserInfo, type IMetadataProvider, type RunViewParams, type RunViewResult } from '@memberjunction/core';

const BALLOT_ID = '3b000000-0000-4000-8000-00000000003b';
const PERSON_ID = '0c000000-0000-4000-8000-00000000000c';
const USER_ID = '0d000000-0000-4000-8000-00000000000d';
const VOTING_ROLE_ID = '1c000000-0000-4000-8000-00000000001c';
const TERM_ID = '1b000000-0000-4000-8000-00000000001b';

const resolverProviders: IMetadataProvider[] = [];
vi.mock('@mj-biz-apps/common-entities', () => ({
    ResolveUserIDsForPeople: async (_ids: string[], provider: IMetadataProvider) => {
        resolverProviders.push(provider);
        return new Map([[PERSON_ID, USER_ID]]);
    },
}));
const engineProviders: Array<IMetadataProvider | undefined> = [];
vi.mock('@mj-biz-apps/committees-core', () => ({
    CommitteesLookupEngine: {
        Instance: {
            Config: async (_force: boolean, _user: UserInfo, provider?: IMetadataProvider) => {
                engineProviders.push(provider);
            },
            Roles: [{ ID: VOTING_ROLE_ID, IsVotingRole: true }],
        },
    },
}));

const { BallotReminderService } = await import('../BallotReminderService.js');

function ok(rows: object[]): RunViewResult {
    return { Success: true, Results: rows, RowCount: rows.length, TotalRowCount: rows.length, ExecutionTime: 0, ErrorMessage: '', UserViewRunID: '' };
}

function rowsOf(p: RunViewParams): object[] {
    switch (p.EntityName) {
        case 'Committees: Ballots':
            return [{ ID: BALLOT_ID, CommitteeID: 'c', Committee: 'Finance', MotionID: 'm', Motion: 'Budget', ClosesAt: '2026-12-01', Status: 'Open' }];
        case 'Committees: Terms':
            return [{ ID: TERM_ID, CommitteeID: 'c', Status: 'Active' }];
        case 'Committees: Memberships':
            return [{ ID: 'ms', TermID: TERM_ID, PersonID: PERSON_ID, Person: 'Pat', RoleID: VOTING_ROLE_ID }];
        default:
            return [];
    }
}

/** A notification as the service fills and saves it. */
interface FakeNotification {
    UserID: string;
    Title: string;
    Message: string;
    Unread: boolean;
    Save: () => Promise<boolean>;
}

const notifications: FakeNotification[] = [];
const requestProvider = {
    GetEntityObject: async () => {
        const n: FakeNotification = { UserID: '', Title: '', Message: '', Unread: false, Save: async () => true };
        notifications.push(n);
        return n;
    },
} as object as IMetadataProvider;
const viewProviders: IMetadataProvider[] = [];

beforeEach(() => {
    resolverProviders.length = 0;
    engineProviders.length = 0;
    viewProviders.length = 0;
    notifications.length = 0;
    vi.restoreAllMocks();
    vi.spyOn(RunView, 'FromMetadataProvider').mockImplementation((provider: IMetadataProvider) => {
        viewProviders.push(provider);
        return {
            RunView: async (p: RunViewParams) => ok(rowsOf(p)),
            RunViews: async (ps: RunViewParams[]) => ps.map((p) => ok(rowsOf(p))),
        } as object as RunView;
    });
});

describe('BallotReminderService (F25: the request provider, not Metadata.Provider)', () => {
    it('reads, resolves users and writes notifications on the provider it was given', async () => {
        const result = await new BallotReminderService(requestProvider).RemindNonVoters(BALLOT_ID, new UserInfo(null, { ID: 'caller', UserRoles: [] }));
        expect(result.Success).toBe(true);
        expect(result.RemindedCount).toBe(1);
        expect(resolverProviders).toEqual([requestProvider]);
        expect(engineProviders).toEqual([requestProvider]);
        expect(viewProviders.length).toBeGreaterThan(0);
        expect(viewProviders.every((p) => p === requestProvider)).toBe(true);
        expect(notifications.map((n) => n.UserID)).toEqual([USER_ID]);
    });
});
