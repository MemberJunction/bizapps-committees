import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BaseEntity, UserInfo, type IMetadataProvider, type RemoteOpResult, type RunViewParams } from '@memberjunction/core';
import { CommitteeOperationRules, type CreateCommitteeInput, type CreateCommitteeOutput } from '@mj-biz-apps/committees-core';

const ORG_ID = '0a000000-0000-4000-8000-00000000000a';
const TYPE_ID = '2b000000-0000-4000-8000-00000000002b';
const COMMITTEE_ID = '0e000000-0000-4000-8000-00000000000e';
const PARENT_ID = '0f000000-0000-4000-8000-00000000000f';
const OTHER_ORG_ID = '0b000000-0000-4000-8000-00000000000b';

vi.mock('@memberjunction/generic-database-provider', () => ({
    UserCache: { Instance: { GetSystemUser: () => null } },
}));
vi.mock('@mj-biz-apps/common-entities', () => ({
    ResolvePersonIDForUser: async () => null,
}));

const { CommitteeOperationSupport, COMMITTEES_OPERATION_FORBIDDEN } = await import('../CommitteeOperationSupport.js');
const { CommitteeOrganizationAccess } = await import('../CommitteeOrganizationAccess.js');
const { CommitteeOwnerSeats } = await import('../CommitteeOwnerSeats.js');
const { CreateCommitteeServerOperation } = await import('../CreateCommitteeServerOperation.js');

/** A committee row as the operation fills and saves it. */
interface FakeCommittee {
    ID: string;
    Name: string;
}

const reads: RunViewParams[] = [];
/** The committees of the organization the same-name read returns (the filter is trusted to have narrowed them). */
let sameName: Array<{ ID: string; Name: string; OrganizationID: string }> = [];
let mayAct = true;
let callerIsStaff = false;
/** The committee the parent read returns, or none. */
let parentRow: { ID: string; Name: string; OrganizationID: string } | null = null;
const saved: FakeCommittee[] = [];

function answer(p: RunViewParams): object[] {
    const filter = filterOf(p);
    if (p.EntityName === 'MJ_BizApps_Common: Organizations') return [{ ID: ORG_ID }];
    if (p.EntityName === 'Committees: Types') return [{ ID: TYPE_ID }];
    if (p.EntityName === 'Committees: Committees' && filter.startsWith('OrganizationID')) return sameName;
    if (p.EntityName === 'Committees: Committees' && filter.startsWith('ID =')) return parentRow != null ? [parentRow] : [];
    return [];
}

/** A read's filter as text (the tests write no per-platform filters). */
function filterOf(p: RunViewParams): string {
    return typeof p.ExtraFilter === 'string' ? p.ExtraFilter : '';
}

const provider = {} as IMetadataProvider;
const caller = new UserInfo(null, { ID: '0d000000-0000-4000-8000-00000000000d', UserRoles: [] });

beforeEach(() => {
    reads.length = 0;
    saved.length = 0;
    sameName = [];
    mayAct = true;
    callerIsStaff = false;
    parentRow = null;
    vi.restoreAllMocks();
    vi.spyOn(CommitteeOperationSupport, 'InTransaction').mockImplementation(<T>(_p: IMetadataProvider, work: () => Promise<T>) => work());
    vi.spyOn(CommitteeOperationSupport, 'Lock').mockResolvedValue();
    vi.spyOn(CommitteeOperationSupport, 'SystemUser').mockReturnValue(new UserInfo(null, { ID: 'system', UserRoles: [] }));
    vi.spyOn(CommitteeOperationSupport, 'Read').mockImplementation(async <T>(params: RunViewParams[]) => {
        reads.push(...params);
        return params.map((p) => answer(p)) as T[][];
    });
    vi.spyOn(CommitteeOperationSupport, 'NewRecord').mockImplementation(async <T extends BaseEntity>() => ({ ID: COMMITTEE_ID, Name: '' }) as object as T);
    vi.spyOn(CommitteeOperationSupport, 'Save').mockImplementation(async (entity: BaseEntity) => {
        saved.push({ ...(entity as object as FakeCommittee) });
    });
    vi.spyOn(CommitteeOrganizationAccess.prototype, 'CanActForOrganization').mockImplementation(async () => mayAct);
    vi.spyOn(CommitteeOrganizationAccess.prototype, 'IsCommitteesStaff').mockImplementation(async () => callerIsStaff);
    vi.spyOn(CommitteeOwnerSeats, 'Seat').mockResolvedValue();
});

