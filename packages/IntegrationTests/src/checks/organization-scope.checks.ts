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
import { UUIDsEqual } from '@memberjunction/global';
import type {
    CommitteeEntityCustom,
    mjBizAppsCommitteesArtifactEntity,
    mjBizAppsCommitteesCommentEntity,
    mjBizAppsCommitteesMeetingGovernanceEntity,
    mjBizAppsCommitteesMembershipEntity,
    mjBizAppsCommitteesMotionEntity,
    TermEntityCustom,
} from '@mj-biz-apps/committees-entities';
import { CommitteeOperationRules } from '@mj-biz-apps/committees-core';
import { COMMITTEES_OPERATION_FORBIDDEN, CreateCommitteeServerOperation } from '@mj-biz-apps/committees-core-entities-server';
import { SpaceTypeEntityServer } from '@mj-biz-apps/collaboration-core-entities-server';
import type { mjBizAppsTasksMeetingEntity } from '@mj-biz-apps/tasks-entities';
import {
    AssertNotStored,
    AssertRefused,
    CommonView,
    DeleteCommittee,
    DeleteRow,
    DeleteTerm,
    E_ARTIFACT,
    E_ARTIFACT_TYPE,
    E_COMMENT,
    E_COMMITTEE,
    E_MEETING_GOVERNANCE,
    E_MEMBERSHIP,
    E_MOTION,
    E_ROLE,
    E_SPACE,
    E_SPACE_TYPE,
    E_TASK_ATTENDEE,
    E_TASK_MEETING,
    E_TERM,
    E_TYPE,
    FindRows,
    FindRowsAs,
    GetTypedEntity,
    HandOver,
    LoadById,
    NewRow,
    PersonaUser,
    ProviderOf,
    Quote,
    RequireSave,
    UtcDay,
    WithRoles,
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

/** The real user with only `roleNames`: the row filters of those roles, and nothing from UI unless it is named. */
async function holderOf(ctx: IntegrationCheckContext, ...roleNames: string[]): Promise<UserInfo> {
    return WithRoles(ctx, await PersonaUser(ctx, F().UserEmail), roleNames);
}

/** A person with a qualifying relationship to an organization, that person's user, and another organization. */
async function findPersonAndOrganizations(ctx: IntegrationCheckContext): Promise<{ PersonID: string; Email: string; In: string; Out: string }> {
    const relationships = await FindRows<{ FromPersonID: string; ToOrganizationID: string }>(ctx, 'MJ_BizApps_Common: Relationships',
        `Status = 'Active' AND ToOrganizationID IS NOT NULL AND FromPersonID IS NOT NULL AND (StartDate IS NULL OR StartDate <= '${UtcDay(0).toISOString().slice(0, 10)}') AND (EndDate IS NULL OR EndDate >= '${UtcDay(0).toISOString().slice(0, 10)}') AND RelationshipType IN (${MEMBERSHIP_TYPES})`,
        ['FromPersonID', 'ToOrganizationID'], 'FromPersonID');
    for (const rel of relationships) {
        const users = await FindRows<{ Email: string }>(ctx, 'MJ: Users',
            `IsActive = 1 AND (LinkedEntityRecordID = '${rel.FromPersonID.toLowerCase()}' OR LinkedEntityRecordID = '${rel.FromPersonID.toUpperCase()}' ` +
            `OR ID IN (SELECT p.LinkedUserID FROM ${CommonView(ctx, 'vwPeople')} p WHERE p.ID = '${rel.FromPersonID}'))`, ['Email']);
        if (users.length === 0) continue;
        const [out] = await FindRows<IDRow>(ctx, 'MJ_BizApps_Common: Organizations',
            `ID NOT IN (SELECT r.ToOrganizationID FROM ${CommonView(ctx, 'vwRelationships')} r WHERE r.FromPersonID = '${rel.FromPersonID}' AND r.ToOrganizationID IS NOT NULL)`, ['ID'], 'Name');
        if (out) return { PersonID: rel.FromPersonID, Email: users[0].Email, In: rel.ToOrganizationID, Out: out.ID };
    }
    Assert(false, 'a person with an Active Member/Employee/Board Member/Volunteer relationship to an organization, and an MJ user, exists in BizApps Common');
    throw new Error('unreachable');
}

/** A committee of `organizationID` with a term, membership, Tasks meeting and its governance, motion and document. */
async function buildTree(ctx: IntegrationCheckContext, organizationID: string, label: string, typeID: string, memberRoleID: string, personID: string, artifactTypeID: string): Promise<CommitteeTree> {
    const committee = await NewRow<CommitteeEntityCustom>(ctx, E_COMMITTEE);
    committee.Name = `Scope Check ${label} ${Date.now()}`; committee.TypeID = typeID; committee.OrganizationID = organizationID; committee.Status = 'Active'; committee.IsPublic = false;
    await RequireSave(committee, `${label} committee`);
    const term = await NewRow<TermEntityCustom>(ctx, E_TERM);
    term.CommitteeID = committee.ID; term.Name = 'Scope'; term.StartDate = UtcDay(0); term.Status = 'Active';
    await RequireSave(term, `${label} term`);
    const membership = await NewRow<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP);
    membership.TermID = term.ID; membership.PersonID = personID; membership.RoleID = memberRoleID; membership.StartDate = UtcDay(0); membership.Status = 'Active';
    await RequireSave(membership, `${label} membership`);
    const meeting = await NewRow<mjBizAppsTasksMeetingEntity>(ctx, E_TASK_MEETING);
    meeting.Name = 'Scope meeting'; meeting.StartsAt = UtcDay(7); meeting.EndsAt = new Date(UtcDay(7).getTime() + 60 * 60_000); meeting.TimeZone = 'UTC';
    meeting.LocationType = 'Virtual'; meeting.Status = 'Scheduled'; meeting.OrganizerPersonID = personID; meeting.Visibility = 'Standard';
    await RequireSave(meeting, `${label} meeting`);
    const governance = await NewRow<mjBizAppsCommitteesMeetingGovernanceEntity>(ctx, E_MEETING_GOVERNANCE);
    governance.MeetingID = meeting.ID; governance.CommitteeID = committee.ID;
    await RequireSave(governance, `${label} meeting governance`);
    const motion = await NewRow<mjBizAppsCommitteesMotionEntity>(ctx, E_MOTION);
    motion.MeetingID = meeting.ID; motion.CommitteeID = committee.ID; motion.Sequence = 1; motion.Name = 'Scope motion'; motion.Result = 'Pending';
    await RequireSave(motion, `${label} motion`);
    const artifact = await NewRow<mjBizAppsCommitteesArtifactEntity>(ctx, E_ARTIFACT);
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
    // Tasks seats the organizer on a new meeting; the meeting cannot be deleted while it has attendees.
    for (const attendee of await FindRows<IDRow>(ctx, E_TASK_ATTENDEE, `MeetingID = '${tree.MeetingID}'`, ['ID'])) await DeleteRow(ctx, E_TASK_ATTENDEE, attendee.ID);
    await DeleteRow(ctx, E_TASK_MEETING, tree.MeetingID);
    for (const term of await FindRows<IDRow>(ctx, E_TERM, `ParentID = '${tree.CommitteeID}'`, ['ID'])) {
        for (const m of await FindRows<IDRow>(ctx, E_MEMBERSHIP, `TermID = '${term.ID}'`, ['ID'])) await DeleteRow(ctx, E_MEMBERSHIP, m.ID);
        await DeleteTerm(ctx, term.ID);
    }
    await DeleteCommittee(ctx, tree.CommitteeID);
}

