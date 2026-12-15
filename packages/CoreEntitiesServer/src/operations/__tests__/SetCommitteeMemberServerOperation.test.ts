import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BaseEntity, UserInfo, type EntityInfo, type IMetadataProvider, type RemoteOpResult, type RunViewParams } from '@memberjunction/core';
import { CommitteeOperationRules, type SetCommitteeMemberInput, type SetCommitteeMemberOutput } from '@mj-biz-apps/committees-core';

const ORG_ID = '0a000000-0000-4000-8000-00000000000a';
const PERSON_ID = '0c000000-0000-4000-8000-00000000000c';
const COMMITTEE_ID = '0e000000-0000-4000-8000-00000000000e';
const TERM_ID = '1b000000-0000-4000-8000-00000000001b';
const MEMBER_ROLE_ID = '1c000000-0000-4000-8000-00000000001c';
const CHAIR_ROLE_ID = '1d000000-0000-4000-8000-00000000001d';
const SECRETARY_ROLE_ID = '1e000000-0000-4000-8000-00000000001e';
const LIAISON_ROLE_ID = '2a000000-0000-4000-8000-00000000002a';
const MEMBERSHIP_ID = '1f000000-0000-4000-8000-00000000001f';

vi.mock('@memberjunction/generic-database-provider', () => ({
    UserCache: { Instance: { GetSystemUser: () => null } },
}));
vi.mock('@mj-biz-apps/common-entities', () => ({
    ResolvePersonIDForUser: async () => null,
}));

const { CommitteeOperationSupport, COMMITTEES_OPERATION_FORBIDDEN } = await import('../CommitteeOperationSupport.js');
const { CommitteeOrganizationAccess } = await import('../CommitteeOrganizationAccess.js');
const { SetCommitteeMemberServerOperation } = await import('../SetCommitteeMemberServerOperation.js');

/** A membership row as the operation reads, mutates and saves it. */
interface FakeMembership {
    ID: string;
    PersonID: string;
    RoleID: string;
    TermID: string;
    StartDate: Date | null;
    Status: string;
}

const roles: Record<string, { ID: string; IsOfficer: boolean }> = {
    [MEMBER_ROLE_ID]: { ID: MEMBER_ROLE_ID, IsOfficer: false },
    [CHAIR_ROLE_ID]: { ID: CHAIR_ROLE_ID, IsOfficer: true },
    [SECRETARY_ROLE_ID]: { ID: SECRETARY_ROLE_ID, IsOfficer: true },
    [LIAISON_ROLE_ID]: { ID: LIAISON_ROLE_ID, IsOfficer: false },
};

const state = {
    existing: null as FakeMembership | null,
    mayAssignOfficers: false,
    maySeatPerson: true,
    mayManageMembers: true,
};
const saved: FakeMembership[] = [];

function roleRows(filter: string): Array<{ ID: string; IsOfficer: boolean }> {
    if (filter.startsWith("Name = 'Member'")) return [roles[MEMBER_ROLE_ID]];
    const id = Object.keys(roles).find((k) => filter.includes(k));
    return id != null ? [roles[id]] : [];
}

function answer(p: RunViewParams): object[] {
    const filter = filterOf(p);
    switch (p.EntityName) {
        case 'Committees: Committees':
            return [{ ID: COMMITTEE_ID, OrganizationID: ORG_ID, Status: 'Active', TypeID: 'type' }];
        case 'MJ_BizApps_Common: People':
            return [{ ID: PERSON_ID }];
        case 'Committees: Roles':
            return roleRows(filter);
        case 'Committees: Terms':
            return [{ ID: TERM_ID, Name: '2026', Status: 'Active' }];
        case 'Committees: Types':
            return [{ ID: 'type', DefaultTermMonths: 12 }];
        case 'Committees: Memberships':
            return state.existing != null ? [state.existing] : [];
        default:
            return [];
    }
}

/** A read's filter as text (the tests write no per-platform filters). */
function filterOf(p: RunViewParams): string {
    return typeof p.ExtraFilter === 'string' ? p.ExtraFilter : '';
}

/** The end path names the Terms view in a filter, so the provider answers for that one entity. */
const termsInfo = { SchemaName: '__mj_BizAppsCommittees', BaseView: 'vwTerms' } as Partial<EntityInfo> as EntityInfo;
const provider = { EntityByName: () => termsInfo } as Partial<IMetadataProvider> as IMetadataProvider;
const caller = new UserInfo(null, { ID: '0d000000-0000-4000-8000-00000000000d', UserRoles: [] });

/** The fake stands in for the generated entity class the operation writes through. */
function asEntity<T extends BaseEntity>(fake: FakeMembership): T {
    return fake as object as T;
}

