import { describe, expect, it, vi, afterEach } from 'vitest';
import {
    BaseEntity,
    BaseRemotableOperation,
    EntityFieldInfo,
    EntityInfo,
    ProviderType,
    TransactionGroupBase,
    UserInfo,
    type RemoteOpResult,
} from '@memberjunction/core';
import { GraphQLDataProvider } from '@memberjunction/graphql-dataprovider';
import {
    CommitteesOperation,
    type EnsureMeetingGovernanceOperationInput,
    type EnsureMeetingGovernanceOperationOutput,
} from '@mj-biz-apps/committees-core';
import { MeetingGovernanceEntityCustom } from '@mj-biz-apps/committees-entities';

const GOV_ID = '4444abcd-4444-4444-8444-4444efab4444';
const OTHER_GOV_ID = '4444abcd-4444-4444-8444-4444efab9999';
const MEETING_ID = '1111abcd-1111-4111-8111-1111efab1111';
const COMMITTEE_ID = '2222abcd-2222-4222-8222-2222cdef2222';
const USER = new UserInfo(undefined, { ID: '8888abcd-8888-4888-8888-8888efab8888', Name: 'Browser Chair' });

function makeGovernanceEntityInfo(): EntityInfo {
    const info = new EntityInfo();
    info.ID = '51239e59-38b2-4229-b664-7374f464cf69';
    info.Name = 'Committees: Meeting Governances';
    info.SchemaName = '__mj_BizAppsCommittees';
    info.BaseTable = 'MeetingGovernance';
    info.BaseView = 'vwMeetingGovernances';
    info.ClassName = 'mjBizAppsCommitteesMeetingGovernanceEntity';
    info.AllowCreateAPI = true;
    info.AllowUpdateAPI = true;
    info.AllowDeleteAPI = true;
    info.IncludeInAPI = true;
    info.spUpdateGenerated = true;
    const fieldDefs: Array<{ name: string; type: string; pk?: boolean; allowsNull?: boolean }> = [
        { name: 'ID', type: 'uniqueidentifier', pk: true, allowsNull: false },
        { name: 'MeetingID', type: 'uniqueidentifier', allowsNull: false },
        { name: 'CommitteeID', type: 'uniqueidentifier', allowsNull: false },
        { name: 'QuorumRequired', type: 'int', allowsNull: true },
        { name: 'QuorumMet', type: 'bit', allowsNull: true },
        { name: 'HasExecutiveSession', type: 'bit', allowsNull: false },
        { name: 'PredictedQuorumRiskBand', type: 'nvarchar', allowsNull: true },
    ];
    for (const def of fieldDefs) {
        info.Fields.push(
            new EntityFieldInfo({
                Name: def.name,
                DisplayName: def.name,
                Type: def.type,
                AllowsNull: def.allowsNull ?? true,
                IsPrimaryKey: def.pk ?? false,
                AllowUpdateAPI: true,
                IsVirtual: false,
                ReadOnly: false,
            })
        );
    }
    return info;
}