async function teardown(ctx: IntegrationCheckContext): Promise<void> {
    if (fixture == null) return;
    await removeTree(ctx, fixture.In);
    await removeTree(ctx, fixture.Out);
    for (const id of fixture.Extra) await DeleteCommittee(ctx, id);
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

/** The role reads, of Spaces, its organization's committee and term, another organization's neither, and no space that is not one of its committees or terms. */
async function assertScopedSpaces(ctx: IntegrationCheckContext, roleName: string): Promise<void> {
    const f = F();
    const user = await holderOf(ctx, roleName);
    for (const key of ['CommitteeID', 'TermID'] as const) {
        const seen = await visible(ctx, user, E_SPACE, f.In[key], f.Out[key]);
        Assert(seen.In, `${roleName} reads the space of its organization's ${key === 'CommitteeID' ? 'committee' : 'term'}`);
        Assert(!seen.Out, `${roleName} does not read the space of another organization's ${key === 'CommitteeID' ? 'committee' : 'term'}`);
    }
    const spaces = await FindRowsAs<IDRow>(ctx, user, E_SPACE, '', ['ID']);
    const committees = await FindRowsAs<IDRow>(ctx, user, E_COMMITTEE, '', ['ID']);
    const terms = await FindRowsAs<IDRow>(ctx, user, E_TERM, '', ['ID']);
    const own = new Set([...committees, ...terms].map((r) => r.ID.toLowerCase()));
    const others = spaces.filter((s) => !own.has(s.ID.toLowerCase()));
    Assert(others.length === 0, `${roleName} reads no space that is not one of its committees or terms (found ${others.length})`);
    Assert(spaces.length === own.size, `${roleName} reads the space of every committee and term it reads (${spaces.length} of ${own.size})`);
}

/** Asserts the save was refused by permissions or a row filter, not by anything else. */
/** A motion the Manager is about to save: both references set, so a mixed pair can be told from a clean one. */
async function managerMotion(ctx: IntegrationCheckContext, manager: UserInfo, committeeID: string, meetingID: string, name: string): Promise<mjBizAppsCommitteesMotionEntity> {
    const motion = await NewRow<mjBizAppsCommitteesMotionEntity>(ctx, E_MOTION, manager);
    motion.CommitteeID = committeeID; motion.MeetingID = meetingID; motion.Sequence = 9; motion.Name = name; motion.Result = 'Pending';
    return motion;
}

async function managerDocument(ctx: IntegrationCheckContext, manager: UserInfo, committeeID: string, meetingID: string, name: string): Promise<mjBizAppsCommitteesArtifactEntity> {
    const [artifactType] = await FindRows<IDRow>(ctx, E_ARTIFACT_TYPE, '', ['ID'], 'Name');
    const document = await NewRow<mjBizAppsCommitteesArtifactEntity>(ctx, E_ARTIFACT, manager);
    document.CommitteeID = committeeID; document.MeetingID = meetingID; document.Name = name; document.ArtifactTypeID = artifactType.ID;
    document.Provider = 'URL'; document.URL = 'https://example.com/os9.pdf';
    return document;
}

async function managerComment(ctx: IntegrationCheckContext, manager: UserInfo, committeeID: string, meetingID: string, text: string): Promise<mjBizAppsCommitteesCommentEntity> {
    const comment = await NewRow<mjBizAppsCommitteesCommentEntity>(ctx, E_COMMENT, manager);
    comment.CommitteeID = committeeID; comment.MeetingID = meetingID; comment.PersonID = F().PersonID; comment.CommentText = text;
    return comment;
}

/** Saves `row` and requires the refusal to be the operation's rule `reason`. */
async function assertRuleRefuses(row: BaseEntity, reason: string, what: string): Promise<void> {
    const saved = await row.Save();
    const message = row.LatestResult?.CompleteMessage ?? '';
    Assert(!saved && message.includes(reason), `${what} is refused by the operation's rule (saved: ${saved}): ${message}`);
}

/** A row wholly inside the organization saves under the same filter that refuses the mixed one, then is removed. */
async function assertStoredThenRemove(ctx: IntegrationCheckContext, row: BaseEntity, entityName: string, what: string): Promise<void> {
    await RequireSave(row, what);
    await DeleteRow(ctx, entityName, String(row.FirstPrimaryKey.Value));
}

/** OS9, new rows: the organization's meeting does not carry a row into another organization's committee, nor the reverse. */
async function assertMixedCreatesRefused(ctx: IntegrationCheckContext, manager: UserInfo, stamp: number): Promise<void> {
    const f = F();
    const motionName = `Scope motion OS9 ${stamp}`;
    await AssertNotStored(ctx, await managerMotion(ctx, manager, f.Out.CommitteeID, f.In.MeetingID, motionName), E_MOTION,
        `Name = '${Quote(motionName)}'`, 'Manager making a motion on another organization\'s committee through its own meeting');
    await AssertNotStored(ctx, await managerMotion(ctx, manager, f.In.CommitteeID, f.Out.MeetingID, motionName), E_MOTION,
        `Name = '${Quote(motionName)}'`, 'Manager making a motion on its own committee at another organization\'s meeting');
    const documentName = `Scope document OS9 ${stamp}`;
    await AssertNotStored(ctx, await managerDocument(ctx, manager, f.Out.CommitteeID, f.In.MeetingID, documentName), E_ARTIFACT,
        `Name = '${Quote(documentName)}'`, 'Manager filing a document on another organization\'s committee through its own meeting');
    const commentText = `Scope comment OS9 ${stamp}`;
    await AssertNotStored(ctx, await managerComment(ctx, manager, f.In.CommitteeID, f.Out.MeetingID, commentText), E_COMMENT,
        `CommentText = '${Quote(commentText)}'`, 'Manager commenting on its own committee against another organization\'s meeting');
}

/** OS9, an existing row: the stored motion is the organization's, the changed one would not be. */
async function assertMotionMoveRefused(ctx: IntegrationCheckContext, manager: UserInfo): Promise<void> {
    const f = F();
    const motion = await ProviderOf(ctx).GetEntityObject<mjBizAppsCommitteesMotionEntity>(E_MOTION, manager);
    Assert(await motion.Load(f.In.MotionID), 'Manager loads its organization\'s motion');
    motion.CommitteeID = f.Out.CommitteeID;
    await AssertRefused(motion, 'moving a motion to another organization\'s committee while it keeps its own meeting');
    const [row] = await FindRows<{ CommitteeID: string }>(ctx, E_MOTION, `ID = '${f.In.MotionID}'`, ['CommitteeID']);
    Assert(row.CommitteeID.toLowerCase() === f.In.CommitteeID.toLowerCase(), 'the motion is still on its committee');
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
            const term = await NewRow<TermEntityCustom>(ctx, E_TERM, await holderOf(ctx, VIEWER));
            term.CommitteeID = f.In.CommitteeID; term.Name = 'Viewer term'; term.StartDate = UtcDay(0); term.Status = 'Upcoming';
            await AssertRefused(term, 'a Viewer creating a term, even on its own organization\'s committee,');
        },
    },
    {
        Id: 'organization-scope.OS4',
        Name: 'OS4 — Manager creates a committee for its organization through Committees.CreateCommittee and is refused for another; the role alone cannot save a committee or term directly',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const manager = await holderOf(ctx, MANAGER);
            const operation = new CreateCommitteeServerOperation();
            const caller = { provider: ProviderOf(ctx), user: manager };
            const own = await operation.Execute({ OrganizationID: f.InOrganizationID, Name: `Scope Check Manager ${Date.now()}`, TypeID: f.TypeID }, caller);
            Assert(own.Success && own.Output != null, `Manager creates a committee for its organization: ${own.ResultCode} ${own.ErrorMessage ?? ''}`);
            f.Extra.push(own.Output!.CommitteeID);
            const seen = await FindRowsAs<IDRow>(ctx, manager, E_COMMITTEE, `ID = '${own.Output!.CommitteeID}'`, ['ID']);
            Assert(seen.length === 1, 'Manager reads the committee it created');
            const other = await operation.Execute({ OrganizationID: f.OutOrganizationID, Name: `Scope Check Manager Other ${Date.now()}`, TypeID: f.TypeID }, caller);
            Assert(!other.Success && other.ResultCode === COMMITTEES_OPERATION_FORBIDDEN, `Manager creating a committee for another organization: expected FORBIDDEN, got ${other.ResultCode} ${other.ErrorMessage ?? ''}`);
            // A committee and a term are Collaboration spaces, and a save writes the space as the caller. The role
            // carries no create or update right on Spaces, so a direct save is refused: the operation is the way in.
            const direct = await NewRow<CommitteeEntityCustom>(ctx, E_COMMITTEE, manager);
            direct.Name = `Scope Check Manager Direct ${Date.now()}`; direct.TypeID = f.TypeID; direct.OrganizationID = f.InOrganizationID; direct.Status = 'Active'; direct.IsPublic = false;
            await AssertRefused(direct, 'Manager saving a new committee directly');
            const term = await NewRow<TermEntityCustom>(ctx, E_TERM, manager);
            term.CommitteeID = f.In.CommitteeID; term.Name = 'Manager term'; term.StartDate = UtcDay(0); term.Status = 'Upcoming';
            await AssertRefused(term, 'Manager saving a new term directly');
        },
    },
    {
        Id: 'organization-scope.OS5',
        Name: 'OS5 — Manager cannot move its committee to another organization',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const committee = await ProviderOf(ctx).GetEntityObject<CommitteeEntityCustom>(E_COMMITTEE, await holderOf(ctx, MANAGER));
            Assert(await committee.Load(f.In.CommitteeID), 'Manager loads its organization\'s committee');
            committee.OrganizationID = f.OutOrganizationID;
            await AssertRefused(committee, 'moving the committee to another organization');
            const [row] = await FindRows<{ OrganizationID: string }>(ctx, E_COMMITTEE, `ID = '${f.In.CommitteeID}'`, ['OrganizationID']);
            Assert(row.OrganizationID.toLowerCase() === f.InOrganizationID.toLowerCase(), 'the committee still belongs to its organization');
        },
    },
    {
        Id: 'organization-scope.OS8',
        Name: 'OS8 — Manager\'s direct saves stay inside its organization: no membership, motion or document on another organization\'s committee, and no member from outside its own',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const manager = await holderOf(ctx, MANAGER);
            const stamp = Date.now();

            // Another organization's committee: the row filters on create refuse each row
            const [outsider] = await FindRows<IDRow>(ctx, 'MJ_BizApps_Common: People',
                `ID <> '${f.PersonID}' AND ID NOT IN (SELECT r.FromPersonID FROM ${CommonView(ctx, 'vwRelationships')} r WHERE r.FromPersonID IS NOT NULL AND r.ToOrganizationID IN ('${f.InOrganizationID}', '${f.OutOrganizationID}'))`,
                ['ID'], 'ID');
            Assert(!!outsider, 'a BizApps Common person with no relationship to either organization exists');

            const otherMembership = await NewRow<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, manager);
            otherMembership.TermID = f.Out.TermID; otherMembership.PersonID = outsider.ID; otherMembership.RoleID = f.MemberRoleID; otherMembership.StartDate = UtcDay(0); otherMembership.Status = 'Active';
            await AssertNotStored(ctx, otherMembership, E_MEMBERSHIP, `TermID = '${f.Out.TermID}' AND PersonID = '${outsider.ID}'`, 'Manager seating a person on another organization\'s committee');

            const motionName = `Scope motion OS8 ${stamp}`;
            const otherMotion = await NewRow<mjBizAppsCommitteesMotionEntity>(ctx, E_MOTION, manager);
            otherMotion.MeetingID = f.Out.MeetingID; otherMotion.CommitteeID = f.Out.CommitteeID; otherMotion.Sequence = 2; otherMotion.Name = motionName; otherMotion.Result = 'Pending';
            await AssertNotStored(ctx, otherMotion, E_MOTION, `Name = '${Quote(motionName)}'`, 'Manager making a motion on another organization\'s committee');

            const documentName = `Scope document OS8 ${stamp}`;
            const [artifactType] = await FindRows<IDRow>(ctx, E_ARTIFACT_TYPE, '', ['ID'], 'Name');
            const otherDocument = await NewRow<mjBizAppsCommitteesArtifactEntity>(ctx, E_ARTIFACT, manager);
            otherDocument.CommitteeID = f.Out.CommitteeID; otherDocument.Name = documentName; otherDocument.ArtifactTypeID = artifactType.ID; otherDocument.Provider = 'URL'; otherDocument.URL = 'https://example.com/os8.pdf';
            await AssertNotStored(ctx, otherDocument, E_ARTIFACT, `Name = '${Quote(documentName)}'`, 'Manager filing a document on another organization\'s committee');

            // Its own committee: the operation's rule on who may be seated runs on a direct save too
            const ownMembership = await NewRow<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, manager);
            ownMembership.TermID = f.In.TermID; ownMembership.PersonID = outsider.ID; ownMembership.RoleID = f.MemberRoleID; ownMembership.StartDate = UtcDay(0); ownMembership.Status = 'Active';
            const why = await AssertNotStored(ctx, ownMembership, E_MEMBERSHIP, `TermID = '${f.In.TermID}' AND PersonID = '${outsider.ID}'`, 'Manager seating a person from outside the organization on its own committee');
            Assert(why.includes(CommitteeOperationRules.PersonOutsideOrganizationReason), `the refusal is the operation's rule: ${why}`);
        },
    },
    {
        Id: 'organization-scope.OS9',
        Name: 'OS9 — Manager cannot mix organizations in one row: no motion, document or comment that pairs its own meeting or committee with another organization\'s, and no moving a motion there; rows wholly its own still save',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const manager = await holderOf(ctx, MANAGER);
            const stamp = Date.now();
            await assertMixedCreatesRefused(ctx, manager, stamp);
            await assertMotionMoveRefused(ctx, manager);
            // The control: the write filters refuse the mix, not every write
            await assertStoredThenRemove(ctx, await managerMotion(ctx, manager, f.In.CommitteeID, f.In.MeetingID, `Scope motion OS9 own ${stamp}`), E_MOTION, 'Manager making a motion on its own committee and meeting');
            await assertStoredThenRemove(ctx, await managerDocument(ctx, manager, f.In.CommitteeID, f.In.MeetingID, `Scope document OS9 own ${stamp}`), E_ARTIFACT, 'Manager filing a document on its own committee and meeting');
            await assertStoredThenRemove(ctx, await managerComment(ctx, manager, f.In.CommitteeID, f.In.MeetingID, `Scope comment OS9 own ${stamp}`), E_COMMENT, 'Manager commenting on its own committee and meeting');
        },
    },
    {
        Id: 'organization-scope.OS10',
        Name: 'OS10 — A Manager who also holds UI and Space Participant still writes nothing to another organization\'s committee they hold no seat on, and still writes to their own',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const manager = await holderOf(ctx, MANAGER, 'UI', 'Space Participant');
            const stamp = Date.now();
            // A committee of the other organization that nobody is seated on: the two trees seat the Manager's own person
            const bare = await NewRow<CommitteeEntityCustom>(ctx, E_COMMITTEE);
            bare.Name = `Scope Check OS10 ${stamp}`; bare.TypeID = f.TypeID; bare.OrganizationID = f.OutOrganizationID; bare.Status = 'Active'; bare.IsPublic = false;
            await RequireSave(bare, 'a committee of the other organization');
            f.Extra.push(bare.ID);

            const motionName = `Scope motion OS10 ${stamp}`;
            const motion = await NewRow<mjBizAppsCommitteesMotionEntity>(ctx, E_MOTION, manager);
            motion.CommitteeID = bare.ID; motion.Sequence = 9; motion.Name = motionName; motion.Result = 'Passed';
            await AssertNotStored(ctx, motion, E_MOTION, `Name = '${Quote(motionName)}'`, 'a Manager with the participant roles making a motion on another organization\'s committee');
            const commentText = `Scope comment OS10 ${stamp}`;
            const comment = await NewRow<mjBizAppsCommitteesCommentEntity>(ctx, E_COMMENT, manager);
            comment.CommitteeID = bare.ID; comment.PersonID = f.PersonID; comment.CommentText = commentText;
            await AssertNotStored(ctx, comment, E_COMMENT, `CommentText = '${Quote(commentText)}'`, 'a Manager with the participant roles commenting on another organization\'s committee');
            const documentName = `Scope document OS10 ${stamp}`;
            const [artifactType] = await FindRows<IDRow>(ctx, E_ARTIFACT_TYPE, '', ['ID'], 'Name');
            const document = await NewRow<mjBizAppsCommitteesArtifactEntity>(ctx, E_ARTIFACT, manager);
            document.CommitteeID = bare.ID; document.Name = documentName; document.ArtifactTypeID = artifactType.ID; document.Provider = 'URL'; document.URL = 'https://example.com/os10.pdf';
            await AssertNotStored(ctx, document, E_ARTIFACT, `Name = '${Quote(documentName)}'`, 'a Manager with the participant roles filing a document on another organization\'s committee');
            // The control: the extra roles take nothing away inside the organization
            await assertStoredThenRemove(ctx, await managerMotion(ctx, manager, f.In.CommitteeID, f.In.MeetingID, `Scope motion OS10 own ${stamp}`), E_MOTION, 'a Manager with the participant roles making a motion on its own committee');
        },
    },
    {
        Id: 'organization-scope.OS11',
        Name: 'OS11 — Manager cannot pass a rule by handing over a row that already claims the change: no outside person, and no parent of another organization, carried by a change to another column',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const manager = await holderOf(ctx, MANAGER);
            const [outsider] = await FindRows<IDRow>(ctx, 'MJ_BizApps_Common: People',
                `ID <> '${f.PersonID}' AND ID NOT IN (SELECT r.FromPersonID FROM ${CommonView(ctx, 'vwRelationships')} r WHERE r.FromPersonID IS NOT NULL AND r.ToOrganizationID IN ('${f.InOrganizationID}', '${f.OutOrganizationID}'))`,
                ['ID'], 'ID');
            Assert(!!outsider, 'a BizApps Common person with no relationship to either organization exists');

            const membership = await HandOver<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, f.In.MembershipID, manager, { PersonID: outsider.ID });
            membership.Notes = `Scope note OS11 ${Date.now()}`;
            await assertRuleRefuses(membership, CommitteeOperationRules.PersonOutsideOrganizationReason, 'Manager saving a membership that claims it already seats a person from outside the organization');
            const [seated] = await FindRows<{ PersonID: string }>(ctx, E_MEMBERSHIP, `ID = '${f.In.MembershipID}'`, ['PersonID']);
            Assert(UUIDsEqual(seated.PersonID, f.PersonID), 'the membership still seats the organization\'s person');

            const committee = await HandOver<CommitteeEntityCustom>(ctx, E_COMMITTEE, f.In.CommitteeID, manager, { ParentID: f.Out.CommitteeID });
            committee.Description = `Scope description OS11 ${Date.now()}`;
            Assert(!(await committee.Save()), 'Manager saving a committee that claims it already sits under another organization\'s committee is refused');
            const [parent] = await FindRows<{ ParentID: string | null }>(ctx, E_COMMITTEE, `ID = '${f.In.CommitteeID}'`, ['ParentID']);
            Assert(parent.ParentID == null, 'the committee still has no parent');
        },
    },
    {
        Id: 'organization-scope.OS6',
        Name: 'OS6 — Viewer and Manager read Spaces only for their organization\'s committees and terms',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            await assertScopedSpaces(ctx, VIEWER);
            await assertScopedSpaces(ctx, MANAGER);
        },
    },
    {
        Id: 'organization-scope.OS7',
        Name: 'OS7 — Collaboration accepts the committee and term space types: every reader of a subtype reads Spaces under the same filter',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const types = await FindRows<IDRow & { Code: string; SpaceExtensionEntity: string }>(
                ctx, E_SPACE_TYPE, `SpaceExtensionEntity IN ('${Quote(E_COMMITTEE)}', '${Quote(E_TERM)}')`, ['ID', 'Code', 'SpaceExtensionEntity'],
            );
            const named = types.map((t) => t.SpaceExtensionEntity).sort();
            Assert(named.includes(E_COMMITTEE) && named.includes(E_TERM), `a space type names each of Committees and Terms as its subtype (found ${named.join(', ')})`);
            for (const type of types) {
                const row = await GetTypedEntity<SpaceTypeEntityServer>(ctx, E_SPACE_TYPE);
                Assert(row instanceof SpaceTypeEntityServer, 'Collaboration\'s own space type class checks the save');
                Assert(await LoadById(row, type.ID), `the ${type.Code} space type loads`);
                const result = await row.ValidateAsync();
                Assert(result.Success, `the ${type.Code} space type passes Collaboration's checks: ${result.Errors.map((e) => e.Message).join('; ')}`);
            }
        },
    },
];

for (const check of OrganizationScopeChecks) {
    IntegrationCheckRegistry.Instance.Register(check);
}
IntegrationCheckRegistry.Instance.RegisterLifecycle('organization-scope', { Setup: setup, Teardown: teardown });
