import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@memberjunction/server', () => ({
    BaseServerMiddleware: class BaseServerMiddleware {},
    GetReadWriteProvider: () => null,
}));

const PERSON_ID = '66666666-6666-4666-8666-666666666601';
vi.mock('@mj-biz-apps/common-entities', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@mj-biz-apps/common-entities')>()),
    ResolvePersonIDForUser: async () => PERSON_ID,
}));

import { BaseRemotableOperation, RunView, type UserInfo } from '@memberjunction/core';
import { MJGlobal } from '@memberjunction/global';
import {
    CommitteesLookupEngine,
    CommitteesOperation,
    MAX_COMMITTEE_LINKS_PER_MEETING,
} from '@mj-biz-apps/committees-core';
import {
    COMMITTEES_ENTITY_ID,
    CommitteeSpaceServerDriver,
    EnsureMeetingGovernanceServerOperation,
    TermSpaceServerDriver,
    CommitteeOrganizationAccess,
} from '@mj-biz-apps/committees-core-entities-server';
import { BaseSpaceTypeServerDriver } from '@mj-biz-apps/collaboration-core-entities-server';
import { CommitteeAuthorization } from '../authorization/CommitteeAuthorization.js';
import { LoadCommitteesServer } from '../index.js';

const COMMITTEE_ID = '11111111-1111-4111-8111-111111111111';
const MEETING_ID = '88888888-8888-4888-8888-888888888801';
const MOTION_ID = '99999999-9999-4999-8999-999999999901';
const TERM_ID = '22222222-2222-4222-8222-222222222222';
const OFFICER_ROLE_ID = '44444444-4444-4444-8444-444444444402';
const MEMBER_ROLE_ID = '44444444-4444-4444-8444-444444444403';

const CONTEXT_USER = { ID: '33333333-3333-4333-8333-333333333333', Email: 'u@example.org', Name: 'User' } as UserInfo;

