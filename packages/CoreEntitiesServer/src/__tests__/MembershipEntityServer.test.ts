import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserInfo, ValidationResult, type IMetadataProvider, type RunViewParams } from '@memberjunction/core';
import { CommitteeOperationRules } from '@mj-biz-apps/committees-core';

const ORG_ID = '0a000000-0000-4000-8000-00000000000a';
const PERSON_ID = '0c000000-0000-4000-8000-00000000000c';
const OTHER_PERSON_ID = '0c000000-0000-4000-8000-0000000000cc';
const COMMITTEE_ID = '0e000000-0000-4000-8000-00000000000e';
const TERM_ID = '1b000000-0000-4000-8000-00000000001b';
const MEMBERSHIP_ID = '1e000000-0000-4000-8000-00000000001e';
const MEMBER_ROLE_ID = '1c000000-0000-4000-8000-00000000001c';
const CHAIR_ROLE_ID = '1d000000-0000-4000-8000-00000000001d';
const SYSTEM_USER_ID = '0f000000-0000-4000-8000-00000000000f';
const MANAGER_ROLE = 'Committees Organization Manager';
const STAFF_ROLE = 'Committees Staff';

/** One field of the fake row: its value on the entity object and the value the database holds. */
interface FakeField {
    Value: string;
    Stored: string;
}

/** What the fake base class holds in place of a loaded entity. */
interface FakeRow {
    IsSaved: boolean;
    Fields: Record<'PersonID' | 'TermID' | 'RoleID' | 'Status', FakeField>;
    /**
     * False for a row handed over with values of the caller's choosing: the entity object then reports every field
     * as loaded with its present value, whatever the database holds.
     */
    LoadedFromStore: boolean;
    User: UserInfo | null;
    Provider: IMetadataProvider | null;
    Deleted: boolean;
}

const row: FakeRow = {
    IsSaved: false,
    Fields: {
        PersonID: { Value: PERSON_ID, Stored: PERSON_ID },
        TermID: { Value: TERM_ID, Stored: TERM_ID },
        RoleID: { Value: MEMBER_ROLE_ID, Stored: MEMBER_ROLE_ID },
        Status: { Value: 'Active', Stored: 'Active' },
    },
    LoadedFromStore: true,
    User: null,
    Provider: null,
    Deleted: false,
};

vi.mock('@memberjunction/generic-database-provider', () => ({
    UserCache: { Instance: { GetSystemUser: () => null } },
}));
vi.mock('@mj-biz-apps/common-entities', () => ({
    ResolvePersonIDForUser: async () => null,
}));
/** The generated entity class needs loaded metadata, so a small base stands in for it. */
vi.mock('@mj-biz-apps/committees-entities', () => ({
    MembershipEntityCustom: class {
        public get IsSaved(): boolean { return row.IsSaved; }
        public get ID(): string { return MEMBERSHIP_ID; }
        public get PersonID(): string { return row.Fields.PersonID.Value; }
        public get TermID(): string { return row.Fields.TermID.Value; }
        public get RoleID(): string { return row.Fields.RoleID.Value; }
        public get Status(): string { return row.Fields.Status.Value; }
        public get ContextCurrentUser(): UserInfo | null { return row.User; }
        public get ProviderToUse(): IMetadataProvider | null { return row.Provider; }
        public GetFieldByName(name: keyof FakeRow['Fields']): { Dirty: boolean; OldValue: string } | null {
            const field = row.Fields[name];
            if (field == null) return null;
            const loadedWith = row.LoadedFromStore ? field.Stored : field.Value;
            return { Dirty: field.Value !== loadedWith, OldValue: loadedWith };
        }
        public async ValidateAsync(): Promise<ValidationResult> {
            const result = new ValidationResult();
            result.Success = true;
            return result;
        }
        public async Delete(): Promise<boolean> {
            row.Deleted = true;
            return true;
        }
    },
}));

const { CommitteeOperationSupport } = await import('../operations/CommitteeOperationSupport.js');
const { CommitteeOrganizationAccess } = await import('../operations/CommitteeOrganizationAccess.js');
const { MembershipEntityServer } = await import('../MembershipEntityServer.js');

