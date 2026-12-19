import { beforeEach, describe, expect, it, vi } from 'vitest';

interface TestUser {
    ID: string;
    LinkedEntityID: string | null;
    LinkedEntityRecordID: string | null;
    UserRoles?: Array<{ RoleID: string; Role: string }>;
}

interface TestViewParams {
    EntityName: string;
    ExtraFilter?: string;
}

const state = vi.hoisted(() => ({
    currentUser: null as TestUser | null,
    provider: { Name: 'test-provider' },
    resolve: vi.fn(),
    logError: vi.fn(),
    applications: [] as Array<{ ID: string; Name: string }>,
    applicationRoles: [] as Array<{ ApplicationID: string; RoleID: string; CanAdmin: boolean }>,
    userInfoConfig: vi.fn(async (): Promise<void> => undefined),
    lookupConfig: vi.fn(async (): Promise<void> => undefined),
    officerRoleIDs: new Set<string>(),
    /** Rows each entity's read returns. */
    rows: {} as Record<string, object[]>,
    reads: [] as TestViewParams[],
}));

vi.mock('@memberjunction/core', () => ({
    Metadata: class {
        public static get Provider(): { Name: string } {
            return state.provider;
        }
        public get CurrentUser(): TestUser | null {
            return state.currentUser;
        }
        public get Applications(): Array<{ ID: string; Name: string }> {
            return state.applications;
        }
    },
    RunView: class {
        public async RunView(params: TestViewParams): Promise<{ Success: boolean; Results: object[] }> {
            state.reads.push(params);
            return { Success: true, Results: state.rows[params.EntityName] ?? [] };
        }
    },
    LogError: state.logError,
}));

vi.mock('@memberjunction/core-entities', () => ({
    UserInfoEngine: {
        Instance: {
            Config: state.userInfoConfig,
            get ApplicationRoles() {
                return state.applicationRoles;
            },
        },
    },
}));

vi.mock('@mj-biz-apps/common-entities', () => ({
    ResolvePersonIDForUser: state.resolve,
}));

vi.mock('@mj-biz-apps/committees-core/lookup', () => ({
    CommitteesLookupEngine: {
        Instance: {
            Config: state.lookupConfig,
            IsOfficerRole: (roleID: string): boolean => state.officerRoleIDs.has(roleID),
        },
    },
}));

import { CommitteePermissionHelper } from '../committee-permission-helper';

const USER_ID = 'D1000000-0000-4000-8000-000000000001';
const PERSON_ID = 'E1000000-0000-4000-8000-000000000001';

describe('CommitteePermissionHelper.GetCurrentPersonID', () => {
    beforeEach(() => {
        CommitteePermissionHelper.ClearCache();
        state.resolve.mockReset();
        state.logError.mockReset();
        state.currentUser = { ID: USER_ID, LinkedEntityID: 'F1000000-0000-4000-8000-000000000001', LinkedEntityRecordID: PERSON_ID };
    });

    it("resolves the user's Person through BizApps Common's ResolvePersonIDForUser, with the current user and provider", async () => {
        state.resolve.mockResolvedValue(PERSON_ID);
        expect(await CommitteePermissionHelper.GetCurrentPersonID()).toBe(PERSON_ID);
        expect(state.resolve).toHaveBeenCalledWith(state.currentUser, state.provider);
    });

    it('caches the Person for the same user', async () => {
        state.resolve.mockResolvedValue(PERSON_ID);
        await CommitteePermissionHelper.GetCurrentPersonID();
        await CommitteePermissionHelper.GetCurrentPersonID();
        expect(state.resolve).toHaveBeenCalledTimes(1);
    });

    it('returns null and logs when the lookup fails, instead of throwing', async () => {
        state.resolve.mockRejectedValue(new Error('Person lookup failed: boom'));
        expect(await CommitteePermissionHelper.GetCurrentPersonID()).toBeNull();
        expect(state.logError).toHaveBeenCalledTimes(1);
    });

    it('returns null without a lookup when no user is signed in', async () => {
        state.currentUser = null;
        expect(await CommitteePermissionHelper.GetCurrentPersonID()).toBeNull();
        expect(state.resolve).not.toHaveBeenCalled();
    });
});

