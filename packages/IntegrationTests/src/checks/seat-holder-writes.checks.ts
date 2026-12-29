/**
 * seat-holder-writes — what a user who holds only `UI` and `Space Participant` may create and change on a committee's
 * memberships, meeting governance, motions, minutes, documents and comments: the row filters on the role's create and
 * update permissions.
 *
 * Setup builds, as the harness's user, a private committee with a term, a Tasks meeting and its governance, a motion, a
 * document, minutes and a comment, seats three people on it (Chair, Secretary, Member) and syncs their seats, gives a fourth
 * a Guest seat, and builds a second committee none of them sits on and a meeting no committee governs. A fifth user holds
 * no seat on either committee. Each persona is a UserInfo built from a real user with only the two roles (SW8 adds
 * `Committees Staff` to the one with no seat), so nothing is written to anyone's roles. Teardown removes everything.
 */
import {
    Assert,
    IntegrationCheckRegistry,
    type IntegrationCheckContext,
    type NamedCheck,
} from '@memberjunction/testing-integration/registry';
import { BaseEntity, UserInfo } from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import type { mjBizAppsCollaborationSpaceMemberEntity } from '@mj-biz-apps/collaboration-entities';
import { CommitteeSpaceServerDriver, SetCommitteeMemberServerOperation } from '@mj-biz-apps/committees-core-entities-server';
import type {
    CommitteeEntityCustom,
    mjBizAppsCommitteesArtifactEntity,
    mjBizAppsCommitteesCommentEntity,
    mjBizAppsCommitteesMeetingGovernanceEntity,
    mjBizAppsCommitteesMembershipEntity,
    mjBizAppsCommitteesMinuteEntity,
    mjBizAppsCommitteesMotionEntity,
    TermEntityCustom,
} from '@mj-biz-apps/committees-entities';
import type { mjBizAppsTasksMeetingEntity } from '@mj-biz-apps/tasks-entities';
import {
    AssertNotStored,
    AssertRefused,
    DeleteCommittee,
    DeleteRow,
    DeleteTerm,
    E_ARTIFACT,
    E_ARTIFACT_TYPE,
    E_COMMENT,
    E_COMMITTEE,
    E_MEETING_GOVERNANCE,
    E_MEMBERSHIP,
    E_MINUTE,
    E_MOTION,
    E_ORGANIZATION,
    E_PERSON,
    E_ROLE,
    E_SPACE_MEMBER,
    E_SPACE_ROLE_TYPE,
    E_TASK_ATTENDEE,
    E_TASK_MEETING,
    E_TERM,
    E_TYPE,
    E_USER,
    FindRows,
    FindRowsAs,
    HandOver,
    NewRow,
    PersonaUser,
    ProviderOf,
    Quote,
    RequireSave,
    type StoredValue,
    UtcDay,
    WithRoles,
} from '../fixture.js';

const PARTICIPANT_ROLES = ['UI', 'Space Participant'];
const STAFF_ROLE = 'Committees Staff';

interface IDRow { ID: string; }

/** A value of a stored row as a `simple` read returns it. */

/** A person seated for the bundle, and the same person's user holding only the participant roles. */
interface Persona {
    PersonID: string;
    User: UserInfo;
    /** The persona's membership on the committee; empty for the one who holds no seat. */
    MembershipID: string;
}

interface CommitteeRows {
    CommitteeID: string;
    TermID: string;
    MeetingID: string;
    GovernanceID: string;
    MotionID: string;
    ArtifactID: string;
    MinuteID: string;
    CommentID: string;
}

interface SeatFixture {
    Chair: Persona;
    Officer: Persona;
    Member: Persona;
    NoSeat: Persona;
    /** Holds a Guest seat on the committee: a seat role that may not contribute. */
    Guest: Persona;
    /** People nobody has seated, for the memberships the checks try to add. */
    SparePersonIDs: string[];
    RoleIDs: { Chair: string; ViceChair: string; Secretary: string; Member: string };
    ArtifactTypeID: string;
    /** The committee the three seat-holders sit on. */
    Own: CommitteeRows;
    /** A committee none of them sits on. */
    Other: CommitteeRows;
    /** A Tasks meeting no committee governs yet, for the governance rows the checks try to add. */
    SpareMeetingID: string;
}

let fixture: SeatFixture | null = null;

function F(): SeatFixture {
    Assert(fixture != null, 'seat-holder-writes setup ran');
    return fixture!;
}

/** People whose `LinkedUserID` names an active user other than the harness's, each with that user holding only the participant roles. */
async function linkedPeople(ctx: IntegrationCheckContext, count: number): Promise<{ PersonID: string; User: UserInfo }[]> {
    const people = await FindRows<{ ID: string; LinkedUserID: string }>(ctx, E_PERSON, `LinkedUserID IS NOT NULL AND LinkedUserID <> '${ctx.User.ID}'`, ['ID', 'LinkedUserID'], 'ID');
    const users = people.length === 0 ? [] : await FindRows<{ ID: string; Email: string }>(ctx, E_USER,
        `IsActive = 1 AND ID IN (${people.map((p) => `'${p.LinkedUserID}'`).join(', ')})`, ['ID', 'Email']);
    const found: { PersonID: string; User: UserInfo }[] = [];
    for (const person of people) {
        const user = users.find((u) => UUIDsEqual(u.ID, person.LinkedUserID));
        if (user == null || found.length === count) continue;
        found.push({ PersonID: person.ID, User: await WithRoles(ctx, await PersonaUser(ctx, user.Email), PARTICIPANT_ROLES) });
    }
    Assert(found.length === count, `${count} people linked to an active user exist (the committees-world bundle creates them); found ${found.length}`);
    return found;
}