beforeEach(() => {
    state.existing = null;
    state.mayAssignOfficers = false;
    state.maySeatPerson = true;
    state.mayManageMembers = true;
    saved.length = 0;
    vi.restoreAllMocks();
    vi.spyOn(CommitteeOperationSupport, 'InTransaction').mockImplementation(<T>(_p: IMetadataProvider, work: () => Promise<T>) => work());
    vi.spyOn(CommitteeOperationSupport, 'Lock').mockResolvedValue();
    vi.spyOn(CommitteeOperationSupport, 'SystemUser').mockReturnValue(new UserInfo(null, { ID: 'system', UserRoles: [] }));
    vi.spyOn(CommitteeOperationSupport, 'Read').mockImplementation(async <T>(params: RunViewParams[]) => params.map((p) => answer(p)) as T[][]);
    vi.spyOn(CommitteeOperationSupport, 'NewRecord').mockImplementation(async <T extends BaseEntity>() =>
        asEntity<T>({ ID: MEMBERSHIP_ID, PersonID: '', RoleID: '', TermID: '', StartDate: null, Status: '' }));
    vi.spyOn(CommitteeOperationSupport, 'Save').mockImplementation(async (entity: BaseEntity) => {
        saved.push({ ...(entity as object as FakeMembership) });
    });
    vi.spyOn(CommitteeOrganizationAccess.prototype, 'CanManageCommitteeMembers').mockImplementation(async () => state.mayManageMembers);
    vi.spyOn(CommitteeOrganizationAccess.prototype, 'CanAssignOfficerRoles').mockImplementation(async () => state.mayAssignOfficers);
    vi.spyOn(CommitteeOrganizationAccess.prototype, 'MaySeatPerson').mockImplementation(async () => state.maySeatPerson);
});

function run(input: Partial<SetCommitteeMemberInput>): Promise<RemoteOpResult<SetCommitteeMemberOutput>> {
    return new SetCommitteeMemberServerOperation().ExecuteServer(
        { CommitteeID: COMMITTEE_ID, PersonID: PERSON_ID, Active: true, ...input },
        { provider, user: caller, emitProgress: () => undefined },
    );
}

