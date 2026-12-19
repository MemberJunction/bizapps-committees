import { BaseRemotableOperation } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import { CommitteesOperation } from './CommitteesOperationKeys.js';

/** Adds a person to a committee, or ends their membership. */
export interface SetCommitteeMemberInput {
    CommitteeID: string;
    /** A BizApps Common person. A host that starts from a user resolves the person first. */
    PersonID: string;
    /** True adds (or keeps) an Active membership; false ends the person's Active memberships. */
    Active: boolean;
    /** A `Committees: Roles` record for a new membership; the `Member` role when omitted. */
    RoleID?: string | null;
}

/** What the operation changed. */
export interface SetCommitteeMemberOutput {
    /** The committee's active term the membership is in; null when `Active` was false. */
    TermID: string | null;
    /** True when the committee had no active term and one was created. */
    TermCreated: boolean;
    /** The Active membership; null when `Active` was false. */
    MembershipID: string | null;
    /** True when a new membership was created (false when the person already was an Active member). */
    MembershipCreated: boolean;
    /** How many Active memberships were ended (`Active` false). */
    EndedCount: number;
}

/**
 * Adds a person to a committee's active term, or ends their active memberships, applying Committees'
 * own rules: the caller must be allowed to manage the committee's members, and a committee with no
 * Active term gets one (see `CommitteeOperationRules.DefaultTerm`).
 *
 * The contract only; the server body is in `@mj-biz-apps/committees-core-entities-server`.
 */
@RegisterClass(BaseRemotableOperation, CommitteesOperation.SetCommitteeMember)
export class SetCommitteeMemberOperation extends BaseRemotableOperation<SetCommitteeMemberInput, SetCommitteeMemberOutput> {
    public readonly OperationKey: string = CommitteesOperation.SetCommitteeMember;
}