describe('CommitteeAuthorization & Server Bootstrap (C4)', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        vi.spyOn(CommitteesLookupEngine.Instance, 'Config').mockResolvedValue();
        vi.spyOn(CommitteesLookupEngine.Instance, 'IsOfficerRole').mockImplementation(
            (roleId: string | null | undefined) => (roleId ?? '').toLowerCase() === OFFICER_ROLE_ID.toLowerCase()
        );
    });

    it('resolves meeting owning CommitteeID via Meeting Governances or Tasks Meeting Links', async () => {
        const spy = vi.spyOn(RunView.prototype, 'RunViews')
            .mockResolvedValueOnce([
                { Success: true, Results: [{ CommitteeID: COMMITTEE_ID }] },
                { Success: true, Results: [] },
            ] as Awaited<ReturnType<RunView['RunViews']>>)
            .mockResolvedValueOnce([
                { Success: true, Results: [] },
                { Success: true, Results: [{ RecordID: COMMITTEE_ID }] },
            ] as Awaited<ReturnType<RunView['RunViews']>>);

        expect(await CommitteeAuthorization.GetMeetingCommitteeID(MEETING_ID, CONTEXT_USER)).toBe(COMMITTEE_ID);
        expect(await CommitteeAuthorization.GetMeetingCommitteeID(MEETING_ID, CONTEXT_USER)).toBe(COMMITTEE_ID);

        const entitiesQueried = spy.mock.calls[0][0].map(q => q.EntityName);
        expect(entitiesQueried).toEqual([
            'Committees: Meeting Governances',
            'MJ_BizApps_Tasks: Meeting Links',
        ]);
        expect(spy.mock.calls[0][0][1].ExtraFilter).toContain(COMMITTEES_ENTITY_ID);
        expect(spy.mock.calls[0][0][1].MaxRows).toBe(MAX_COMMITTEE_LINKS_PER_MEETING + 1);
    });

    it('fails closed in GetMeetingCommitteeID on conflicting, malformed, duplicate, truncated, or failed committee link queries (M7)', async () => {
        const OTHER_COMMITTEE_ID = '55555555-5555-4555-8555-555555555555';
        vi.spyOn(RunView.prototype, 'RunViews')
            // 1. Conflicting committee links with no governance -> null
            .mockResolvedValueOnce([
                { Success: true, Results: [] },
                { Success: true, Results: [{ ID: 'l1', RecordID: COMMITTEE_ID }, { ID: 'l2', RecordID: OTHER_COMMITTEE_ID }] },
            ] as Awaited<ReturnType<RunView['RunViews']>>)
            // 2. Governance disagrees with committee link -> null
            .mockResolvedValueOnce([
                { Success: true, Results: [{ CommitteeID: COMMITTEE_ID }] },
                { Success: true, Results: [{ ID: 'l1', RecordID: OTHER_COMMITTEE_ID }] },
            ] as Awaited<ReturnType<RunView['RunViews']>>)
            // 3. Malformed committee link -> null
            .mockResolvedValueOnce([
                { Success: true, Results: [] },
                { Success: true, Results: [{ ID: 'l1', RecordID: 'not-a-uuid' }] },
            ] as Awaited<ReturnType<RunView['RunViews']>>)
            // 4. Ambiguous duplicate links (raw + composite) -> null
            .mockResolvedValueOnce([
                { Success: true, Results: [] },
                { Success: true, Results: [{ ID: 'l1', RecordID: COMMITTEE_ID }, { ID: 'l2', RecordID: `ID|${COMMITTEE_ID}` }] },
            ] as Awaited<ReturnType<RunView['RunViews']>>)
            // 5. Truncated links (TotalRowCount > returned rows) -> null
            .mockResolvedValueOnce([
                { Success: true, Results: [] },
                { Success: true, Results: [{ ID: 'l1', RecordID: COMMITTEE_ID }], TotalRowCount: MAX_COMMITTEE_LINKS_PER_MEETING + 5 },
            ] as Awaited<ReturnType<RunView['RunViews']>>)
            // 6. Single composite ID|<uuid> link -> resolves cleanly
            .mockResolvedValueOnce([
                { Success: true, Results: [] },
                { Success: true, Results: [{ ID: 'l1', RecordID: `ID|${COMMITTEE_ID.toUpperCase()}` }] },
            ] as Awaited<ReturnType<RunView['RunViews']>>);

        expect(await CommitteeAuthorization.GetMeetingCommitteeID(MEETING_ID, CONTEXT_USER)).toBeNull();
        expect(await CommitteeAuthorization.GetMeetingCommitteeID(MEETING_ID, CONTEXT_USER)).toBeNull();
        expect(await CommitteeAuthorization.GetMeetingCommitteeID(MEETING_ID, CONTEXT_USER)).toBeNull();
        expect(await CommitteeAuthorization.GetMeetingCommitteeID(MEETING_ID, CONTEXT_USER)).toBeNull();
        expect(await CommitteeAuthorization.GetMeetingCommitteeID(MEETING_ID, CONTEXT_USER)).toBeNull();
        expect(await CommitteeAuthorization.GetMeetingCommitteeID(MEETING_ID, CONTEXT_USER)).toBe(COMMITTEE_ID);
    });

    it('resolves motion owning CommitteeID directly or via its MeetingID', async () => {
        vi.spyOn(RunView.prototype, 'RunView').mockResolvedValueOnce({
            Success: true,
            Results: [{ CommitteeID: null, MeetingID: MEETING_ID }],
            RowCount: 1,
            TotalRowCount: 1,
            ExecutionTime: 1,
            ErrorMessage: '',
        });
        vi.spyOn(RunView.prototype, 'RunViews').mockResolvedValueOnce([
            { Success: true, Results: [{ CommitteeID: COMMITTEE_ID }] },
            { Success: true, Results: [] },
        ] as Awaited<ReturnType<RunView['RunViews']>>);

        const committeeID = await CommitteeAuthorization.GetMotionCommitteeID(MOTION_ID, CONTEXT_USER);
        expect(committeeID).toBe(COMMITTEE_ID);
    });

    it('authorizes officers via Committees: Terms ParentID filter and blocks regular members from acting as officers', async () => {
        const staffSpy = vi.spyOn(CommitteeOrganizationAccess.prototype, 'IsCommitteesStaff').mockResolvedValue(false);
        const runViewSpy = vi.spyOn(RunView.prototype, 'RunView').mockResolvedValue({
            Success: true,
            Results: [{ ID: TERM_ID }],
            RowCount: 1,
            TotalRowCount: 1,
            ExecutionTime: 1,
            ErrorMessage: '',
        });
        vi.spyOn(RunView.prototype, 'RunViews')
            // officer call: active memberships
            .mockResolvedValueOnce([
                { Success: true, Results: [{ RoleID: OFFICER_ROLE_ID }] },
            ] as Awaited<ReturnType<RunView['RunViews']>>)
            // member call: active memberships
            .mockResolvedValueOnce([
                { Success: true, Results: [{ RoleID: MEMBER_ROLE_ID }] },
            ] as Awaited<ReturnType<RunView['RunViews']>>);

        expect(await CommitteeAuthorization.CanActOnCommittee(COMMITTEE_ID, CONTEXT_USER)).toBe(true);
        expect(await CommitteeAuthorization.CanActOnCommittee(COMMITTEE_ID, CONTEXT_USER)).toBe(false);

        expect(staffSpy).toHaveBeenCalledTimes(2);
        const termsQuery = runViewSpy.mock.calls[0][0];
        expect(termsQuery.EntityName).toBe('Committees: Terms');
        expect(termsQuery.ExtraFilter).toBe(`ParentID = '${COMMITTEE_ID}'`);
    });

    it('LoadCommitteesServer registers C4 space drivers without errors', () => {
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
        LoadCommitteesServer();
        const comm = MJGlobal.Instance.ClassFactory.CreateInstance<BaseSpaceTypeServerDriver>(
            BaseSpaceTypeServerDriver,
            'committee'
        );
        const term = MJGlobal.Instance.ClassFactory.CreateInstance<BaseSpaceTypeServerDriver>(
            BaseSpaceTypeServerDriver,
            'committee-term'
        );
        expect(comm).toBeInstanceOf(CommitteeSpaceServerDriver);
        expect(term).toBeInstanceOf(TermSpaceServerDriver);
        const ensureOp = MJGlobal.Instance.ClassFactory.CreateInstance<BaseRemotableOperation>(
            BaseRemotableOperation,
            CommitteesOperation.EnsureMeetingGovernance
        );
        expect(ensureOp).toBeInstanceOf(EnsureMeetingGovernanceServerOperation);
    });
});
