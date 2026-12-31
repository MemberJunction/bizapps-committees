import {
    BaseEntity,
    BaseEntityResult,
    BaseRemotableOperation,
    EntitySaveOptions,
    type IMetadataProvider,
    ProviderBase,
    ProviderType,
} from '@memberjunction/core';
import { RegisterClass, UUIDsEqual } from '@memberjunction/global';
import { mjBizAppsCommitteesMeetingGovernanceEntity } from '../generated/entity_subclasses';

const ENSURE_MEETING_GOVERNANCE_OP_KEY = 'Committees.EnsureMeetingGovernance';

const OPERATION_EDITABLE_FIELDS = new Set([
    'quorumrequired',
    'quorummet',
    'calltoorderat',
    'adjournedat',
    'hasexecutivesession',
]);

interface WireExpectedBaseline {
    QuorumRequired?: number | null;
    QuorumMet?: boolean | null;
    CallToOrderAt?: string | null;
    AdjournedAt?: string | null;
    HasExecutiveSession?: boolean | null;
    PredictedQuorumRiskProbability?: number | null;
    PredictedQuorumRiskBand?: string | null;
    PredictedQuorumRiskScoredAt?: string | null;
}

interface WireEnsureGovernanceInput {
    MeetingID: string;
    CommitteeID: string;
    QuorumRequired?: number | null;
    QuorumMet?: boolean | null;
    CallToOrderAt?: string | null;
    AdjournedAt?: string | null;
    HasExecutiveSession?: boolean;
    EnsureCommitteeLink: boolean;
    EnsureCommitteeMeetingType: boolean;
    ExpectedGovernanceID: string;
    ExpectedBaseline: WireExpectedBaseline;
}

interface WireEnsureGovernanceOutput {
    MeetingID: string;
    CommitteeID: string;
    GovernanceID: string | null;
    GovernanceCreated: boolean;
    GovernanceUpdated: boolean;
    MeetingLinkID: string | null;
    MeetingLinkCreated: boolean;
    MeetingLinkNormalized: boolean;
    MeetingTypeAssigned: boolean;
    MeetingTypeID: string | null;
}

/** Private remote-operation handle avoiding a circular package dependency on `@mj-biz-apps/committees-core`. */
class BrowserEnsureMeetingGovernanceOp extends BaseRemotableOperation<
    WireEnsureGovernanceInput,
    WireEnsureGovernanceOutput
> {
    public readonly OperationKey = ENSURE_MEETING_GOVERNANCE_OP_KEY;
}

function serializeOptionalIso(value: unknown): string | null {
    if (value == null) return null;
    const date = value instanceof Date ? value : new Date(String(value));
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function isMetadataProvider(provider: unknown): provider is IMetadataProvider {
    return (
        provider != null &&
        typeof provider === 'object' &&
        'Entities' in provider &&
        'GetEntityObject' in provider
    );
}

/** Parses reported field names from server concurrency messages (`modified concurrently (FieldA, FieldB)`). */
function parseConflictingFields(message: string): string[] {
    const match = /modified concurrently\s*\(([^)]+)\)/i.exec(message);
    if (!match) {
        return [];
    }
    return match[1]
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
}

/**
 * Browser- and server-safe custom entity subclass for `Committees: Meeting Governances`.
 *
 * Works around MJ Core's nullable `BIT` quirks on browser/network providers:
 * 1. `EntityField.Dirty` treats `null` and `false` as equal (so `Dirty` and `Revert()` miss
 *    silent `null <-> false` transitions — fixed in `get Dirty()` and `Revert()`).
 * 2. MJServer's `ClientOldValueToFieldValue` & `StoredValueForComparison` coerce `null` to `false`,
 *    causing GraphQL concurrency checks to miss concurrent `null <-> false` changes on ANY
 *    `QuorumMet` transition (`null->false`, `false->null`, `null->true`, `false->true`, `true->false`,
 *    `true->null`) (H10-01).
 *
 * To preserve exact `null` vs `false` vs `true` intent AND exact client concurrency baselines
 * end-to-end, browser saves that modify `QuorumMet` dispatch through the server-side
 * `Committees.EnsureMeetingGovernance` Remote Operation with `ExpectedGovernanceID` and `ExpectedBaseline`
 * (preventing silent recreation of deleted rows or mutation of replacement rows — H10-02).
 */