const state = {
    maySeatPerson: true,
    mayAssignOfficers: false,
    termFound: true,
    storedFound: true,
    readFails: false,
};
const reads: string[] = [];
const termFilters: string[] = [];

function answer(p: RunViewParams): object[] {
    reads.push(p.EntityName ?? '');
    switch (p.EntityName) {
        case 'Committees: Memberships':
            if (p.BypassCache !== true) throw new Error('The stored membership must be read past the cache.');
            return state.storedFound && row.IsSaved && p.ExtraFilter === `ID = '${MEMBERSHIP_ID}'`
                ? [{ ID: MEMBERSHIP_ID, PersonID: row.Fields.PersonID.Stored, TermID: row.Fields.TermID.Stored, RoleID: row.Fields.RoleID.Stored, Status: row.Fields.Status.Stored }]
                : [];
        case 'Committees: Terms':
            termFilters.push(typeof p.ExtraFilter === 'string' ? p.ExtraFilter : '');
            return state.termFound ? [{ ID: TERM_ID, ParentID: COMMITTEE_ID }] : [];
        case 'Committees: Committees':
            return [{ ID: COMMITTEE_ID, OrganizationID: ORG_ID }];
        case 'Committees: Roles':
            return [{ ID: MEMBER_ROLE_ID, IsOfficer: false }, { ID: CHAIR_ROLE_ID, IsOfficer: true }]
                .filter((r) => typeof p.ExtraFilter === 'string' && p.ExtraFilter.includes(r.ID));
        default:
            return [];
    }
}

function userWith(...roleNames: string[]): UserInfo {
    return new UserInfo(null, {
        ID: '0d000000-0000-4000-8000-00000000000d',
        UserRoles: roleNames.map((Role, i) => ({ Role, RoleID: `2${i}000000-0000-4000-8000-000000000000` })),
    });
}

const provider = { EntityByName: () => undefined, GetEntityObject: async () => undefined } as Partial<IMetadataProvider> as IMetadataProvider;
const systemUser = new UserInfo(null, { ID: SYSTEM_USER_ID, UserRoles: [] });

function field(value: string, stored: string = value): FakeField {
    return { Value: value, Stored: stored };
}

beforeEach(() => {
    row.IsSaved = false;
    row.Fields = { PersonID: field(PERSON_ID), TermID: field(TERM_ID), RoleID: field(MEMBER_ROLE_ID), Status: field('Active') };
    row.LoadedFromStore = true;
    row.User = userWith(MANAGER_ROLE);
    row.Provider = provider;
    row.Deleted = false;
    state.maySeatPerson = true;
    state.mayAssignOfficers = false;
    state.termFound = true;
    state.storedFound = true;
    state.readFails = false;
    reads.length = 0;
    termFilters.length = 0;
    vi.restoreAllMocks();
    vi.spyOn(CommitteeOperationSupport, 'SystemUser').mockReturnValue(systemUser);
    vi.spyOn(CommitteeOperationSupport, 'Read').mockImplementation(async <T>(params: RunViewParams[]) => {
        if (state.readFails) throw new Error('Reading the membership term failed: timeout.');
        return params.map((p) => answer(p)) as T[][];
    });
    vi.spyOn(CommitteeOrganizationAccess.prototype, 'MaySeatPerson').mockImplementation(async () => state.maySeatPerson);
    vi.spyOn(CommitteeOrganizationAccess.prototype, 'CanAssignOfficerRoles').mockImplementation(async () => state.mayAssignOfficers);
});

async function validate(): Promise<ValidationResult> {
    return new MembershipEntityServer().ValidateAsync();
}

function messages(result: ValidationResult): string[] {
    return result.Errors.map((e) => e.Message);
}