async function roleID(ctx: IntegrationCheckContext, name: string, officer: boolean): Promise<string> {
    const [role] = await FindRows<IDRow & { IsOfficer: boolean }>(ctx, E_ROLE, `Name = '${Quote(name)}'`, ['ID', 'IsOfficer']);
    Assert(!!role && Boolean(role.IsOfficer) === officer, `the ${name} role exists and ${officer ? 'is' : 'is not'} an officer role`);
    return role.ID;
}

async function seat(ctx: IntegrationCheckContext, termID: string, personID: string, role: string): Promise<string> {
    const membership = await NewRow<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP);
    membership.TermID = termID; membership.PersonID = personID; membership.RoleID = role; membership.StartDate = UtcDay(0); membership.Status = 'Active';
    await RequireSave(membership, 'a seated membership');
    return membership.ID;
}

/** A Tasks meeting organized by `personID`. */
async function buildMeeting(ctx: IntegrationCheckContext, label: string, personID: string): Promise<string> {
    const meeting = await NewRow<mjBizAppsTasksMeetingEntity>(ctx, E_TASK_MEETING);
    meeting.Name = 'Seat meeting'; meeting.StartsAt = UtcDay(7); meeting.EndsAt = new Date(UtcDay(7).getTime() + 60 * 60_000); meeting.TimeZone = 'UTC';
    meeting.LocationType = 'Virtual'; meeting.Status = 'Scheduled'; meeting.OrganizerPersonID = personID; meeting.Visibility = 'Standard';
    await RequireSave(meeting, `${label} meeting`);
    return meeting.ID;
}

/** A private committee with a term, a Tasks meeting and its governance, a motion, a document, minutes and a comment. */
async function buildCommittee(ctx: IntegrationCheckContext, label: string, organizationID: string, typeID: string, artifactTypeID: string, personID: string): Promise<CommitteeRows> {
    const committee = await NewRow<CommitteeEntityCustom>(ctx, E_COMMITTEE);
    committee.Name = `Seat Check ${label} ${Date.now()}`; committee.TypeID = typeID; committee.OrganizationID = organizationID; committee.Status = 'Active'; committee.IsPublic = false;
    await RequireSave(committee, `${label} committee`);
    const term = await NewRow<TermEntityCustom>(ctx, E_TERM);
    term.CommitteeID = committee.ID; term.Name = 'Seat'; term.StartDate = UtcDay(0); term.Status = 'Active';
    await RequireSave(term, `${label} term`);
    const meetingID = await buildMeeting(ctx, label, personID);
    const governance = await NewRow<mjBizAppsCommitteesMeetingGovernanceEntity>(ctx, E_MEETING_GOVERNANCE);
    governance.MeetingID = meetingID; governance.CommitteeID = committee.ID;
    await RequireSave(governance, `${label} meeting governance`);
    const motion = await NewRow<mjBizAppsCommitteesMotionEntity>(ctx, E_MOTION);
    motion.MeetingID = meetingID; motion.CommitteeID = committee.ID; motion.Sequence = 1; motion.Name = 'Seat motion'; motion.Result = 'Pending';
    await RequireSave(motion, `${label} motion`);
    const artifact = await NewRow<mjBizAppsCommitteesArtifactEntity>(ctx, E_ARTIFACT);
    artifact.CommitteeID = committee.ID; artifact.Name = 'Seat document'; artifact.ArtifactTypeID = artifactTypeID; artifact.Provider = 'URL'; artifact.URL = 'https://example.com/seat.pdf';
    await RequireSave(artifact, `${label} document`);
    const minute = await NewRow<mjBizAppsCommitteesMinuteEntity>(ctx, E_MINUTE);
    minute.MeetingID = meetingID; minute.Content = 'Seat minutes'; minute.ApprovalStatus = 'Draft';
    await RequireSave(minute, `${label} minutes`);
    const comment = await NewRow<mjBizAppsCommitteesCommentEntity>(ctx, E_COMMENT);
    comment.CommitteeID = committee.ID; comment.PersonID = personID; comment.CommentText = 'Seat comment';
    await RequireSave(comment, `${label} comment`);
    return { CommitteeID: committee.ID, TermID: term.ID, MeetingID: meetingID, GovernanceID: governance.ID, MotionID: motion.ID, ArtifactID: artifact.ID, MinuteID: minute.ID, CommentID: comment.ID };
}

/** A Guest seat on the committee for `user`, given by the harness's user: a seat that reads and may not contribute. */
async function seatGuest(ctx: IntegrationCheckContext, committeeID: string, user: UserInfo): Promise<void> {
    const [guest] = await FindRows<IDRow>(ctx, E_SPACE_ROLE_TYPE, `Code = 'guest'`, ['ID']);
    Assert(!!guest, 'the guest seat role exists');
    const guestSeat = await NewRow<mjBizAppsCollaborationSpaceMemberEntity>(ctx, E_SPACE_MEMBER);
    guestSeat.SpaceID = committeeID; guestSeat.UserID = user.ID; guestSeat.SpaceRoleTypeID = guest.ID; guestSeat.Band = 'Shared'; guestSeat.Status = 'Active';
    await RequireSave(guestSeat, 'a guest seat');
}

