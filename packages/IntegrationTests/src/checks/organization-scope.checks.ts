/**
 * organization-scope — the `Committees Organization Manager` / `Committees Organization Viewer` roles and their row
 * filters, run as a user who holds only that role (no UI), the way MJAPI runs a dependent app's user.
 *
 * Setup reads, from BizApps Common, a person with an Active `Member`/`Employee`/`Board Member`/`Volunteer`
 * relationship to an organization (IN) and that person's MJ user, and an organization the person has no such
 * relationship to (OUT). It creates, as the harness's user, a committee in each with a term, a membership, a
 * Tasks meeting with its Committees meeting governance, a motion and a document, and removes them all in teardown. The role-holder is a UserInfo
 * built from the real user with only the role under test, so nothing is written to the user's roles.
 */
import {
    Assert,
    IntegrationCheckRegistry,
    type IntegrationCheckContext,
    type NamedCheck,
} from '@memberjunction/testing-integration/registry';
import { BaseEntity, UserInfo } from '@memberjunction/core';
import type {
    CommitteeEntityCustom,
    mjBizAppsCommitteesArtifactEntity,
    mjBizAppsCommitteesMeetingGovernanceEntity,
    mjBizAppsCommitteesMembershipEntity,
    mjBizAppsCommitteesMotionEntity,
    TermEntityCustom,
} from '@mj-biz-apps/committees-entities';
import type { mjBizAppsTasksMeetingEntity } from '@mj-biz-apps/tasks-entities';
import {
    DeleteRow,
    E_ARTIFACT,
    E_ARTIFACT_TYPE,
    E_COMMITTEE,
    E_MEETING_GOVERNANCE,
    E_MEMBERSHIP,
    E_MJ_ROLE,
    E_MOTION,
    E_ROLE,
    E_TASK_MEETING,
    E_TERM,
    E_TYPE,
    FindRows,
    FindRowsAs,
    PersonaUser,
    ProviderOf,
    Quote,
    RequireSave,
    UtcDay,
} from '../fixture.js';

const MANAGER = 'Committees Organization Manager';
const VIEWER = 'Committees Organization Viewer';
const MEMBERSHIP_TYPES = `'Member', 'Employee', 'Board Member', 'Volunteer'`;

interface IDRow { ID: string; }

/** One committee and the rows hung off it. */
interface CommitteeTree {
    CommitteeID: string;
    TermID: string;
    MembershipID: string;
    /** The MJ_BizApps_Tasks meeting. */
    MeetingID: string;
    MeetingGovernanceID: string;
    MotionID: string;
    ArtifactID: string;
}

interface ScopeFixture {
    UserEmail: string;
    PersonID: string;
    InOrganizationID: string;
    OutOrganizationID: string;
    TypeID: string;
    MemberRoleID: string;
    In: CommitteeTree;
    Out: CommitteeTree;
    Extra: string[];
}

let fixture: ScopeFixture | null = null;

function F(): ScopeFixture {
    Assert(fixture != null, 'organization-scope setup ran');
    return fixture!;
}

/** The real user with only `roleName`: the row filters of that role, and nothing from UI. */
async function holderOf(ctx: IntegrationCheckContext, roleName: string): Promise<UserInfo> {
    const real = await PersonaUser(ctx, F().UserEmail);
    const [role] = await FindRows<IDRow>(ctx, E_MJ_ROLE, `Name = '${Quote(roleName)}'`, ['ID']);
    Assert(!!role, `MJ role ${roleName} exists (push the metadata first)`);
    return new UserInfo(ProviderOf(ctx), {
        ID: real.ID, Name: real.Name, FirstName: real.FirstName, LastName: real.LastName, Email: real.Email,
        Type: real.Type, IsActive: real.IsActive,
        UserRoles: [{ UserID: real.ID, RoleID: role.ID, Role: roleName }],
    });
}

async function newRow<T extends BaseEntity>(ctx: IntegrationCheckContext, entityName: string, user?: UserInfo): Promise<T> {
    const row = await ProviderOf(ctx).GetEntityObject<T>(entityName, user ?? ctx.User);
    row.NewRecord();
    return row;
}

