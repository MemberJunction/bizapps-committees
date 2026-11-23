import { BaseRemotableOperation } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import { CommitteesOperation } from './CommitteesOperationKeys.js';

/** A new committee for an organization. */
export interface CreateCommitteeInput {
    /** The BizApps Common organization that will own the committee. */
    OrganizationID: string;
    /** The committee's name; trimmed, inner whitespace collapsed. Unique within the organization. */
    Name: string;
    /** A `Committees: Types` record. */
    TypeID: string;
    Description?: string | null;
    MissionStatement?: string | null;
    /** A committee of the same organization. */
    ParentCommitteeID?: string | null;
    /**
     * Whether every Committees user may open the committee. Defaults to false: a private committee is
     * open only to Committees staff and its members, which is what an app that isolates
     * organizations needs.
     */
    IsPublic?: boolean;
}

/** The committee created. */
export interface CreateCommitteeOutput {
    CommitteeID: string;
    /** The name as stored. */
    Name: string;
}

/**
 * Creates a committee owned by an organization, applying Committees' own rules: the caller must be
 * allowed to act for the organization, the type must exist, the parent (when given) must belong to the
 * same organization, and no other committee of the organization that is not Dissolved may have the
 * same name (compared trimmed, whitespace collapsed, ignoring case).
 *
 * The contract only; the server body is in `@mj-biz-apps/committees-core-entities-server`.
 */
@RegisterClass(BaseRemotableOperation, CommitteesOperation.CreateCommittee)
export class CreateCommitteeOperation extends BaseRemotableOperation<CreateCommitteeInput, CreateCommitteeOutput> {
    public readonly OperationKey: string = CommitteesOperation.CreateCommittee;
}