const STAFF_APP_ID = 'A2000000-0000-4000-8000-000000000002';
const DEVELOPER_ROLE_ID = 'B2000000-0000-4000-8000-000000000002';
const UI_ROLE_ID = 'C2000000-0000-4000-8000-000000000002';
const COMMITTEE_ID = 'D2000000-0000-4000-8000-000000000002';
const ORG_ID = 'E2000000-0000-4000-8000-000000000002';

function signIn(roles: Array<{ RoleID: string; Role: string }>): void {
    state.currentUser = { ID: USER_ID, LinkedEntityID: null, LinkedEntityRecordID: PERSON_ID, UserRoles: roles };
}

describe('CommitteePermissionHelper staff and organization-manager rules', () => {
    beforeEach(() => {
        CommitteePermissionHelper.ClearCache();
        state.resolve.mockReset();
        state.resolve.mockResolvedValue(PERSON_ID);
        state.applications = [{ ID: STAFF_APP_ID, Name: 'Committee Management' }];
        state.applicationRoles = [{ ApplicationID: STAFF_APP_ID, RoleID: DEVELOPER_ROLE_ID, CanAdmin: true }, { ApplicationID: STAFF_APP_ID, RoleID: UI_ROLE_ID, CanAdmin: false }];
        state.rows = { 'MJ: User Applications': [{ ID: 'install' }] };
        state.reads = [];
    });

    it('is not staff for a UI user who installed Committee Management, and never reads installs', async () => {
        signIn([{ RoleID: UI_ROLE_ID, Role: 'UI' }]);
        expect(await CommitteePermissionHelper.IsStaffUser()).toBe(false);
        expect(state.reads.some((r) => r.EntityName === 'MJ: User Applications')).toBe(false);
    });

    it('is staff for a holder of Committees Staff', async () => {
        state.rows = {};
        signIn([{ RoleID: 'F2000000-0000-4000-8000-000000000002', Role: 'Committees Staff' }]);
        expect(await CommitteePermissionHelper.IsStaffUser()).toBe(true);
    });

    it('is staff for a role Committee Management grants CanAdmin, compared case-insensitively', async () => {
        state.rows = {};
        signIn([{ RoleID: DEVELOPER_ROLE_ID.toLowerCase(), Role: 'Developer' }]);
        expect(await CommitteePermissionHelper.IsStaffUser()).toBe(true);
    });

    it('gives an installer with no staff role no management controls', async () => {
        signIn([{ RoleID: UI_ROLE_ID, Role: 'UI' }]);
        const p = await CommitteePermissionHelper.GetPermissionsForCommittee(COMMITTEE_ID);
        expect(p.IsStaff).toBe(false);
        expect(p.CanManageMembers).toBe(false);
    });

    it("gives an organization manager the management controls of their organization's committee, not staff", async () => {
        state.rows = {
            'MJ_BizApps_Common: Relationships': [{ ToOrganizationID: ORG_ID.toLowerCase() }],
            'Committees: Committees': [{ OrganizationID: ORG_ID }],
        };
        signIn([{ RoleID: UI_ROLE_ID, Role: 'UI' }, { RoleID: 'A3000000-0000-4000-8000-000000000003', Role: 'Committees Organization Manager' }]);
        const p = await CommitteePermissionHelper.GetPermissionsForCommittee(COMMITTEE_ID);
        // CanEditCommittee stays false: the committee's own details are its Collaboration space's, which a manager cannot change
        expect(p).toMatchObject({ IsStaff: false, IsOfficer: false, CanManageMembers: true, CanManageMeetings: true, CanEditCommittee: false, CanView: true });
        const relationships = state.reads.find((r) => r.EntityName === 'MJ_BizApps_Common: Relationships');
        expect(relationships?.ExtraFilter).toContain(`FromPersonID = '${PERSON_ID}'`);
    });

    it("gives an organization manager nothing on another organization's committee", async () => {
        state.rows = {
            'MJ_BizApps_Common: Relationships': [{ ToOrganizationID: ORG_ID }],
            'Committees: Committees': [{ OrganizationID: 'B3000000-0000-4000-8000-000000000003' }],
        };
        signIn([{ RoleID: 'A3000000-0000-4000-8000-000000000003', Role: 'Committees Organization Manager' }]);
        const p = await CommitteePermissionHelper.GetPermissionsForCommittee(COMMITTEE_ID);
        expect(p.CanManageMembers).toBe(false);
        expect(p.CanView).toBe(false);
    });

    it('reads no organizations for a user without the manager role', async () => {
        state.rows = { 'MJ_BizApps_Common: Relationships': [{ ToOrganizationID: ORG_ID }], 'Committees: Committees': [{ OrganizationID: ORG_ID }] };
        signIn([{ RoleID: UI_ROLE_ID, Role: 'UI' }]);
        const p = await CommitteePermissionHelper.GetPermissionsForCommittee(COMMITTEE_ID);
        expect(p.CanManageMembers).toBe(false);
        expect(state.reads.some((r) => r.EntityName === 'MJ_BizApps_Common: Relationships')).toBe(false);
    });
});

