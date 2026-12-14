/**
 * Server-side rules for a `Committees: Committees` row saved directly (a GraphQL mutation, an Explorer form),
 * for a caller whose standing comes from the `Committees Organization Manager` role.
 *
 * `Committees.CreateCommittee` creates a committee under the organization's lock, so two callers using one
 * name run one after the other and the second is refused, and it refuses a parent of another organization.
 * The role also holds filtered create and update on the entity, so without this class a direct save skipped
 * both. Here the same rules run on a new committee and on one whose name, organization or parent changed:
 * the save takes the organization's lock in one transaction, and validation applies the operation's checks.
 *
 * Who the rules bind is decided by {@link ScopedManagerWrites.Binds}; everyone else saves as before.
 */
import {
    BaseEntity,
    type EntitySaveOptions,
    type IMetadataProvider,
    type UserInfo,
    ValidationErrorInfo,
    ValidationErrorType,
    type ValidationResult,
} from '@memberjunction/core';
import { IsValidUUID, RegisterClass, UUIDsEqual } from '@memberjunction/global';
import { CommitteeOperationRules } from '@mj-biz-apps/committees-core';
import { CommitteeEntityCustom } from '@mj-biz-apps/committees-entities';
import { CommitteeOperationSupport } from './operations/CommitteeOperationSupport.js';
import { CommitteeOrganizationAccess } from './operations/CommitteeOrganizationAccess.js';
import { ScopedManagerWrites } from './ScopedManagerWrites.js';

const COMMITTEES_ENTITY = 'Committees: Committees';
const UNREADABLE_REASON = 'The committee\'s organization could not be checked, so the change was not saved.';
const IDENTITY_FIELDS: readonly string[] = ['Name', 'OrganizationID', 'ParentID'];

interface CommitteeNameRow {
    ID: string;
    Name: string;
    OrganizationID: string | null;
}

/** A bound caller's save that must run under the organization's lock. */
interface LockScope {
    OrganizationID: string;
    User: UserInfo;
    Provider: IMetadataProvider;
}

/** Thrown inside the locked transaction when the save returned false, so the transaction rolls back. */
class SaveNotCompleted extends Error {}

@RegisterClass(BaseEntity, COMMITTEES_ENTITY)
export class CommitteeEntityServer extends CommitteeEntityCustom {
    public override async Save(options?: EntitySaveOptions): Promise<boolean> {
        const scope = await this.lockScope();
        if (scope == null) return super.Save(options);
        const name = CommitteeOperationRules.NormalizeName(this.Name);
        if (name !== this.Name) this.Name = name;
        try {
            return await CommitteeOperationSupport.InTransaction(scope.Provider, async () => {
                await CommitteeOperationSupport.Lock(scope.Provider, 'organization', scope.OrganizationID, scope.User);
                if (!(await super.Save(options))) throw new SaveNotCompleted();
                return true;
            });
        } catch (error) {
            if (error instanceof SaveNotCompleted) return false;
            throw error;
        }
    }

    public override async ValidateAsync(): Promise<ValidationResult> {
        const result = await super.ValidateAsync();
        const refusal = await ScopedManagerWrites.FailClosed(() => this.scopedManagerRefusal(), UNREADABLE_REASON);
        if (refusal != null) {
            result.Success = false;
            result.Errors.push(new ValidationErrorInfo('Name', refusal, this.Name, ValidationErrorType.Failure));
        }
        return result;
    }

    /** True for a new committee and for one whose name, organization or parent changed. */
    private changesIdentity(): boolean {
        return !this.IsSaved || IDENTITY_FIELDS.some((name) => ScopedManagerWrites.Changed(this, name));
    }

    /** The lock a bound caller's identity-changing save runs under, or null when the save needs none. */
    private async lockScope(): Promise<LockScope | null> {
        const user = this.ContextCurrentUser;
        const provider = ScopedManagerWrites.ProviderOf(this);
        const organizationID = this.OrganizationID;
        if (user == null || provider == null || !this.changesIdentity()) return null;
        if (organizationID == null || !IsValidUUID(organizationID)) return null;
        if (!(await ScopedManagerWrites.Binds(user, provider))) return null;
        return { OrganizationID: organizationID, User: user, Provider: provider };
    }

    /** The refusal for this save, or null when the caller is not bound by the rules or the save breaks none. */
    private async scopedManagerRefusal(): Promise<string | null> {
        const user = this.ContextCurrentUser;
        const provider = ScopedManagerWrites.ProviderOf(this);
        if (user == null || provider == null || !this.changesIdentity()) return null;
        if (!(await ScopedManagerWrites.Binds(user, provider))) return null;

        const organizationID = this.OrganizationID;
        if (organizationID == null || !IsValidUUID(organizationID)) return CommitteeOperationRules.OrganizationRequiredReason;
        const nameReason = CommitteeOperationRules.NameReason(this.Name);
        if (nameReason != null) return nameReason;
        if (!(await CommitteeOrganizationAccess.Current.CanActForOrganization(organizationID, user, provider))) {
            return CommitteeOperationRules.OrganizationForbiddenReason;
        }
        return this.referenceRefusal(organizationID, provider);
    }

    /** Refuses a name the organization already uses on another committee, and a parent of another organization. */
    private async referenceRefusal(organizationID: string, provider: IMetadataProvider): Promise<string | null> {
        const name = CommitteeOperationRules.NormalizeName(this.Name);
        const parentID = this.ParentID;
        if (parentID != null && !IsValidUUID(parentID)) return CommitteeOperationRules.ParentOrganizationReason;
        const others = this.IsSaved && IsValidUUID(this.ID) ? ` AND ID <> '${this.ID}'` : '';
        const [sameName, parents] = await CommitteeOperationSupport.Read<CommitteeNameRow>([
            {
                EntityName: COMMITTEES_ENTITY,
                ExtraFilter: CommitteeOperationSupport.SameNameFilter(organizationID, name, provider) + others,
                Fields: ['ID', 'Name', 'OrganizationID'],
                IgnoreMaxRows: true,
                ResultType: 'simple',
            },
            { EntityName: COMMITTEES_ENTITY, ExtraFilter: parentID != null ? `ID = '${parentID}'` : '1 = 0', Fields: ['ID', 'Name', 'OrganizationID'], MaxRows: 1, ResultType: 'simple' },
        ], provider, CommitteeOperationSupport.SystemUser(), 'committee references');
        if (CommitteeOperationRules.NameTaken(name, sameName.map((c) => c.Name))) {
            return CommitteeOperationRules.DuplicateNameReason(name);
        }
        if (parentID != null && (parents[0] == null || !UUIDsEqual(parents[0].OrganizationID, organizationID))) {
            return CommitteeOperationRules.ParentOrganizationReason;
        }
        return null;
    }
}

/** Names the class so a host's bundler keeps its registration. */
export function LoadCommitteeEntityServer(): void {}
