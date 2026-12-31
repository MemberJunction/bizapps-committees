/** The keys of the Remote Operations BizApps Committees provides. */
export const CommitteesOperation = {
    /** Creates a committee owned by an organization. */
    CreateCommittee: 'Committees.CreateCommittee',
    /** Adds a person to a committee's active term, or ends their active memberships. */
    SetCommitteeMember: 'Committees.SetCommitteeMember',
    /** Atomically correlates a canonical meeting with its 1:1 committee governance record and link. */
    EnsureMeetingGovernance: 'Committees.EnsureMeetingGovernance',
} as const;

/** One of {@link CommitteesOperation}'s keys. */
export type CommitteesOperationKey = (typeof CommitteesOperation)[keyof typeof CommitteesOperation];

/**
 * The `ResultCode` of an operation Committees refused for a reason the caller can act on (a duplicate
 * name, a missing type, a committee the caller may not manage). Its `ErrorMessage` is a sentence
 * written for a person.
 */
export const COMMITTEES_OPERATION_REFUSED = 'REFUSED';
