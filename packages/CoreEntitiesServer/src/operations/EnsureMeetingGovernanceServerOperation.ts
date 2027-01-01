import { BaseRemotableOperation, type IMetadataProvider, type UserInfo } from '@memberjunction/core';
import { IsValidUUID, RegisterClass } from '@memberjunction/global';
import {
    CommitteesOperation,
    EnsureMeetingGovernanceOperation,
    type EnsureMeetingGovernanceOperationInput,
    type EnsureMeetingGovernanceOperationOutput,
    type GovernanceExpectedBaseline,
} from '@mj-biz-apps/committees-core';
import { LoadMeetingGovernanceEntityServer } from '../MeetingGovernanceEntityServer.js';
import { MeetingGovernanceCorrelationService } from '../services/MeetingGovernanceCorrelationService.js';
import { CommitteeOperationSupport } from './CommitteeOperationSupport.js';

/**
 * Strict ISO-8601 timestamp with required date, time, and explicit timezone (`Z` or `±HH:MM`) (M8-06).
 */
const STRICT_ISO_TIMESTAMP_PATTERN =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/;

const ALLOWED_BASELINE_KEYS = new Set<string>([
    'QuorumRequired',
    'QuorumMet',
    'CallToOrderAt',
    'AdjournedAt',
    'HasExecutiveSession',
    'PredictedQuorumRiskProbability',
    'PredictedQuorumRiskBand',
    'PredictedQuorumRiskScoredAt',
]);

/**
 * Server body of `Committees.EnsureMeetingGovernance`.
 * Routes browser and service callers through `MeetingGovernanceCorrelationService` inside
 * an isolated database transaction under the per-meeting exclusive advisory lock, preserving
 * caller authorization while performing authoritative pre-write and pre-commit ownership checks.
 */
@RegisterClass(BaseRemotableOperation, CommitteesOperation.EnsureMeetingGovernance)
export class EnsureMeetingGovernanceServerOperation extends EnsureMeetingGovernanceOperation {
    private readonly correlationService = new MeetingGovernanceCorrelationService();

    protected override async Authorize(_input: EnsureMeetingGovernanceOperationInput, user: UserInfo): Promise<boolean> {
        return user != null && IsValidUUID(user.ID);
    }

    protected override async InternalExecute(
        input: EnsureMeetingGovernanceOperationInput,
        provider: IMetadataProvider,
        user: UserInfo
    ): Promise<EnsureMeetingGovernanceOperationOutput> {
        LoadMeetingGovernanceEntityServer();
        const validated = validateOperationInput(input);

        const result = await this.correlationService.EnsureMeetingGovernance(
            {
                MeetingID: validated.MeetingID,
                CommitteeID: validated.CommitteeID,
                QuorumRequired: validated.QuorumRequired,
                QuorumMet: validated.QuorumMet,
                CallToOrderAt: validated.CallToOrderAt,
                AdjournedAt: validated.AdjournedAt,
                HasExecutiveSession: validated.HasExecutiveSession,
                EnsureCommitteeLink: validated.EnsureCommitteeLink,
                EnsureCommitteeMeetingType: validated.EnsureCommitteeMeetingType,
                ExpectedGovernanceID: validated.ExpectedGovernanceID,
                ExpectedBaseline: validated.ExpectedBaseline,
            },
            user,
            provider
        );

        if (!result.Success) {
            CommitteeOperationSupport.Refuse(
                result.ErrorMessage ?? 'Failed to correlate committee meeting governance.'
            );
        }

        return {
            MeetingID: result.MeetingID,
            CommitteeID: result.CommitteeID,
            GovernanceID: result.GovernanceID,
            GovernanceCreated: result.GovernanceCreated,
            GovernanceUpdated: result.GovernanceUpdated,
            MeetingLinkID: result.MeetingLinkID,
            MeetingLinkCreated: result.MeetingLinkCreated,
            MeetingLinkNormalized: result.MeetingLinkNormalized,
            MeetingTypeAssigned: result.MeetingTypeAssigned,
            MeetingTypeID: result.MeetingTypeID,
        };
    }
}

