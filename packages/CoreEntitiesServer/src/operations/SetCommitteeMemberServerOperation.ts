/**
 * Server body of `Committees.SetCommitteeMember`: adds a person to a committee's active term, or ends
 * their active memberships, under Committees' own rules so a dependent app no longer writes
 * `Committees: Terms` and `Committees: Memberships` itself.
 *
 * One transaction, under the committee's lock, so two members added at once create one term. Whether
 * the caller may manage the committee's members is decided by {@link CommitteeOrganizationAccess}; a
 * committee the caller may not manage is answered as not found. Only staff and those who act for the
 * committee's organization give a member an officer role (`CanAssignOfficerRoles`), and a person seated
 * on an organization's committee must belong to it (`MaySeatPerson`). A `RoleID` for a person who is
 * already an Active member changes their role, under the same officer rule. The reads that follow and
 * the writes run as the system user.
 */
import { BaseRemotableOperation, LogStatus, type IMetadataProvider, type UserInfo } from '@memberjunction/core';
import { IsValidUUID, RegisterClass, UUIDsEqual } from '@memberjunction/global';
import type { mjBizAppsCommitteesMembershipEntity, TermEntityCustom } from '@mj-biz-apps/committees-entities';
import {
    CommitteeOperationRules,
    CommitteesOperation,
    SetCommitteeMemberOperation,
    type SetCommitteeMemberInput,
    type SetCommitteeMemberOutput,
} from '@mj-biz-apps/committees-core';
import { CommitteeOperationSupport } from './CommitteeOperationSupport.js';
import { CommitteeOrganizationAccess } from './CommitteeOrganizationAccess.js';

const TERMS_ENTITY = 'Committees: Terms';
const MEMBERSHIPS_ENTITY = 'Committees: Memberships';

interface IDRow {
    ID: string;
}

interface RoleRow {
    ID: string;
    IsOfficer: boolean;
}

interface CommitteeRow {
    ID: string;
    OrganizationID: string | null;
    Status: string;
    TypeID: string;
}

interface TermRow {
    ID: string;
    Name: string;
    Status: string;
}

interface TypeRow {
    ID: string;
    DefaultTermMonths: number | null;
}

/** The active term the membership goes in, and whether it was just created. */
interface ActiveTerm {
    ID: string;
    Created: boolean;
}

@RegisterClass(BaseRemotableOperation, CommitteesOperation.SetCommitteeMember)
export class SetCommitteeMemberServerOperation extends SetCommitteeMemberOperation {
    protected override async Authorize(_input: SetCommitteeMemberInput, user: UserInfo): Promise<boolean> {
        return user != null && IsValidUUID(user.ID);
    }

    protected override async InternalExecute(input: SetCommitteeMemberInput, provider: IMetadataProvider, user: UserInfo): Promise<SetCommitteeMemberOutput> {
        if (!IsValidUUID(input.CommitteeID)) CommitteeOperationSupport.Refuse(CommitteeOperationRules.NotFoundReason);
        if (!IsValidUUID(input.PersonID)) CommitteeOperationSupport.Refuse(CommitteeOperationRules.PersonRequiredReason);
        return CommitteeOperationSupport.InTransaction(provider, async () => {
            await CommitteeOperationSupport.Lock(provider, 'committee', input.CommitteeID, user);
            const system = CommitteeOperationSupport.SystemUser();
            const committee = await this.loadManagedCommittee(input.CommitteeID, provider, user, system);
            if (committee.Status === 'Dissolved') CommitteeOperationSupport.Refuse(CommitteeOperationRules.DissolvedReason);
            const output = input.Active
                ? await this.addMember(committee, input, provider, user, system)
                : await this.endMember(committee, input.PersonID, provider, user, system);
            LogStatus(`[Committees] ${CommitteesOperation.SetCommitteeMember}: user ${user.ID} set person ${input.PersonID} ` +
                `${input.Active ? 'active' : 'ended'} on committee ${committee.ID}`);
            return output;
        });
    }

    /** The committee, read as the system user, when the caller may manage its members; not found otherwise. */
    private async loadManagedCommittee(committeeID: string, provider: IMetadataProvider, user: UserInfo, system: UserInfo): Promise<CommitteeRow> {
        const [rows] = await CommitteeOperationSupport.Read<CommitteeRow>([{
            EntityName: 'Committees: Committees',
            ExtraFilter: `ID = '${committeeID}'`,
            Fields: ['ID', 'OrganizationID', 'Status', 'TypeID'],
            MaxRows: 1,
            ResultType: 'simple',
        }], provider, system, 'committee');
        const committee = rows[0];
        if (committee == null || !(await CommitteeOrganizationAccess.Current.CanManageCommitteeMembers(committee, user, provider))) {
            CommitteeOperationSupport.Refuse(CommitteeOperationRules.NotFoundReason);
        }
        return committee;
    }