describe('MembershipEntityServer, a membership saved directly', () => {
    describe('by a caller whose standing is the organization manager role', () => {
        it('refuses a new membership for a person outside the committee\'s organization', async () => {
            state.maySeatPerson = false;
            const result = await validate();
            expect(result.Success).toBe(false);
            expect(messages(result)).toEqual([CommitteeOperationRules.PersonOutsideOrganizationReason]);
        });

        it('accepts a new plain membership for a person of the organization', async () => {
            const result = await validate();
            expect(result.Success).toBe(true);
            expect(result.Errors).toHaveLength(0);
        });

        it('refuses a new membership in an officer role without the officer rule', async () => {
            row.Fields.RoleID = field(CHAIR_ROLE_ID);
            const result = await validate();
            expect(result.Success).toBe(false);
            expect(messages(result)).toEqual([CommitteeOperationRules.OfficerRoleReason]);
        });

        it('accepts a new officer membership when the officer rule allows it', async () => {
            row.Fields.RoleID = field(CHAIR_ROLE_ID);
            state.mayAssignOfficers = true;
            expect((await validate()).Success).toBe(true);
        });

        it('refuses moving a saved membership to a person outside the organization', async () => {
            row.IsSaved = true;
            row.Fields.PersonID = field(OTHER_PERSON_ID, PERSON_ID);
            state.maySeatPerson = false;
            expect(messages(await validate())).toEqual([CommitteeOperationRules.PersonOutsideOrganizationReason]);
        });

        it('refuses promoting a saved membership to an officer role', async () => {
            row.IsSaved = true;
            row.Fields.RoleID = field(CHAIR_ROLE_ID, MEMBER_ROLE_ID);
            expect(messages(await validate())).toEqual([CommitteeOperationRules.OfficerRoleReason]);
        });

        it('refuses taking an officer role away from a saved membership', async () => {
            row.IsSaved = true;
            row.Fields.RoleID = field(MEMBER_ROLE_ID, CHAIR_ROLE_ID);
            expect(messages(await validate())).toEqual([CommitteeOperationRules.OfficerRoleChangeReason]);
        });

        it('refuses ending an officer\'s membership, and lets a plain member\'s end', async () => {
            row.IsSaved = true;
            row.Fields.RoleID = field(CHAIR_ROLE_ID);
            row.Fields.Status = field('Ended', 'Active');
            expect(messages(await validate())).toEqual([CommitteeOperationRules.OfficerRemovalReason]);

            row.Fields.RoleID = field(MEMBER_ROLE_ID);
            expect((await validate()).Success).toBe(true);
        });

        it('refuses making an ended membership Active again for a person who has left the organization', async () => {
            row.IsSaved = true;
            row.Fields.Status = field('Active', 'Ended');
            state.maySeatPerson = false;
            expect(messages(await validate())).toEqual([CommitteeOperationRules.PersonOutsideOrganizationReason]);
        });

        it('refuses making an ended officer membership Active again without the officer rule, and lets a plain member\'s', async () => {
            row.IsSaved = true;
            row.Fields.RoleID = field(CHAIR_ROLE_ID);
            row.Fields.Status = field('Active', 'Ended');
            expect(messages(await validate())).toEqual([CommitteeOperationRules.OfficerRoleReason]);

            row.Fields.RoleID = field(MEMBER_ROLE_ID);
            expect((await validate()).Success).toBe(true);
        });

        it('does not re-check a saved membership whose person, term, role and status are as stored', async () => {
            row.IsSaved = true;
            state.maySeatPerson = false;
            expect((await validate()).Success).toBe(true);
            expect(reads.filter((name) => name.startsWith('Committees: '))).toEqual(['Committees: Memberships']);
        });

        it('refuses a handed-over row that claims it already seats a person outside the organization', async () => {
            row.IsSaved = true;
            row.LoadedFromStore = false;
            row.Fields.PersonID = field(OTHER_PERSON_ID, PERSON_ID);
            state.maySeatPerson = false;
            expect(messages(await validate())).toEqual([CommitteeOperationRules.PersonOutsideOrganizationReason]);
        });

        it('refuses a handed-over row that claims it already holds an officer role, or already ended an officer', async () => {
            row.IsSaved = true;
            row.LoadedFromStore = false;
            row.Fields.RoleID = field(CHAIR_ROLE_ID, MEMBER_ROLE_ID);
            expect(messages(await validate())).toEqual([CommitteeOperationRules.OfficerRoleReason]);

            row.Fields.RoleID = field(CHAIR_ROLE_ID);
            row.Fields.Status = field('Ended', 'Active');
            expect(messages(await validate())).toEqual([CommitteeOperationRules.OfficerRemovalReason]);
        });

        it('refuses moving an officer\'s membership to another person or term without the officer rule', async () => {
            row.IsSaved = true;
            row.Fields.RoleID = field(CHAIR_ROLE_ID);
            row.Fields.PersonID = field(OTHER_PERSON_ID, PERSON_ID);
            expect(messages(await validate())).toEqual([CommitteeOperationRules.OfficerRoleReason]);

            row.Fields.PersonID = field(PERSON_ID);
            row.Fields.TermID = field(TERM_ID, '1b000000-0000-4000-8000-0000000000bb');
            expect(messages(await validate())).toEqual([CommitteeOperationRules.OfficerRoleReason]);

            state.mayAssignOfficers = true;
            expect((await validate()).Success).toBe(true);
        });

        it('refuses a saved membership whose stored row cannot be found', async () => {
            row.IsSaved = true;
            state.storedFound = false;
            const result = await validate();
            expect(result.Success).toBe(false);
            expect(messages(result)[0]).toContain('as stored could not be read');
            await expect(new MembershipEntityServer().Delete()).rejects.toThrow('as stored could not be read');
            expect(row.Deleted).toBe(false);
        });

        it('refuses the save when the membership\'s term cannot be found', async () => {
            state.termFound = false;
            const result = await validate();
            expect(result.Success).toBe(false);
            expect(messages(result)[0]).toContain('could not be read');
        });

        it('refuses the save when a read fails, rather than letting it through', async () => {
            state.readFails = true;
            const result = await validate();
            expect(result.Success).toBe(false);
            expect(messages(result)[0]).toContain('timeout');
        });

        it('refuses deleting an officer\'s membership, and deletes a plain member\'s', async () => {
            row.IsSaved = true;
            row.Fields.RoleID = field(CHAIR_ROLE_ID);
            await expect(new MembershipEntityServer().Delete()).rejects.toThrow(CommitteeOperationRules.OfficerRemovalReason);
            expect(row.Deleted).toBe(false);

            row.Fields.RoleID = field(MEMBER_ROLE_ID);
            expect(await new MembershipEntityServer().Delete()).toBe(true);
            expect(row.Deleted).toBe(true);
        });

        it('refuses deleting an officer\'s membership handed over as a plain member\'s, judged on the stored term\'s committee', async () => {
            const claimedTermID = '1b000000-0000-4000-8000-0000000000bb';
            row.IsSaved = true;
            row.LoadedFromStore = false;
            row.Fields.RoleID = field(MEMBER_ROLE_ID, CHAIR_ROLE_ID);
            row.Fields.TermID = field(claimedTermID, TERM_ID);
            await expect(new MembershipEntityServer().Delete()).rejects.toThrow(CommitteeOperationRules.OfficerRemovalReason);
            expect(row.Deleted).toBe(false);
            expect(termFilters).toEqual([`ID = '${TERM_ID}'`]);
        });
    });

    describe('by a caller the rules do not bind', () => {
        beforeEach(() => {
            state.maySeatPerson = false;
            row.Fields.RoleID = field(CHAIR_ROLE_ID);
        });

        it('leaves the system user\'s saves alone (the operations write as the system user)', async () => {
            row.User = new UserInfo(null, { ID: SYSTEM_USER_ID, UserRoles: [{ Role: MANAGER_ROLE }] });
            expect((await validate()).Success).toBe(true);
        });

        it('leaves Committees staff alone, even when they also hold the manager role', async () => {
            row.User = userWith(MANAGER_ROLE, STAFF_ROLE);
            expect((await validate()).Success).toBe(true);
        });

        it('leaves a caller without the manager role to their own permissions', async () => {
            row.User = userWith('Committee Member');
            expect((await validate()).Success).toBe(true);
            expect(reads).toHaveLength(0);
        });
    });
});
