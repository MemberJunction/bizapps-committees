/**
 * Server-side rules for a `Committees: Memberships` row saved directly (a GraphQL mutation, an Explorer form,
 * the roster and renewal screens), for a caller whose standing comes from the `Committees Organization Manager`
 * role.
 *
 * `Committees.SetCommitteeMember` applies three rules the role's row filters cannot express: the person seated
 * must belong to the committee's organization ({@link CommitteeOrganizationAccess.MaySeatPerson}), and giving or
 * ending an officer role takes {@link CommitteeOrganizationAccess.CanAssignOfficerRoles}. The role also holds
 * filtered create, update and delete on the entity, so without this class a direct save skipped all three.
 *
 * The rules bind only a caller who holds the scoped role and is neither the system user nor Committees staff.
 * Everyone else is decided by their own roles' permissions and row filters, as before. A read that fails refuses
 * the save rather than letting it through on a partial answer.
 *
 * What a save changes is decided against the row as stored, not against the values the entity object was loaded
 * with: a caller can fill an object with values of their choosing before saving it.
 */
import {
    BaseEntity,
    type IMetadataProvider,
    type UserInfo,
    ValidationErrorInfo,
    ValidationErrorType,
    type ValidationResult,
} from '@memberjunction/core';
import { IsValidUUID, RegisterClass, UUIDSet, UUIDsEqual } from '@memberjunction/global';
import { CommitteeOperationRules } from '@mj-biz-apps/committees-core';
import { MembershipEntityCustom } from '@mj-biz-apps/committees-entities';
import { CommitteeOperationSupport } from './operations/CommitteeOperationSupport.js';
import { CommitteeOrganizationAccess, type CommitteeAccessTarget } from './operations/CommitteeOrganizationAccess.js';
import { ScopedManagerWrites } from './ScopedManagerWrites.js';

const MEMBERSHIPS_ENTITY = 'Committees: Memberships';
const UNREADABLE_REASON = 'The committee this membership belongs to could not be read, so the change was not saved.';
const MISSING_REASON = 'The membership as stored could not be read, so the change was not saved.';
const STORED_FIELDS: string[] = ['ID', 'PersonID', 'TermID', 'RoleID', 'Status'];

interface TermRow {
    ID: string;
    ParentID: string | null;
}

interface RoleRow {
    ID: string;
    IsOfficer: boolean;
}

/** The columns of the stored row the rules compare a save with. */
interface StoredMembership {
    ID: string;
    PersonID: string;
    TermID: string;
    RoleID: string;
    Status: MembershipEntityCustom['Status'];
}

/** What the save changes, as the three rules need it. */
interface MembershipChange {
    /** A new row, or a saved one moved to another person or term, or made Active again. */
    Seats: boolean;
    /** A new row, or a saved one whose role changed, moved to another person or term, or made Active again. */
    AssignsRole: boolean;
    /** A saved Active row being ended. */
    Ends: boolean;
}

@RegisterClass(BaseEntity, MEMBERSHIPS_ENTITY)
export class MembershipEntityServer extends MembershipEntityCustom {
    public override async ValidateAsync(): Promise<ValidationResult> {
        const result = await super.ValidateAsync();
        const refusal = await ScopedManagerWrites.FailClosed(() => this.scopedManagerRefusal(false), UNREADABLE_REASON);
        if (refusal != null) {
            result.Success = false;
            result.Errors.push(new ValidationErrorInfo('PersonID', refusal, this.PersonID, ValidationErrorType.Failure));
        }
        return result;
    }

    public override async Delete(options?: Parameters<BaseEntity['Delete']>[0]): Promise<boolean> {
        if (this.IsSaved) {
            const refusal = await ScopedManagerWrites.FailClosed(() => this.scopedManagerRefusal(true), UNREADABLE_REASON);
            if (refusal != null) throw new Error(refusal);
        }
        return super.Delete(options);
    }

    /**
     * The refusal for this save or delete, or null when the caller is not bound by the rules or the change breaks
     * none. A saved row is compared with the row as stored ({@link ScopedManagerWrites.Stored}).
     */
    private async scopedManagerRefusal(deletes: boolean): Promise<string | null> {
        const user = this.ContextCurrentUser;
        const provider = ScopedManagerWrites.ProviderOf(this);
        if (user == null || provider == null) return null;
        if (!(await ScopedManagerWrites.Binds(user, provider))) return null;

        const stored = this.IsSaved ? await ScopedManagerWrites.Stored<StoredMembership>(MEMBERSHIPS_ENTITY, this.ID, STORED_FIELDS, provider) : null;
        if (this.IsSaved && stored == null) return MISSING_REASON;
        const change = deletes ? { Seats: false, AssignsRole: false, Ends: true } : this.change(stored);
        if (!change.Seats && !change.AssignsRole && !change.Ends) return null;
        return this.refusalFor(change, stored, deletes, user, provider);
    }

