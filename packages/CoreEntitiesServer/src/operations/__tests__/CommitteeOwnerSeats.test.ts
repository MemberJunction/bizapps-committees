import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BaseEntity, UserInfo, type IMetadataProvider, type RunViewParams } from '@memberjunction/core';
import { CollaborationEngine, SpaceOrganizationAccess } from '@mj-biz-apps/collaboration-core-entities-server';
import type { CommitteeEntityCustom } from '@mj-biz-apps/committees-entities';

const ORG_ID = '0a000000-0000-4000-8000-00000000000a';
const PARENT_ORG_ID = '0b000000-0000-4000-8000-00000000000b';
const PARENT_ID = '1a000000-0000-4000-8000-00000000001a';
const COMMITTEE_ID = '0e000000-0000-4000-8000-00000000000e';
const CREATOR_ID = '0d000000-0000-4000-8000-00000000000d';
const SYSTEM_ID = '0f000000-0000-4000-8000-00000000000f';
const SEATS = 'MJ_BizApps_Collaboration: Space Members';

vi.mock('@memberjunction/generic-database-provider', () => ({
    UserCache: { Instance: { GetSystemUser: () => null } },
}));

const { CommitteeOperationSupport } = await import('../CommitteeOperationSupport.js');
const { CommitteeOwnerSeats } = await import('../CommitteeOwnerSeats.js');

/** A record the code under test fills: what was set on it, by field name. */
interface FakeRecord {
    ID: string;
    Entity: string;
    User: UserInfo;
    Values: Record<string, string | boolean | null>;
}

/** One field of the committee a caller filled: where it lives and whether the caller gave it a value. */
interface SourceField {
    Name: string;
    Value: string | boolean | null;
    OnSpace: boolean;
    Set: boolean;
}

const provider = {} as IMetadataProvider;
const system = new UserInfo(null, { ID: SYSTEM_ID, UserRoles: [] });
const creator = new UserInfo(null, { ID: CREATOR_ID, UserRoles: [] });
const reads: RunViewParams[] = [];
const created: FakeRecord[] = [];
const saved: FakeRecord[] = [];
const state = { mayHoldSeat: false, mayAct: true, seated: false, ownerRole: true, saveRefusal: null as string | null, transactions: 0 };

/** A record whose property writes and `Set` calls both land in `Values`. */
function fakeRecord(entity: string, user: UserInfo): FakeRecord {
    const values: Record<string, string | boolean | null> = {};
    const record = { ID: COMMITTEE_ID, Entity: entity, User: user, Values: values, Set: (name: string, value: string | boolean | null) => { values[name] = value; } };
    return new Proxy(record, {
        set(target, name: string, value: string | boolean | null): boolean {
            if (name in target) return Reflect.set(target, name, value);
            values[name] = value;
            return true;
        },
    });
}

/** The committee a caller filled, as the copy reads it: own fields on the row, inherited ones on the space row. */
function sourceCommittee(fields: SourceField[]): CommitteeEntityCustom {
    const fieldOf = (name: string, onSpace: boolean): { NeverSet: boolean } | null => {
        const field = fields.find((f) => f.Name === name);
        if (field == null) return null;
        return { NeverSet: !(field.Set && field.OnSpace === onSpace) };
    };
    const source = {
        Fields: fields.map((f) => ({ Name: f.Name })),
        Get: (name: string) => fields.find((f) => f.Name === name)?.Value ?? null,
        GetFieldByName: (name: string) => fieldOf(name, false),
        ISAParentEntity: { GetFieldByName: (name: string) => fieldOf(name, true) },
    };
    return source as object as CommitteeEntityCustom;
}

beforeEach(() => {
    reads.length = 0;
    created.length = 0;
    saved.length = 0;
    Object.assign(state, { mayHoldSeat: false, mayAct: true, seated: false, ownerRole: true, saveRefusal: null, transactions: 0 });
    vi.restoreAllMocks();
    vi.spyOn(CommitteeOperationSupport, 'SystemUser').mockReturnValue(system);
    vi.spyOn(CommitteeOperationSupport, 'InTransaction').mockImplementation(<T>(_p: IMetadataProvider, work: () => Promise<T>) => {
        state.transactions += 1;
        return work();
    });
    vi.spyOn(CommitteeOperationSupport, 'Read').mockImplementation(async <T>(params: RunViewParams[]) => {
        reads.push(...params);
        return params.map((p) => {
            if (p.EntityName === SEATS) return state.seated ? [{ ID: 'seat' }] : [];
            return [{ OrganizationID: PARENT_ORG_ID }];
        }) as T[][];
    });
    vi.spyOn(CommitteeOperationSupport, 'NewRecord').mockImplementation(async <T extends BaseEntity>(_p: IMetadataProvider, entity: string, user: UserInfo) => {
        const record = fakeRecord(entity, user);
        created.push(record);
        return record as object as T;
    });
    vi.spyOn(CommitteeOperationSupport, 'Save').mockImplementation(async (entity: BaseEntity) => {
        const record = entity as object as FakeRecord;
        if (state.saveRefusal != null && record.Entity !== SEATS) throw new Error(state.saveRefusal);
        saved.push(record);
    });
    vi.spyOn(CollaborationEngine.Instance, 'EnsureLoaded').mockResolvedValue();
    vi.spyOn(CollaborationEngine.Instance, 'SpaceRoleTypeByCode').mockImplementation(() =>
        (state.ownerRole ? { ID: 'role-owner' } : undefined) as ReturnType<CollaborationEngine['SpaceRoleTypeByCode']>);
    vi.spyOn(SpaceOrganizationAccess.prototype, 'MayHoldTeamSeat').mockImplementation(async () => state.mayHoldSeat);
    vi.spyOn(SpaceOrganizationAccess.prototype, 'MayActForOrganization').mockImplementation(async () => state.mayAct);
});

