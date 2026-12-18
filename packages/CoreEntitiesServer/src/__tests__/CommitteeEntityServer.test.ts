import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserInfo, ValidationResult, type IMetadataProvider, type RunViewParams } from '@memberjunction/core';
import { CommitteeOperationRules } from '@mj-biz-apps/committees-core';

const ORG_ID = '0a000000-0000-4000-8000-00000000000a';
const OTHER_ORG_ID = '0b000000-0000-4000-8000-00000000000b';
const COMMITTEE_ID = '0e000000-0000-4000-8000-00000000000e';
const PARENT_ID = '1a000000-0000-4000-8000-00000000001a';
const SYSTEM_USER_ID = '0f000000-0000-4000-8000-00000000000f';
const NEW_COMMITTEE_ID = '0c000000-0000-4000-8000-00000000000c';
const MANAGER_ROLE = 'Committees Organization Manager';
const STAFF_ROLE = 'Committees Staff';


/** What the fake base class holds in place of a loaded entity. */
interface FakeRow {
    IsSaved: boolean;
    Name: string;
    OrganizationID: string | null;
    ParentID: string | null;
    /** The committee as the database holds it, or null when no such row is stored. */
    Stored: { Name: string; OrganizationID: string | null; ParentID: string | null } | null;
    User: UserInfo | null;
    Provider: IMetadataProvider | null;
    SaveResult: boolean;
    Saves: number;
    /** The transaction group the save is part of, or null. */
    Group: object | null;
    /** Whether the caller holds Create on committees, the ID loaded after a system-owned create, and whether that load works. */
    MayCreate: boolean;
    LoadedID: string | null;
    LoadResult: boolean;
    /** Whether the committee's own field validation passes. */
    BaseValid: boolean;
    Results: Array<{ Success: boolean; Type: string; Message: string }>;
}

const row: FakeRow = {
    IsSaved: false, Name: 'Finance', OrganizationID: ORG_ID, ParentID: null,
    Stored: null, User: null, Provider: null, SaveResult: true, Saves: 0, Group: null,
    MayCreate: true, LoadedID: null, LoadResult: true, BaseValid: true, Results: [],
};

vi.mock('@memberjunction/generic-database-provider', () => ({
    UserCache: { Instance: { GetSystemUser: () => null } },
}));
vi.mock('@mj-biz-apps/common-entities', () => ({
    ResolvePersonIDForUser: async () => null,
}));
/** The generated entity class needs loaded metadata, so a small base stands in for it. */
vi.mock('@mj-biz-apps/committees-entities', () => ({
    CommitteeEntityCustom: class {
        public get ID(): string { return COMMITTEE_ID; }
        public get IsSaved(): boolean { return row.IsSaved; }
        public get Name(): string { return row.Name; }
        public set Name(value: string) { row.Name = value; }
        public get OrganizationID(): string | null { return row.OrganizationID; }
        public get ParentID(): string | null { return row.ParentID; }
        public get ContextCurrentUser(): UserInfo | null { return row.User; }
        public get ProviderToUse(): IMetadataProvider | null { return row.Provider; }
        public get TransactionGroup(): object | null { return row.Group; }
        public async ValidateAsync(): Promise<ValidationResult> {
            const result = new ValidationResult();
            result.Success = row.BaseValid;
            return result;
        }
        public async Save(): Promise<boolean> {
            row.Saves += 1;
            return row.SaveResult;
        }
        public CheckPermissions(): boolean { return row.MayCreate; }
        public async Load(id: string): Promise<boolean> {
            row.LoadedID = id;
            return row.LoadResult;
        }
        public get ResultHistory(): Array<{ Success: boolean; Type: string; Message: string }> { return row.Results; }
    },
}));

const { CommitteeOperationSupport } = await import('../operations/CommitteeOperationSupport.js');
const { CommitteeOrganizationAccess } = await import('../operations/CommitteeOrganizationAccess.js');
const { CommitteeOwnerSeats } = await import('../operations/CommitteeOwnerSeats.js');
const { CommitteeEntityServer } = await import('../CommitteeEntityServer.js');