    /**
     * Adds the person to the committee's active term (creating the term when there is none), or, when the
     * person already is an Active member there and a different `RoleID` was named, changes their role. Giving an
     * officer role, and changing the role of a member who holds one, both need `CanAssignOfficerRoles`.
     */
    private async addMember(
        committee: CommitteeRow,
        input: SetCommitteeMemberInput,
        provider: IMetadataProvider,
        user: UserInfo,
        system: UserInfo,
    ): Promise<SetCommitteeMemberOutput> {
        const requestedRoleID = input.RoleID ?? null;
        const role = await this.resolveRole(requestedRoleID, input.PersonID, provider, system);
        const access = CommitteeOrganizationAccess.Current;
        const mayAssignOfficers = await access.CanAssignOfficerRoles(committee, user, provider);
        if (role.IsOfficer && !mayAssignOfficers) {
            CommitteeOperationSupport.Forbid(CommitteeOperationRules.OfficerRoleReason);
        }
        if (!(await access.MaySeatPerson(input.PersonID, committee, user, provider))) {
            CommitteeOperationSupport.Refuse(CommitteeOperationRules.PersonOutsideOrganizationReason);
        }
        const term = await this.ensureActiveTerm(committee, provider, system);
        const [existing] = await CommitteeOperationSupport.Read<mjBizAppsCommitteesMembershipEntity>([{
            EntityName: MEMBERSHIPS_ENTITY,
            ExtraFilter: `PersonID = '${input.PersonID}' AND TermID = '${term.ID}' AND Status = 'Active'`,
            MaxRows: 1,
            ResultType: 'entity_object',
        }], provider, system, 'active membership');
        const current = existing[0];
        if (current != null) {
            if (requestedRoleID != null && !UUIDsEqual(current.RoleID, role.ID)) {
                // Moving an officer to another role takes the same standing as giving or ending one: a committee's own
                // officers may not demote one another.
                if (!mayAssignOfficers && (await this.anyOfficer([current], provider, system))) {
                    CommitteeOperationSupport.Forbid(CommitteeOperationRules.OfficerRoleChangeReason);
                }
                current.RoleID = role.ID;
                await CommitteeOperationSupport.Save(current);
            }
            return { TermID: term.ID, TermCreated: term.Created, MembershipID: current.ID, MembershipCreated: false, EndedCount: 0 };
        }
        const membership = await CommitteeOperationSupport.NewRecord<mjBizAppsCommitteesMembershipEntity>(provider, MEMBERSHIPS_ENTITY, system);
        membership.PersonID = input.PersonID;
        membership.RoleID = role.ID;
        membership.TermID = term.ID;
        membership.StartDate = CommitteeOperationRules.DefaultTermDates(new Date(), null).StartDate;
        membership.Status = 'Active';
        await CommitteeOperationSupport.Save(membership);
        return { TermID: term.ID, TermCreated: term.Created, MembershipID: membership.ID, MembershipCreated: true, EndedCount: 0 };
    }