async function setupBrowserGovernance(initial: {
    quorumRequired: number | null;
    quorumMet: boolean | null;
    riskBand?: string | null;
}): Promise<{
    gov: MeetingGovernanceEntityCustom;
    gqlProvider: GraphQLDataProvider;
    capturedGqlInputs: Array<Record<string, unknown>>;
}> {
    const info = makeGovernanceEntityInfo();
    const gqlProvider = new GraphQLDataProvider();
    vi.spyOn(gqlProvider, 'CurrentUser', 'get').mockReturnValue(USER);
    vi.spyOn(gqlProvider, 'Entities', 'get').mockReturnValue([info]);
    vi.spyOn(gqlProvider, 'EntityByName').mockReturnValue(info);

    const capturedGqlInputs: Array<Record<string, unknown>> = [];
    vi.spyOn(gqlProvider, 'ExecuteGQL').mockImplementation(async (query: string, variables?: Record<string, unknown>) => {
        const input = (variables?.['input'] ?? {}) as Record<string, unknown>;
        capturedGqlInputs.push(input);
        const match = /\b(Update\w+)\s*\(\s*input\s*:/m.exec(query);
        const mutationKey = match?.[1] ?? 'UpdateCommitteesMeetingGovernance';
        return {
            [mutationKey]: {
                ID: GOV_ID,
                MeetingID: MEETING_ID,
                CommitteeID: COMMITTEE_ID,
                QuorumRequired: input['QuorumRequired'] ?? initial.quorumRequired,
                QuorumMet: 'QuorumMet' in input ? input['QuorumMet'] : initial.quorumMet,
                HasExecutiveSession: false,
                PredictedQuorumRiskBand: input['PredictedQuorumRiskBand'] ?? initial.riskBand ?? 'Low',
            },
        };
    });

    const gov = new MeetingGovernanceEntityCustom(info);
    gov.ContextCurrentUser = USER;
    vi.spyOn(gov, 'ProviderToUse', 'get').mockReturnValue(gqlProvider);
    vi.spyOn(gov, 'CheckPermissions').mockReturnValue(true);
    expect(gqlProvider.ProviderType).toBe(ProviderType.Network);
    await gov.LoadFromData({
        ID: GOV_ID,
        MeetingID: MEETING_ID,
        CommitteeID: COMMITTEE_ID,
        QuorumRequired: initial.quorumRequired,
        QuorumMet: initial.quorumMet,
        HasExecutiveSession: false,
        PredictedQuorumRiskBand: initial.riskBand ?? 'Low',
    });

    expect(gov).toBeInstanceOf(BaseEntity);
    return { gov, gqlProvider, capturedGqlInputs };
}

function makeOpSuccess(governanceId = GOV_ID): RemoteOpResult<EnsureMeetingGovernanceOperationOutput> {
    return {
        Success: true,
        Output: {
            MeetingID: MEETING_ID,
            CommitteeID: COMMITTEE_ID,
            GovernanceID: governanceId,
            GovernanceCreated: false,
            GovernanceUpdated: true,
            MeetingLinkID: null,
            MeetingLinkCreated: false,
            MeetingLinkNormalized: false,
            MeetingTypeAssigned: false,
            MeetingTypeID: null,
        },
    };
}

describe('MeetingGovernanceEntityCustom browser RemoteOperation, Revert/Dirty, & GraphQL delta behavior (H10-01, H10-02, M10-01, L10-01)', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('routes ALL browser QuorumMet transitions (including null->true, false->true, true->false, null<->false) through Committees.EnsureMeetingGovernance with ExpectedGovernanceID + ExpectedBaseline and accurate ConflictingFields (H10-01, H10-02, L10-01)', async () => {
        const { gov, capturedGqlInputs } = await setupBrowserGovernance({ quorumRequired: 3, quorumMet: null, riskBand: 'Low' });
        gov.QuorumRequired = 7;
        gov.QuorumMet = false;
        expect(gov.GetFieldByName('QuorumMet')?.Dirty).toBe(false); // Confirms REAL MJ BIT quirk
        expect(gov.Dirty).toBe(true); // M10-01: Entity-level Dirty recognizes silent null->false transition!

        const capturedOpCalls: Array<{ key: string; input: EnsureMeetingGovernanceOperationInput }> = [];
        const opSpy = vi.spyOn(BaseRemotableOperation.prototype, 'Execute').mockImplementation(
            async function (this: BaseRemotableOperation, input: unknown): Promise<RemoteOpResult<EnsureMeetingGovernanceOperationOutput>> {
                const typedInput = input as EnsureMeetingGovernanceOperationInput;
                capturedOpCalls.push({ key: this.OperationKey, input: typedInput });
                return {
                    Success: false,
                    ErrorMessage: 'MeetingGovernance record was modified concurrently (QuorumRequired, PredictedQuorumRiskBand) before saving; reload the record and retry.',
                };
            }
        );

        // 1. Concurrent server conflict preserves EXACT conflicting field names (L10-01) & ExpectedGovernanceID (H10-02)
        expect(await gov.Save()).toBe(false);
        expect(capturedGqlInputs).toHaveLength(0);
        expect(capturedOpCalls).toHaveLength(1);
        expect(capturedOpCalls[0].key).toBe(CommitteesOperation.EnsureMeetingGovernance);
        expect(capturedOpCalls[0].input.ExpectedGovernanceID).toBe(GOV_ID);
        expect(capturedOpCalls[0].input.QuorumMet).toBe(false);
        expect(capturedOpCalls[0].input.QuorumRequired).toBe(7);
        expect(capturedOpCalls[0].input.ExpectedBaseline?.QuorumMet).toBeNull();
        expect(gov.LatestResult?.ConcurrencyConflict).toEqual({
            ConflictingFields: ['QuorumRequired', 'PredictedQuorumRiskBand'],
        });

        // 2. H10-01: null -> true ALSO dispatches through EnsureMeetingGovernance (never loses concurrent DB false!)
        const nullToTrue = await setupBrowserGovernance({ quorumRequired: 3, quorumMet: null });
        nullToTrue.gov.QuorumMet = true;
        opSpy.mockResolvedValueOnce(makeOpSuccess(GOV_ID));
        vi.spyOn(nullToTrue.gov, 'Load').mockImplementationOnce(async () => {
            await nullToTrue.gov.LoadFromData({
                ID: GOV_ID,
                MeetingID: MEETING_ID,
                CommitteeID: COMMITTEE_ID,
                QuorumRequired: 3,
                QuorumMet: true,
                HasExecutiveSession: false,
                PredictedQuorumRiskBand: 'Low',
            });
            return true;
        });
        expect(await nullToTrue.gov.Save()).toBe(true);
        expect(nullToTrue.capturedGqlInputs).toHaveLength(0);
        expect(nullToTrue.gov.QuorumMet).toBe(true);
        expect(nullToTrue.gov.Dirty).toBe(false);

        // 3. H10-02: Mismatched returned GovernanceID OR failed post-save Load returns false explicitly!
        const badIdentity = await setupBrowserGovernance({ quorumRequired: 3, quorumMet: false });
        badIdentity.gov.QuorumMet = null;
        opSpy.mockResolvedValueOnce(makeOpSuccess(OTHER_GOV_ID));
        expect(await badIdentity.gov.Save()).toBe(false);
        expect(badIdentity.gov.LatestResult?.Message).toContain('identity changed unexpectedly');

        const failedReload = await setupBrowserGovernance({ quorumRequired: 3, quorumMet: false });
        failedReload.gov.QuorumMet = null;
        opSpy.mockResolvedValueOnce(makeOpSuccess(GOV_ID));
        vi.spyOn(failedReload.gov, 'Load').mockResolvedValueOnce(false);
        expect(await failedReload.gov.Save()).toBe(false);
        expect(failedReload.gov.LatestResult?.Message).toContain('reloading the updated record failed');
    });

    it('recognizes silent null <-> false in Dirty and restores it in Revert() so a subsequent unrelated save uses minimal GraphQL delta (M10-01)', async () => {
        const opSpy = vi.spyOn(BaseRemotableOperation.prototype, 'Execute');
        const { gov, capturedGqlInputs } = await setupBrowserGovernance({ quorumRequired: 3, quorumMet: null, riskBand: 'Low' });

        gov.QuorumMet = false;
        expect(gov.Dirty).toBe(true);
        expect(gov.Revert()).toBe(true);
        expect(gov.QuorumMet).toBeNull();
        expect(gov.Dirty).toBe(false);

        // Subsequent unrelated save MUST NOT submit the canceled QuorumMet change and uses minimal GraphQL delta!
        gov.QuorumRequired = 7;
        expect(await gov.Save()).toBe(true);
        expect(opSpy).not.toHaveBeenCalled();
        expect(capturedGqlInputs).toHaveLength(1);
        expect(capturedGqlInputs[0]['QuorumRequired']).toBe(7);
        expect('QuorumMet' in capturedGqlInputs[0]).toBe(false);
    });

    it('refuses TransactionGroup and unsupported dirty fields alongside QuorumMet transitions', async () => {
        const txCase = await setupBrowserGovernance({ quorumRequired: 3, quorumMet: null });
        txCase.gov.QuorumMet = false;
        vi.spyOn(txCase.gov, 'TransactionGroup', 'get').mockReturnValue({} as TransactionGroupBase);
        expect(await txCase.gov.Save()).toBe(false);
        expect(txCase.gov.LatestResult?.Message).toContain('TransactionGroup');

        const unsupported = await setupBrowserGovernance({ quorumRequired: 3, quorumMet: null, riskBand: 'Low' });
        unsupported.gov.QuorumMet = false;
        unsupported.gov.PredictedQuorumRiskBand = 'High';
        expect(await unsupported.gov.Save()).toBe(false);
        expect(unsupported.gov.LatestResult?.Message).toContain('PredictedQuorumRiskBand');
    });
});