const state = {
    mayActForOrganization: true,
    existingNames: [] as string[],
    parentOrganizationID: ORG_ID as string | null,
    parentFound: true,
    readFails: false,
    creatorNeedsSystemOwner: false,
    systemCreateRefusal: null as string | null,
};
const filters: string[] = [];
const locks: string[] = [];
let transactions = 0;

function answer(p: RunViewParams): object[] {
    const filter = typeof p.ExtraFilter === 'string' ? p.ExtraFilter : '';
    filters.push(filter);
    if (filter === `ID = '${COMMITTEE_ID}'`) {
        if (p.BypassCache !== true) throw new Error('The stored committee must be read past the cache.');
        return row.Stored != null ? [{ ID: COMMITTEE_ID, ...row.Stored }] : [];
    }
    if (filter.startsWith('OrganizationID =')) {
        return state.existingNames.map((Name, i) => ({ ID: `3${i}000000-0000-4000-8000-000000000000`, Name, OrganizationID: ORG_ID }));
    }
    if (filter.startsWith(`ID = '${PARENT_ID}'`) && state.parentFound) {
        return [{ ID: PARENT_ID, Name: 'Board', OrganizationID: state.parentOrganizationID }];
    }
    return [];
}

function userWith(...roleNames: string[]): UserInfo {
    return new UserInfo(null, {
        ID: '0d000000-0000-4000-8000-00000000000d',
        UserRoles: roleNames.map((Role, i) => ({ Role, RoleID: `2${i}000000-0000-4000-8000-000000000000` })),
    });
}

const provider = { EntityByName: () => undefined, GetEntityObject: async () => undefined } as Partial<IMetadataProvider> as IMetadataProvider;
const systemUser = new UserInfo(null, { ID: SYSTEM_USER_ID, UserRoles: [] });

beforeEach(() => {
    Object.assign(row, {
        IsSaved: false, Name: 'Finance', OrganizationID: ORG_ID, ParentID: null,
        Stored: { Name: 'Finance', OrganizationID: ORG_ID, ParentID: null }, User: userWith(MANAGER_ROLE), Provider: provider, SaveResult: true, Saves: 0, Group: null,
        MayCreate: true, LoadedID: null, LoadResult: true, BaseValid: true, Results: [],
    });
    Object.assign(state, { mayActForOrganization: true, existingNames: [], parentOrganizationID: ORG_ID, parentFound: true, readFails: false, creatorNeedsSystemOwner: false, systemCreateRefusal: null });
    filters.length = 0;
    locks.length = 0;
    transactions = 0;
    vi.restoreAllMocks();
    vi.spyOn(CommitteeOperationSupport, 'SystemUser').mockReturnValue(systemUser);
    vi.spyOn(CommitteeOperationSupport, 'InTransaction').mockImplementation(<T>(_p: IMetadataProvider, work: () => Promise<T>) => {
        transactions += 1;
        return work();
    });
    vi.spyOn(CommitteeOperationSupport, 'Lock').mockImplementation(async (_p, kind, id) => {
        locks.push(`${kind}:${id}`);
    });
    vi.spyOn(CommitteeOperationSupport, 'Read').mockImplementation(async <T>(params: RunViewParams[]) => {
        if (state.readFails) throw new Error('Reading the committee references failed: timeout.');
        return params.map((p) => answer(p)) as T[][];
    });
    vi.spyOn(CommitteeOrganizationAccess.prototype, 'CanActForOrganization').mockImplementation(async () => state.mayActForOrganization);
    vi.spyOn(CommitteeOwnerSeats, 'CreatorNeedsSystemOwner').mockImplementation(async () => state.creatorNeedsSystemOwner);
    vi.spyOn(CommitteeOwnerSeats, 'CreateOwnedBySystem').mockImplementation(async () => {
        if (state.systemCreateRefusal != null) throw new Error(state.systemCreateRefusal);
        return NEW_COMMITTEE_ID;
    });
});