interface ValidatedOperationInput {
    readonly MeetingID: string;
    readonly CommitteeID: string;
    readonly QuorumRequired: number | null | undefined;
    readonly QuorumMet: boolean | null | undefined;
    readonly CallToOrderAt: Date | null | undefined;
    readonly AdjournedAt: Date | null | undefined;
    readonly HasExecutiveSession: boolean | undefined;
    readonly EnsureCommitteeLink: boolean | undefined;
    readonly EnsureCommitteeMeetingType: boolean | undefined;
    readonly ExpectedGovernanceID: string | undefined;
    readonly ExpectedBaseline: GovernanceExpectedBaseline | undefined;
}

function validateOperationInput(input: EnsureMeetingGovernanceOperationInput): ValidatedOperationInput {
    if (input == null || typeof input !== 'object') {
        CommitteeOperationSupport.Refuse('EnsureMeetingGovernance input payload is required.');
    }
    if (typeof input.MeetingID !== 'string' || !IsValidUUID(input.MeetingID.trim())) {
        CommitteeOperationSupport.Refuse('MeetingID must be a valid UUID.');
    }
    if (typeof input.CommitteeID !== 'string' || !IsValidUUID(input.CommitteeID.trim())) {
        CommitteeOperationSupport.Refuse('CommitteeID must be a valid UUID.');
    }

    return {
        MeetingID: input.MeetingID.trim(),
        CommitteeID: input.CommitteeID.trim(),
        QuorumRequired: validateOptionalNullableNonNegativeInt(input.QuorumRequired, 'QuorumRequired'),
        QuorumMet: validateOptionalNullableBoolean(input.QuorumMet, 'QuorumMet'),
        CallToOrderAt: parseStrictOptionalIsoDate(input.CallToOrderAt, 'CallToOrderAt'),
        AdjournedAt: parseStrictOptionalIsoDate(input.AdjournedAt, 'AdjournedAt'),
        HasExecutiveSession: validateOptionalBoolean(input.HasExecutiveSession, 'HasExecutiveSession'),
        EnsureCommitteeLink: validateOptionalBoolean(input.EnsureCommitteeLink, 'EnsureCommitteeLink'),
        EnsureCommitteeMeetingType: validateOptionalBoolean(input.EnsureCommitteeMeetingType, 'EnsureCommitteeMeetingType'),
        ExpectedGovernanceID: validateOptionalUuid(input.ExpectedGovernanceID, 'ExpectedGovernanceID'),
        ExpectedBaseline: validateOptionalExpectedBaseline(input.ExpectedBaseline),
    };
}

function validateOptionalUuid(value: string | undefined, fieldName: string): string | undefined {
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || !IsValidUUID(value.trim())) {
        CommitteeOperationSupport.Refuse(`${fieldName} must be a valid UUID when provided.`);
    }
    return value.trim();
}

function validateOptionalExpectedBaseline(
    baseline: GovernanceExpectedBaseline | undefined
): GovernanceExpectedBaseline | undefined {
    if (baseline === undefined) return undefined;
    if (baseline == null || typeof baseline !== 'object' || Array.isArray(baseline)) {
        CommitteeOperationSupport.Refuse('ExpectedBaseline must be a plain object when provided.');
    }
    for (const key of Object.keys(baseline)) {
        if (!ALLOWED_BASELINE_KEYS.has(key)) {
            CommitteeOperationSupport.Refuse(`ExpectedBaseline contains unrecognized field '${key}'.`);
        }
    }
    const validated: GovernanceExpectedBaseline = {};
    if ('QuorumRequired' in baseline && baseline.QuorumRequired !== undefined) {
        validated.QuorumRequired = validateOptionalNullableNonNegativeInt(baseline.QuorumRequired, 'ExpectedBaseline.QuorumRequired');
    }
    if ('QuorumMet' in baseline && baseline.QuorumMet !== undefined) {
        validated.QuorumMet = validateOptionalNullableBoolean(baseline.QuorumMet, 'ExpectedBaseline.QuorumMet');
    }
    if ('CallToOrderAt' in baseline && baseline.CallToOrderAt !== undefined) {
        const parsed = parseStrictOptionalIsoDate(baseline.CallToOrderAt, 'ExpectedBaseline.CallToOrderAt');
        validated.CallToOrderAt = parsed ? parsed.toISOString() : null;
    }
    if ('AdjournedAt' in baseline && baseline.AdjournedAt !== undefined) {
        const parsed = parseStrictOptionalIsoDate(baseline.AdjournedAt, 'ExpectedBaseline.AdjournedAt');
        validated.AdjournedAt = parsed ? parsed.toISOString() : null;
    }
    if ('HasExecutiveSession' in baseline && baseline.HasExecutiveSession !== undefined) {
        validated.HasExecutiveSession = validateOptionalNullableBoolean(
            baseline.HasExecutiveSession,
            'ExpectedBaseline.HasExecutiveSession'
        );
    }
    if ('PredictedQuorumRiskProbability' in baseline && baseline.PredictedQuorumRiskProbability !== undefined) {
        const prob = baseline.PredictedQuorumRiskProbability;
        if (prob !== null && (typeof prob !== 'number' || !Number.isFinite(prob))) {
            CommitteeOperationSupport.Refuse('ExpectedBaseline.PredictedQuorumRiskProbability must be a finite number or null.');
        }
        validated.PredictedQuorumRiskProbability = prob;
    }
    if ('PredictedQuorumRiskBand' in baseline && baseline.PredictedQuorumRiskBand !== undefined) {
        const band = baseline.PredictedQuorumRiskBand;
        if (band !== null && typeof band !== 'string') {
            CommitteeOperationSupport.Refuse('ExpectedBaseline.PredictedQuorumRiskBand must be a string or null.');
        }
        validated.PredictedQuorumRiskBand = band;
    }
    if ('PredictedQuorumRiskScoredAt' in baseline && baseline.PredictedQuorumRiskScoredAt !== undefined) {
        const parsed = parseStrictOptionalIsoDate(
            baseline.PredictedQuorumRiskScoredAt,
            'ExpectedBaseline.PredictedQuorumRiskScoredAt'
        );
        validated.PredictedQuorumRiskScoredAt = parsed ? parsed.toISOString() : null;
    }
    return validated;
}

