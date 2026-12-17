/**
 * committee-operations — the Committees Remote Operations (`Committees.CreateCommittee`,
 * `Committees.SetCommitteeMember`) through the provider's in-process operation dispatch, the path MJAPI's
 * ExecuteRemoteOperation resolver takes. Needs no COM-WORLD: it reads a staff user (a role the Committee
 * Management application grants CanAdmin, or Committees Staff), an outsider (no UI, Developer or Committees
 * role), a BizApps Common organization with a person who belongs to it (an Active membership-type
 * relationship), a second organization and a committee type with a term length from the database, creates
 * its own committees, and removes them. OP10 saves a committee directly, as the standard dialog does, and uses it.
 */
import {
    Assert,
    IntegrationCheckRegistry,
    type IntegrationCheckContext,
    type NamedCheck,
} from '@memberjunction/testing-integration/registry';
import { UserInfo, type IMetadataProvider } from '@memberjunction/core';
import type { CommitteeEntityCustom, TermEntityCustom } from '@mj-biz-apps/committees-entities';
import { RegisterClass } from '@memberjunction/global';
import {
    COMMITTEE_ORGANIZATION_ACCESS_KEY,
    COMMITTEES_OPERATION_FORBIDDEN,
    CommitteeOrganizationAccess,
    CreateCommitteeServerOperation,
    SetCommitteeMemberServerOperation,
} from '@mj-biz-apps/committees-core-entities-server';
import {
    DeleteRow,
    E_COMMITTEE,
    E_MEMBERSHIP,
    E_ORGANIZATION,
    E_TERM,
    E_TYPE,
    FindRows,
    PersonaUser,
    ProviderOf,
    Quote,
    UtcToday,
} from '../fixture.js';

const REFUSED = 'REFUSED';
const NOT_FOUND = 'Record not found.';
const STAFF_APPLICATION = 'Committee Management';
const STAFF_ROLE = 'Committees Staff';
const E_SPACE_MEMBER = 'MJ_BizApps_Collaboration: Space Members';
const EVERY_ORGANIZATION_AUTHORIZATION = 'Administer Spaces of Every Organization';

interface IDRow { ID: string; }

/** What Setup reads and the checks share. */
interface OperationsFixture {
    Staff: UserInfo;
    Outsider: UserInfo;
    OrganizationID: string;
    OtherOrganizationID: string;
    PersonID: string;
    TypeID: string;
    TypeTermMonths: number;
    Name: string;
    CommitteeID: string;
    Created: string[];
}

let fixture: OperationsFixture | null = null;
/** The user OP9's host rule lets act for every organization. */
let hostGrantedUserID: string | null = null;

function F(): OperationsFixture {
    Assert(fixture != null, 'committee-operations setup ran');
    return fixture!;
}

function isoDay(date: Date): string {
    return date.toISOString().slice(0, 10);
}