/** A person with a qualifying relationship to an organization, that person's user, and another organization. */
async function findPersonAndOrganizations(ctx: IntegrationCheckContext): Promise<{ PersonID: string; Email: string; In: string; Out: string }> {
    const relationships = await FindRows<{ FromPersonID: string; ToOrganizationID: string }>(ctx, 'MJ_BizApps_Common: Relationships',
        `Status = 'Active' AND ToOrganizationID IS NOT NULL AND FromPersonID IS NOT NULL AND (EndDate IS NULL OR EndDate >= '${UtcDay(0).toISOString().slice(0, 10)}') AND RelationshipType IN (${MEMBERSHIP_TYPES})`,
        ['FromPersonID', 'ToOrganizationID'], 'FromPersonID');
    for (const rel of relationships) {
        const users = await FindRows<{ Email: string }>(ctx, 'MJ: Users',
            `IsActive = 1 AND (LinkedEntityRecordID = '${rel.FromPersonID.toLowerCase()}' OR LinkedEntityRecordID = '${rel.FromPersonID.toUpperCase()}' ` +
            `OR ID IN (SELECT p.LinkedUserID FROM [__mj_BizAppsCommon].[vwPeople] p WHERE p.ID = '${rel.FromPersonID}'))`, ['Email']);
        if (users.length === 0) continue;
        const [out] = await FindRows<IDRow>(ctx, 'MJ_BizApps_Common: Organizations',
            `ID NOT IN (SELECT r.ToOrganizationID FROM [__mj_BizAppsCommon].[vwRelationships] r WHERE r.FromPersonID = '${rel.FromPersonID}' AND r.ToOrganizationID IS NOT NULL)`, ['ID'], 'Name');
        if (out) return { PersonID: rel.FromPersonID, Email: users[0].Email, In: rel.ToOrganizationID, Out: out.ID };
    }
    Assert(false, 'a person with an Active Member/Employee/Board Member/Volunteer relationship to an organization, and an MJ user, exists in BizApps Common');
    throw new Error('unreachable');
}

/** A committee of `organizationID` with a term, membership, Tasks meeting and its governance, motion and document. */
async function buildTree(ctx: IntegrationCheckContext, organizationID: string, label: string, typeID: string, memberRoleID: string, personID: string, artifactTypeID: string): Promise<CommitteeTree> {
    const committee = await newRow<CommitteeEntityCustom>(ctx, E_COMMITTEE);
    committee.Name = `Scope Check ${label} ${Date.now()}`; committee.TypeID = typeID; committee.OrganizationID = organizationID; committee.Status = 'Active'; committee.IsPublic = false;
    await RequireSave(committee, `${label} committee`);
    const term = await newRow<TermEntityCustom>(ctx, E_TERM);
    term.CommitteeID = committee.ID; term.Name = 'Scope'; term.StartDate = UtcDay(0); term.Status = 'Active';
    await RequireSave(term, `${label} term`);
    const membership = await newRow<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP);
    membership.TermID = term.ID; membership.PersonID = personID; membership.RoleID = memberRoleID; membership.StartDate = UtcDay(0); membership.Status = 'Active';
    await RequireSave(membership, `${label} membership`);
    const meeting = await newRow<mjBizAppsTasksMeetingEntity>(ctx, E_TASK_MEETING);
    meeting.Name = 'Scope meeting'; meeting.StartsAt = UtcDay(7); meeting.EndsAt = new Date(UtcDay(7).getTime() + 60 * 60_000); meeting.TimeZone = 'UTC';
    meeting.LocationType = 'Virtual'; meeting.Status = 'Scheduled'; meeting.OrganizerPersonID = personID; meeting.Visibility = 'Standard';
    await RequireSave(meeting, `${label} meeting`);
    const governance = await newRow<mjBizAppsCommitteesMeetingGovernanceEntity>(ctx, E_MEETING_GOVERNANCE);
    governance.MeetingID = meeting.ID; governance.CommitteeID = committee.ID;
    await RequireSave(governance, `${label} meeting governance`);
    const motion = await newRow<mjBizAppsCommitteesMotionEntity>(ctx, E_MOTION);
    motion.MeetingID = meeting.ID; motion.CommitteeID = committee.ID; motion.Sequence = 1; motion.Name = 'Scope motion'; motion.Result = 'Pending';
    await RequireSave(motion, `${label} motion`);
    const artifact = await newRow<mjBizAppsCommitteesArtifactEntity>(ctx, E_ARTIFACT);
    artifact.CommitteeID = committee.ID; artifact.Name = 'Scope document'; artifact.ArtifactTypeID = artifactTypeID; artifact.Provider = 'URL'; artifact.URL = 'https://example.com/scope.pdf';
    await RequireSave(artifact, `${label} document`);
    return { CommitteeID: committee.ID, TermID: term.ID, MembershipID: membership.ID, MeetingID: meeting.ID, MeetingGovernanceID: governance.ID, MotionID: motion.ID, ArtifactID: artifact.ID };
}