/** Runs the seat sync a membership change triggers, and reads the Active seat role each user holds on the committee. */
async function syncSeats(ctx: IntegrationCheckContext, committeeID: string): Promise<{ UserID: string; SpaceRoleType: string }[]> {
    const result = await new CommitteeSpaceServerDriver().SyncCommitteeSeats(committeeID, ctx.User, ProviderOf(ctx));
    Assert(result.errors.length === 0, `the seat sync ran: ${result.errors.join('; ')}`);
    return FindRows<{ UserID: string; SpaceRoleType: string }>(ctx, E_SPACE_MEMBER, `SpaceID = '${committeeID}' AND Status = 'Active'`, ['UserID', 'SpaceRoleType']);
}

function seatRoleOf(seats: { UserID: string; SpaceRoleType: string }[], user: UserInfo): string | null {
    return seats.find((s) => UUIDsEqual(s.UserID, user.ID))?.SpaceRoleType ?? null;
}

async function setup(ctx: IntegrationCheckContext): Promise<void> {
    const people = await linkedPeople(ctx, 7);
    const [organization] = await FindRows<IDRow>(ctx, E_ORGANIZATION, '', ['ID'], 'Name');
    const [type] = await FindRows<IDRow>(ctx, E_TYPE, '', ['ID'], 'Name');
    const [artifactType] = await FindRows<IDRow>(ctx, E_ARTIFACT_TYPE, '', ['ID'], 'Name');
    Assert(!!organization && !!type && !!artifactType, 'an organization, a committee type and an artifact type exist');
    const roleIDs = {
        Chair: await roleID(ctx, 'Chair', true), ViceChair: await roleID(ctx, 'Vice Chair', true),
        Secretary: await roleID(ctx, 'Secretary', true), Member: await roleID(ctx, 'Member', false),
    };
    const own = await buildCommittee(ctx, 'OWN', organization.ID, type.ID, artifactType.ID, people[0].PersonID);
    const other = await buildCommittee(ctx, 'OTHER', organization.ID, type.ID, artifactType.ID, people[0].PersonID);
    fixture = {
        Chair: { ...people[0], MembershipID: await seat(ctx, own.TermID, people[0].PersonID, roleIDs.Chair) },
        Officer: { ...people[1], MembershipID: await seat(ctx, own.TermID, people[1].PersonID, roleIDs.Secretary) },
        Member: { ...people[2], MembershipID: await seat(ctx, own.TermID, people[2].PersonID, roleIDs.Member) },
        NoSeat: { ...people[3], MembershipID: '' },
        Guest: { ...people[6], MembershipID: '' },
        SparePersonIDs: [people[4].PersonID, people[5].PersonID],
        RoleIDs: roleIDs, ArtifactTypeID: artifactType.ID, Own: own, Other: other,
        SpareMeetingID: await buildMeeting(ctx, 'SPARE', people[0].PersonID),
    };
    const f = fixture;
    await seatGuest(ctx, own.CommitteeID, f.Guest.User);
    const seats = await syncSeats(ctx, own.CommitteeID);
    Assert(seatRoleOf(seats, f.Chair.User) === 'Owner', `the Chair holds an Owner seat (found ${seatRoleOf(seats, f.Chair.User)})`);
    Assert(seatRoleOf(seats, f.Officer.User) === 'Admin', `the Secretary holds an Admin seat (found ${seatRoleOf(seats, f.Officer.User)})`);
    Assert(seatRoleOf(seats, f.Member.User) != null, 'the Member holds a seat');
    Assert(seatRoleOf(seats, f.NoSeat.User) == null, 'the fourth user holds no seat');
    Assert(seatRoleOf(seats, f.Guest.User) === 'Guest', `the guest holds a Guest seat (found ${seatRoleOf(seats, f.Guest.User)})`);
}

/** Removes a Tasks meeting. Tasks seats the organizer on a new meeting, and a meeting with attendees cannot be deleted. */
async function removeMeeting(ctx: IntegrationCheckContext, meetingID: string): Promise<void> {
    for (const attendee of await FindRows<IDRow>(ctx, E_TASK_ATTENDEE, `MeetingID = '${meetingID}'`, ['ID'])) await DeleteRow(ctx, E_TASK_ATTENDEE, attendee.ID);
    await DeleteRow(ctx, E_TASK_MEETING, meetingID);
}

async function removeCommittee(ctx: IntegrationCheckContext, rows: CommitteeRows): Promise<void> {
    for (const comment of await FindRows<IDRow>(ctx, E_COMMENT, `CommitteeID = '${rows.CommitteeID}'`, ['ID'])) await DeleteRow(ctx, E_COMMENT, comment.ID);
    for (const minute of await FindRows<IDRow>(ctx, E_MINUTE, `MeetingID = '${rows.MeetingID}'`, ['ID'])) await DeleteRow(ctx, E_MINUTE, minute.ID);
    for (const artifact of await FindRows<IDRow>(ctx, E_ARTIFACT, `CommitteeID = '${rows.CommitteeID}'`, ['ID'])) await DeleteRow(ctx, E_ARTIFACT, artifact.ID);
    for (const motion of await FindRows<IDRow>(ctx, E_MOTION, `CommitteeID = '${rows.CommitteeID}' OR MeetingID = '${rows.MeetingID}'`, ['ID'])) await DeleteRow(ctx, E_MOTION, motion.ID);
    for (const governance of await FindRows<IDRow>(ctx, E_MEETING_GOVERNANCE, `CommitteeID = '${rows.CommitteeID}' OR MeetingID = '${rows.MeetingID}'`, ['ID'])) await DeleteRow(ctx, E_MEETING_GOVERNANCE, governance.ID);
    await removeMeeting(ctx, rows.MeetingID);
    for (const term of await FindRows<IDRow>(ctx, E_TERM, `ParentID = '${rows.CommitteeID}'`, ['ID'])) {
        for (const membership of await FindRows<IDRow>(ctx, E_MEMBERSHIP, `TermID = '${term.ID}'`, ['ID'])) await DeleteRow(ctx, E_MEMBERSHIP, membership.ID);
        await DeleteTerm(ctx, term.ID);
    }
    await DeleteCommittee(ctx, rows.CommitteeID);
}