async function setup(ctx: IntegrationCheckContext): Promise<void> {
    const adminRoles = await FindRows<{ RoleID: string }>(ctx, 'MJ: Application Roles', `Application = '${STAFF_APPLICATION}' AND CanAdmin = 1`, ['RoleID']);
    const [staffRole] = await FindRows<IDRow>(ctx, 'MJ: Roles', `Name = '${STAFF_ROLE}'`, ['ID']);
    const staffRoleIDs = [...adminRoles.map((r) => r.RoleID), ...(staffRole != null ? [staffRole.ID] : [])];
    Assert(staffRoleIDs.length > 0, `a role is granted CanAdmin on ${STAFF_APPLICATION}, or ${STAFF_ROLE} exists`);
    const staffRoleList = staffRoleIDs.map((id) => `'${id}'`).join(', ');
    const [staffUser] = await FindRows<{ Email: string }>(ctx, 'MJ: Users',
        `IsActive = 1 AND ID IN (SELECT ur.UserID FROM [__mj].[vwUserRoles] ur WHERE ur.RoleID IN (${staffRoleList}))`, ['Email'], 'Email');
    Assert(!!staffUser, 'a Committees staff user exists');
    const outsiders = await FindRows<{ Email: string }>(ctx, 'MJ: Users',
        `IsActive = 1 AND ID IN (SELECT ur.UserID FROM [__mj].[vwUserRoles] ur) ` +
        `AND ID NOT IN (SELECT ur.UserID FROM [__mj].[vwUserRoles] ur WHERE ur.Role IN ('UI', 'Developer', 'Integration') OR ur.Role LIKE 'Committees %' OR ur.RoleID IN (${staffRoleList}))`, ['Email'], 'Email');
    Assert(outsiders.length > 0, 'a user without UI, Developer, Integration or Committees roles exists');
    const [belonging] = await FindRows<{ FromPersonID: string; ToOrganizationID: string }>(ctx, 'MJ_BizApps_Common: Relationships',
        `FromPersonID IS NOT NULL AND ToOrganizationID IS NOT NULL AND Status = 'Active' AND (EndDate IS NULL OR EndDate >= '${isoDay(new Date())}') ` +
        `AND RelationshipType IN ('Member', 'Employee', 'Board Member', 'Volunteer')`, ['FromPersonID', 'ToOrganizationID'], 'ToOrganizationID');
    Assert(!!belonging, 'a person with an Active membership-type relationship to an organization exists');
    const [other] = await FindRows<IDRow>(ctx, E_ORGANIZATION, `ID <> '${belonging.ToOrganizationID}'`, ['ID'], 'Name');
    const [type] = await FindRows<{ ID: string; DefaultTermMonths: number }>(ctx, E_TYPE, 'DefaultTermMonths > 0', ['ID', 'DefaultTermMonths'], 'Name');
    Assert(!!other && !!type, 'a second organization and a committee type with a term length exist');
    fixture = {
        Staff: await PersonaUser(ctx, staffUser.Email),
        Outsider: await PersonaUser(ctx, outsiders[0].Email),
        OrganizationID: belonging.ToOrganizationID,
        OtherOrganizationID: other.ID,
        PersonID: belonging.FromPersonID,
        TypeID: type.ID,
        TypeTermMonths: type.DefaultTermMonths,
        Name: `Ops Check ${Date.now()}`,
        CommitteeID: '',
        Created: [],
    };
}

async function teardown(ctx: IntegrationCheckContext): Promise<void> {
    if (fixture == null) return;
    for (const committeeID of fixture.Created) {
        const terms = await FindRows<IDRow>(ctx, E_TERM, `ParentID = '${committeeID}'`, ['ID']);
        for (const term of terms) {
            for (const membership of await FindRows<IDRow>(ctx, E_MEMBERSHIP, `TermID = '${term.ID}'`, ['ID'])) {
                await DeleteRow(ctx, E_MEMBERSHIP, membership.ID);
            }
            await DeleteRow(ctx, E_TERM, term.ID);
        }
        await DeleteRow(ctx, E_COMMITTEE, committeeID);
    }
    fixture = null;
}

function provider(ctx: IntegrationCheckContext): IMetadataProvider {
    return ProviderOf(ctx);
}

/** A host's access rule, as a dependent app would register it (OP9). */
function registerHostAccess(): void {
    @RegisterClass(CommitteeOrganizationAccess, COMMITTEE_ORGANIZATION_ACCESS_KEY, 10)
    class HostOrganizationAccess extends CommitteeOrganizationAccess {
        public override async CanActForOrganization(organizationID: string, user: UserInfo, p: IMetadataProvider): Promise<boolean> {
            if (hostGrantedUserID != null && user.ID.toLowerCase() === hostGrantedUserID.toLowerCase()) return true;
            return super.CanActForOrganization(organizationID, user, p);
        }
    }
    void HostOrganizationAccess;
}

