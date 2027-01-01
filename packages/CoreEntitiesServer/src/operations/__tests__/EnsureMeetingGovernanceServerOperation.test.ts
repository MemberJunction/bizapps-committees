import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { UserInfo, type IMetadataProvider } from '@memberjunction/core';
import { type EnsureMeetingGovernanceOperationInput } from '@mj-biz-apps/committees-core';
import { MeetingGovernanceCorrelationService } from '../../services/MeetingGovernanceCorrelationService.js';
import { EnsureMeetingGovernanceServerOperation } from '../EnsureMeetingGovernanceServerOperation.js';

const MEETING_ID = '1111abcd-1111-4111-8111-1111efab1111';
const COMMITTEE_ID = '2222abcd-2222-4222-8222-2222cdef2222';
const GOVERNANCE_ID = '4444abcd-4444-4444-8444-4444efab4444';
const LINK_ID = '5555abcd-5555-4555-8555-5555cdef5555';
const TYPE_ID = '4e9c34b3-b69f-490b-b5b5-eb24e3bf9541';

const CALLER = new UserInfo(undefined, { ID: '8888abcd-8888-4888-8888-8888efab8888', Name: 'Committee Chair' });
const INVALID_USER = new UserInfo(undefined, { ID: 'not-a-uuid', Name: 'Invalid' });
const PROVIDER = {} as IMetadataProvider;