async function setup(ctx: IntegrationCheckContext): Promise<void> {
    const found = await findPersonAndOrganizations(ctx);
    const [type] = await FindRows<IDRow>(ctx, E_TYPE, '', ['ID'], 'Name');
    const [member] = await FindRows<IDRow>(ctx, E_ROLE, `Name = 'Member'`, ['ID']);
    const [artifactType] = await FindRows<IDRow>(ctx, E_ARTIFACT_TYPE, '', ['ID'], 'Name');
    Assert(!!type && !!member && !!artifactType, 'a committee type, the Member role and an artifact type exist');
    fixture = {
        UserEmail: found.Email, PersonID: found.PersonID, InOrganizationID: found.In, OutOrganizationID: found.Out,
        TypeID: type.ID, MemberRoleID: member.ID, Extra: [],
        In: await buildTree(ctx, found.In, 'IN', type.ID, member.ID, found.PersonID, artifactType.ID),
        Out: await buildTree(ctx, found.Out, 'OUT', type.ID, member.ID, found.PersonID, artifactType.ID),
    };
}

async function removeTree(ctx: IntegrationCheckContext, tree: CommitteeTree): Promise<void> {
    await DeleteRow(ctx, E_ARTIFACT, tree.ArtifactID);
    for (const motion of await FindRows<IDRow>(ctx, E_MOTION, `MeetingID = '${tree.MeetingID}'`, ['ID'])) await DeleteRow(ctx, E_MOTION, motion.ID);
    await DeleteRow(ctx, E_MEETING_GOVERNANCE, tree.MeetingGovernanceID);
    await DeleteRow(ctx, E_TASK_MEETING, tree.MeetingID);
    for (const term of await FindRows<IDRow>(ctx, E_TERM, `ParentID = '${tree.CommitteeID}'`, ['ID'])) {
        for (const m of await FindRows<IDRow>(ctx, E_MEMBERSHIP, `TermID = '${term.ID}'`, ['ID'])) await DeleteRow(ctx, E_MEMBERSHIP, m.ID);
        await DeleteRow(ctx, E_TERM, term.ID);
    }
    await DeleteRow(ctx, E_COMMITTEE, tree.CommitteeID);
}

async function teardown(ctx: IntegrationCheckContext): Promise<void> {
    if (fixture == null) return;
    await removeTree(ctx, fixture.In);
    await removeTree(ctx, fixture.Out);
    for (const id of fixture.Extra) await DeleteRow(ctx, E_COMMITTEE, id);
    fixture = null;
}

/** IDs of `[in, out]` the user reads on `entityName`. */
async function visible(ctx: IntegrationCheckContext, user: UserInfo, entityName: string, inID: string, outID: string): Promise<{ In: boolean; Out: boolean }> {
    const rows = await FindRowsAs<IDRow>(ctx, user, entityName, `ID IN ('${inID}', '${outID}')`, ['ID']);
    const ids = rows.map((r) => r.ID.toLowerCase());
    return { In: ids.includes(inID.toLowerCase()), Out: ids.includes(outID.toLowerCase()) };
}

async function assertScopedReads(ctx: IntegrationCheckContext, roleName: string): Promise<void> {
    const f = F();
    const user = await holderOf(ctx, roleName);
    const pairs: [string, keyof CommitteeTree][] = [
        [E_COMMITTEE, 'CommitteeID'], [E_TERM, 'TermID'], [E_MEMBERSHIP, 'MembershipID'],
        [E_MEETING_GOVERNANCE, 'MeetingGovernanceID'], [E_MOTION, 'MotionID'], [E_ARTIFACT, 'ArtifactID'],
    ];
    for (const [entityName, key] of pairs) {
        const seen = await visible(ctx, user, entityName, f.In[key], f.Out[key]);
        Assert(seen.In, `${roleName} reads the ${entityName} row of its organization's committee`);
        Assert(!seen.Out, `${roleName} does not read the ${entityName} row of another organization's committee`);
    }
}