/** `user` holding exactly `roleNames`: what the roles grant, and nothing the real user's other roles add. */
async function withRoles(ctx: IntegrationCheckContext, user: UserInfo, roleNames: string[]): Promise<UserInfo> {
    const roles = await FindRows<IDRow & { Name: string }>(ctx, 'MJ: Roles', `Name IN (${roleNames.map((n) => `'${Quote(n)}'`).join(', ')})`, ['ID', 'Name']);
    Assert(roles.length === roleNames.length, `the MJ roles ${roleNames.join(', ')} exist (push the metadata first)`);
    return new UserInfo(provider(ctx), {
        ID: user.ID, Name: user.Name, FirstName: user.FirstName, LastName: user.LastName, Email: user.Email,
        Type: user.Type, IsActive: user.IsActive,
        UserRoles: roles.map((r) => ({ UserID: user.ID, RoleID: r.ID, Role: r.Name })),
    });
}

/** A new committee as the standard dialog saves it: the entity, directly, as `user`. */
async function directCommittee(ctx: IntegrationCheckContext, user: UserInfo, organizationID: string, name: string): Promise<CommitteeEntityCustom> {
    const committee = await provider(ctx).GetEntityObject<CommitteeEntityCustom>(E_COMMITTEE, user);
    committee.NewRecord();
    committee.Name = name; committee.TypeID = F().TypeID; committee.OrganizationID = organizationID; committee.Status = 'Active'; committee.IsPublic = false;
    return committee;
}

/**
 * A committee its creator does not belong to the organization of is still the creator's to run: they hold its
 * owner seat, so a first member (and the term that takes), an edit, a sub-committee, a term saved directly and a
 * dissolution all go through.
 */
async function assertStaffCanUseCommittee(ctx: IntegrationCheckContext, staff: UserInfo, committee: CommitteeEntityCustom): Promise<void> {
    const f = F();
    const seats = await FindRows<{ Band: string }>(ctx, E_SPACE_MEMBER, `SpaceID = '${committee.ID}' AND UserID = '${staff.ID}' AND Status = 'Active'`, ['Band']);
    Assert(seats.length === 1 && seats[0].Band === 'Team', `the creator holds one Active Team seat on the committee: ${JSON.stringify(seats)}`);
    const member = await new SetCommitteeMemberServerOperation().Execute({ CommitteeID: committee.ID, PersonID: f.PersonID, Active: true }, { provider: provider(ctx), user: staff });
    Assert(member.Success && member.Output?.TermCreated === true && member.Output.MembershipCreated, `first member and its term: ${member.ResultCode} ${member.ErrorMessage ?? ''}`);
    committee.Description = 'edited by its creator';
    const edited = await committee.Save();
    Assert(edited, `the creator edits the committee: ${committee.LatestResult?.CompleteMessage ?? ''}`);
    const child = await directCommittee(ctx, staff, f.OrganizationID, `${committee.Name} sub`);
    child.ParentID = committee.ID;
    const childStored = await child.Save();
    if (childStored) f.Created.unshift(child.ID);
    Assert(childStored, `the creator adds a sub-committee: ${child.LatestResult?.CompleteMessage ?? ''}`);
    await assertCreatorCanAddTermAndDissolve(ctx, staff, child);
}

/** The creator saves a term on their committee directly (no operation), then dissolves the committee. */
async function assertCreatorCanAddTermAndDissolve(ctx: IntegrationCheckContext, creator: UserInfo, committee: CommitteeEntityCustom): Promise<void> {
    const term = await provider(ctx).GetEntityObject<TermEntityCustom>(E_TERM, creator);
    term.NewRecord();
    term.CommitteeID = committee.ID; term.Name = 'Direct term'; term.StartDate = UtcToday(); term.Status = 'Active';
    const termStored = await term.Save();
    Assert(termStored, `the creator adds a term directly: ${term.LatestResult?.CompleteMessage ?? ''}`);
    committee.Status = 'Dissolved';
    const dissolved = await committee.Save();
    Assert(dissolved, `the creator dissolves the committee: ${committee.LatestResult?.CompleteMessage ?? ''}`);
}