@RegisterClass(BaseEntity, 'Committees: Meeting Governances')
export class MeetingGovernanceEntityCustom extends mjBizAppsCommitteesMeetingGovernanceEntity {
    public override get Dirty(): boolean {
        return super.Dirty || this.hasSilentNullableQuorumMetTransition();
    }

    public override Revert(): boolean {
        const hadSilentQuorumChange = this.hasSilentNullableQuorumMetTransition();
        if (hadSilentQuorumChange) {
            const quorumField = this.GetFieldByName('QuorumMet');
            if (quorumField) {
                quorumField.Value = quorumField.OldValue;
            }
        }
        return super.Revert();
    }

    public override async Save(options?: EntitySaveOptions): Promise<boolean> {
        const provider = this.ProviderToUse;
        const isDatabaseProvider =
            provider instanceof ProviderBase && provider.ProviderType === ProviderType.Database;
        if (
            this.IsSaved &&
            !isDatabaseProvider &&
            this.hasQuorumMetChange()
        ) {
            return this.saveQuorumChangeViaOperation();
        }
        return super.Save(options);
    }

    private hasSilentNullableQuorumMetTransition(): boolean {
        if (!this.IsSaved) return false;
        const quorumField = this.GetFieldByName('QuorumMet');
        if (!quorumField || quorumField.NotLoaded || quorumField.Dirty) {
            return false;
        }
        const oldVal = (quorumField.OldValue as boolean | null | undefined) ?? null;
        const curVal = (quorumField.Value as boolean | null | undefined) ?? null;
        return (oldVal === null && curVal === false) || (oldVal === false && curVal === null);
    }

    private hasQuorumMetChange(): boolean {
        const quorumField = this.GetFieldByName('QuorumMet');
        if (!quorumField || quorumField.NotLoaded) {
            return false;
        }
        const oldVal = (quorumField.OldValue as boolean | null | undefined) ?? null;
        const curVal = (quorumField.Value as boolean | null | undefined) ?? null;
        return oldVal !== curVal;
    }

    private async saveQuorumChangeViaOperation(): Promise<boolean> {
        if (this.TransactionGroup != null) {
            return this.recordBrowserFailure(
                'Deferred TransactionGroup saves with QuorumMet transitions are not supported; save directly.'
            );
        }
        if (!this.ID) {
            return this.recordBrowserFailure('Saved MeetingGovernance record is missing a primary key ID.');
        }

        const meetingField = this.GetFieldByName('MeetingID');
        const committeeField = this.GetFieldByName('CommitteeID');
        if (
            (meetingField && !meetingField.NotLoaded && !UUIDsEqual(String(meetingField.OldValue ?? ''), this.MeetingID)) ||
            (committeeField && !committeeField.NotLoaded && !UUIDsEqual(String(committeeField.OldValue ?? ''), this.CommitteeID))
        ) {
            return this.recordBrowserFailure('MeetingGovernance MeetingID and CommitteeID cannot be reassigned.');
        }

        for (const field of this.Fields) {
            if (!field.Dirty || field.IsPrimaryKey || field.ReadOnly) {
                continue;
            }
            if (!OPERATION_EDITABLE_FIELDS.has(field.Name.trim().toLowerCase())) {
                return this.recordBrowserFailure(
                    `Cannot combine QuorumMet update with changes to '${field.Name}'; save those fields separately.`
                );
            }
        }

        const input = this.buildEnsureGovernanceOperationInput();
        const provider = this.ProviderToUse;
        const invokeOptions = isMetadataProvider(provider) ? { provider } : undefined;
        const opResult = await new BrowserEnsureMeetingGovernanceOp().Execute(input, invokeOptions);

        if (!opResult.Success || !opResult.Output) {
            const msg = opResult.ErrorMessage || 'Failed to update meeting governance QuorumMet.';
            const isConflict = /modified concurrently|concurrency|replaced concurrently/i.test(msg);
            return this.recordBrowserFailure(msg, isConflict ? parseConflictingFields(msg) : undefined);
        }

        if (!opResult.Output.GovernanceID || !UUIDsEqual(opResult.Output.GovernanceID, this.ID)) {
            return this.recordBrowserFailure(
                'MeetingGovernance record identity changed unexpectedly during update; reload and verify.'
            );
        }

        const reloaded = await this.Load(this.ID);
        if (!reloaded) {
            return this.recordBrowserFailure(
                'MeetingGovernance update succeeded on the server, but reloading the updated record failed; please refresh.'
            );
        }
        this.resetLoadedFieldBaselines();

        const okResult = new BaseEntityResult();
        okResult.Success = true;
        okResult.Type = 'update';
        this.RegisterResultHistoryEntry(okResult);
        return true;
    }