async function teardown(ctx: IntegrationCheckContext): Promise<void> {
    if (fixture == null) return;
    for (const governance of await FindRows<IDRow>(ctx, E_MEETING_GOVERNANCE, `MeetingID = '${fixture.SpareMeetingID}'`, ['ID'])) await DeleteRow(ctx, E_MEETING_GOVERNANCE, governance.ID);
    await removeMeeting(ctx, fixture.SpareMeetingID);
    await removeCommittee(ctx, fixture.Own);
    await removeCommittee(ctx, fixture.Other);
    fixture = null;
}

/** The stored value of one column, read as the harness's user. */
async function stored(ctx: IntegrationCheckContext, entityName: string, id: string, column: string): Promise<StoredValue> {
    const [row] = await FindRows<Record<string, StoredValue>>(ctx, entityName, `ID = '${id}'`, [column]);
    Assert(!!row, `${entityName} ${id} exists`);
    return row[column];
}

/** Saves a change security must refuse and confirms the stored column still holds `expected`. */
async function assertChangeRefused(ctx: IntegrationCheckContext, row: BaseEntity, entityName: string, id: string, column: string, expected: StoredValue, what: string): Promise<void> {
    await AssertRefused(row, what);
    const now = await stored(ctx, entityName, id, column);
    Assert(String(now).toLowerCase() === String(expected).toLowerCase(), `${what}: ${column} is still ${expected} (found ${now})`);
}

async function membershipFor(ctx: IntegrationCheckContext, user: UserInfo, termID: string, personID: string, role: string): Promise<mjBizAppsCommitteesMembershipEntity> {
    const membership = await NewRow<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, user);
    membership.TermID = termID; membership.PersonID = personID; membership.RoleID = role; membership.StartDate = UtcDay(0); membership.Status = 'Active';
    return membership;
}

async function motionFor(ctx: IntegrationCheckContext, user: UserInfo, committeeID: string, meetingID: string, name: string): Promise<mjBizAppsCommitteesMotionEntity> {
    const motion = await NewRow<mjBizAppsCommitteesMotionEntity>(ctx, E_MOTION, user);
    motion.CommitteeID = committeeID; motion.MeetingID = meetingID; motion.Sequence = 9; motion.Name = name; motion.Result = 'Passed';
    return motion;
}

async function commentFor(ctx: IntegrationCheckContext, persona: Persona, committeeID: string, text: string): Promise<mjBizAppsCommitteesCommentEntity> {
    const comment = await NewRow<mjBizAppsCommitteesCommentEntity>(ctx, E_COMMENT, persona.User);
    comment.CommitteeID = committeeID; comment.PersonID = persona.PersonID; comment.CommentText = text;
    return comment;
}

/** SW1: every new row a user with no seat tries to put on the committee. */
async function assertNoSeatCreatesRefused(ctx: IntegrationCheckContext, stamp: number): Promise<void> {
    const f = F();
    const who = f.NoSeat;
    const ownMembership = `TermID = '${f.Own.TermID}' AND PersonID = '${who.PersonID}'`;
    await AssertNotStored(ctx, await membershipFor(ctx, who.User, f.Own.TermID, who.PersonID, f.RoleIDs.Chair), E_MEMBERSHIP, ownMembership, 'a user with no seat making themselves Chair');
    await AssertNotStored(ctx, await membershipFor(ctx, who.User, f.Own.TermID, who.PersonID, f.RoleIDs.Member), E_MEMBERSHIP, ownMembership, 'a user with no seat making themselves a member');
    const motionName = `Seat motion SW1 ${stamp}`;
    await AssertNotStored(ctx, await motionFor(ctx, who.User, f.Own.CommitteeID, f.Own.MeetingID, motionName), E_MOTION, `Name = '${Quote(motionName)}'`, 'a user with no seat recording a passed motion');
    const minute = await NewRow<mjBizAppsCommitteesMinuteEntity>(ctx, E_MINUTE, who.User);
    minute.MeetingID = f.Own.MeetingID; minute.Content = `Seat minutes SW1 ${stamp}`; minute.ApprovalStatus = 'Approved';
    await AssertNotStored(ctx, minute, E_MINUTE, `MeetingID = '${f.Own.MeetingID}' AND ID <> '${f.Own.MinuteID}'`, 'a user with no seat writing minutes');
    const documentName = `Seat document SW1 ${stamp}`;
    const document = await NewRow<mjBizAppsCommitteesArtifactEntity>(ctx, E_ARTIFACT, who.User);
    document.CommitteeID = f.Own.CommitteeID; document.Name = documentName; document.ArtifactTypeID = f.ArtifactTypeID; document.Provider = 'URL'; document.URL = 'https://example.com/sw1.pdf';
    await AssertNotStored(ctx, document, E_ARTIFACT, `Name = '${Quote(documentName)}'`, 'a user with no seat filing a document');
    const commentText = `Seat comment SW1 ${stamp}`;
    await AssertNotStored(ctx, await commentFor(ctx, who, f.Own.CommitteeID, commentText), E_COMMENT, `CommentText = '${Quote(commentText)}'`, 'a user with no seat commenting');
    const governance = await NewRow<mjBizAppsCommitteesMeetingGovernanceEntity>(ctx, E_MEETING_GOVERNANCE, who.User);
    governance.MeetingID = f.SpareMeetingID; governance.CommitteeID = f.Own.CommitteeID;
    await AssertNotStored(ctx, governance, E_MEETING_GOVERNANCE, `MeetingID = '${f.SpareMeetingID}'`, 'a user with no seat attaching a meeting to the committee');
}

