/**
 * Server body of `Committees.CreateCommittee`: a committee owned by an organization, created under
 * Committees' own rules so a dependent app no longer writes `Committees: Committees` itself.
 *
 * One transaction, under the organization's lock, so two calls with one name run one after the other
 * and the second is refused as a duplicate. The caller's right to act for the organization is decided
 * by {@link CommitteeOrganizationAccess}; the reads that follow and the insert run as the system user.
 */
import { BaseRemotableOperation, DatabaseProviderBase, LogStatus, type IMetadataProvider, type UserInfo } from '@memberjunction/core';
import { EscapeSQLString, IsValidUUID, RegisterClass, UUIDsEqual } from '@memberjunction/global';
import type { mjBizAppsCommitteesCommitteeEntity } from '@mj-biz-apps/committees-entities';
import {
    CommitteeOperationRules,
    CommitteesOperation,
    CreateCommitteeOperation,
    type CreateCommitteeInput,
    type CreateCommitteeOutput,
} from '@mj-biz-apps/committees-core';
import { CommitteeOperationSupport } from './CommitteeOperationSupport.js';
import { CommitteeOrganizationAccess } from './CommitteeOrganizationAccess.js';

const COMMITTEES_ENTITY = 'Committees: Committees';
const ORGANIZATION_FORBIDDEN_REASON = 'You cannot create committees for this organization.';

interface IDRow {
    ID: string;
}

interface CommitteeNameRow {
    ID: string;
    Name: string;
    OrganizationID: string | null;
}

/** The validated, normalized request. */
interface CommitteeRequest {
    OrganizationID: string;
    Name: string;
    TypeID: string;
    ParentCommitteeID: string | null;
}

@RegisterClass(BaseRemotableOperation, CommitteesOperation.CreateCommittee)
export class CreateCommitteeServerOperation extends CreateCommitteeOperation {
    protected override async Authorize(_input: CreateCommitteeInput, user: UserInfo): Promise<boolean> {
        return user != null && IsValidUUID(user.ID);
    }

    protected override async InternalExecute(input: CreateCommitteeInput, provider: IMetadataProvider, user: UserInfo): Promise<CreateCommitteeOutput> {
        const request = CreateCommitteeServerOperation.validate(input);
        return CommitteeOperationSupport.InTransaction(provider, async () => {
            await CommitteeOperationSupport.Lock(provider, 'organization', request.OrganizationID, user);
            if (!(await CommitteeOrganizationAccess.Current.CanActForOrganization(request.OrganizationID, user, provider))) {
                CommitteeOperationSupport.Forbid(ORGANIZATION_FORBIDDEN_REASON);
            }
            const system = CommitteeOperationSupport.SystemUser();
            await this.checkReferences(request, provider, system);
            const committee = await this.createCommittee(input, request, provider, system);
            LogStatus(`[Committees] ${CommitteesOperation.CreateCommittee}: user ${user.ID} created committee ${committee.ID} for organization ${request.OrganizationID}`);
            return { CommitteeID: committee.ID, Name: committee.Name };
        });
    }

    /** The request with its IDs checked and its name normalized; refuses what cannot be used. */
    private static validate(input: CreateCommitteeInput): CommitteeRequest {
        if (!IsValidUUID(input.OrganizationID)) CommitteeOperationSupport.Refuse(CommitteeOperationRules.OrganizationRequiredReason);
        const nameReason = CommitteeOperationRules.NameReason(input.Name);
        if (nameReason != null) CommitteeOperationSupport.Refuse(nameReason);
        if (!IsValidUUID(input.TypeID)) CommitteeOperationSupport.Refuse(CommitteeOperationRules.TypeRequiredReason);
        const parent = input.ParentCommitteeID ?? null;
        if (parent != null && !IsValidUUID(parent)) CommitteeOperationSupport.Refuse(CommitteeOperationRules.ParentOrganizationReason);
        return { OrganizationID: input.OrganizationID, Name: CommitteeOperationRules.NormalizeName(input.Name), TypeID: input.TypeID, ParentCommitteeID: parent };
    }