describe('EnsureMeetingGovernanceServerOperation (H6, M8-03, M8-06)', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('delegates valid payloads with strict ISO-8601 timezone timestamps to MeetingGovernanceCorrelationService and maps output cleanly', async () => {
        const spy = vi.spyOn(MeetingGovernanceCorrelationService.prototype, 'EnsureMeetingGovernance').mockResolvedValueOnce({
            Success: true,
            MeetingID: MEETING_ID,
            CommitteeID: COMMITTEE_ID,
            GovernanceID: GOVERNANCE_ID,
            GovernanceCreated: true,
            GovernanceUpdated: false,
            MeetingLinkID: LINK_ID,
            MeetingLinkCreated: true,
            MeetingLinkNormalized: false,
            MeetingTypeAssigned: true,
            MeetingTypeID: TYPE_ID,
            AtomicTransaction: true,
        });

        const op = new EnsureMeetingGovernanceServerOperation();
        const result = await op.ExecuteServer(
            {
                MeetingID: MEETING_ID,
                CommitteeID: COMMITTEE_ID,
                QuorumRequired: 5,
                QuorumMet: false,
                CallToOrderAt: '2026-06-01T15:05:00-05:00',
                AdjournedAt: null,
                HasExecutiveSession: true,
                EnsureCommitteeLink: true,
                EnsureCommitteeMeetingType: true,
            },
            { provider: PROVIDER, user: CALLER, emitProgress: () => undefined }
        );

        expect(result.Success).toBe(true);
        expect(result.Output).toEqual({
            MeetingID: MEETING_ID,
            CommitteeID: COMMITTEE_ID,
            GovernanceID: GOVERNANCE_ID,
            GovernanceCreated: true,
            GovernanceUpdated: false,
            MeetingLinkID: LINK_ID,
            MeetingLinkCreated: true,
            MeetingLinkNormalized: false,
            MeetingTypeAssigned: true,
            MeetingTypeID: TYPE_ID,
        });
        expect(spy).toHaveBeenCalledTimes(1);
        const passedOptions = spy.mock.calls[0][0];
        expect(passedOptions.CallToOrderAt).toBeInstanceOf(Date);
        expect(passedOptions.CallToOrderAt?.toISOString()).toBe('2026-06-01T20:05:00.000Z');
        expect(passedOptions.AdjournedAt).toBeNull();
        expect(spy.mock.calls[0][1]).toBe(CALLER);
        expect(spy.mock.calls[0][2]).toBe(PROVIDER);
    });

    it('strictly validates wire booleans, non-negative integers, impossible calendar dates, and timezone offsets (M8-06)', async () => {
        const op = new EnsureMeetingGovernanceServerOperation();
        const spy = vi.spyOn(MeetingGovernanceCorrelationService.prototype, 'EnsureMeetingGovernance');

        // Unauthorized caller refused
        const unauth = await op.ExecuteServer(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID },
            { provider: PROVIDER, user: INVALID_USER, emitProgress: () => undefined }
        );
        expect(unauth.Success).toBe(false);

        // Wire JSON payloads with ambiguous string booleans ("false") refused
        const stringBoolPayload = JSON.parse(
            JSON.stringify({ MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID, EnsureCommitteeLink: 'false' })
        ) as EnsureMeetingGovernanceOperationInput;
        const stringBoolRes = await op.ExecuteServer(stringBoolPayload, {
            provider: PROVIDER,
            user: CALLER,
            emitProgress: () => undefined,
        });
        expect(stringBoolRes.Success).toBe(false);
        expect(stringBoolRes.ErrorMessage).toContain('EnsureCommitteeLink');

        // Non-boolean QuorumMet ("false") refused
        const stringQuorumPayload = JSON.parse(
            JSON.stringify({ MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID, QuorumMet: 'false' })
        ) as EnsureMeetingGovernanceOperationInput;
        const stringQuorumRes = await op.ExecuteServer(stringQuorumPayload, {
            provider: PROVIDER,
            user: CALLER,
            emitProgress: () => undefined,
        });
        expect(stringQuorumRes.Success).toBe(false);
        expect(stringQuorumRes.ErrorMessage).toContain('QuorumMet');

        // Negative or non-integer QuorumRequired refused
        const negQuorum = await op.ExecuteServer(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID, QuorumRequired: -1 },
            { provider: PROVIDER, user: CALLER, emitProgress: () => undefined }
        );
        expect(negQuorum.Success).toBe(false);
        expect(negQuorum.ErrorMessage).toContain('QuorumRequired');

        // Impossible calendar date (Feb 30) refused instead of silently rolling to March 2!
        const feb30 = await op.ExecuteServer(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID, CallToOrderAt: '2026-02-30T12:00:00Z' },
            { provider: PROVIDER, user: CALLER, emitProgress: () => undefined }
        );
        expect(feb30.Success).toBe(false);
        expect(feb30.ErrorMessage).toContain('non-existent calendar date');

        // Timezone-less timestamp refused
        const noTz = await op.ExecuteServer(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID, AdjournedAt: '2026-06-01T15:00:00' },
            { provider: PROVIDER, user: CALLER, emitProgress: () => undefined }
        );
        expect(noTz.Success).toBe(false);
        expect(noTz.ErrorMessage).toContain('ISO-8601 timestamp with timezone');

        // Invalid timezone offset (+25:00) refused
        const badOffset = await op.ExecuteServer(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID, CallToOrderAt: '2026-06-01T15:00:00+25:00' },
            { provider: PROVIDER, user: CALLER, emitProgress: () => undefined }
        );
        expect(badOffset.Success).toBe(false);
        expect(badOffset.ErrorMessage).toContain('invalid timezone offset');

        // H10-02: Invalid ExpectedGovernanceID refused
        const badGovId = await op.ExecuteServer(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID, ExpectedGovernanceID: 'not-a-uuid' },
            { provider: PROVIDER, user: CALLER, emitProgress: () => undefined }
        );
        expect(badGovId.Success).toBe(false);
        expect(badGovId.ErrorMessage).toContain('ExpectedGovernanceID');

        // L10-03: Unrecognized / misspelled ExpectedBaseline key refused instead of silently ignored!
        const typoBaselinePayload = JSON.parse(
            JSON.stringify({ MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID, ExpectedBaseline: { QuromMet: null } })
        ) as EnsureMeetingGovernanceOperationInput;
        const typoBaselineRes = await op.ExecuteServer(typoBaselinePayload, {
            provider: PROVIDER,
            user: CALLER,
            emitProgress: () => undefined,
        });
        expect(typoBaselineRes.Success).toBe(false);
        expect(typoBaselineRes.ErrorMessage).toContain('unrecognized field');

        expect(spy).not.toHaveBeenCalled();

        // Correlation service failure surfaced as refused RemoteOpResult
        spy.mockResolvedValueOnce({
            Success: false,
            MeetingID: MEETING_ID,
            CommitteeID: COMMITTEE_ID,
            GovernanceID: null,
            GovernanceCreated: false,
            GovernanceUpdated: false,
            MeetingLinkID: null,
            MeetingLinkCreated: false,
            MeetingLinkNormalized: false,
            MeetingTypeAssigned: false,
            MeetingTypeID: null,
            AtomicTransaction: true,
            ErrorMessage: 'Meeting is already linked to another committee.',
        });
        const failed = await op.ExecuteServer(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID },
            { provider: PROVIDER, user: CALLER, emitProgress: () => undefined }
        );
        expect(failed.Success).toBe(false);
        expect(failed.ErrorMessage).toContain('already linked to another committee');
    });

    it('registers BOTH EnsureMeetingGovernanceServerOperation AND MeetingGovernanceEntityServer when importing standalone operations entry in a fresh Node process (M8-03)', () => {
        const entryPath = resolve(process.cwd(), 'dist/operations-entry.js');
        const script = [
            `import { BaseEntity, BaseRemotableOperation } from '@memberjunction/core';`,
            `import { MJGlobal } from '@memberjunction/global';`,
            `import { CommitteesOperation, MEETING_GOVERNANCE_ENTITY_NAME } from '@mj-biz-apps/committees-core';`,
            `const mod = await import(${JSON.stringify(entryPath)});`,
            `mod.LoadMeetingGovernanceEntityServer();`,
            `const op = MJGlobal.Instance.ClassFactory.CreateInstance(BaseRemotableOperation, CommitteesOperation.EnsureMeetingGovernance);`,
            `const entReg = MJGlobal.Instance.ClassFactory.GetRegistration(BaseEntity, MEETING_GOVERNANCE_ENTITY_NAME);`,
            `console.log(JSON.stringify({ opName: op?.constructor?.name ?? null, entityClassName: entReg?.SubClass?.name ?? null }));`,
        ].join(' ');

        const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
            cwd: process.cwd(),
            encoding: 'utf8',
        }).trim();
        const parsed = JSON.parse(stdout) as { opName: string | null; entityClassName: string | null };
        expect(parsed).toEqual({
            opName: 'EnsureMeetingGovernanceServerOperation',
            entityClassName: 'MeetingGovernanceEntityServer',
        });
    });
});