/** SW1: a seat is not something a user gives themselves, and the member operation does not act for them. */
async function assertNoSeatCannotSeatThemselves(ctx: IntegrationCheckContext): Promise<void> {
    const f = F();
    const [owner] = await FindRows<IDRow>(ctx, E_SPACE_ROLE_TYPE, `Code = 'owner'`, ['ID']);
    Assert(!!owner, 'the owner seat role exists');
    const ownSeat = await NewRow<mjBizAppsCollaborationSpaceMemberEntity>(ctx, E_SPACE_MEMBER, f.NoSeat.User);
    ownSeat.SpaceID = f.Own.CommitteeID; ownSeat.UserID = f.NoSeat.User.ID; ownSeat.SpaceRoleTypeID = owner.ID; ownSeat.Band = 'Team'; ownSeat.Status = 'Active';
    await AssertNotStored(ctx, ownSeat, E_SPACE_MEMBER, `SpaceID = '${f.Own.CommitteeID}' AND UserID = '${f.NoSeat.User.ID}'`, 'a user with no seat taking an owner seat');
    const operation = await new SetCommitteeMemberServerOperation().Execute(
        { CommitteeID: f.Own.CommitteeID, PersonID: f.SparePersonIDs[0], Active: true }, { provider: ProviderOf(ctx), user: f.NoSeat.User });
    Assert(!operation.Success, `Committees.SetCommitteeMember refuses a user with no seat: ${operation.ResultCode}`);
    const added = await FindRows<IDRow>(ctx, E_MEMBERSHIP, `TermID = '${f.Own.TermID}' AND PersonID = '${f.SparePersonIDs[0]}'`, ['ID']);
    Assert(added.length === 0, 'the operation added nobody');
}

/** SW2: every stored row a user with no seat tries to change, handed over without a load. */
async function assertNoSeatChangesRefused(ctx: IntegrationCheckContext): Promise<void> {
    const f = F();
    const user = f.NoSeat.User;
    const probe = await ProviderOf(ctx).GetEntityObject<mjBizAppsCommitteesMembershipEntity>(E_MEMBERSHIP, user);
    Assert(!(await probe.Load(f.Member.MembershipID)), 'a user with no seat cannot load a membership of the committee');

    const membership = await HandOver<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, f.Member.MembershipID, user);
    membership.RoleID = f.RoleIDs.Chair;
    await assertChangeRefused(ctx, membership, E_MEMBERSHIP, f.Member.MembershipID, 'RoleID', f.RoleIDs.Member, 'a user with no seat making a member Chair');
    const chair = await HandOver<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, f.Chair.MembershipID, user);
    chair.Status = 'Ended';
    await assertChangeRefused(ctx, chair, E_MEMBERSHIP, f.Chair.MembershipID, 'Status', 'Active', 'a user with no seat ending the Chair\'s membership');
    const motion = await HandOver<mjBizAppsCommitteesMotionEntity>(ctx, E_MOTION, f.Own.MotionID, user);
    motion.Result = 'Passed';
    await assertChangeRefused(ctx, motion, E_MOTION, f.Own.MotionID, 'Result', 'Pending', 'a user with no seat passing a motion');
    const minute = await HandOver<mjBizAppsCommitteesMinuteEntity>(ctx, E_MINUTE, f.Own.MinuteID, user);
    minute.ApprovalStatus = 'Approved';
    await assertChangeRefused(ctx, minute, E_MINUTE, f.Own.MinuteID, 'ApprovalStatus', 'Draft', 'a user with no seat approving minutes');
    const document = await HandOver<mjBizAppsCommitteesArtifactEntity>(ctx, E_ARTIFACT, f.Own.ArtifactID, user);
    document.Name = 'Seat document changed';
    await assertChangeRefused(ctx, document, E_ARTIFACT, f.Own.ArtifactID, 'Name', 'Seat document', 'a user with no seat renaming a document');
    const comment = await HandOver<mjBizAppsCommitteesCommentEntity>(ctx, E_COMMENT, f.Own.CommentID, user);
    comment.CommentText = 'Seat comment changed';
    await assertChangeRefused(ctx, comment, E_COMMENT, f.Own.CommentID, 'CommentText', 'Seat comment', 'a user with no seat rewriting a comment');
    const governance = await HandOver<mjBizAppsCommitteesMeetingGovernanceEntity>(ctx, E_MEETING_GOVERNANCE, f.Own.GovernanceID, user);
    governance.HasExecutiveSession = true;
    await assertChangeRefused(ctx, governance, E_MEETING_GOVERNANCE, f.Own.GovernanceID, 'HasExecutiveSession', false, 'a user with no seat changing meeting governance');
}