    /**
     * Refuses an organization or type that does not exist, a parent of another organization, and a name
     * the organization already uses on a committee that is not Dissolved. One batched read; the name
     * read is narrowed in SQL to the names that can match ({@link CommitteeOperationRules.NameLikePattern})
     * and is not capped, so an organization with many committees is checked against all of them.
     */
    private async checkReferences(request: CommitteeRequest, provider: IMetadataProvider, system: UserInfo): Promise<void> {
        const parentFilter = request.ParentCommitteeID != null ? `ID = '${request.ParentCommitteeID}'` : '1 = 0';
        const namePattern = EscapeSQLString(CommitteeOperationRules.NameLikePattern(request.Name));
        // N'…' on SQL Server, so a name outside the code page is compared as written, not as '?'.
        const unicodePrefix = provider instanceof DatabaseProviderBase && provider.PlatformKey === 'postgresql' ? '' : 'N';
        const sameNameFilter = `OrganizationID = '${request.OrganizationID}' AND Status <> 'Dissolved' ` +
            `AND LOWER(Name) LIKE LOWER(${unicodePrefix}'${namePattern}') ESCAPE '\\'`;
        const [organizations, types, sameOrganization, parents] = await CommitteeOperationSupport.Read<IDRow | CommitteeNameRow>([
            { EntityName: 'MJ_BizApps_Common: Organizations', ExtraFilter: `ID = '${request.OrganizationID}'`, Fields: ['ID'], MaxRows: 1, ResultType: 'simple' },
            { EntityName: 'Committees: Types', ExtraFilter: `ID = '${request.TypeID}'`, Fields: ['ID'], MaxRows: 1, ResultType: 'simple' },
            { EntityName: COMMITTEES_ENTITY, ExtraFilter: sameNameFilter, Fields: ['ID', 'Name', 'OrganizationID'], IgnoreMaxRows: true, ResultType: 'simple' },
            { EntityName: COMMITTEES_ENTITY, ExtraFilter: parentFilter, Fields: ['ID', 'Name', 'OrganizationID'], MaxRows: 1, ResultType: 'simple' },
        ], provider, system, 'committee references');
        if (organizations.length === 0) CommitteeOperationSupport.Refuse(CommitteeOperationRules.NotFoundReason);
        if (types.length === 0) CommitteeOperationSupport.Refuse(CommitteeOperationRules.TypeRequiredReason);
        const names = (sameOrganization as CommitteeNameRow[]).map((c) => c.Name);
        if (CommitteeOperationRules.NameTaken(request.Name, names)) {
            CommitteeOperationSupport.Refuse(CommitteeOperationRules.DuplicateNameReason(request.Name));
        }
        if (request.ParentCommitteeID != null) {
            const parent = (parents as CommitteeNameRow[])[0];
            if (parent == null || !UUIDsEqual(parent.OrganizationID, request.OrganizationID)) {
                CommitteeOperationSupport.Refuse(CommitteeOperationRules.ParentOrganizationReason);
            }
        }
    }

    /**
     * Saves the committee as the system user. `Status` is Active; `IsPublic` is what the caller asked,
     * else false (private: open only to Committees staff and the committee's members).
     */
    private async createCommittee(
        input: CreateCommitteeInput,
        request: CommitteeRequest,
        provider: IMetadataProvider,
        system: UserInfo,
    ): Promise<mjBizAppsCommitteesCommitteeEntity> {
        const committee = await CommitteeOperationSupport.NewRecord<mjBizAppsCommitteesCommitteeEntity>(provider, COMMITTEES_ENTITY, system);
        committee.Name = request.Name;
        committee.TypeID = request.TypeID;
        committee.OrganizationID = request.OrganizationID;
        committee.ParentCommitteeID = request.ParentCommitteeID;
        committee.Description = input.Description?.trim() || null;
        committee.MissionStatement = input.MissionStatement?.trim() || null;
        committee.Status = 'Active';
        committee.IsPublic = input.IsPublic === true;
        await CommitteeOperationSupport.Save(committee);
        return committee;
    }
}