function validateOptionalBoolean(value: boolean | undefined, fieldName: string): boolean | undefined {
    if (value === undefined) return undefined;
    if (typeof value !== 'boolean') {
        CommitteeOperationSupport.Refuse(`${fieldName} must be a boolean when provided.`);
    }
    return value;
}

function validateOptionalNullableBoolean(value: boolean | null | undefined, fieldName: string): boolean | null | undefined {
    if (value === undefined || value === null) return value;
    if (typeof value !== 'boolean') {
        CommitteeOperationSupport.Refuse(`${fieldName} must be a boolean or null when provided.`);
    }
    return value;
}

function validateOptionalNullableNonNegativeInt(value: number | null | undefined, fieldName: string): number | null | undefined {
    if (value === undefined || value === null) return value;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
        CommitteeOperationSupport.Refuse(`${fieldName} must be a non-negative integer or null when provided.`);
    }
    return value;
}

function parseStrictOptionalIsoDate(value: string | null | undefined, fieldName: string): Date | null | undefined {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (typeof value !== 'string') {
        CommitteeOperationSupport.Refuse(`${fieldName} must be an ISO-8601 timestamp with timezone (e.g. 2026-06-01T15:00:00Z).`);
    }
    const trimmed = value.trim();
    const match = STRICT_ISO_TIMESTAMP_PATTERN.exec(trimmed);
    if (!match) {
        CommitteeOperationSupport.Refuse(`${fieldName} must be an ISO-8601 timestamp with timezone (e.g. 2026-06-01T15:00:00Z).`);
    }

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = Number(match[6]);
    const tz = match[8];

    // Reject impossible calendar dates (e.g. 2026-02-30) and invalid clock/offset fields (M8-06).
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
        CommitteeOperationSupport.Refuse(`${fieldName} contains an invalid calendar date or time.`);
    }
    const utcCalendarCheck = new Date(Date.UTC(year, month - 1, day));
    if (
        utcCalendarCheck.getUTCFullYear() !== year ||
        utcCalendarCheck.getUTCMonth() !== month - 1 ||
        utcCalendarCheck.getUTCDate() !== day
    ) {
        CommitteeOperationSupport.Refuse(`${fieldName} contains a non-existent calendar date.`);
    }
    if (tz !== 'Z') {
        const tzHour = Number(tz.slice(1, 3));
        const tzMin = Number(tz.slice(4, 6));
        if (tzHour > 23 || tzMin > 59) {
            CommitteeOperationSupport.Refuse(`${fieldName} contains an invalid timezone offset.`);
        }
    }

    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
        CommitteeOperationSupport.Refuse(`${fieldName} must be a valid ISO-8601 timestamp with timezone.`);
    }
    return parsed;
}