function run(name: string, parentID?: string): Promise<RemoteOpResult<CreateCommitteeOutput>> {
    const input: CreateCommitteeInput = { OrganizationID: ORG_ID, Name: name, TypeID: TYPE_ID, ParentID: parentID };
    return new CreateCommitteeServerOperation().ExecuteServer(input, { provider, user: caller, emitProgress: () => undefined });
}

function sameNameRead(): RunViewParams {
    const read = reads.find((r) => r.EntityName === 'Committees: Committees' && filterOf(r).startsWith('OrganizationID'));
    expect(read).toBeDefined();
    return read!;
}

describe('CreateCommitteeServerOperation', () => {
    describe('the duplicate-name read (F22)', () => {
        it('is narrowed by name in SQL and not capped at the default row limit', async () => {
            const r = await run('  Finance   Committee ');
            expect(r.Success).toBe(true);
            const read = sameNameRead();
            expect(read.IgnoreMaxRows).toBe(true);
            expect(read.MaxRows).toBeUndefined();
            expect(read.ExtraFilter).toContain("LOWER(Name) LIKE LOWER(N'%Finance%Committee%') ESCAPE '\\'");
        });

        it('escapes quotes and LIKE wildcards in the name', async () => {
            await run("O'Brien 100%_[x]");
            expect(sameNameRead().ExtraFilter).toContain("LIKE LOWER(N'%O''Brien%100\\%\\_\\[x]%')");
        });

        it('refuses a name a candidate committee already uses', async () => {
            sameName = [{ ID: 'other', Name: 'finance  COMMITTEE', OrganizationID: ORG_ID }];
            const r = await run('Finance Committee');
            expect(r.Success).toBe(false);
            expect(r.ErrorMessage).toBe(CommitteeOperationRules.DuplicateNameReason('Finance Committee'));
            expect(saved).toHaveLength(0);
        });

        it('accepts a name when a candidate only contains its words', async () => {
            sameName = [{ ID: 'other', Name: 'Finance Sub Committee', OrganizationID: ORG_ID }];
            const r = await run('Finance Committee');
            expect(r.Success).toBe(true);
            expect(saved.map((c) => c.Name)).toEqual(['Finance Committee']);
        });
    });

    describe('a parent committee', () => {
        it('is accepted when it belongs to the same organization', async () => {
            parentRow = { ID: PARENT_ID, Name: 'Board', OrganizationID: ORG_ID.toUpperCase() };
            const r = await run('Finance Committee', PARENT_ID);
            expect(r.Success).toBe(true);
            expect(saved).toHaveLength(1);
        });

        it('is refused when it belongs to another organization, and nothing is written', async () => {
            parentRow = { ID: PARENT_ID, Name: 'Board', OrganizationID: OTHER_ORG_ID };
            const r = await run('Finance Committee', PARENT_ID);
            expect(r.Success).toBe(false);
            expect(r.ErrorMessage).toBe(CommitteeOperationRules.ParentOrganizationReason);
            expect(saved).toHaveLength(0);
        });

        it('is refused when it does not exist, and nothing is written', async () => {
            const r = await run('Finance Committee', PARENT_ID);
            expect(r.Success).toBe(false);
            expect(r.ErrorMessage).toBe(CommitteeOperationRules.ParentOrganizationReason);
            expect(saved).toHaveLength(0);
        });
    });

    it('is forbidden when the caller may not act for the organization', async () => {
        mayAct = false;
        const r = await run('Finance Committee');
        expect(r.ResultCode).toBe(COMMITTEES_OPERATION_FORBIDDEN);
        expect(saved).toHaveLength(0);
    });

    describe('the caller\'s seat', () => {
        it('is an owner seat for a Committees staff caller, written after the committee is saved', async () => {
            callerIsStaff = true;
            const result = await run('Finance');
            expect(result.Success).toBe(true);
            expect(CommitteeOwnerSeats.Seat).toHaveBeenCalledWith(COMMITTEE_ID, caller.ID, provider);
            expect(saved).toHaveLength(1);
        });

        it('is not given to a caller who is not staff: an organization\'s manager holds no seat', async () => {
            const result = await run('Finance');
            expect(result.Success).toBe(true);
            expect(CommitteeOwnerSeats.Seat).not.toHaveBeenCalled();
        });

        it('is not written when the committee is refused', async () => {
            callerIsStaff = true;
            mayAct = false;
            await run('Finance');
            expect(CommitteeOwnerSeats.Seat).not.toHaveBeenCalled();
        });
    });
});