/** SW3: what a member's seat lets them write, and where it stops. */
async function assertMemberContributes(ctx: IntegrationCheckContext, stamp: number): Promise<void> {
    const f = F();
    const who = f.Member;
    const ownComment = await commentFor(ctx, who, f.Own.CommitteeID, `Seat comment SW3 ${stamp}`);
    await RequireSave(ownComment, 'a member commenting on their committee');
    const ownMotion = await motionFor(ctx, who.User, f.Own.CommitteeID, f.Own.MeetingID, `Seat motion SW3 ${stamp}`);
    await RequireSave(ownMotion, 'a member recording a motion on their committee');

    const otherText = `Seat comment SW3 other ${stamp}`;
    await AssertNotStored(ctx, await commentFor(ctx, who, f.Other.CommitteeID, otherText), E_COMMENT, `CommentText = '${Quote(otherText)}'`, 'a member commenting on a committee they hold no seat on');
    const mixedName = `Seat motion SW3 mixed ${stamp}`;
    await AssertNotStored(ctx, await motionFor(ctx, who.User, f.Own.CommitteeID, f.Other.MeetingID, mixedName), E_MOTION, `Name = '${Quote(mixedName)}'`, 'a member pairing their committee with another committee\'s meeting');
    const moved = await HandOver<mjBizAppsCommitteesMotionEntity>(ctx, E_MOTION, ownMotion.ID, who.User);
    moved.CommitteeID = f.Other.CommitteeID;
    await assertChangeRefused(ctx, moved, E_MOTION, ownMotion.ID, 'CommitteeID', f.Own.CommitteeID, 'a member moving a motion to a committee they hold no seat on');
}

/** SW3: a member's seat gives no say over the roster, and their own membership only takes their renewal answer. */
async function assertMemberLeavesRosterAlone(ctx: IntegrationCheckContext): Promise<void> {
    const f = F();
    const who = f.Member;
    await AssertNotStored(ctx, await membershipFor(ctx, who.User, f.Own.TermID, f.SparePersonIDs[0], f.RoleIDs.Member), E_MEMBERSHIP,
        `TermID = '${f.Own.TermID}' AND PersonID = '${f.SparePersonIDs[0]}'`, 'a member adding a member');
    const officer = await HandOver<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, f.Officer.MembershipID, who.User);
    officer.RoleID = f.RoleIDs.Member;
    await assertChangeRefused(ctx, officer, E_MEMBERSHIP, f.Officer.MembershipID, 'RoleID', f.RoleIDs.Secretary, 'a member changing an officer\'s role');

    const promoted = await HandOver<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, who.MembershipID, who.User);
    promoted.RoleID = f.RoleIDs.Chair;
    await assertChangeRefused(ctx, promoted, E_MEMBERSHIP, who.MembershipID, 'RoleID', f.RoleIDs.Member, 'a member making themselves Chair');
    const ended = await HandOver<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, who.MembershipID, who.User);
    ended.Status = 'Ended';
    await assertChangeRefused(ctx, ended, E_MEMBERSHIP, who.MembershipID, 'Status', 'Active', 'a member changing the status of their own membership');
    const relocated = await HandOver<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, who.MembershipID, who.User);
    relocated.TermID = f.Other.TermID;
    await assertChangeRefused(ctx, relocated, E_MEMBERSHIP, who.MembershipID, 'TermID', f.Own.TermID, 'a member moving their membership to another committee');
    const reassigned = await HandOver<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, who.MembershipID, who.User);
    reassigned.PersonID = f.SparePersonIDs[0];
    await assertChangeRefused(ctx, reassigned, E_MEMBERSHIP, who.MembershipID, 'PersonID', who.PersonID, 'a member handing their membership to another person');

    const claimed = await HandOver<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, who.MembershipID, who.User, { RoleID: f.RoleIDs.Chair });
    claimed.RenewalIntent = 'No';
    await assertChangeRefused(ctx, claimed, E_MEMBERSHIP, who.MembershipID, 'RoleID', f.RoleIDs.Member, 'a member whose row claims it is already Chair recording a renewal intent');
    const anothers = await HandOver<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, f.Officer.MembershipID, who.User);
    anothers.RenewalIntent = 'No';
    await assertChangeRefused(ctx, anothers, E_MEMBERSHIP, f.Officer.MembershipID, 'RenewalIntent', null, 'a member recording another member\'s renewal intent');

    const own = await ProviderOf(ctx).GetEntityObject<mjBizAppsCommitteesMembershipEntity>(E_MEMBERSHIP, who.User);
    Assert(await own.Load(who.MembershipID), 'a member loads their own membership');
    own.RenewalIntent = 'Yes';
    await RequireSave(own, 'a member recording their renewal intent');
    Assert(await stored(ctx, E_MEMBERSHIP, who.MembershipID, 'RenewalIntent') === 'Yes', 'the renewal intent is stored');
}