export const CommitteeOperationsChecks: NamedCheck[] = [
    {
        Id: 'committee-operations.OP1',
        Name: 'OP1 — staff creates a committee for an organization: private by default, Active, owned by it, name normalized, the staff caller seated on it',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const r = await new CreateCommitteeServerOperation().Execute(
                { OrganizationID: f.OrganizationID, Name: `  ${f.Name.replace(/ /g, '  ')}  `, TypeID: f.TypeID, Description: 'operations check' },
                { provider: provider(ctx), user: f.Staff });
            Assert(r.Success && r.Output != null, `create: ${r.ResultCode} ${r.ErrorMessage ?? ''}`);
            f.CommitteeID = r.Output!.CommitteeID;
            f.Created.push(f.CommitteeID);
            Assert(r.Output!.Name === f.Name, `name stored as '${r.Output!.Name}'`);
            const [row] = await FindRows<{ IsPublic: boolean; Status: string; OrganizationID: string }>(ctx, E_COMMITTEE, `ID = '${f.CommitteeID}'`, ['IsPublic', 'Status', 'OrganizationID']);
            Assert(row.IsPublic === false && row.Status === 'Active' && row.OrganizationID.toLowerCase() === f.OrganizationID.toLowerCase(), `row: ${JSON.stringify(row)}`);
            const seats = await FindRows<{ Band: string }>(ctx, E_SPACE_MEMBER, `SpaceID = '${f.CommitteeID}' AND UserID = '${f.Staff.ID}' AND Status = 'Active'`, ['Band']);
            Assert(seats.length === 1 && seats[0].Band === 'Team', `the staff caller holds one Active Team seat on the committee: ${JSON.stringify(seats)}`);
        },
    },
    {
        Id: 'committee-operations.OP2',
        Name: 'OP2 — a name the organization already uses (other case and spacing) is refused; another organization may use it',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const op = new CreateCommitteeServerOperation();
            const dup = await op.Execute({ OrganizationID: f.OrganizationID, Name: f.Name.toUpperCase().replace(/ /g, '   '), TypeID: f.TypeID }, { provider: provider(ctx), user: f.Staff });
            Assert(!dup.Success && dup.ResultCode === REFUSED, `expected REFUSED, got ${dup.ResultCode}`);
            Assert(dup.ErrorMessage === `A committee named ${f.Name.toUpperCase()} already exists for this organization.`, `message: ${dup.ErrorMessage}`);
            const other = await op.Execute({ OrganizationID: f.OtherOrganizationID, Name: f.Name, TypeID: f.TypeID }, { provider: provider(ctx), user: f.Staff });
            Assert(other.Success && other.Output != null, `same name in another organization: ${other.ErrorMessage ?? ''}`);
            f.Created.push(other.Output!.CommitteeID);
        },
    },
    {
        Id: 'committee-operations.OP3',
        Name: 'OP3 — an unknown type and a parent committee of another organization are refused',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const op = new CreateCommitteeServerOperation();
            const badType = await op.Execute({ OrganizationID: f.OrganizationID, Name: `${f.Name} B`, TypeID: '00000000-0000-4000-8000-000000000000' }, { provider: provider(ctx), user: f.Staff });
            Assert(!badType.Success && badType.ErrorMessage === 'Choose a committee type.', `type: ${badType.ErrorMessage}`);
            const badParent = await op.Execute({ OrganizationID: f.OtherOrganizationID, Name: `${f.Name} C`, TypeID: f.TypeID, ParentID: f.CommitteeID }, { provider: provider(ctx), user: f.Staff });
            Assert(!badParent.Success && badParent.ErrorMessage === 'The parent committee must belong to the same organization.', `parent: ${badParent.ErrorMessage}`);
        },
    },
    {
        Id: 'committee-operations.OP4',
        Name: 'OP4 — a user who may not act for the organization cannot create its committees',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const r = await new CreateCommitteeServerOperation().Execute({ OrganizationID: f.OrganizationID, Name: `${f.Name} D`, TypeID: f.TypeID }, { provider: provider(ctx), user: f.Outsider });
            Assert(!r.Success && r.ResultCode === COMMITTEES_OPERATION_FORBIDDEN, `expected FORBIDDEN, got ${r.ResultCode} ${r.ErrorMessage ?? ''}`);
        },
    },
    {
        Id: 'committee-operations.OP5',
        Name: 'OP5 — adding a member to a committee with no Active term creates the term (type length, named for its years) and a Member membership',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const r = await new SetCommitteeMemberServerOperation().Execute({ CommitteeID: f.CommitteeID, PersonID: f.PersonID, Active: true }, { provider: provider(ctx), user: f.Staff });
            Assert(r.Success && r.Output != null, `add: ${r.ResultCode} ${r.ErrorMessage ?? ''}`);
            Assert(r.Output!.TermCreated && r.Output!.MembershipCreated, `output: ${JSON.stringify(r.Output)}`);
            // A term is a Collaboration Space: its dates are StartedAt / PlannedCloseAt on the view.
            const [termRow] = await FindRows<{ Name: string; Status: string; StartedAt: Date; PlannedCloseAt: Date | null }>(ctx, E_TERM, `ID = '${r.Output!.TermID}'`, ['Name', 'Status', 'StartedAt', 'PlannedCloseAt']);
            const term = { Name: termRow.Name, Status: termRow.Status, StartDate: termRow.StartedAt, EndDate: termRow.PlannedCloseAt };
            const start = UtcToday();
            const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + f.TypeTermMonths, start.getUTCDate() - 1));
            const expectedName = start.getUTCFullYear() === end.getUTCFullYear() ? `${start.getUTCFullYear()}` : `${start.getUTCFullYear()}-${end.getUTCFullYear()}`;
            Assert(term.Status === 'Active' && term.Name === expectedName, `term: ${JSON.stringify(term)} (expected ${expectedName})`);
            Assert(isoDay(new Date(term.StartDate)) === isoDay(start) && term.EndDate != null && isoDay(new Date(term.EndDate)) === isoDay(end), `term dates: ${JSON.stringify(term)}`);
            const [membership] = await FindRows<{ Status: string; Role: string; PersonID: string }>(ctx, E_MEMBERSHIP, `ID = '${r.Output!.MembershipID}'`, ['Status', 'Role', 'PersonID']);
            Assert(membership.Status === 'Active' && membership.Role === 'Member' && membership.PersonID.toLowerCase() === f.PersonID.toLowerCase(), `membership: ${JSON.stringify(membership)}`);
        },
    },
    {
        Id: 'committee-operations.OP6',
        Name: 'OP6 — adding the same person again changes nothing',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const r = await new SetCommitteeMemberServerOperation().Execute({ CommitteeID: f.CommitteeID, PersonID: f.PersonID, Active: true }, { provider: provider(ctx), user: f.Staff });
            Assert(r.Success && r.Output != null && !r.Output.TermCreated && !r.Output.MembershipCreated, `second add: ${JSON.stringify(r)}`);
            const terms = await FindRows<IDRow>(ctx, E_TERM, `ParentID = '${f.CommitteeID}'`, ['ID']);
            const memberships = await FindRows<IDRow>(ctx, E_MEMBERSHIP, `TermID = '${terms[0].ID}'`, ['ID']);
            Assert(terms.length === 1 && memberships.length === 1, `terms ${terms.length}, memberships ${memberships.length}`);
        },
    },
    {
        Id: 'committee-operations.OP7',
        Name: 'OP7 — ending the member ends the Active membership with today\'s date',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const r = await new SetCommitteeMemberServerOperation().Execute({ CommitteeID: f.CommitteeID, PersonID: f.PersonID, Active: false }, { provider: provider(ctx), user: f.Staff });
            Assert(r.Success && r.Output?.EndedCount === 1, `end: ${JSON.stringify(r)}`);
            const [term] = await FindRows<IDRow>(ctx, E_TERM, `ParentID = '${f.CommitteeID}'`, ['ID']);
            const [membership] = await FindRows<{ Status: string; EndDate: Date | null }>(ctx, E_MEMBERSHIP, `TermID = '${term.ID}'`, ['Status', 'EndDate']);
            Assert(membership.Status === 'Ended' && membership.EndDate != null && isoDay(new Date(membership.EndDate)) === isoDay(UtcToday()), `membership: ${JSON.stringify(membership)}`);
        },
    },
    {
        Id: 'committee-operations.OP8',
        Name: 'OP8 — a user who may not manage the committee is answered "Record not found."',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const r = await new SetCommitteeMemberServerOperation().Execute({ CommitteeID: f.CommitteeID, PersonID: f.PersonID, Active: true }, { provider: provider(ctx), user: f.Outsider });
            Assert(!r.Success && r.ErrorMessage === NOT_FOUND, `got ${r.ResultCode} ${r.ErrorMessage ?? ''}`);
        },
    },
    {
        Id: 'committee-operations.OP9',
        Name: 'OP9 — a host app\'s CommitteeOrganizationAccess subclass decides who acts for an organization; IsPublic true is honoured',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            hostGrantedUserID = f.Outsider.ID;
            registerHostAccess();
            try {
                const r = await new CreateCommitteeServerOperation().Execute({ OrganizationID: f.OrganizationID, Name: `${f.Name} E`, TypeID: f.TypeID, IsPublic: true }, { provider: provider(ctx), user: f.Outsider });
                Assert(r.Success && r.Output != null, `host rule: ${r.ResultCode} ${r.ErrorMessage ?? ''}`);
                f.Created.push(r.Output!.CommitteeID);
                const [row] = await FindRows<{ IsPublic: boolean }>(ctx, E_COMMITTEE, `ID = '${r.Output!.CommitteeID}'`, ['IsPublic']);
                Assert(row.IsPublic === true, 'IsPublic true was stored');
            } finally {
                hostGrantedUserID = null;
            }
        },
    },
    {
        Id: 'committee-operations.OP10',
        Name: 'OP10 — Committees Staff saves a committee directly for an organization they do not belong to, own it, and can add a member, edit it, add a sub-committee, add a term to that and dissolve it; the same user without the role is refused by Collaboration',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            // Collaboration lets a user name an organization on a new top-level space only when they belong to it or hold
            // 'Administer Spaces of Every Organization'. Staff work across organizations, so the role carries it.
            const plain = await withRoles(ctx, f.Outsider, ['UI', 'Space Participant']);
            const refused = await directCommittee(ctx, plain, f.OrganizationID, `${f.Name} F`);
            const saved = await refused.Save();
            if (saved) f.Created.push(refused.ID);
            const why = refused.LatestResult?.CompleteMessage ?? '';
            Assert(!saved && why.includes(EVERY_ORGANIZATION_AUTHORIZATION), `without the role the save is refused by Collaboration's organization rule (saved: ${saved}): ${why}`);
            const staff = await withRoles(ctx, f.Outsider, [STAFF_ROLE, 'UI', 'Space Participant']);
            const committee = await directCommittee(ctx, staff, f.OrganizationID, `${f.Name} F`);
            const stored = await committee.Save();
            if (stored) f.Created.push(committee.ID);
            Assert(stored, `Committees Staff saves the committee directly: ${committee.LatestResult?.CompleteMessage ?? ''}`);
            const [row] = await FindRows<{ OrganizationID: string }>(ctx, E_COMMITTEE, `ID = '${committee.ID}'`, ['OrganizationID']);
            Assert(row?.OrganizationID?.toLowerCase() === f.OrganizationID.toLowerCase(), `the committee is the organization's: ${JSON.stringify(row)}`);
            await assertStaffCanUseCommittee(ctx, staff, committee);
        },
    },
    {
        Id: 'committee-operations.OP11',
        Name: 'OP11 — a Developer who belongs to no organization saves a committee directly for one and can run it the same way',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const developer = await withRoles(ctx, f.Outsider, ['Developer', 'UI', 'Space Participant']);
            const committee = await directCommittee(ctx, developer, f.OrganizationID, `${f.Name} G`);
            const stored = await committee.Save();
            if (stored) f.Created.push(committee.ID);
            Assert(stored, `a Developer saves the committee directly: ${committee.LatestResult?.CompleteMessage ?? ''}`);
            await assertStaffCanUseCommittee(ctx, developer, committee);
        },
    },
];

for (const check of CommitteeOperationsChecks) {
    IntegrationCheckRegistry.Instance.Register(check);
}
IntegrationCheckRegistry.Instance.RegisterLifecycle('committee-operations', { Setup: setup, Teardown: teardown });