/** Asserts the save was refused by permissions or a row filter, not by anything else. */
async function assertRefused(row: BaseEntity, what: string): Promise<void> {
    const saved = await row.Save();
    const message = row.LatestResult?.CompleteMessage ?? '';
    Assert(!saved, `${what} is refused`);
    Assert(/access denied|permission|row.level|not authori[sz]ed/i.test(message), `${what} is refused by security, not by: ${message}`);
}

export const OrganizationScopeChecks: NamedCheck[] = [
    {
        Id: 'organization-scope.OS1',
        Name: 'OS1 — Viewer reads its organization\'s committee, term, membership, meeting governance, motion and document, and none of another organization\'s',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => assertScopedReads(ctx, VIEWER),
    },
    {
        Id: 'organization-scope.OS2',
        Name: 'OS2 — Manager reads the same scope',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => assertScopedReads(ctx, MANAGER),
    },
    {
        Id: 'organization-scope.OS3',
        Name: 'OS3 — Viewer cannot write',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const term = await newRow<TermEntityCustom>(ctx, E_TERM, await holderOf(ctx, VIEWER));
            term.CommitteeID = f.In.CommitteeID; term.Name = 'Viewer term'; term.StartDate = UtcDay(0); term.Status = 'Upcoming';
            await assertRefused(term, 'a Viewer creating a term, even on its own organization\'s committee,');
        },
    },
    {
        Id: 'organization-scope.OS4',
        Name: 'OS4 — Manager creates committees and terms in its organization and is refused in another',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const manager = await holderOf(ctx, MANAGER);
            const own = await newRow<CommitteeEntityCustom>(ctx, E_COMMITTEE, manager);
            own.Name = `Scope Check Manager ${Date.now()}`; own.TypeID = f.TypeID; own.OrganizationID = f.InOrganizationID; own.Status = 'Active'; own.IsPublic = false;
            await RequireSave(own, 'Manager creates a committee in its organization');
            f.Extra.push(own.ID);
            const other = await newRow<CommitteeEntityCustom>(ctx, E_COMMITTEE, manager);
            other.Name = `Scope Check Manager Other ${Date.now()}`; other.TypeID = f.TypeID; other.OrganizationID = f.OutOrganizationID; other.Status = 'Active'; other.IsPublic = false;
            await assertRefused(other, 'Manager creating a committee in another organization');
            const term = await newRow<TermEntityCustom>(ctx, E_TERM, manager);
            term.CommitteeID = f.In.CommitteeID; term.Name = 'Manager term'; term.StartDate = UtcDay(0); term.Status = 'Upcoming';
            await RequireSave(term, 'Manager creates a term on its organization\'s committee');
            const outTerm = await newRow<TermEntityCustom>(ctx, E_TERM, manager);
            outTerm.CommitteeID = f.Out.CommitteeID; outTerm.Name = 'Manager term'; outTerm.StartDate = UtcDay(0); outTerm.Status = 'Upcoming';
            await assertRefused(outTerm, 'Manager creating a term on another organization\'s committee');
        },
    },
    {
        Id: 'organization-scope.OS5',
        Name: 'OS5 — Manager cannot move its committee to another organization (update post-image)',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const committee = await ProviderOf(ctx).GetEntityObject<CommitteeEntityCustom>(E_COMMITTEE, await holderOf(ctx, MANAGER));
            Assert(await committee.Load(f.In.CommitteeID), 'Manager loads its organization\'s committee');
            committee.OrganizationID = f.OutOrganizationID;
            await assertRefused(committee, 'moving the committee to another organization');
            const [row] = await FindRows<{ OrganizationID: string }>(ctx, E_COMMITTEE, `ID = '${f.In.CommitteeID}'`, ['OrganizationID']);
            Assert(row.OrganizationID.toLowerCase() === f.InOrganizationID.toLowerCase(), 'the committee still belongs to its organization');
        },
    },
];

for (const check of OrganizationScopeChecks) {
    IntegrationCheckRegistry.Instance.Register(check);
}
IntegrationCheckRegistry.Instance.RegisterLifecycle('organization-scope', { Setup: setup, Teardown: teardown });