describe('CommitteeOwnerSeats', () => {
    describe('the organization of a new committee', () => {
        it('is the one the committee names, without a read', async () => {
            expect(await CommitteeOwnerSeats.OrganizationOfNew(ORG_ID, PARENT_ID, provider)).toBe(ORG_ID);
            expect(reads).toHaveLength(0);
        });

        it('is its parent\'s when it names none, read as the system user', async () => {
            expect(await CommitteeOwnerSeats.OrganizationOfNew(null, PARENT_ID, provider)).toBe(PARENT_ORG_ID);
            expect(reads[0].ExtraFilter).toBe(`ID = '${PARENT_ID}'`);
            expect(vi.mocked(CommitteeOperationSupport.Read).mock.calls[0][2]).toBe(system);
        });

        it('is none when the committee names no organization and no usable parent', async () => {
            expect(await CommitteeOwnerSeats.OrganizationOfNew(null, null, provider)).toBeNull();
            expect(await CommitteeOwnerSeats.OrganizationOfNew(null, 'not-an-id', provider)).toBeNull();
            expect(reads).toHaveLength(0);
        });
    });

    describe('whether the system user must own the committee', () => {
        it('is true for a creator who may act for the organization and may not hold a Team seat in it', async () => {
            expect(await CommitteeOwnerSeats.CreatorNeedsSystemOwner(ORG_ID, creator, provider)).toBe(true);
            expect(SpaceOrganizationAccess.prototype.MayHoldTeamSeat).toHaveBeenCalledWith(ORG_ID, CREATOR_ID, creator, provider);
        });

        it('is false for a creator Collaboration seats: they own the committee themself', async () => {
            state.mayHoldSeat = true;
            expect(await CommitteeOwnerSeats.CreatorNeedsSystemOwner(ORG_ID, creator, provider)).toBe(false);
        });

        it('is false for a creator who may not act for the organization: their save is refused as before', async () => {
            state.mayAct = false;
            expect(await CommitteeOwnerSeats.CreatorNeedsSystemOwner(ORG_ID, creator, provider)).toBe(false);
        });
    });

    describe('a committee the system user creates for its creator', () => {
        const filled: SourceField[] = [
            { Name: 'ID', Value: 'caller-id', OnSpace: false, Set: true },
            { Name: 'TypeID', Value: 'type', OnSpace: false, Set: true },
            { Name: 'IsPublic', Value: false, OnSpace: false, Set: true },
            { Name: 'MissionStatement', Value: null, OnSpace: false, Set: false },
            { Name: 'Name', Value: 'Finance', OnSpace: true, Set: true },
            { Name: 'OrganizationID', Value: ORG_ID, OnSpace: true, Set: true },
            { Name: 'OwnerID', Value: CREATOR_ID, OnSpace: true, Set: true },
            { Name: 'Description', Value: null, OnSpace: true, Set: false },
        ];

        it('carries the values the caller gave, on the committee and on its space, but not the key or the owner', async () => {
            const id = await CommitteeOwnerSeats.CreateOwnedBySystem(sourceCommittee(filled), creator, provider);
            expect(id).toBe(COMMITTEE_ID);
            expect(created[0].Entity).toBe('Committees: Committees');
            expect(created[0].User).toBe(system);
            expect(created[0].Values).toEqual({ TypeID: 'type', IsPublic: false, Name: 'Finance', OrganizationID: ORG_ID });
        });

        it('saves the committee and then the creator\'s owner seat, in one transaction', async () => {
            await CommitteeOwnerSeats.CreateOwnedBySystem(sourceCommittee(filled), creator, provider);
            expect(state.transactions).toBe(1);
            expect(saved.map((r) => r.Entity)).toEqual(['Committees: Committees', SEATS]);
            expect(saved[1].User).toBe(system);
            expect(saved[1].Values).toEqual({ SpaceID: COMMITTEE_ID, UserID: CREATOR_ID, SpaceRoleTypeID: 'role-owner', Band: 'Team', Status: 'Active' });
        });

        it('throws the refusal of a committee that is not saved, and seats nobody', async () => {
            state.saveRefusal = 'Space change refused: only an owner of the parent may create a space under it.';
            await expect(CommitteeOwnerSeats.CreateOwnedBySystem(sourceCommittee(filled), creator, provider)).rejects.toThrow(state.saveRefusal);
            expect(saved).toHaveLength(0);
        });
    });

    describe('an owner seat', () => {
        it('is not written for the system user, who owns what it creates', async () => {
            await CommitteeOwnerSeats.Seat(COMMITTEE_ID, SYSTEM_ID, provider);
            expect(reads).toHaveLength(0);
            expect(saved).toHaveLength(0);
        });

        it('is left alone when the user already holds an Active seat', async () => {
            state.seated = true;
            await CommitteeOwnerSeats.Seat(COMMITTEE_ID, CREATOR_ID, provider);
            expect(reads[0].ExtraFilter).toBe(`SpaceID = '${COMMITTEE_ID}' AND UserID = '${CREATOR_ID}' AND Status = 'Active'`);
            expect(saved).toHaveLength(0);
        });

        it('is refused for an ID that is not one, before anything is read', async () => {
            await expect(CommitteeOwnerSeats.Seat(COMMITTEE_ID, `x' OR 1=1 --`, provider)).rejects.toThrow('an ID is not valid');
            expect(reads).toHaveLength(0);
        });

        it('throws when Collaboration has no owner role', async () => {
            state.ownerRole = false;
            await expect(CommitteeOwnerSeats.Seat(COMMITTEE_ID, CREATOR_ID, provider)).rejects.toThrow('Collaboration has no owner role');
            expect(saved).toHaveLength(0);
        });
    });
});
