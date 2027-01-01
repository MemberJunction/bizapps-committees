import { BaseRemotableOperation } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import { CommitteesOperation } from './CommitteesOperationKeys.js';

/**
 * Optional caller-observed baseline values sent when updating an existing governance record
 * over the wire (e.g. from browser forms saving nullable `QuorumMet` `null <-> false` transitions).
 * Preserves exact `null` vs `false` distinction past GraphQL `OldValues___` coercion (H9-03).
 */
export interface GovernanceExpectedBaseline {
    QuorumRequired?: number | null;
    QuorumMet?: boolean | null;
    CallToOrderAt?: string | null;
    AdjournedAt?: string | null;
    HasExecutiveSession?: boolean | null;
    PredictedQuorumRiskProbability?: number | null;
    PredictedQuorumRiskBand?: string | null;
    PredictedQuorumRiskScoredAt?: string | null;
}

/** Input for atomically correlating a canonical meeting with its committee governance and link. */
export interface EnsureMeetingGovernanceOperationInput {
    MeetingID: string;
    CommitteeID: string;
    QuorumRequired?: number | null;
    QuorumMet?: boolean | null;
    CallToOrderAt?: string | null;
    AdjournedAt?: string | null;
    HasExecutiveSession?: boolean;
    EnsureCommitteeLink?: boolean;
    EnsureCommitteeMeetingType?: boolean;
    /** Optional expected governance row ID; refuses missing/deleted or replaced rows instead of creating or mutating another record (H10-02). */
    ExpectedGovernanceID?: string;
    ExpectedBaseline?: GovernanceExpectedBaseline;
}

/** Output returned after atomic server-side meeting governance correlation. */
export interface EnsureMeetingGovernanceOperationOutput {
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

/**
 * Remote Operation contract for `Committees.EnsureMeetingGovernance`.
 * Routes browser and service callers through `MeetingGovernanceCorrelationService` on the server
 * inside an isolated database transaction under the per-meeting exclusive advisory lock.
 *
 * The contract only; the server body is in `@mj-biz-apps/committees-core-entities-server`.
 */
@RegisterClass(BaseRemotableOperation, CommitteesOperation.EnsureMeetingGovernance)
export class EnsureMeetingGovernanceOperation extends BaseRemotableOperation<
    EnsureMeetingGovernanceOperationInput,
    EnsureMeetingGovernanceOperationOutput
> {
    public readonly OperationKey: string = CommitteesOperation.EnsureMeetingGovernance;
}