    private buildEnsureGovernanceOperationInput(): WireEnsureGovernanceInput {
        const baseline: WireExpectedBaseline = {};
        const addScalarBaseline = <K extends keyof WireExpectedBaseline>(fieldName: K): void => {
            const f = this.GetFieldByName(fieldName);
            if (f && !f.NotLoaded) {
                baseline[fieldName] = ((f.OldValue as WireExpectedBaseline[K]) ?? null) as WireExpectedBaseline[K];
            }
        };
        const addDateBaseline = (fieldName: 'CallToOrderAt' | 'AdjournedAt' | 'PredictedQuorumRiskScoredAt'): void => {
            const f = this.GetFieldByName(fieldName);
            if (f && !f.NotLoaded) {
                baseline[fieldName] = serializeOptionalIso(f.OldValue);
            }
        };

        addScalarBaseline('QuorumRequired');
        addScalarBaseline('QuorumMet');
        addDateBaseline('CallToOrderAt');
        addDateBaseline('AdjournedAt');
        addScalarBaseline('HasExecutiveSession');
        addScalarBaseline('PredictedQuorumRiskProbability');
        addScalarBaseline('PredictedQuorumRiskBand');
        addDateBaseline('PredictedQuorumRiskScoredAt');

        const input: WireEnsureGovernanceInput = {
            MeetingID: this.MeetingID,
            CommitteeID: this.CommitteeID,
            QuorumMet: this.QuorumMet ?? null,
            EnsureCommitteeLink: false,
            EnsureCommitteeMeetingType: false,
            ExpectedGovernanceID: this.ID,
            ExpectedBaseline: baseline,
        };

        if (this.GetFieldByName('QuorumRequired')?.Dirty) {
            input.QuorumRequired = this.QuorumRequired ?? null;
        }
        if (this.GetFieldByName('CallToOrderAt')?.Dirty) {
            input.CallToOrderAt = serializeOptionalIso(this.CallToOrderAt);
        }
        if (this.GetFieldByName('AdjournedAt')?.Dirty) {
            input.AdjournedAt = serializeOptionalIso(this.AdjournedAt);
        }
        if (this.GetFieldByName('HasExecutiveSession')?.Dirty) {
            input.HasExecutiveSession = this.HasExecutiveSession;
        }

        return input;
    }

    private resetLoadedFieldBaselines(): void {
        for (const field of this.Fields) {
            if (!field.NotLoaded) {
                field.ResetOldValue();
            }
        }
    }

    private recordBrowserFailure(message: string, conflictingFields?: string[]): false {
        const res = new BaseEntityResult();
        res.Success = false;
        res.Type = 'update';
        res.Message = message;
        if (conflictingFields && conflictingFields.length > 0) {
            res.ConcurrencyConflict = { ConflictingFields: conflictingFields };
        }
        this.RegisterResultHistoryEntry(res);
        return false;
    }
}

export function LoadCustomMeetingGovernanceEntity(): void {}
