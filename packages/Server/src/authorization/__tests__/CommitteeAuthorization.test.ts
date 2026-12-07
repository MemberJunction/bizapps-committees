import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RunView, UserInfo, type IMetadataProvider, type RunViewParams, type RunViewResult } from '@memberjunction/core';

const COMMITTEE_ID = '0e000000-0000-4000-8000-00000000000e';
const PERSON_ID = '0c000000-0000-4000-8000-00000000000c';

const staffChecks: Array<{ UserID: string; Provider: IMetadataProvider }> = [];
const state = { staff: false };
vi.mock('@mj-biz-apps/committees-core-entities-server/access', () => ({
    CommitteeOrganizationAccess: {
        Current: {
            IsCommitteesStaff: async (user: UserInfo, provider: IMetadataProvider) => {
                staffChecks.push({ UserID: user.ID, Provider: provider });
                return state.staff;
            },
        },
    },
}));
const personProviders: IMetadataProvider[] = [];
vi.mock('@mj-biz-apps/common-entities', () => ({
    ResolvePersonIDForUser: async (_user: UserInfo, provider: IMetadataProvider) => {
        personProviders.push(provider);
        return PERSON_ID;
    },
}));
vi.mock('@memberjunction/server', () => ({
    BaseServerMiddleware: class BaseServerMiddleware {},
    GetReadWriteProvider: (providers: Array<{ provider: IMetadataProvider }>) => providers[0]?.provider ?? null,
}));

const { CommitteeAuthorization } = await import('../CommitteeAuthorization.js');
const { CommitteesLookupEngine } = await import('@mj-biz-apps/committees-core');

function ok(rows: object[]): RunViewResult {
    return { Success: true, Results: rows, RowCount: rows.length, TotalRowCount: rows.length, ExecutionTime: 0, ErrorMessage: '', UserViewRunID: '' };
}

const reads: RunViewParams[] = [];
const viewProviders: IMetadataProvider[] = [];
const requestProvider = { Name: 'request' } as object as IMetadataProvider;
const caller = new UserInfo(null, { ID: '0d000000-0000-4000-8000-00000000000d', UserRoles: [] });

function rowsOf(p: RunViewParams): object[] {
    switch (p.EntityName) {
        case 'MJ: User Applications':
            return [{ ID: 'install' }];
        case 'Committees: Terms':
            return [{ ID: '0f000000-0000-4000-8000-00000000000f' }];
        case 'Committees: Memberships':
            return [{ RoleID: 'member-role' }];
        default:
            return [];
    }
}

beforeEach(() => {
    reads.length = 0;
    viewProviders.length = 0;
    staffChecks.length = 0;
    personProviders.length = 0;
    state.staff = false;
    vi.restoreAllMocks();
    vi.spyOn(CommitteesLookupEngine.Instance, 'Config').mockResolvedValue();
    vi.spyOn(CommitteesLookupEngine.Instance, 'IsOfficerRole').mockReturnValue(false);
    vi.spyOn(RunView, 'FromMetadataProvider').mockImplementation((provider: IMetadataProvider) => {
        viewProviders.push(provider);
        return {
            RunView: async (p: RunViewParams) => {
                reads.push(p);
                return ok(rowsOf(p));
            },
            RunViews: async (ps: RunViewParams[]) => {
                reads.push(...ps);
                return ps.map((p) => ok(rowsOf(p)));
            },
        } as object as RunView;
    });
});

describe('CommitteeAuthorization', () => {
    describe('IsStaffUser (F2)', () => {
        it('asks the access rule, on the request provider, and never reads the user\'s own app installs', async () => {
            expect(await CommitteeAuthorization.IsStaffUser(caller, requestProvider)).toBe(false);
            expect(staffChecks).toEqual([{ UserID: caller.ID, Provider: requestProvider }]);
            expect(reads.some((r) => r.EntityName === 'MJ: User Applications')).toBe(false);
        });

        it('admits staff the access rule recognises', async () => {
            state.staff = true;
            expect(await CommitteeAuthorization.CanActOnCommittee(COMMITTEE_ID, caller, requestProvider)).toBe(true);
        });
    });

    describe('provider threading (F25)', () => {
        it('reads the officer path through the provider it is given', async () => {
            expect(await CommitteeAuthorization.CanActOnCommittee(COMMITTEE_ID, caller, requestProvider)).toBe(false);
            expect(personProviders).toEqual([requestProvider]);
            expect(viewProviders.length).toBeGreaterThan(0);
            expect(viewProviders.every((p) => p === requestProvider)).toBe(true);
        });

        it('takes the request provider from the GraphQL context', () => {
            expect(CommitteeAuthorization.RequestProvider([{ provider: requestProvider, type: 'Read-Write' }] as Parameters<typeof CommitteeAuthorization.RequestProvider>[0])).toBe(requestProvider);
        });

        it('throws when the request carries no provider', () => {
            expect(() => CommitteeAuthorization.RequestProvider([])).toThrow('No database provider');
        });
    });
});