async function validate(): Promise<ValidationResult> {
    return new CommitteeEntityServer().ValidateAsync();
}

function messages(result: ValidationResult): string[] {
    return result.Errors.map((e) => e.Message);
}

describe('CommitteeEntityServer, a committee saved directly', () => {
    describe('by a caller whose standing is the organization manager role', () => {
        it('refuses a new committee whose name the organization already uses, whatever its case and spacing', async () => {
            state.existingNames = ['finance'];
            row.Name = '  Finance ';
            const result = await validate();
            expect(result.Success).toBe(false);
            expect(messages(result)).toEqual([CommitteeOperationRules.DuplicateNameReason('Finance')]);
        });

        it('accepts a new committee with a name the organization does not use', async () => {
            state.existingNames = ['Finance Subgroup'];
            const result = await validate();
            expect(result.Success).toBe(true);
            expect(result.Errors).toHaveLength(0);
        });

        it('refuses a new committee for an organization the caller cannot act for', async () => {
            state.mayActForOrganization = false;
            expect(messages(await validate())).toEqual([CommitteeOperationRules.OrganizationForbiddenReason]);
        });

        it('refuses a second committee of one transaction group that takes the first one\'s name', async () => {
            row.Group = {};
            const first = new CommitteeEntityServer();
            expect((await first.ValidateAsync()).Success).toBe(true);
            expect((await first.ValidateAsync()).Success).toBe(true);

            row.Name = '  finance ';
            expect(messages(await new CommitteeEntityServer().ValidateAsync())).toEqual([CommitteeOperationRules.DuplicateNameReason(CommitteeOperationRules.NormalizeName(row.Name))]);

            row.Name = 'Audit';
            expect((await new CommitteeEntityServer().ValidateAsync()).Success).toBe(true);
        });

        it('lets the same name through in another transaction group, another organization, or no group', async () => {
            row.Group = {};
            expect((await validate()).Success).toBe(true);
            row.OrganizationID = OTHER_ORG_ID;
            expect((await validate()).Success).toBe(true);

            row.OrganizationID = ORG_ID;
            row.Group = {};
            expect((await validate()).Success).toBe(true);
            row.Group = null;
            expect((await validate()).Success).toBe(true);
            expect((await validate()).Success).toBe(true);
        });

        it('refuses a new committee with no organization, and one with no name', async () => {
            row.OrganizationID = null;
            expect(messages(await validate())).toEqual([CommitteeOperationRules.OrganizationRequiredReason]);

            row.OrganizationID = ORG_ID;
            row.Name = '   ';
            expect(messages(await validate())).toEqual([CommitteeOperationRules.NameReason('   ')]);
        });

        it('refuses a parent of another organization and a parent that does not exist, and accepts one of the same organization', async () => {
            row.ParentID = PARENT_ID;
            state.parentOrganizationID = OTHER_ORG_ID;
            expect(messages(await validate())).toEqual([CommitteeOperationRules.ParentOrganizationReason]);

            state.parentFound = false;
            expect(messages(await validate())).toEqual([CommitteeOperationRules.ParentOrganizationReason]);

            state.parentFound = true;
            state.parentOrganizationID = ORG_ID;
            expect((await validate()).Success).toBe(true);
        });

        it('checks a rename against the organization\'s other committees, leaving the committee itself out', async () => {
            row.IsSaved = true;
            row.Stored = { Name: 'Budget', OrganizationID: ORG_ID, ParentID: null };
            state.existingNames = ['Finance'];
            expect(messages(await validate())).toEqual([CommitteeOperationRules.DuplicateNameReason('Finance')]);
            expect(filters.find((f) => f.startsWith('OrganizationID ='))).toContain(`AND ID <> '${COMMITTEE_ID}'`);
        });

        it('does not re-check a saved committee whose name, organization and parent are as stored', async () => {
            row.IsSaved = true;
            state.existingNames = ['Finance'];
            expect((await validate()).Success).toBe(true);
            expect(filters).toContain(`ID = '${COMMITTEE_ID}'`);
            expect(filters.some((f) => f.startsWith('OrganizationID ='))).toBe(false);
        });

        it('checks a saved committee against the stored row, whatever the entity object was loaded with', async () => {
            row.IsSaved = true;
            row.ParentID = PARENT_ID;
            state.parentOrganizationID = OTHER_ORG_ID;
            expect(messages(await validate())).toEqual([CommitteeOperationRules.ParentOrganizationReason]);

            row.ParentID = null;
            row.Stored = { Name: 'Finance', OrganizationID: OTHER_ORG_ID, ParentID: null };
            state.mayActForOrganization = false;
            expect(messages(await validate())).toEqual([CommitteeOperationRules.OrganizationForbiddenReason]);
        });

        it('runs the rules on a saved committee whose stored row cannot be found', async () => {
            row.IsSaved = true;
            row.Stored = null;
            state.existingNames = ['Finance'];
            expect(messages(await validate())).toEqual([CommitteeOperationRules.DuplicateNameReason('Finance')]);
        });

        it('refuses the save when a read fails, rather than letting it through', async () => {
            state.readFails = true;
            const result = await validate();
            expect(result.Success).toBe(false);
            expect(messages(result)[0]).toContain('timeout');
        });

        it('saves a new committee in one transaction under the organization\'s lock, with the name normalized', async () => {
            row.Name = '  Finance   Committee ';
            expect(await new CommitteeEntityServer().Save()).toBe(true);
            expect(transactions).toBe(1);
            expect(locks).toEqual([`organization:${ORG_ID}`]);
            expect(row.Name).toBe(CommitteeOperationRules.NormalizeName('  Finance   Committee '));
            expect(row.Saves).toBe(1);
        });

        it('returns false when the locked save does not complete', async () => {
            row.SaveResult = false;
            expect(await new CommitteeEntityServer().Save()).toBe(false);
            expect(locks).toEqual([`organization:${ORG_ID}`]);
        });

        it('saves an unchanged-identity update without the lock', async () => {
            row.IsSaved = true;
            expect(await new CommitteeEntityServer().Save()).toBe(true);
            expect(transactions).toBe(0);
            expect(locks).toHaveLength(0);
        });

        it('saves an update whose name differs from the stored row under the lock', async () => {
            row.IsSaved = true;
            row.Stored = { Name: 'Budget', OrganizationID: ORG_ID, ParentID: null };
            expect(await new CommitteeEntityServer().Save()).toBe(true);
            expect(transactions).toBe(1);
            expect(locks).toEqual([`organization:${ORG_ID}`]);
        });
    });

    describe('by a caller the rules do not bind', () => {
        beforeEach(() => {
            state.existingNames = ['Finance'];
            state.mayActForOrganization = false;
        });

        it('leaves the system user\'s saves alone (the operation writes as the system user, under its own lock)', async () => {
            row.User = new UserInfo(null, { ID: SYSTEM_USER_ID, UserRoles: [{ Role: MANAGER_ROLE }] });
            expect((await validate()).Success).toBe(true);
            expect(await new CommitteeEntityServer().Save()).toBe(true);
            expect(locks).toHaveLength(0);
        });

        it('leaves Committees staff alone, even when they also hold the manager role', async () => {
            row.User = userWith(MANAGER_ROLE, STAFF_ROLE);
            expect((await validate()).Success).toBe(true);
            expect(await new CommitteeEntityServer().Save()).toBe(true);
            expect(locks).toHaveLength(0);
        });

        it('leaves a caller without the manager role to their own permissions', async () => {
            row.User = userWith('Committee Member');
            expect((await validate()).Success).toBe(true);
            expect(filters).toHaveLength(0);
        });
    });

    describe('by a creator Collaboration would not seat as its owner', () => {
        beforeEach(() => {
            row.User = userWith(STAFF_ROLE);
            state.creatorNeedsSystemOwner = true;
        });

        it('has the system user create the new committee and seat the creator, then loads the saved row', async () => {
            const committee = new CommitteeEntityServer();
            expect(await committee.Save()).toBe(true);
            expect(CommitteeOwnerSeats.CreateOwnedBySystem).toHaveBeenCalledWith(committee, row.User, provider);
            expect(CommitteeOwnerSeats.CreatorNeedsSystemOwner).toHaveBeenCalledWith(ORG_ID, row.User, provider);
            expect(row.LoadedID).toBe(NEW_COMMITTEE_ID);
            expect(row.Saves).toBe(0);
        });

        it('asks about the parent\'s organization for a sub-committee that names none', async () => {
            row.OrganizationID = null;
            row.ParentID = PARENT_ID;
            state.parentOrganizationID = OTHER_ORG_ID;
            expect(await new CommitteeEntityServer().Save()).toBe(true);
            expect(CommitteeOwnerSeats.CreatorNeedsSystemOwner).toHaveBeenCalledWith(OTHER_ORG_ID, row.User, provider);
        });

        it('returns false with the reason when the system user\'s save is refused', async () => {
            state.systemCreateRefusal = 'Space change refused: only an owner of the parent may create a space under it.';
            expect(await new CommitteeEntityServer().Save()).toBe(false);
            expect(row.Results).toEqual([expect.objectContaining({ Success: false, Type: 'create', Message: state.systemCreateRefusal })]);
            expect(row.Saves).toBe(0);
        });

        it('returns false when the saved committee cannot be read back', async () => {
            row.LoadResult = false;
            expect(await new CommitteeEntityServer().Save()).toBe(false);
            expect(row.Results[0].Message).toBe('The committee was saved but could not be read back.');
        });

        it('saves the ordinary way a committee that is already saved', async () => {
            row.IsSaved = true;
            expect(await new CommitteeEntityServer().Save()).toBe(true);
            expect(CommitteeOwnerSeats.CreateOwnedBySystem).not.toHaveBeenCalled();
            expect(row.Saves).toBe(1);
        });

        it('saves the ordinary way a committee with no organization and no parent', async () => {
            row.OrganizationID = null;
            expect(await new CommitteeEntityServer().Save()).toBe(true);
            expect(CommitteeOwnerSeats.CreatorNeedsSystemOwner).not.toHaveBeenCalled();
            expect(row.Saves).toBe(1);
        });

        it('saves the ordinary way inside a transaction group', async () => {
            row.Group = {};
            expect(await new CommitteeEntityServer().Save()).toBe(true);
            expect(CommitteeOwnerSeats.CreateOwnedBySystem).not.toHaveBeenCalled();
            expect(row.Saves).toBe(1);
        });

        it('leaves a creator without Create on committees to the ordinary save, which refuses them', async () => {
            row.MayCreate = false;
            await new CommitteeEntityServer().Save();
            expect(CommitteeOwnerSeats.CreateOwnedBySystem).not.toHaveBeenCalled();
            expect(row.Saves).toBe(1);
        });

        it('leaves a committee that does not validate to the ordinary save, which reports why', async () => {
            row.BaseValid = false;
            await new CommitteeEntityServer().Save();
            expect(CommitteeOwnerSeats.CreateOwnedBySystem).not.toHaveBeenCalled();
        });

        it('leaves a caller the organization rules bind to the ordinary save, under the organization lock', async () => {
            row.User = userWith(MANAGER_ROLE);
            expect(await new CommitteeEntityServer().Save()).toBe(true);
            expect(CommitteeOwnerSeats.CreatorNeedsSystemOwner).not.toHaveBeenCalled();
            expect(CommitteeOwnerSeats.CreateOwnedBySystem).not.toHaveBeenCalled();
            expect(locks).toEqual([`organization:${ORG_ID}`]);
            expect(row.Saves).toBe(1);
        });
    });

    it('saves the ordinary way for a creator Collaboration seats', async () => {
        row.User = userWith(STAFF_ROLE);
        expect(await new CommitteeEntityServer().Save()).toBe(true);
        expect(CommitteeOwnerSeats.CreateOwnedBySystem).not.toHaveBeenCalled();
        expect(row.Saves).toBe(1);
    });
});