    /**
     * The role of the membership: the one named (it must exist), else `Member`, with whether it is an
     * officer role. Refuses a person who does not exist. One batched read.
     */
    private async resolveRole(roleID: string | null, personID: string, provider: IMetadataProvider, system: UserInfo): Promise<RoleRow> {
        if (roleID != null && !IsValidUUID(roleID)) CommitteeOperationSupport.Refuse(CommitteeOperationRules.RoleRequiredReason);
        const defaultName = CommitteeOperationRules.DefaultRoleName.replace(/'/g, "''");
        const [people, roles] = await CommitteeOperationSupport.Read<IDRow | RoleRow>([
            { EntityName: 'MJ_BizApps_Common: People', ExtraFilter: `ID = '${personID}'`, Fields: ['ID'], MaxRows: 1, ResultType: 'simple' },
            { EntityName: 'Committees: Roles', ExtraFilter: roleID != null ? `ID = '${roleID}'` : `Name = '${defaultName}'`, Fields: ['ID', 'IsOfficer'], MaxRows: 1, ResultType: 'simple' },
        ], provider, system, 'person and committee role');
        if (people.length === 0) CommitteeOperationSupport.Refuse(CommitteeOperationRules.PersonRequiredReason);
        if (roles.length === 0) CommitteeOperationSupport.Refuse(CommitteeOperationRules.RoleRequiredReason);
        const role = roles[0] as RoleRow;
        return { ID: role.ID, IsOfficer: Boolean(role.IsOfficer) };
    }

    /**
     * The committee's Active term (the earliest-starting one when several are Active), or a new Active
     * term starting today for the length the committee's type sets, named for the years it spans.
     */
    private async ensureActiveTerm(committee: CommitteeRow, provider: IMetadataProvider, system: UserInfo): Promise<ActiveTerm> {
        const [terms, types] = await CommitteeOperationSupport.Read<TermRow | TypeRow>([
            // A term is a Collaboration Space whose ParentID is its committee (CommitteeID/StartDate are entity-only aliases).
            { EntityName: TERMS_ENTITY, ExtraFilter: `ParentID = '${committee.ID}'`, Fields: ['ID', 'Name', 'Status'], OrderBy: 'StartedAt ASC', ResultType: 'simple' },
            { EntityName: 'Committees: Types', ExtraFilter: `ID = '${committee.TypeID}'`, Fields: ['ID', 'DefaultTermMonths'], MaxRows: 1, ResultType: 'simple' },
        ], provider, system, 'committee terms');
        const allTerms = terms as TermRow[];
        const active = allTerms.find((t) => t.Status === 'Active');
        if (active != null) return { ID: active.ID, Created: false };

        const dates = CommitteeOperationRules.DefaultTermDates(new Date(), (types as TypeRow[])[0]?.DefaultTermMonths ?? null);
        const term = await CommitteeOperationSupport.NewRecord<TermEntityCustom>(provider, TERMS_ENTITY, system);
        term.CommitteeID = committee.ID;
        term.Name = CommitteeOperationRules.DefaultTermName(dates, allTerms.map((t) => t.Name));
        term.StartDate = dates.StartDate;
        term.EndDate = dates.EndDate;
        term.Status = 'Active';
        await CommitteeOperationSupport.Save(term);
        return { ID: term.ID, Created: true };
    }

    /**
     * Ends the person's Active memberships on the committee (Status Ended, EndDate today). Ending an officer's
     * membership takes the same standing as giving the role: a committee's own officers, who may manage its
     * members, may not remove one another.
     */
    private async endMember(committee: CommitteeRow, personID: string, provider: IMetadataProvider, user: UserInfo, system: UserInfo): Promise<SetCommitteeMemberOutput> {
        const committeeID = committee.ID;
        const termsInfo = provider.EntityByName(TERMS_ENTITY);
        if (termsInfo == null) throw new Error(`Entity '${TERMS_ENTITY}' is not registered.`);
        const termsView = `[${termsInfo.SchemaName}].[${termsInfo.BaseView}]`;
        const [memberships] = await CommitteeOperationSupport.Read<mjBizAppsCommitteesMembershipEntity>([{
            EntityName: MEMBERSHIPS_ENTITY,
            ExtraFilter: `PersonID = '${personID}' AND Status = 'Active' AND TermID IN (SELECT t.ID FROM ${termsView} t WHERE t.ParentID = '${committeeID}')`,
            ResultType: 'entity_object',
        }], provider, system, 'active memberships');
        if ((await this.anyOfficer(memberships, provider, system)) &&
            !(await CommitteeOrganizationAccess.Current.CanAssignOfficerRoles(committee, user, provider))) {
            CommitteeOperationSupport.Forbid(CommitteeOperationRules.OfficerRemovalReason);
        }
        const today = CommitteeOperationRules.DefaultTermDates(new Date(), null).StartDate;
        for (const membership of memberships) {
            membership.Status = 'Ended';
            membership.EndDate = today;
            await CommitteeOperationSupport.Save(membership);
        }
        return { TermID: null, TermCreated: false, MembershipID: null, MembershipCreated: false, EndedCount: memberships.length };
    }

    /** True when any of the memberships holds an officer role (a `Committees: Roles` row with `IsOfficer`). */
    private async anyOfficer(memberships: mjBizAppsCommitteesMembershipEntity[], provider: IMetadataProvider, system: UserInfo): Promise<boolean> {
        const roleIDs = [...new Set(memberships.map((m) => m.RoleID).filter((id): id is string => IsValidUUID(id)))];
        if (roleIDs.length === 0) return false;
        const [roles] = await CommitteeOperationSupport.Read<RoleRow>([{
            EntityName: 'Committees: Roles',
            ExtraFilter: `ID IN (${roleIDs.map((id) => `'${id}'`).join(', ')})`,
            Fields: ['ID', 'IsOfficer'],
            ResultType: 'simple',
        }], provider, system, 'committee roles');
        return roles.some((r) => Boolean(r.IsOfficer));
    }
}