    /**
     * What this save changes. An unsaved row seats a person and gives a role. So does a saved row moved to another
     * person or term, and one made Active again: the person may have left the organization, and the role may be an
     * officer's, since it ended.
     */
    private change(stored: StoredMembership | null): MembershipChange {
        if (stored == null) return { Seats: true, AssignsRole: true, Ends: false };
        const wasActive = stored.Status === 'Active';
        const reseats = !UUIDsEqual(stored.PersonID, this.PersonID) || !UUIDsEqual(stored.TermID, this.TermID) || (!wasActive && this.Status === 'Active');
        return {
            Seats: reseats,
            AssignsRole: reseats || !UUIDsEqual(stored.RoleID, this.RoleID),
            Ends: wasActive && this.Status !== 'Active',
        };
    }

    private async refusalFor(change: MembershipChange, stored: StoredMembership | null, deletes: boolean, user: UserInfo, provider: IMetadataProvider): Promise<string | null> {
        const access = CommitteeOrganizationAccess.Current;
        const committee = await this.committeeOfTerm(deletes && stored != null ? stored.TermID : this.TermID, provider);
        if (committee == null) return UNREADABLE_REASON;
        if (change.Seats && !(await access.MaySeatPerson(this.PersonID, committee, user, provider))) {
            return CommitteeOperationRules.PersonOutsideOrganizationReason;
        }
        if (!change.AssignsRole && !change.Ends) return null;
        const roleIDs = deletes ? [stored?.RoleID] : [this.RoleID, stored?.RoleID];
        if (!(await this.anyOfficerRole(roleIDs, provider))) return null;
        if (await access.CanAssignOfficerRoles(committee, user, provider)) return null;
        if (change.Ends) return CommitteeOperationRules.OfficerRemovalReason;
        return (await this.anyOfficerRole([this.RoleID], provider)) ? CommitteeOperationRules.OfficerRoleReason : CommitteeOperationRules.OfficerRoleChangeReason;
    }

    /** The committee the term belongs to (a term is a space whose parent is its committee), read as the system user. */
    private async committeeOfTerm(termID: string, provider: IMetadataProvider): Promise<CommitteeAccessTarget | null> {
        if (!IsValidUUID(termID)) return null;
        const system = CommitteeOperationSupport.SystemUser();
        const [terms] = await CommitteeOperationSupport.Read<TermRow>([{
            EntityName: 'Committees: Terms', ExtraFilter: `ID = '${termID}'`, Fields: ['ID', 'ParentID'], MaxRows: 1, ResultType: 'simple',
        }], provider, system, 'membership term');
        const committeeID = terms[0]?.ParentID ?? null;
        if (committeeID == null || !IsValidUUID(committeeID)) return null;
        const [committees] = await CommitteeOperationSupport.Read<CommitteeAccessTarget>([{
            EntityName: 'Committees: Committees', ExtraFilter: `ID = '${committeeID}'`, Fields: ['ID', 'OrganizationID'], MaxRows: 1, ResultType: 'simple',
        }], provider, system, 'membership committee');
        return committees[0] ?? null;
    }

    /** True when one of the roles is an officer role: the role being given, and the stored role being replaced or ended. */
    private async anyOfficerRole(candidates: Array<string | null | undefined>, provider: IMetadataProvider): Promise<boolean> {
        const roleIDs = [...new UUIDSet(candidates.filter((id): id is string => typeof id === 'string' && IsValidUUID(id)))];
        if (roleIDs.length === 0) return false;
        const [roles] = await CommitteeOperationSupport.Read<RoleRow>([{
            EntityName: 'Committees: Roles',
            ExtraFilter: `ID IN (${roleIDs.map((id) => `'${id}'`).join(', ')})`,
            Fields: ['ID', 'IsOfficer'],
            ResultType: 'simple',
        }], provider, CommitteeOperationSupport.SystemUser(), 'membership roles');
        return roles.some((r) => Boolean(r.IsOfficer));
    }
}

/** Names the class so a host's bundler keeps its registration. */
export function LoadMembershipEntityServer(): void {}
