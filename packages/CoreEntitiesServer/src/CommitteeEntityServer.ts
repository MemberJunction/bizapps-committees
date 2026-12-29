/**
 * Server-side rules for a `Committees: Committees` row saved directly (a GraphQL mutation, an Explorer form),
 * for a caller whose standing comes from the `Committees Organization Manager` role.
 *
 * `Committees.CreateCommittee` creates a committee under the organization's lock, so two callers using one
 * name run one after the other and the second is refused, and it refuses a parent of another organization.
 * The role also holds filtered create and update on the entity, so without this class a direct save skipped
 * both. Here the same rules run on a new committee and on one whose name, organization or parent differs from
 * the row as stored: the save takes the organization's lock in one transaction, and validation applies the
 * operation's checks.
 * Committees saved together in one transaction group are also checked against each other's names.
 *
 * Who the rules bind is decided by {@link ScopedManagerWrites.Binds}; everyone else saves as before.
 *
 * One more case is handled here for every caller: a new committee whose creator Collaboration would not seat as
 * its owner is saved by the system user, who then seats the creator ({@link CommitteeOwnerSeats}).
 */
import {
    BaseEntity,
    BaseEntityResult,
    EntityPermissionType,
    type EntitySaveOptions,
    type IMetadataProvider,
    type TransactionGroupBase,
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
import { CommitteeOwnerSeats } from './operations/CommitteeOwnerSeats.js';
import { ScopedManagerWrites } from './ScopedManagerWrites.js';

const COMMITTEES_ENTITY = 'Committees: Committees';
const UNREADABLE_REASON = 'The committee\'s organization could not be checked, so the change was not saved.';
const IDENTITY_FIELDS: string[] = ['ID', 'Name', 'OrganizationID', 'ParentID'];

/** The columns of the stored committee that decide whether a save changes its name, organization or parent. */
interface CommitteeIdentityRow {
    ID: string;
    Name: string;
    OrganizationID: string | null;
    ParentID: string | null;
}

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

/** The creator of a new committee the system user must save, and the provider the save runs on. */
interface CreatorScope {
    User: UserInfo;
    Provider: IMetadataProvider;
}

/** A committee that passed the name check and waits in a transaction group, with the name it was checked under. */
interface PendingCommittee {
    Entity: BaseEntity;
    OrganizationID: string;
    Name: string;
}

/**
 * The committees waiting in each transaction group. Their rows are not written until the group is submitted, so
 * the name check's database read cannot see them; a later committee of the same group is checked against these.
 */
const pendingByGroup = new WeakMap<TransactionGroupBase, PendingCommittee[]>();

/** Thrown inside the locked transaction when the save returned false, so the transaction rolls back. */
class SaveNotCompleted extends Error {}

@RegisterClass(BaseEntity, COMMITTEES_ENTITY)
export class CommitteeEntityServer extends CommitteeEntityCustom {
    public override async Save(options?: EntitySaveOptions): Promise<boolean> {
        const creator = await this.creatorWhoCannotOwn();
        if (creator != null) return this.saveOwnedBySystem(creator);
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

    /**
     * The creator of this new committee when Collaboration would refuse them its owner seat, or null. Null too when
     * the creator may not create committees or the committee does not validate, so the ordinary save reports that,
     * and inside a transaction group, whose rows are written together later. Null as well for a caller the
     * organization rules bind: their save keeps its organization lock and name rule, and they create for an
     * organization they do not belong to through `Committees.CreateCommittee`.
     */
    private async creatorWhoCannotOwn(): Promise<CreatorScope | null> {
        const user = this.ContextCurrentUser;
        const provider = ScopedManagerWrites.ProviderOf(this);
        if (this.IsSaved || user == null || provider == null || this.TransactionGroup != null) return null;
        if (await ScopedManagerWrites.Binds(user, provider)) return null;
        const organizationID = await CommitteeOwnerSeats.OrganizationOfNew(this.OrganizationID, this.ParentID, provider);
        if (organizationID == null) return null;
        if (!(await CommitteeOwnerSeats.CreatorNeedsSystemOwner(organizationID, user, provider))) return null;
        if (!this.CheckPermissions(EntityPermissionType.Create, false)) return null;
        if (!(await this.ValidateAsync()).Success) return null;
        return { User: user, Provider: provider };
    }

    /** Has the system user save the committee and seat its creator, then loads the saved row into this object. */
    private async saveOwnedBySystem(creator: CreatorScope): Promise<boolean> {
        try {
            const committeeID = await CommitteeOwnerSeats.CreateOwnedBySystem(this, creator.User, creator.Provider);
            if (await this.Load(committeeID)) return true;
            throw new Error('The committee was saved but could not be read back.');
        } catch (error) {
            const result = new BaseEntityResult();
            result.Success = false;
            result.Type = 'create';
            result.Message = error instanceof Error ? error.message : String(error);
            this.ResultHistory.push(result);
            return false;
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

    /**
     * True for a new committee and for one whose name, organization or parent differs from the row as stored
     * ({@link ScopedManagerWrites.Stored}). A saved committee with no stored row counts as changed, so the rules run.
     */
    private async changesIdentity(provider: IMetadataProvider): Promise<boolean> {
        if (!this.IsSaved) return true;
        const stored = await ScopedManagerWrites.Stored<CommitteeIdentityRow>(COMMITTEES_ENTITY, this.ID, IDENTITY_FIELDS, provider);
        if (stored == null) return true;
        return stored.Name !== this.Name || !UUIDsEqual(stored.OrganizationID, this.OrganizationID) || !UUIDsEqual(stored.ParentID, this.ParentID);
    }

    /** The lock a bound caller's identity-changing save runs under, or null when the save needs none. */
    private async lockScope(): Promise<LockScope | null> {
        const user = this.ContextCurrentUser;
        const provider = ScopedManagerWrites.ProviderOf(this);
        const organizationID = this.OrganizationID;
        if (user == null || provider == null) return null;
        if (organizationID == null || !IsValidUUID(organizationID)) return null;
        if (!(await ScopedManagerWrites.Binds(user, provider))) return null;
        if (!(await this.changesIdentity(provider))) return null;
        return { OrganizationID: organizationID, User: user, Provider: provider };
    }

    /** The refusal for this save, or null when the caller is not bound by the rules or the save breaks none. */
    private async scopedManagerRefusal(): Promise<string | null> {
        const user = this.ContextCurrentUser;
        const provider = ScopedManagerWrites.ProviderOf(this);
        if (user == null || provider == null) return null;
        if (!(await ScopedManagerWrites.Binds(user, provider))) return null;
        if (!(await this.changesIdentity(provider))) return null;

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
        return this.pendingSiblingRefusal(organizationID, name);
    }

    /**
     * Refuses a name another committee of the same organization already holds in this save's transaction group,
     * and otherwise records this committee's name there for the ones that follow. Null outside a group.
     */
    private pendingSiblingRefusal(organizationID: string, name: string): string | null {
        const group = this.TransactionGroup;
        if (group == null) return null;
        const others = (pendingByGroup.get(group) ?? []).filter((p) => p.Entity !== this);
        const sameOrganization = others.filter((p) => UUIDsEqual(p.OrganizationID, organizationID));
        if (CommitteeOperationRules.NameTaken(name, sameOrganization.map((p) => p.Name))) {
            return CommitteeOperationRules.DuplicateNameReason(name);
        }
        pendingByGroup.set(group, [...others, { Entity: this, OrganizationID: organizationID, Name: name }]);
        return null;
    }
}

/** Names the class so a host's bundler keeps its registration. */
export function LoadCommitteeEntityServer(): void {}
