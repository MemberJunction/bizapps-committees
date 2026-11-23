import { beforeEach, describe, expect, it, vi } from 'vitest';

interface TestUser {
    ID: string;
    LinkedEntityID: string | null;
    LinkedEntityRecordID: string | null;
}

const state = vi.hoisted(() => ({
    currentUser: null as TestUser | null,
    provider: { Name: 'test-provider' },
    resolve: vi.fn(),
    logError: vi.fn(),
}));

vi.mock('@memberjunction/core', () => ({
    Metadata: class {
        public static get Provider(): { Name: string } {
            return state.provider;
        }
        public get CurrentUser(): TestUser | null {
            return state.currentUser;
        }
    },
    RunView: class {},
    LogError: state.logError,
}));

vi.mock('@mj-biz-apps/common-entities', () => ({
    ResolvePersonIDForUser: state.resolve,
}));

vi.mock('@mj-biz-apps/committees-core/lookup', () => ({
    CommitteesLookupEngine: { Instance: {} },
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