/** SW4: an officer's admin seat adds and changes ordinary members, and gives, takes and ends no officer role. */
async function assertOfficerManagesMembersOnly(ctx: IntegrationCheckContext): Promise<void> {
    const f = F();
    const who = f.Officer;
    const added = await membershipFor(ctx, who.User, f.Own.TermID, f.SparePersonIDs[0], f.RoleIDs.Member);
    await RequireSave(added, 'an officer adding a member');
    added.Notes = 'Added by the Secretary';
    await RequireSave(added, 'an officer changing a member\'s membership');

    await AssertNotStored(ctx, await membershipFor(ctx, who.User, f.Own.TermID, f.SparePersonIDs[1], f.RoleIDs.ViceChair), E_MEMBERSHIP,
        `TermID = '${f.Own.TermID}' AND PersonID = '${f.SparePersonIDs[1]}'`, 'an officer adding a member with an officer role');
    const promoted = await HandOver<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, added.ID, who.User);
    promoted.RoleID = f.RoleIDs.ViceChair;
    await assertChangeRefused(ctx, promoted, E_MEMBERSHIP, added.ID, 'RoleID', f.RoleIDs.Member, 'an officer giving a member an officer role');
    const self = await HandOver<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, who.MembershipID, who.User);
    self.RoleID = f.RoleIDs.Chair;
    await assertChangeRefused(ctx, self, E_MEMBERSHIP, who.MembershipID, 'RoleID', f.RoleIDs.Secretary, 'an officer making themselves Chair');
    const chair = await HandOver<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, f.Chair.MembershipID, who.User);
    chair.Status = 'Ended';
    await assertChangeRefused(ctx, chair, E_MEMBERSHIP, f.Chair.MembershipID, 'Status', 'Active', 'an officer ending the Chair\'s membership');
    const moved = await HandOver<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, f.Chair.MembershipID, who.User);
    moved.PersonID = f.SparePersonIDs[1];
    await assertChangeRefused(ctx, moved, E_MEMBERSHIP, f.Chair.MembershipID, 'PersonID', f.Chair.PersonID, 'an officer moving the Chair\'s membership to another person');
    // What decides no seat is the officer's to record on any row of the committee, as the roster screen does
    const intent = await ProviderOf(ctx).GetEntityObject<mjBizAppsCommitteesMembershipEntity>(E_MEMBERSHIP, who.User);
    Assert(await intent.Load(f.Chair.MembershipID), 'an officer loads the Chair\'s membership');
    intent.RenewalIntent = 'Yes';
    await RequireSave(intent, 'an officer recording the Chair\'s renewal intent');
    await AssertNotStored(ctx, await membershipFor(ctx, who.User, f.Other.TermID, f.SparePersonIDs[1], f.RoleIDs.Member), E_MEMBERSHIP,
        `TermID = '${f.Other.TermID}' AND PersonID = '${f.SparePersonIDs[1]}'`, 'an officer adding a member to a committee they hold no seat on');
}

/** SW5: the Chair's owner seat manages the whole roster of their committee, and no other committee's. */
async function assertOwnerManagesRoster(ctx: IntegrationCheckContext): Promise<void> {
    const f = F();
    const who = f.Chair;
    const vice = await membershipFor(ctx, who.User, f.Own.TermID, f.SparePersonIDs[1], f.RoleIDs.ViceChair);
    await RequireSave(vice, 'the Chair adding a Vice Chair');
    vice.RoleID = f.RoleIDs.Member;
    await RequireSave(vice, 'the Chair changing an officer\'s role');
    await AssertNotStored(ctx, await membershipFor(ctx, who.User, f.Other.TermID, f.SparePersonIDs[0], f.RoleIDs.Member), E_MEMBERSHIP,
        `TermID = '${f.Other.TermID}' AND PersonID = '${f.SparePersonIDs[0]}'`, 'the Chair adding a member to a committee they hold no seat on');
    const elsewhere = await HandOver<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, vice.ID, who.User);
    elsewhere.TermID = f.Other.TermID;
    await assertChangeRefused(ctx, elsewhere, E_MEMBERSHIP, vice.ID, 'TermID', f.Own.TermID, 'the Chair moving a membership to a committee they hold no seat on');
}

/** SW6: after everything the user with no seat tried, and another roster change and seat sync, they hold nothing. */
async function assertNoSeatStillOutside(ctx: IntegrationCheckContext): Promise<void> {
    const f = F();
    const who = f.NoSeat;
    await AssertNotStored(ctx, await membershipFor(ctx, who.User, f.Own.TermID, who.PersonID, f.RoleIDs.Chair), E_MEMBERSHIP,
        `TermID = '${f.Own.TermID}' AND PersonID = '${who.PersonID}'`, 'a user with no seat making themselves Chair');
    const seats = await syncSeats(ctx, f.Own.CommitteeID);
    Assert(seatRoleOf(seats, who.User) == null, 'the seat sync gave the user with no seat nothing');
    const reads: [string, string][] = [
        [E_COMMITTEE, f.Own.CommitteeID], [E_MEMBERSHIP, f.Chair.MembershipID], [E_MOTION, f.Own.MotionID], [E_ARTIFACT, f.Own.ArtifactID],
    ];
    for (const [entityName, id] of reads) {
        const rows = await FindRowsAs<IDRow>(ctx, who.User, entityName, `ID = '${id}'`, ['ID']);
        Assert(rows.length === 0, `a user with no seat reads no ${entityName} row of the committee`);
    }
}