describe('SetCommitteeMemberServerOperation', () => {
    describe('a caller who may not manage the committee\'s members', () => {
        it('is told the committee was not found when adding a member, and nothing is written', async () => {
            state.mayManageMembers = false;
            const r = await run({});
            expect(r.Success).toBe(false);
            expect(r.ErrorMessage).toBe(CommitteeOperationRules.NotFoundReason);
            expect(saved).toHaveLength(0);
        });

        it('is told the committee was not found when ending a member, and nothing is written', async () => {
            state.mayManageMembers = false;
            state.existing = { ID: MEMBERSHIP_ID, PersonID: PERSON_ID, RoleID: MEMBER_ROLE_ID, TermID: TERM_ID, StartDate: null, Status: 'Active' };
            const r = await run({ Active: false });
            expect(r.Success).toBe(false);
            expect(r.ErrorMessage).toBe(CommitteeOperationRules.NotFoundReason);
            expect(saved).toHaveLength(0);
        });
    });

    describe('officer roles (F1)', () => {
        it('refuses an officer role from a caller who may not assign officers, and writes nothing', async () => {
            const r = await run({ RoleID: CHAIR_ROLE_ID });
            expect(r.Success).toBe(false);
            expect(r.ResultCode).toBe(COMMITTEES_OPERATION_FORBIDDEN);
            expect(r.ErrorMessage).toBe(CommitteeOperationRules.OfficerRoleReason);
            expect(saved).toHaveLength(0);
        });

        it('seats an officer when the caller may assign officers', async () => {
            state.mayAssignOfficers = true;
            const r = await run({ RoleID: CHAIR_ROLE_ID });
            expect(r.Success).toBe(true);
            expect(saved.map((m) => m.RoleID)).toEqual([CHAIR_ROLE_ID]);
        });

        it('lets a caller who may not assign officers add a plain member', async () => {
            const r = await run({});
            expect(r.Success).toBe(true);
            expect(r.Output?.MembershipCreated).toBe(true);
            expect(saved.map((m) => m.RoleID)).toEqual([MEMBER_ROLE_ID]);
        });
    });

    describe('ending a membership', () => {
        it('lets a caller who may manage members end a plain member', async () => {
            state.existing = { ID: MEMBERSHIP_ID, PersonID: PERSON_ID, RoleID: MEMBER_ROLE_ID, TermID: TERM_ID, StartDate: null, Status: 'Active' };
            const r = await run({ Active: false });
            expect(r.Success).toBe(true);
            expect(r.Output?.EndedCount).toBe(1);
            expect(saved.map((m) => m.Status)).toEqual(['Ended']);
        });

        it('refuses to end an officer from a caller who may not assign officers, and writes nothing', async () => {
            state.existing = { ID: MEMBERSHIP_ID, PersonID: PERSON_ID, RoleID: CHAIR_ROLE_ID, TermID: TERM_ID, StartDate: null, Status: 'Active' };
            const r = await run({ Active: false });
            expect(r.Success).toBe(false);
            expect(r.ResultCode).toBe(COMMITTEES_OPERATION_FORBIDDEN);
            expect(r.ErrorMessage).toBe(CommitteeOperationRules.OfficerRemovalReason);
            expect(saved).toHaveLength(0);
        });

        it('ends an officer when the caller may assign officers', async () => {
            state.mayAssignOfficers = true;
            state.existing = { ID: MEMBERSHIP_ID, PersonID: PERSON_ID, RoleID: CHAIR_ROLE_ID, TermID: TERM_ID, StartDate: null, Status: 'Active' };
            const r = await run({ Active: false });
            expect(r.Success).toBe(true);
            expect(saved.map((m) => m.Status)).toEqual(['Ended']);
        });
    });

    describe('the person must belong to the committee\'s organization (F1)', () => {
        it('refuses a person the access rule may not seat, and writes nothing', async () => {
            state.maySeatPerson = false;
            const r = await run({});
            expect(r.Success).toBe(false);
            expect(r.ErrorMessage).toBe(CommitteeOperationRules.PersonOutsideOrganizationReason);
            expect(saved).toHaveLength(0);
        });
    });

    describe('a RoleID for an existing Active member (F22)', () => {
        it('changes the member\'s role', async () => {
            state.mayAssignOfficers = true;
            state.existing = { ID: MEMBERSHIP_ID, PersonID: PERSON_ID, RoleID: MEMBER_ROLE_ID, TermID: TERM_ID, StartDate: null, Status: 'Active' };
            const r = await run({ RoleID: SECRETARY_ROLE_ID });
            expect(r.Success).toBe(true);
            expect(r.Output).toMatchObject({ MembershipID: MEMBERSHIP_ID, MembershipCreated: false });
            expect(saved.map((m) => m.RoleID)).toEqual([SECRETARY_ROLE_ID]);
        });

        it('compares role IDs case-insensitively and leaves an unchanged role alone', async () => {
            state.existing = { ID: MEMBERSHIP_ID, PersonID: PERSON_ID, RoleID: MEMBER_ROLE_ID.toUpperCase(), TermID: TERM_ID, StartDate: null, Status: 'Active' };
            const r = await run({ RoleID: MEMBER_ROLE_ID });
            expect(r.Success).toBe(true);
            expect(saved).toHaveLength(0);
        });

        it('refuses to promote an existing member to an officer under the officer rule', async () => {
            state.existing = { ID: MEMBERSHIP_ID, PersonID: PERSON_ID, RoleID: MEMBER_ROLE_ID, TermID: TERM_ID, StartDate: null, Status: 'Active' };
            const r = await run({ RoleID: CHAIR_ROLE_ID });
            expect(r.ResultCode).toBe(COMMITTEES_OPERATION_FORBIDDEN);
            expect(saved).toHaveLength(0);
        });

        it('refuses to move an officer to a plain role from a caller who may not assign officers, and writes nothing', async () => {
            state.existing = { ID: MEMBERSHIP_ID, PersonID: PERSON_ID, RoleID: CHAIR_ROLE_ID, TermID: TERM_ID, StartDate: null, Status: 'Active' };
            const r = await run({ RoleID: MEMBER_ROLE_ID });
            expect(r.Success).toBe(false);
            expect(r.ResultCode).toBe(COMMITTEES_OPERATION_FORBIDDEN);
            expect(r.ErrorMessage).toBe(CommitteeOperationRules.OfficerRoleChangeReason);
            expect(saved).toHaveLength(0);
        });

        it('moves an officer to a plain role when the caller may assign officers', async () => {
            state.mayAssignOfficers = true;
            state.existing = { ID: MEMBERSHIP_ID, PersonID: PERSON_ID, RoleID: CHAIR_ROLE_ID, TermID: TERM_ID, StartDate: null, Status: 'Active' };
            const r = await run({ RoleID: MEMBER_ROLE_ID });
            expect(r.Success).toBe(true);
            expect(saved.map((m) => m.RoleID)).toEqual([MEMBER_ROLE_ID]);
        });

        it('lets a caller who may not assign officers move a plain member to another plain role', async () => {
            state.existing = { ID: MEMBERSHIP_ID, PersonID: PERSON_ID, RoleID: MEMBER_ROLE_ID, TermID: TERM_ID, StartDate: null, Status: 'Active' };
            const r = await run({ RoleID: LIAISON_ROLE_ID });
            expect(r.Success).toBe(true);
            expect(saved.map((m) => m.RoleID)).toEqual([LIAISON_ROLE_ID]);
        });

        it('keeps the existing role when no RoleID is named', async () => {
            state.existing = { ID: MEMBERSHIP_ID, PersonID: PERSON_ID, RoleID: SECRETARY_ROLE_ID, TermID: TERM_ID, StartDate: null, Status: 'Active' };
            const r = await run({});
            expect(r.Success).toBe(true);
            expect(saved).toHaveLength(0);
        });
    });
});
