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
 */
import {
    BaseEntity,
    type IMetadataProvider,
    ValidationErrorInfo,
    ValidationErrorType,
    type ValidationResult,
} from '@memberjunction/core';
import { IsValidUUID, RegisterClass } from '@memberjunction/global';
import { CommitteeOperationRules } from '@mj-biz-apps/committees-core';
import { MembershipEntityCustom } from '@mj-biz-apps/committees-entities';
import { CommitteeOperationSupport } from './operations/CommitteeOperationSupport.js';
import { CommitteeOrganizationAccess, type CommitteeAccessTarget } from './operations/CommitteeOrganizationAccess.js';
import { ScopedManagerWrites } from './ScopedManagerWrites.js';

const MEMBERSHIPS_ENTITY = 'Committees: Memberships';
const UNREADABLE_REASON = 'The committee this membership belongs to could not be read, so the change was not saved.';

interface TermRow {
    ID: string;
    ParentID: string | null;
}

interface RoleRow {
    ID: string;
    IsOfficer: boolean;
}

/** What the save changes, as the three rules need it. */
interface MembershipChange {
    /** A new row, or a saved one moved to another person or term, or made Active again. */
    Seats: boolean;
    /** A new row, or a saved one whose role changed, or made Active again. */
    AssignsRole: boolean;
    /** A saved Active row being ended. */
    Ends: boolean;
}

@RegisterClass(BaseEntity, MEMBERSHIPS_ENTITY)
export class MembershipEntityServer extends MembershipEntityCustom {
    public override async ValidateAsync(): Promise<ValidationResult> {
        const result = await super.ValidateAsync();
        const refusal = await this.scopedManagerRefusal();
        if (refusal != null) {
            result.Success = false;
            result.Errors.push(new ValidationErrorInfo('PersonID', refusal, this.PersonID, ValidationErrorType.Failure));
        }
        return result;
    }

    public override async Delete(options?: Parameters<BaseEntity['Delete']>[0]): Promise<boolean> {
        if (this.IsSaved) {
            const refusal = await ScopedManagerWrites.FailClosed(() => this.refusalFor({ Seats: false, AssignsRole: false, Ends: true }), UNREADABLE_REASON);
            if (refusal != null) throw new Error(refusal);
        }
        return super.Delete(options);
    }

    /** The refusal for this save, or null when the caller is not bound by the rules or the save breaks none. */
    private async scopedManagerRefusal(): Promise<string | null> {
        const change = this.change();
        if (!change.Seats && !change.AssignsRole && !change.Ends) return null;
        return ScopedManagerWrites.FailClosed(() => this.refusalFor(change), UNREADABLE_REASON);
    }

    /**
     * What this save changes. An unsaved row seats a person and gives a role, and so does a saved row that is made
     * Active again: the person may have left the organization, and the role may be an officer's, since it ended.
     */
    private change(): MembershipChange {
        if (!this.IsSaved) return { Seats: true, AssignsRole: true, Ends: false };
        const dirty = (name: string): boolean => this.GetFieldByName(name)?.Dirty === true;
        const wasActive = this.GetFieldByName('Status')?.OldValue === 'Active';
        const reactivates = dirty('Status') && !wasActive && this.Status === 'Active';
        return {
            Seats: dirty('PersonID') || dirty('TermID') || reactivates,
            AssignsRole: dirty('RoleID') || reactivates,
            Ends: dirty('Status') && wasActive && this.Status !== 'Active',
        };
    }

    private async refusalFor(change: MembershipChange): Promise<string | null> {
        const user = this.ContextCurrentUser;
        const provider = ScopedManagerWrites.ProviderOf(this);
        if (user == null || provider == null) return null;
        const access = CommitteeOrganizationAccess.Current;
        if (!(await ScopedManagerWrites.Binds(user, provider))) return null;

        const committee = await this.committeeOfTerm(this.TermID, provider);
        if (committee == null) return UNREADABLE_REASON;
        if (change.Seats && !(await access.MaySeatPerson(this.PersonID, committee, user, provider))) {
            return CommitteeOperationRules.PersonOutsideOrganizationReason;
        }
        if (!change.AssignsRole && !change.Ends) return null;
        if (!(await this.touchesOfficerRole(change, provider))) return null;
        if (await access.CanAssignOfficerRoles(committee, user, provider)) return null;
        if (change.Ends) return CommitteeOperationRules.OfficerRemovalReason;
        return (await this.givesOfficerRole(provider)) ? CommitteeOperationRules.OfficerRoleReason : CommitteeOperationRules.OfficerRoleChangeReason;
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

    /** True when the role this save gives is an officer role; false when only the role it replaces is one. */
    private async givesOfficerRole(provider: IMetadataProvider): Promise<boolean> {
        if (!IsValidUUID(this.RoleID)) return false;
        const [roles] = await CommitteeOperationSupport.Read<RoleRow>([{
            EntityName: 'Committees: Roles', ExtraFilter: `ID = '${this.RoleID}'`, Fields: ['ID', 'IsOfficer'], MaxRows: 1, ResultType: 'simple',
        }], provider, CommitteeOperationSupport.SystemUser(), 'membership role');
        return Boolean(roles[0]?.IsOfficer);
    }

    /** True when the role being given, the role being replaced, or the role of the row being ended is an officer role. */
    private async touchesOfficerRole(change: MembershipChange, provider: IMetadataProvider): Promise<boolean> {
        const previous = this.GetFieldByName('RoleID')?.OldValue;
        const candidates = change.Ends ? [previous, this.RoleID] : [this.RoleID, this.IsSaved ? previous : null];
        const roleIDs = [...new Set(candidates.filter((id): id is string => typeof id === 'string' && IsValidUUID(id)))];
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