/** SW7: a seat that may not contribute, and a seat that has ended, write nothing. */
async function assertOnlyActiveContributorsWrite(ctx: IntegrationCheckContext, stamp: number): Promise<void> {
    const f = F();
    const guestText = `Seat comment SW7 guest ${stamp}`;
    await AssertNotStored(ctx, await commentFor(ctx, f.Guest, f.Own.CommitteeID, guestText), E_COMMENT, `CommentText = '${Quote(guestText)}'`, 'a guest commenting');
    const guestMotion = `Seat motion SW7 guest ${stamp}`;
    await AssertNotStored(ctx, await motionFor(ctx, f.Guest.User, f.Own.CommitteeID, f.Own.MeetingID, guestMotion), E_MOTION, `Name = '${Quote(guestMotion)}'`, 'a guest recording a motion');
    const guestGovernance = await NewRow<mjBizAppsCommitteesMeetingGovernanceEntity>(ctx, E_MEETING_GOVERNANCE, f.Guest.User);
    guestGovernance.MeetingID = f.SpareMeetingID; guestGovernance.CommitteeID = f.Own.CommitteeID;
    await AssertNotStored(ctx, guestGovernance, E_MEETING_GOVERNANCE, `MeetingID = '${f.SpareMeetingID}'`, 'a guest attaching a meeting to the committee');
    // The control: the same row saves for the Chair, so the refusals above are the seat's, not the row's
    const chairGovernance = await NewRow<mjBizAppsCommitteesMeetingGovernanceEntity>(ctx, E_MEETING_GOVERNANCE, f.Chair.User);
    chairGovernance.MeetingID = f.SpareMeetingID; chairGovernance.CommitteeID = f.Own.CommitteeID;
    await RequireSave(chairGovernance, 'the Chair attaching a meeting to the committee');
    await DeleteRow(ctx, E_MEETING_GOVERNANCE, chairGovernance.ID);

    const membership = await ProviderOf(ctx).GetEntityObject<mjBizAppsCommitteesMembershipEntity>(E_MEMBERSHIP, ctx.User);
    Assert(await membership.Load(f.Member.MembershipID), 'the member\'s membership loads');
    membership.Status = 'Ended'; membership.EndDate = UtcDay(0);
    await RequireSave(membership, 'ending the member\'s membership');
    const seats = await syncSeats(ctx, f.Own.CommitteeID);
    Assert(seatRoleOf(seats, f.Member.User) == null, 'the member\'s seat ended with their membership');
    const formerText = `Seat comment SW7 former ${stamp}`;
    await AssertNotStored(ctx, await commentFor(ctx, f.Member, f.Own.CommitteeID, formerText), E_COMMENT, `CommentText = '${Quote(formerText)}'`, 'a former member commenting');
}

/** SW8: Committees staff are not seat holders, and their direct saves do not depend on a seat. */
async function assertStaffWriteWithoutSeat(ctx: IntegrationCheckContext, stamp: number): Promise<void> {
    const f = F();
    const staff = await WithRoles(ctx, f.NoSeat.User, [...PARTICIPANT_ROLES, STAFF_ROLE]);
    const membership = await membershipFor(ctx, staff, f.Own.TermID, f.SparePersonIDs[1], f.RoleIDs.Member);
    await RequireSave(membership, 'staff with no seat adding a member');
    const added = await HandOver<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP, membership.ID, staff);
    added.RoleID = f.RoleIDs.ViceChair;
    await RequireSave(added, 'staff with no seat giving a member an officer role');
    await DeleteRow(ctx, E_MEMBERSHIP, membership.ID);
    const motion = await motionFor(ctx, staff, f.Own.CommitteeID, f.Own.MeetingID, `Seat motion SW8 ${stamp}`);
    await RequireSave(motion, 'staff with no seat recording a motion');
    await DeleteRow(ctx, E_MOTION, motion.ID);
    const comment = await commentFor(ctx, { ...f.NoSeat, User: staff }, f.Own.CommitteeID, `Seat comment SW8 ${stamp}`);
    await RequireSave(comment, 'staff with no seat commenting');
    await DeleteRow(ctx, E_COMMENT, comment.ID);
}

export const SeatHolderWritesChecks: NamedCheck[] = [
    {
        Id: 'seat-holder-writes.SW1',
        Name: 'SW1 — A user with no seat on a committee creates nothing on it: no membership (as Chair or as member), motion, minutes, document, comment or meeting governance, no seat of their own, and nobody through Committees.SetCommitteeMember',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            await assertNoSeatCreatesRefused(ctx, Date.now());
            await assertNoSeatCannotSeatThemselves(ctx);
        },
    },
    {
        Id: 'seat-holder-writes.SW2',
        Name: 'SW2 — A user with no seat changes nothing on it, also when the row is not loaded first: no membership, motion, minutes, document, comment or meeting governance',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => assertNoSeatChangesRefused(ctx),
    },
    {
        Id: 'seat-holder-writes.SW3',
        Name: 'SW3 — A member writes motions and comments on their own committee and no other, adds nobody, changes nobody\'s role, and changes only their renewal intent on their own membership',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            await assertMemberContributes(ctx, Date.now());
            await assertMemberLeavesRosterAlone(ctx);
        },
    },
    {
        Id: 'seat-holder-writes.SW4',
        Name: 'SW4 — An officer with an admin seat adds and changes ordinary members of their committee, and gives, changes and ends no officer role',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => assertOfficerManagesMembersOnly(ctx),
    },
    {
        Id: 'seat-holder-writes.SW5',
        Name: 'SW5 — The Chair, with an owner seat, adds and changes officers of their committee, and writes no membership of a committee they hold no seat on',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => assertOwnerManagesRoster(ctx),
    },
    {
        Id: 'seat-holder-writes.SW6',
        Name: 'SW6 — After a refused attempt and another seat sync, the user with no seat holds no seat and reads no committee, membership, motion or document',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => assertNoSeatStillOutside(ctx),
    },
    {
        Id: 'seat-holder-writes.SW7',
        Name: 'SW7 — A guest, whose seat may not contribute, and a member whose seat has ended write nothing on the committee',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => assertOnlyActiveContributorsWrite(ctx, Date.now()),
    },
    {
        Id: 'seat-holder-writes.SW8',
        Name: 'SW8 — Committees staff with no seat on the committee still add a member, give an officer role, record a motion and comment by a direct save',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => assertStaffWriteWithoutSeat(ctx, Date.now()),
    },
];

for (const check of SeatHolderWritesChecks) {
    IntegrationCheckRegistry.Instance.Register(check);
}
IntegrationCheckRegistry.Instance.RegisterLifecycle('seat-holder-writes', { Setup: setup, Teardown: teardown });