describe('CommitteePermissionHelper session caching and lookup engine', () => {
    beforeEach(() => {
        CommitteePermissionHelper.ClearCache();
        state.resolve.mockReset();
        state.resolve.mockResolvedValue(PERSON_ID);
        state.userInfoConfig.mockClear();
        state.lookupConfig.mockClear();
        state.officerRoleIDs = new Set<string>();
        state.applications = [{ ID: STAFF_APP_ID, Name: 'Committee Management' }];
        state.applicationRoles = [];
        state.rows = {};
        state.reads = [];
    });

    it('deduplicates concurrent IsStaffUser calls and invalidates on user switch', async () => {
        signIn([{ RoleID: 'F2000000-0000-4000-8000-000000000002', Role: 'Committees Staff' }]);
        const [first, second] = await Promise.all([
            CommitteePermissionHelper.IsStaffUser(),
            CommitteePermissionHelper.IsStaffUser(),
        ]);
        expect(first).toBe(true);
        expect(second).toBe(true);
        expect(state.userInfoConfig).toHaveBeenCalledTimes(1);

        // Switching user (impersonation) must invalidate the cached staff flag
        state.currentUser = { ID: 'D1000000-0000-4000-8000-000000000009', LinkedEntityID: null, LinkedEntityRecordID: null, UserRoles: [{ RoleID: UI_ROLE_ID, Role: 'UI' }] };
        expect(await CommitteePermissionHelper.IsStaffUser()).toBe(false);
        expect(state.userInfoConfig).toHaveBeenCalledTimes(2);
    });

    it('uses CommitteesLookupEngine.IsOfficerRole and Terms.ParentID instead of issuing a Roles RunView', async () => {
        signIn([{ RoleID: UI_ROLE_ID, Role: 'UI' }]);
        state.officerRoleIDs = new Set(['role-chair']);
        state.rows = {
            'Committees: Memberships': [{ RoleID: 'role-chair', TermID: 'term-1' }],
            'Committees: Terms': [{ ID: 'term-1', ParentID: 'comm-1' }],
        };
        const memberships = await CommitteePermissionHelper.GetCurrentUserMemberships();
        expect(memberships).toEqual([
            { RoleID: 'role-chair', TermID: 'term-1', CommitteeID: 'comm-1', IsOfficer: true },
        ]);
        expect(state.lookupConfig).toHaveBeenCalledTimes(1);
        // Memberships and Terms only (the Person comes from BizApps Common's resolver; zero Roles RunView)
        expect(state.reads.map((r) => r.EntityName)).toEqual(['Committees: Memberships', 'Committees: Terms']);
    });
});
