/**
 * Commit COM-WORLD through typed BaseEntity subclasses and C4 Space/Tasks/Voting drivers
 * so Explorer and all integration bundles share a realistic multi-entity governance book.
 */
import type {
    MJUserApplicationEntity,
    MJUserEntity,
    MJUserRoleEntity,
} from '@memberjunction/core-entities';
import type { IntegrationCheckContext } from '@memberjunction/testing-integration/registry';
import { Assert } from '@memberjunction/testing-integration/registry';
import type {
    mjBizAppsCommonOrganizationEntity,
    mjBizAppsCommonPersonEntity,
    mjBizAppsCommonRelationshipEntity,
} from '@mj-biz-apps/common-entities';
import type {
    mjBizAppsTasksMeetingAgendaItemEntity,
    mjBizAppsTasksMeetingAttendeeEntity,
    mjBizAppsTasksMeetingEntity,
    mjBizAppsTasksMeetingLinkEntity,
    mjBizAppsTasksMeetingNoteEntity,
} from '@mj-biz-apps/tasks-entities';
import { MotionService } from '@mj-biz-apps/committees-core';
import { CommitteeSpaceServerDriver } from '@mj-biz-apps/committees-core-entities-server';
import {
    CommitteeEntityCustom,
    TermEntityCustom,
    type mjBizAppsCommitteesCommitteeEntity,
    type mjBizAppsCommitteesMeetingGovernanceEntity,
    type mjBizAppsCommitteesMembershipEntity,
    type mjBizAppsCommitteesMinuteEntity,
    type mjBizAppsCommitteesMotionEntity,
    type mjBizAppsCommitteesRoleEntity,
    type mjBizAppsCommitteesTermEntity,
    type mjBizAppsCommitteesTypeEntity,
} from '@mj-biz-apps/committees-entities';
import { VotingOpenElectionOperation } from '@mj-biz-apps/voting-entities';
import {
    COMMITTEES_ENTITY_ID,
    E_COMMITTEE,
    E_MEETING_GOVERNANCE,
    E_MEMBERSHIP,
    E_MINUTE,
    E_MJ_APPLICATION,
    E_MJ_ENTITY,
    E_MJ_ROLE,
    E_MJ_USER_APP,
    E_MOTION,
    E_ORGANIZATION,
    E_PERSON,
    E_RELATIONSHIP,
    E_RELATIONSHIP_TYPE,
    E_ROLE,
    E_TASK_AGENDA_ITEM,
    E_TASK_AGENDA_ITEM_TYPE,
    E_TASK_ATTENDEE,
    E_TASK_MEETING,
    E_TASK_MEETING_LINK,
    E_TASK_MEETING_NOTE,
    E_TERM,
    E_TYPE,
    E_USER,
    E_USER_ROLE,
    FindId,
    FindRows,
    GetTypedEntity,
    LoadById,
    ProviderOf,
    Quote,
    RequireSave,
    UpcomingWeekday,
    UtcDay,
    WORLD_MARK,
    WorldAvatarURL,
    WorldDescription,
    WorldFilter,
} from '../fixture.js';
import { SetWorld, type WorldIds } from './world.js';
import { SeedMJDocsWorld } from './load-mj-docs-world.js';

const WORLD_EMAIL = 'com-world.test';

type SeatRole = 'chair' | 'vice' | 'secretary' | 'member' | 'nonVoting';

export interface WorldUserSpec {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    key: string;
    id: string;
    mjRole: string;
    bind: 'linked-user-id' | 'user-link';
    grantCommitteeManagementApp?: boolean;
}

/**
 * Sign-in personas:
 * - marcus, priya, alex, ruth: external Space Participants linked via Person.LinkedUserID
 * - jamie: external Space Participant bound via MJ: Users.LinkedEntityID / LinkedEntityRecordID (People.LinkedUserID = null)
 * - admin: internal Committees Staff with Committee Management application access
 */
export const WORLD_USERS: ReadonlyArray<WorldUserSpec> = [
    { key: 'marcus', id: 'C0000001-0000-4000-8000-000000000001', mjRole: 'Space Participant', bind: 'linked-user-id' },
    { key: 'priya', id: 'C0000001-0000-4000-8000-000000000002', mjRole: 'Space Participant', bind: 'linked-user-id' },
    { key: 'alex', id: 'C0000001-0000-4000-8000-000000000003', mjRole: 'Space Participant', bind: 'linked-user-id' },
    { key: 'ruth', id: 'C0000001-0000-4000-8000-000000000004', mjRole: 'Space Participant', bind: 'linked-user-id' },
    { key: 'jamie', id: 'C0000001-0000-4000-8000-000000000005', mjRole: 'Space Participant', bind: 'user-link' },
    {
        key: 'admin',
        id: 'C0000001-0000-4000-8000-000000000006',
        mjRole: 'Committees Staff',
        bind: 'linked-user-id',
        grantCommitteeManagementApp: true,
    },
];

/**
 * A second organization that no world person belongs to, so the organization-scoped bundles have one
 * organization inside a user's scope and one outside it on a database with no other data.
 */
const OTHER_ORGANIZATION_NAME = 'Harbor Reading Society';

/** World people with a current relationship to the world's organization, by BizApps Common relationship type. */
const WORLD_RELATIONSHIPS: ReadonlyArray<{ key: string; type: string }> = [{ key: 'marcus', type: 'Employee' }];

export function WorldUserEmail(key: string): string {
    const person = PEOPLE.find((p) => p.key === key);
    if (!person) throw new Error(`No COM-WORLD persona "${key}".`);
    return person.email;
}

const PEOPLE: ReadonlyArray<{ key: string; first: string; last: string; title: string; email: string }> = [
    { key: 'priya', first: 'Priya', last: 'Shah', title: 'CFO', email: `priya.shah@${WORLD_EMAIL}` },
    { key: 'alex', first: 'Alex', last: 'Chen', title: 'Controller', email: `alex.chen@${WORLD_EMAIL}` },
    { key: 'marcus', first: 'Marcus', last: 'Lee', title: 'General Counsel', email: `marcus.lee@${WORLD_EMAIL}` },
    { key: 'dana', first: 'Dana', last: 'Ortiz', title: 'Internal Audit Director', email: `dana.ortiz@${WORLD_EMAIL}` },
    { key: 'jordan', first: 'Jordan', last: 'Hale', title: 'VP Membership', email: `jordan.hale@${WORLD_EMAIL}` },
    { key: 'sam', first: 'Sam', last: 'Rivera', title: 'Board Member', email: `sam.rivera@${WORLD_EMAIL}` },
    { key: 'casey', first: 'Casey', last: 'Ng', title: 'Board Member', email: `casey.ng@${WORLD_EMAIL}` },
    { key: 'riley', first: 'Riley', last: 'Brooks', title: 'Board Member', email: `riley.brooks@${WORLD_EMAIL}` },
    { key: 'morgan', first: 'Morgan', last: 'Ellis', title: 'Board Member', email: `morgan.ellis@${WORLD_EMAIL}` },
    { key: 'taylor', first: 'Taylor', last: 'Kim', title: 'Board Member', email: `taylor.kim@${WORLD_EMAIL}` },
    { key: 'jamie', first: 'Jamie', last: 'Walsh', title: 'Board Member', email: `jamie.walsh@${WORLD_EMAIL}` },
    { key: 'dev', first: 'Devon', last: 'Patel', title: 'Program Director', email: `devon.patel@${WORLD_EMAIL}` },
    { key: 'elena', first: 'Elena', last: 'Voss', title: "Children's Librarian", email: `elena.voss@${WORLD_EMAIL}` },
    { key: 'nora', first: 'Nora', last: 'Calhoun', title: 'Director', email: `nora.calhoun@${WORLD_EMAIL}` },
    { key: 'owen', first: 'Owen', last: 'Park', title: 'Trustee', email: `owen.park@${WORLD_EMAIL}` },
    { key: 'lea', first: 'Lea', last: 'Okonkwo', title: 'Trustee', email: `lea.okonkwo@${WORLD_EMAIL}` },
    { key: 'frank', first: 'Frank', last: 'Ibarra', title: 'Trustee', email: `frank.ibarra@${WORLD_EMAIL}` },
    { key: 'gita', first: 'Gita', last: 'Raman', title: 'Trustee', email: `gita.raman@${WORLD_EMAIL}` },
    { key: 'henry', first: 'Henry', last: 'Cho', title: 'Trustee', email: `henry.cho@${WORLD_EMAIL}` },
    { key: 'iris', first: 'Iris', last: 'Bennett', title: 'Trustee', email: `iris.bennett@${WORLD_EMAIL}` },
    { key: 'nico', first: 'Nico', last: 'Alvarez', title: 'Trustee', email: `nico.alvarez@${WORLD_EMAIL}` },
    { key: 'sasha', first: 'Sasha', last: 'Petrov', title: 'Trustee', email: `sasha.petrov@${WORLD_EMAIL}` },
    { key: 'quinn', first: 'Quinn', last: 'Delgado', title: 'Trustee', email: `quinn.delgado@${WORLD_EMAIL}` },
    { key: 'blake', first: 'Blake', last: 'Nguyen', title: 'Trustee', email: `blake.nguyen@${WORLD_EMAIL}` },
    { key: 'robin', first: 'Robin', last: 'Shaw', title: 'Public Health Advisor', email: `robin.shaw@${WORLD_EMAIL}` },
    { key: 'pat', first: 'Pat', last: 'Iyer', title: 'Operations Lead', email: `pat.iyer@${WORLD_EMAIL}` },
    { key: 'ruth', first: 'Ruth', last: 'Adeleke', title: 'Abstract Chair', email: `ruth.adeleke@${WORLD_EMAIL}` },
    { key: 'mina', first: 'Mina', last: 'Choi', title: 'Reviewer', email: `mina.choi@${WORLD_EMAIL}` },
    { key: 'paul', first: 'Paul', last: 'Okeke', title: 'Reviewer', email: `paul.okeke@${WORLD_EMAIL}` },
    { key: 'yara', first: 'Yara', last: 'Said', title: 'Reviewer', email: `yara.said@${WORLD_EMAIL}` },
    { key: 'theo', first: 'Theo', last: 'Brandt', title: 'Reviewer', email: `theo.brandt@${WORLD_EMAIL}` },
    { key: 'lin', first: 'Lin', last: 'Zhao', title: 'Reviewer', email: `lin.zhao@${WORLD_EMAIL}` },
    { key: 'cole', first: 'Cole', last: 'Mendez', title: 'Reviewer', email: `cole.mendez@${WORLD_EMAIL}` },
    { key: 'ada', first: 'Ada', last: 'Lovelace', title: 'Editor in Chief', email: `ada.lovelace@${WORLD_EMAIL}` },
    { key: 'alan', first: 'Alan', last: 'Turing', title: 'Faculty', email: `alan.turing@${WORLD_EMAIL}` },
    { key: 'admin', first: 'Avery', last: 'Staff', title: 'Governance Operations Administrator', email: `avery.staff@${WORLD_EMAIL}` },
];

/** July–June board windows. 11 seats each; consecutive terms overlap but are not identical. */
const BOARD_WINDOWS: ReadonlyArray<{
    key: string;
    name: string;
    startYear: number;
    status: 'Active' | 'Completed';
    seats: Array<[string, SeatRole]>;
}> = [
    {
        key: 'board2018',
        name: '2018–2020',
        startYear: 2018,
        status: 'Completed',
        seats: [
            ['sam', 'chair'], ['casey', 'member'], ['riley', 'member'], ['morgan', 'member'],
            ['taylor', 'member'], ['jamie', 'member'], ['nora', 'member'], ['owen', 'member'],
            ['lea', 'member'], ['frank', 'member'], ['gita', 'member'],
        ],
    },
    {
        key: 'board2020',
        name: '2020–2022',
        startYear: 2020,
        status: 'Completed',
        seats: [
            ['casey', 'chair'], ['sam', 'member'], ['riley', 'member'], ['morgan', 'member'],
            ['taylor', 'member'], ['jamie', 'member'], ['nora', 'member'], ['owen', 'member'],
            ['henry', 'member'], ['iris', 'member'], ['nico', 'member'],
        ],
    },
    {
        key: 'board2022',
        name: '2022–2024',
        startYear: 2022,
        status: 'Completed',
        seats: [
            ['riley', 'chair'], ['sam', 'member'], ['casey', 'member'], ['morgan', 'member'],
            ['taylor', 'member'], ['elena', 'member'], ['henry', 'member'], ['iris', 'member'],
            ['nico', 'member'], ['sasha', 'member'], ['quinn', 'member'],
        ],
    },
    {
        key: 'board2024',
        name: '2024–2026',
        startYear: 2024,
        status: 'Completed',
        seats: [
            ['morgan', 'chair'], ['sam', 'member'], ['casey', 'member'], ['riley', 'member'],
            ['elena', 'member'], ['priya', 'member'], ['sasha', 'member'], ['quinn', 'member'],
            ['blake', 'member'], ['gita', 'member'], ['jamie', 'member'],
        ],
    },
    {
        key: 'board2026',
        name: '2026–2028',
        startYear: 2026,
        status: 'Active',
        seats: [
            ['elena', 'chair'], ['casey', 'vice'], ['jamie', 'secretary'], ['sam', 'member'],
            ['riley', 'member'], ['priya', 'member'], ['blake', 'member'], ['gita', 'member'],
            ['nora', 'member'], ['alex', 'member'], ['dana', 'member'],
        ],
    },
];

function boardDates(startYear: number): { start: Date; end: Date } {
    return {
        start: new Date(Date.UTC(startYear, 6, 1)),
        end: new Date(Date.UTC(startYear + 2, 5, 30)),
    };
}

export async function LoadWorld(ctx: IntegrationCheckContext): Promise<WorldIds> {
    const orgID = await upsertOrg(ctx);
    await upsertOrganization(ctx, OTHER_ORGANIZATION_NAME);
    const people = await upsertPeople(ctx);
    const users = await upsertUsers(ctx, people);
    await upsertRelationships(ctx, orgID, people);
    const types = await loadTypes(ctx);
    const roles = await loadRoles(ctx);
    const agendaTypes = await loadParliamentaryAgendaTypes(ctx);

    const finance = await upsertCommittee(
        ctx, 'finance', 'Finance Committee', types.standing, orgID,
        'Oversees financial reporting, the annual budget, and the independent audit liaison.',
    );
    const governance = await upsertCommittee(
        ctx, 'governance', 'Governance Committee', types.standing, orgID,
        'Bylaws, conflict of interest, board composition, and officer succession.',
    );
    const audit = await upsertCommittee(
        ctx, 'audit', 'Audit Committee', types.standing, orgID,
        'Internal controls and the annual independent audit. Distinct from Finance.',
    );
    const membership = await upsertCommittee(
        ctx, 'membership', 'Membership Committee', types.standing, orgID,
        'Recruitment, onboarding, and the annual membership report.',
    );
    const program = await upsertCommittee(
        ctx, 'program', 'Program Committee', types.standing, orgID,
        'Annual conference and education calendar. Currently healthy.',
    );
    const pubs = await upsertCommittee(
        ctx, 'publications', 'Publications Workgroup', types.workgroup, orgID,
        'Newsletter and journal. Small workgroup, no open signals.',
    );
    const board = await upsertCommittee(
        ctx, 'board', 'Board of Directors', types.board, orgID,
        'Governing board. Two-year terms; eleven directors. History back to 2018.',
        new Date(Date.UTC(2018, 6, 1)),
    );

    const termFinance = await upsertTerm(ctx, finance, '2025–2026', UtcDay(-280), UtcDay(200), 'Active');
    const termGov = await upsertTerm(ctx, governance, '2025–2026', UtcDay(-280), UtcDay(42), 'Active');
    const termAudit = await upsertTerm(ctx, audit, '2025–2026', UtcDay(-280), UtcDay(200), 'Active');
    const termMem = await upsertTerm(ctx, membership, '2025–2026', UtcDay(-280), UtcDay(200), 'Active');
    const termProg = await upsertTerm(ctx, program, '2025–2026', UtcDay(-280), UtcDay(200), 'Active');
    const termPubs = await upsertTerm(ctx, pubs, '2025–2026', UtcDay(-200), UtcDay(160), 'Active');

    const mFin = await seedRoster(ctx, termFinance, people, roles, [
        ['priya', 'chair'], ['alex', 'member'], ['sam', 'member'], ['casey', 'member'],
        ['riley', 'member'], ['morgan', 'member'], ['taylor', 'member'], ['robin', 'nonVoting'],
    ], { start: UtcDay(-280) });
    const mGov = await seedRoster(ctx, termGov, people, roles, [
        ['marcus', 'chair'], ['alex', 'member'], ['jamie', 'member'], ['sam', 'member'],
        ['dana', 'member'], ['jordan', 'member'], ['priya', 'member'], ['elena', 'member'],
    ], { unansweredRenewal: ['alex', 'jamie', 'sam'], start: UtcDay(-280) });
    const mAudit = await seedRoster(ctx, termAudit, people, roles, [
        ['dana', 'chair'], ['priya', 'member'], ['marcus', 'member'], ['casey', 'member'],
        ['riley', 'member'], ['morgan', 'member'], ['taylor', 'member'],
    ], { start: UtcDay(-280) });
    await seedRoster(ctx, termMem, people, roles, [
        ['jordan', 'chair'], ['dev', 'member'], ['jamie', 'member'], ['alex', 'member'],
        ['sam', 'member'], ['casey', 'member'], ['riley', 'member'], ['morgan', 'member'],
        ['taylor', 'member'], ['elena', 'member'],
    ], { start: UtcDay(-280) });
    const mProg = await seedRoster(ctx, termProg, people, roles, [
        ['dev', 'chair'], ['jordan', 'member'], ['jamie', 'member'], ['alex', 'member'], ['elena', 'member'],
    ], { start: UtcDay(-280) });
    const mPubs = await seedRoster(ctx, termPubs, people, roles, [
        ['jamie', 'chair'], ['dev', 'member'], ['casey', 'member'], ['elena', 'member'],
    ], { start: UtcDay(-200) });

    const boardTerms: Record<string, string> = {};
    for (const window of BOARD_WINDOWS) {
        const { start, end } = boardDates(window.startYear);
        const termID = await upsertTerm(ctx, board, window.name, start, end, window.status);
        boardTerms[window.key] = termID;
        await seedRoster(ctx, termID, people, roles, window.seats, {
            start,
            end,
            status: window.status === 'Active' ? 'Active' : 'Ended',
        });
    }

    // Create pandemic active first so child terms and meetings can be created before dissolving it.
    const existingPandemicId = await FindId(ctx, E_COMMITTEE, WorldFilter('pandemic'));
    const pandemic = await upsertCommittee(
        ctx,
        'pandemic',
        'Pandemic Response Task Force',
        types.adHoc,
        orgID,
        'Stood up in March 2020 for remote operations and member safety. Two terms, then dissolved when the emergency ended.',
        new Date(Date.UTC(2020, 2, 15)),
        existingPandemicId ? 'Dissolved' : 'Active',
        existingPandemicId ? new Date(Date.UTC(2021, 11, 31)) : undefined,
    );

    const existingPan2020 = await FindId(ctx, E_TERM, `ParentID = '${pandemic}' AND Name = '2020'`);
    const existingPan2021 = await FindId(ctx, E_TERM, `ParentID = '${pandemic}' AND Name = '2021'`);
    const termPan2020 = existingPan2020
        ? existingPan2020
        : await upsertTerm(ctx, pandemic, '2020', new Date(Date.UTC(2020, 2, 15)), new Date(Date.UTC(2020, 11, 31)), 'Completed');
    const termPan2021 = existingPan2021
        ? existingPan2021
        : await upsertTerm(ctx, pandemic, '2021', new Date(Date.UTC(2021, 0, 1)), new Date(Date.UTC(2021, 11, 31)), 'Completed');

    if (!existingPan2020) {
        await seedRoster(ctx, termPan2020, people, roles, [
            ['iris', 'chair'], ['nico', 'member'], ['henry', 'member'], ['nora', 'member'],
            ['owen', 'member'], ['robin', 'member'], ['pat', 'member'],
        ], { start: new Date(Date.UTC(2020, 2, 15)), end: new Date(Date.UTC(2020, 11, 31)), status: 'Ended' });
    }
    if (!existingPan2021) {
        await seedRoster(ctx, termPan2021, people, roles, [
            ['nico', 'chair'], ['iris', 'member'], ['henry', 'member'], ['robin', 'member'],
            ['lea', 'member'], ['frank', 'member'], ['gita', 'member'],
        ], { start: new Date(Date.UTC(2021, 0, 1)), end: new Date(Date.UTC(2021, 11, 31)), status: 'Ended' });
    }

    const abstracts = await upsertCommittee(
        ctx, 'abstracts', 'Abstract Review Committee', types.standing, orgID,
        'Peer review of conference abstracts. Rotating reviewers; two-year terms.',
        new Date(Date.UTC(2023, 6, 1)),
    );
    const termAbsPrev = await upsertTerm(ctx, abstracts, '2023–2024', new Date(Date.UTC(2023, 6, 1)), new Date(Date.UTC(2024, 5, 30)), 'Completed');
    const termAbs = await upsertTerm(ctx, abstracts, '2025–2026', UtcDay(-200), UtcDay(160), 'Active');
    await seedRoster(ctx, termAbsPrev, people, roles, [
        ['ada', 'chair'], ['alan', 'member'], ['mina', 'member'], ['paul', 'member'],
        ['yara', 'member'], ['elena', 'member'],
    ], { start: new Date(Date.UTC(2023, 6, 1)), end: new Date(Date.UTC(2024, 5, 30)), status: 'Ended' });
    const mAbs = await seedRoster(ctx, termAbs, people, roles, [
        ['ruth', 'chair'], ['mina', 'member'], ['paul', 'member'], ['theo', 'member'],
        ['lin', 'member'], ['cole', 'member'], ['ada', 'member'], ['yara', 'member'],
    ], { start: UtcDay(-200) });

    // Sync Collaboration SpaceMember seats from active term memberships for all active committees
    const spaceDriver = new CommitteeSpaceServerDriver();
    for (const activeCommitteeId of [finance, governance, audit, membership, program, pubs, board, abstracts]) {
        const syncRes = await spaceDriver.SyncCommitteeSeats(activeCommitteeId, ctx.User, ProviderOf(ctx));
        Assert(
            syncRes.errors.length === 0,
            `SyncCommitteeSeats(${activeCommitteeId}) errors: ${syncRes.errors.join('; ')}`,
        );
    }

    const thu = UpcomingWeekday(4, 19, 1);
    const wed = UpcomingWeekday(3, 16, 1);
    const financePast = new Date(Date.UTC(UtcDay(-80).getUTCFullYear(), UtcDay(-80).getUTCMonth(), UtcDay(-80).getUTCDate(), 19, 0, 0));

    const meetFinPast = await upsertTasksMeeting(ctx, finance, 'finance-jun', 'Q1 close review', financePast, 90, 'Completed', 'Virtual', people.priya);
    const meetFinThu = await upsertTasksMeeting(ctx, finance, 'finance-thu', 'Q2 close', thu, 90, 'Scheduled', 'Virtual', people.priya);
    const meetAuditThu = await upsertTasksMeeting(ctx, audit, 'audit-thu', 'Internal controls walkthrough', new Date(thu.getTime() + 90 * 60_000), 75, 'Scheduled', 'Hybrid', people.dana);
    const meetMemWed = await upsertTasksMeeting(ctx, membership, 'membership-wed', 'Fall recruitment working session', wed, 60, 'Scheduled', 'Virtual', people.jordan);
    const meetGovPast = await upsertTasksMeeting(ctx, governance, 'governance-aug', 'Bylaws working session', UtcDay(-35), 90, 'Completed', 'Virtual', people.marcus);
    const meetBoardPast = await upsertTasksMeeting(ctx, board, 'board-june', 'Annual board meeting', UtcDay(-70), 180, 'Completed', 'InPerson', people.elena);
    const meetProgPostpone = await upsertTasksMeeting(ctx, program, 'program-postponed', 'Site visit dry-run', UtcDay(10), 120, 'Postponed', 'Hybrid', people.dev);
    const meetPubsCancel = await upsertTasksMeeting(ctx, pubs, 'pubs-cancelled', 'Printer walkthrough', UtcDay(-12), 60, 'Cancelled', 'InPerson', people.jamie);
    const meetAbsPast = await upsertTasksMeeting(ctx, abstracts, 'abstracts-may', 'Round 1 scoring', UtcDay(-50), 90, 'Completed', 'Virtual', people.ruth);
    const meetAbsNext = await upsertTasksMeeting(ctx, abstracts, 'abstracts-next', 'Round 2 calibration', UpcomingWeekday(2, 17, 3), 75, 'Scheduled', 'InPerson', people.ruth);
    const meetPan2020 = await upsertTasksMeeting(ctx, pandemic, 'pandemic-kickoff', 'Remote-ops kickoff', new Date(Date.UTC(2020, 3, 8, 18, 0, 0)), 60, 'Completed', 'Virtual', people.iris);
    const meetPan2021 = await upsertTasksMeeting(ctx, pandemic, 'pandemic-sunset', 'Sunset and lessons learned', new Date(Date.UTC(2021, 10, 12, 18, 0, 0)), 90, 'Completed', 'Hybrid', people.nico);
    const meetFinProgress = await upsertTasksMeeting(ctx, finance, 'finance-live', 'Budget amendment working session', UpcomingWeekday(2, 15, 1), 90, 'InProgress', 'Virtual', people.priya);

    // Dissolve pandemic after child terms and meetings have been linked
    if (!existingPandemicId) {
        const pandemicEntity = await GetTypedEntity<mjBizAppsCommitteesCommitteeEntity>(ctx, E_COMMITTEE);
        Assert(await LoadById(pandemicEntity, pandemic), 'reload pandemic committee for dissolution');
        pandemicEntity.Status = 'Dissolved';
        pandemicEntity.ClosedAt = new Date(Date.UTC(2021, 11, 31));
        await RequireSave(pandemicEntity, 'dissolve Pandemic Response Task Force');
    }

    const meetingGovernances: Record<string, string> = {
        financePast: await upsertMeetingGovernance(ctx, meetFinPast.meetingId, finance, { quorumRequired: 4, quorumMet: true, callToOrderAt: financePast, adjournedAt: new Date(financePast.getTime() + 90 * 60_000) }),
        financeThu: await upsertMeetingGovernance(ctx, meetFinThu.meetingId, finance, { quorumRequired: 4, quorumMet: null, riskBand: 'Low', riskProbability: 0.12 }),
        auditThu: await upsertMeetingGovernance(ctx, meetAuditThu.meetingId, audit, { quorumRequired: 4, quorumMet: null, hasExecutiveSession: true, riskBand: 'High', riskProbability: 0.72 }),
        membershipWed: await upsertMeetingGovernance(ctx, meetMemWed.meetingId, membership, { quorumRequired: 6, quorumMet: null, riskBand: 'Low', riskProbability: 0.15 }),
        governancePast: await upsertMeetingGovernance(ctx, meetGovPast.meetingId, governance, { quorumRequired: 5, quorumMet: true, callToOrderAt: UtcDay(-35) }),
        boardPast: await upsertMeetingGovernance(ctx, meetBoardPast.meetingId, board, { quorumRequired: 6, quorumMet: true, hasExecutiveSession: true, callToOrderAt: UtcDay(-70) }),
        programPostponed: await upsertMeetingGovernance(ctx, meetProgPostpone.meetingId, program, { quorumRequired: 3 }),
        pubsCancelled: await upsertMeetingGovernance(ctx, meetPubsCancel.meetingId, pubs, { quorumRequired: 3 }),
        abstractsPast: await upsertMeetingGovernance(ctx, meetAbsPast.meetingId, abstracts, { quorumRequired: 5, quorumMet: true }),
        abstractsNext: await upsertMeetingGovernance(ctx, meetAbsNext.meetingId, abstracts, { quorumRequired: 5 }),
        pandemicKickoff: await upsertMeetingGovernance(ctx, meetPan2020.meetingId, pandemic, { quorumRequired: 4, quorumMet: true }),
        pandemicSunset: await upsertMeetingGovernance(ctx, meetPan2021.meetingId, pandemic, { quorumRequired: 4, quorumMet: true }),
        financeLive: await upsertMeetingGovernance(ctx, meetFinProgress.meetingId, finance, { quorumRequired: 4, quorumMet: true }),
    };

    await upsertTasksAgenda(ctx, meetFinThu.meetingId, [
        { seq: 1, name: 'Call to order', typeId: agendaTypes.CALL_TO_ORDER, mins: 2 },
        { seq: 2, name: 'Roll call & quorum verification', typeId: agendaTypes.ROLL_CALL, mins: 5 },
        { seq: 3, name: 'Approve Q1 minutes', typeId: agendaTypes.APPROVAL_OF_MINUTES, mins: 5 },
        { seq: 4, name: 'Q2 close pack & cash forecast', typeId: agendaTypes.MOTION, mins: 25, presenter: people.priya },
        { seq: 5, name: 'Approve Q2 budget resolution', typeId: agendaTypes.VOTE, mins: 10, presenter: people.alex },
        { seq: 6, name: 'Adjourn', typeId: agendaTypes.ADJOURNMENT, mins: 2 },
    ]);
    await upsertTasksAgenda(ctx, meetAuditThu.meetingId, [
        { seq: 1, name: 'Call to order', typeId: agendaTypes.CALL_TO_ORDER, mins: 2 },
        { seq: 2, name: 'Control findings', typeId: agendaTypes.ACTION_ITEM, mins: 40, presenter: people.dana },
        { seq: 3, name: 'Executive session with external auditor', typeId: agendaTypes.EXECUTIVE_SESSION, mins: 20, presenter: people.dana },
        { seq: 4, name: 'Adjourn', typeId: agendaTypes.ADJOURNMENT, mins: 2 },
    ]);

    const minFinPast = await upsertMinutes(
        ctx,
        meetFinPast.meetingId,
        'Draft',
        'Finance Committee met to review Q1 close. Packet incomplete; minutes held as draft pending the chair’s signature.',
    );
    const minGovPast = await upsertMinutes(
        ctx,
        meetGovPast.meetingId,
        'Approved',
        'Governance Committee adopted the working draft of the conflict-of-interest policy for member review.',
    );
    const minAbsPast = await upsertMinutes(
        ctx,
        meetAbsPast.meetingId,
        'Approved',
        'Abstract Review adopted the double-blind scoring rubric. Calibration notes filed.',
    );
    const minPan2021 = await upsertMinutes(
        ctx,
        meetPan2021.meetingId,
        'Approved',
        'Task force voted to dissolve at year-end. Lessons learned attached.',
    );

    const auditMembers = [people.dana, people.priya, people.marcus, people.casey, people.riley, people.morgan, people.taylor];
    await upsertTasksAttendees(ctx, meetAuditThu.meetingId, auditMembers, 4);
    await upsertTasksAttendeesMix(ctx, meetAbsPast.meetingId, [
        [people.ruth, 'Present'], [people.mina, 'Present'], [people.paul, 'Excused'],
        [people.theo, 'Present'], [people.lin, 'Late'], [people.cole, 'Absent'],
        [people.ada, 'Present'], [people.yara, 'Present'],
    ]);
    await upsertTasksAttendeesMix(ctx, meetBoardPast.meetingId, [
        [people.elena, 'Present'], [people.casey, 'Present'], [people.jamie, 'Present'],
        [people.sam, 'Present'], [people.riley, 'Excused'], [people.priya, 'Present'],
        [people.blake, 'Present'], [people.gita, 'Absent'], [people.nora, 'Present'],
        [people.alex, 'LeftEarly'], [people.dana, 'Present'],
    ]);

    const noteFinPast = await upsertTasksMeetingNote(ctx, {
        meetingId: meetFinPast.meetingId,
        title: `${WORLD_MARK}: Q1 Treasury Review Notes`,
        body: '# Q1 Treasury Review\n\nCash reserve exceeded target by 4.2%. Draft minutes awaiting chair sign-off.',
        authorPersonId: people.alex,
    });
    const noteGovPast = await upsertTasksMeetingNote(ctx, {
        meetingId: meetGovPast.meetingId,
        title: `${WORLD_MARK}: Bylaws Working Session Notes`,
        body: '# Bylaws Session\n\nConflict-of-interest updates advanced to electronic ballot.',
        authorPersonId: people.marcus,
    });

    const govMotionId = await upsertMotion(
        ctx,
        governance,
        mGov.marcus,
        mGov.priya,
        'Adopt revised conflict-of-interest policy',
        'Between-meeting ballot. Seals this week. Policy circulated after the August working session.',
        'Pending',
    );
    const govElectionId = await ensureOpenElectionForMotion(ctx, govMotionId, governance, termGov);

    const finMotionId = await upsertMotion(
        ctx,
        finance,
        mFin.priya,
        mFin.alex,
        'Approve FY27 budget amendment',
        'Closed e-ballot. Simple majority. Split result.',
        'Passed',
        meetFinPast.meetingId,
        { yes: 5, no: 1, abstain: 1, summary: 'Passed 5-1-1 (simple majority).' },
    );
    const absMotionId = await upsertMotion(
        ctx,
        abstracts,
        mAbs.ruth,
        mAbs.ada,
        'Adopt double-blind scoring rubric',
        'Unanimous threshold. Closed.',
        'Passed',
        meetAbsPast.meetingId,
        { yes: 8, no: 0, abstain: 0, summary: 'Passed 8-0-0 (unanimous).' },
    );
    const failMotionId = await upsertMotion(
        ctx,
        audit,
        mAudit.dana,
        mAudit.priya,
        'Engage a second external auditor this cycle',
        'Two-thirds threshold. Did not carry.',
        'Failed',
        undefined,
        { yes: 2, no: 4, abstain: 1, summary: 'Failed 2-4-1 (two-thirds threshold).' },
    );
    const pubsMotionId = await upsertMotion(
        ctx,
        pubs,
        mPubs.jamie,
        mPubs.dev,
        'Retire the print newsletter',
        'Withdrawn after member feedback; no ballot.',
        'Withdrawn',
    );
    const progMotionId = await upsertMotion(
        ctx,
        program,
        mProg.dev,
        mProg.jordan,
        'Move the 2027 conference to a hybrid venue',
        'Tabled until site-visit data is in.',
        'Tabled',
    );

    const committeesMap: Record<string, string> = {
        finance,
        governance,
        audit,
        membership,
        program,
        publications: pubs,
        board,
        pandemic,
        abstracts,
    };
    const meetingsMap: Record<string, string> = {
        financePast: meetFinPast.meetingId,
        financeThu: meetFinThu.meetingId,
        auditThu: meetAuditThu.meetingId,
        membershipWed: meetMemWed.meetingId,
        governancePast: meetGovPast.meetingId,
        boardPast: meetBoardPast.meetingId,
        programPostponed: meetProgPostpone.meetingId,
        pubsCancelled: meetPubsCancel.meetingId,
        abstractsPast: meetAbsPast.meetingId,
        abstractsNext: meetAbsNext.meetingId,
        pandemicKickoff: meetPan2020.meetingId,
        pandemicSunset: meetPan2021.meetingId,
        financeLive: meetFinProgress.meetingId,
    };

    const mjDocs = await SeedMJDocsWorld(ctx, {
        Committees: committeesMap,
        Meetings: meetingsMap,
        People: people,
        LegacyMinutes: {
            financePastLegacy: minFinPast,
            governancePastLegacy: minGovPast,
            abstractsPastLegacy: minAbsPast,
            pandemicSunsetLegacy: minPan2021,
        },
    });

    const world: WorldIds = {
        OrganizationID: orgID,
        People: people,
        Users: users,
        Roles: roles,
        Types: types,
        Committees: committeesMap,
        Terms: {
            finance: termFinance,
            governance: termGov,
            audit: termAudit,
            membership: termMem,
            program: termProg,
            publications: termPubs,
            pandemic2020: termPan2020,
            pandemic2021: termPan2021,
            abstractsPrev: termAbsPrev,
            abstracts: termAbs,
            ...boardTerms,
        },
        Meetings: meetingsMap,
        MeetingGovernances: meetingGovernances,
        Motions: {
            governanceOpen: govMotionId,
            financePassed: finMotionId,
            abstractsPassed: absMotionId,
            auditFailed: failMotionId,
            pubsWithdrawn: pubsMotionId,
            programTabled: progMotionId,
        },
        Elections: {
            governanceOpen: govElectionId,
        },
        Minutes: mjDocs.Minutes,
        Artifacts: mjDocs.Artifacts,
        MJArtifacts: mjDocs.MJArtifacts,
        MJArtifactVersions: mjDocs.MJArtifactVersions,
        MeetingNotes: {
            financePast: noteFinPast,
            governancePast: noteGovPast,
        },
    };
    SetWorld(world);
    return world;
}

async function upsertOrg(ctx: IntegrationCheckContext): Promise<string> {
    return upsertOrganization(ctx, 'Blue Cypress Press');
}

async function upsertOrganization(ctx: IntegrationCheckContext, name: string): Promise<string> {
    const existing = await FindId(ctx, E_ORGANIZATION, `Name = '${Quote(name)}'`);
    if (existing) return existing;
    const org = await GetTypedEntity<mjBizAppsCommonOrganizationEntity>(ctx, E_ORGANIZATION);
    org.NewRecord();
    org.Name = name;
    org.Status = 'Active';
    await RequireSave(org, name);
    return org.ID;
}

/** Gives each person in {@link WORLD_RELATIONSHIPS} a current relationship to the world's organization. */
async function upsertRelationships(ctx: IntegrationCheckContext, orgID: string, people: Record<string, string>): Promise<void> {
    for (const spec of WORLD_RELATIONSHIPS) {
        const personID = people[spec.key];
        Assert(!!personID, `person ${spec.key}`);
        const typeID = await FindId(ctx, E_RELATIONSHIP_TYPE, `Name = '${Quote(spec.type)}'`);
        Assert(!!typeID, `BizApps Common relationship type ${spec.type}`);
        const existing = await FindId(
            ctx,
            E_RELATIONSHIP,
            `FromPersonID = '${personID}' AND ToOrganizationID = '${orgID}' AND RelationshipTypeID = '${typeID}'`,
        );
        const relationship = await GetTypedEntity<mjBizAppsCommonRelationshipEntity>(ctx, E_RELATIONSHIP);
        if (existing) {
            Assert(await LoadById(relationship, existing), `load relationship ${spec.key}`);
        } else {
            relationship.NewRecord();
            relationship.FromPersonID = personID;
            relationship.ToOrganizationID = orgID;
            relationship.RelationshipTypeID = typeID!;
        }
        relationship.Status = 'Active';
        relationship.EndDate = null;
        await RequireSave(relationship, `relationship ${spec.key} ${spec.type}`);
    }
}

async function upsertPeople(ctx: IntegrationCheckContext): Promise<Record<string, string>> {
    const ids: Record<string, string> = {};
    for (const p of PEOPLE) {
        const existing =
            (await FindId(ctx, E_PERSON, `Email = '${Quote(p.email)}'`)) ??
            (await FindId(ctx, E_PERSON, `FirstName = '${Quote(p.first)}' AND LastName = '${Quote(p.last)}'`));
        const person = await GetTypedEntity<mjBizAppsCommonPersonEntity>(ctx, E_PERSON);
        if (existing) {
            Assert(await LoadById(person, existing), `load person ${p.first} ${p.last}`);
        } else {
            person.NewRecord();
            person.FirstName = p.first;
            person.LastName = p.last;
        }
        person.Title = p.title;
        const currentEmail = (person.Email ?? '').trim();
        if (!currentEmail) {
            person.Email = p.email;
        }
        const email = currentEmail || p.email;
        person.PhotoURL = WorldAvatarURL(email);
        person.Status = 'Active';
        await RequireSave(person, `${p.first} ${p.last}`);
        ids[p.key] = person.ID;
    }
    return ids;
}

async function upsertUsers(ctx: IntegrationCheckContext, people: Record<string, string>): Promise<Record<string, string>> {
    const ids: Record<string, string> = {};
    for (const spec of WORLD_USERS) {
        const persona = PEOPLE.find((p) => p.key === spec.key);
        Assert(!!persona, `persona ${spec.key}`);
        const user = await GetTypedEntity<MJUserEntity>(ctx, E_USER);
        const existing =
            (await FindId(ctx, E_USER, `ID = '${spec.id}'`)) ??
            (await FindId(ctx, E_USER, `Email = '${Quote(persona!.email)}'`));
        if (existing) {
            Assert(await LoadById(user, existing), `load user ${spec.key}`);
        } else {
            user.NewRecord();
            user.ID = spec.id;
            user.Email = persona!.email;
            user.Type = 'User';
        }
        user.Name = `${persona!.first} ${persona!.last}`;
        user.FirstName = persona!.first;
        user.LastName = persona!.last;
        user.IsActive = true;
        if (spec.bind === 'user-link') {
            user.LinkedRecordType = 'Other';
            user.LinkedEntityID = await peopleEntityID(ctx);
            user.LinkedEntityRecordID = people[spec.key];
        }
        await RequireSave(user, `user ${spec.key}`);
        const userID = user.ID;
        await grantRole(ctx, userID, spec.mjRole);
        await grantRole(ctx, userID, 'UI');
        if (spec.grantCommitteeManagementApp) {
            await grantApplication(ctx, userID, 'Committee Management');
        }
        await linkPerson(ctx, people[spec.key], spec.bind === 'linked-user-id' ? userID : null);
        ids[spec.key] = userID;
    }
    return ids;
}

async function grantRole(ctx: IntegrationCheckContext, userID: string, roleName: string): Promise<void> {
    const roleID = await FindId(ctx, E_MJ_ROLE, `Name = '${Quote(roleName)}'`);
    Assert(!!roleID, `MemberJunction role ${roleName} exists (push the metadata first)`);
    if (await FindId(ctx, E_USER_ROLE, `UserID = '${userID}' AND RoleID = '${roleID}'`)) return;
    const link = await GetTypedEntity<MJUserRoleEntity>(ctx, E_USER_ROLE);
    link.NewRecord();
    link.UserID = userID;
    link.RoleID = roleID!;
    await RequireSave(link, `role ${roleName} for ${userID}`);
}

async function grantApplication(ctx: IntegrationCheckContext, userID: string, appName: string): Promise<void> {
    const appID = await FindId(ctx, E_MJ_APPLICATION, `Name = '${Quote(appName)}'`);
    if (!appID) return;
    if (await FindId(ctx, E_MJ_USER_APP, `UserID = '${userID}' AND ApplicationID = '${appID}'`)) return;
    const userApp = await GetTypedEntity<MJUserApplicationEntity>(ctx, E_MJ_USER_APP);
    userApp.NewRecord();
    userApp.UserID = userID;
    userApp.ApplicationID = appID;
    userApp.Sequence = 10;
    userApp.IsActive = true;
    await RequireSave(userApp, `user app ${appName} for ${userID}`);
}

async function linkPerson(ctx: IntegrationCheckContext, personID: string, userID: string | null): Promise<void> {
    const person = await GetTypedEntity<mjBizAppsCommonPersonEntity>(ctx, E_PERSON);
    Assert(await LoadById(person, personID), `load person ${personID}`);
    const current = (person.LinkedUserID ?? '').toLowerCase();
    if (current === (userID ?? '').toLowerCase()) return;
    person.LinkedUserID = userID;
    await RequireSave(person, `link person ${personID}`);
}

async function peopleEntityID(ctx: IntegrationCheckContext): Promise<string> {
    const id = await FindId(ctx, E_MJ_ENTITY, `Name = '${Quote(E_PERSON)}'`);
    Assert(!!id, 'the People entity is in the metadata');
    return id;
}

async function loadTypes(ctx: IntegrationCheckContext): Promise<Record<string, string>> {
    const wanted = [
        { key: 'standing', name: 'Standing Committee' },
        { key: 'adHoc', name: 'Ad Hoc Committee' },
        { key: 'workgroup', name: 'Workgroup' },
        { key: 'board', name: 'Board of Directors' },
    ];
    const ids: Record<string, string> = {};
    for (const t of wanted) {
        const existing = await FindId(ctx, E_TYPE, `Name = '${Quote(t.name)}'`);
        const row = await GetTypedEntity<mjBizAppsCommitteesTypeEntity>(ctx, E_TYPE);
        if (existing) {
            Assert(await LoadById(row, existing), `load ${E_TYPE} ${t.name}`);
        } else {
            row.NewRecord();
        }
        row.Name = t.name;
        await RequireSave(row, `${E_TYPE} ${t.name}`);
        ids[t.key] = row.ID;
    }
    return ids;
}

async function loadRoles(ctx: IntegrationCheckContext): Promise<Record<string, string>> {
    const wanted: Array<{ key: SeatRole; name: string; officer: boolean; voting: boolean; seq: number }> = [
        { key: 'chair', name: 'Chair', officer: true, voting: true, seq: 10 },
        { key: 'vice', name: 'Vice Chair', officer: true, voting: true, seq: 20 },
        { key: 'secretary', name: 'Secretary', officer: true, voting: true, seq: 30 },
        { key: 'member', name: 'Member', officer: false, voting: true, seq: 100 },
        { key: 'nonVoting', name: 'Non-Voting Member', officer: false, voting: false, seq: 200 },
    ];
    const ids: Record<string, string> = {};
    for (const r of wanted) {
        const existing = await FindId(ctx, E_ROLE, `Name = '${Quote(r.name)}'`);
        const row = await GetTypedEntity<mjBizAppsCommitteesRoleEntity>(ctx, E_ROLE);
        if (existing) {
            Assert(await LoadById(row, existing), `load ${E_ROLE} ${r.name}`);
        } else {
            row.NewRecord();
        }
        row.Name = r.name;
        row.IsOfficer = r.officer;
        row.IsVotingRole = r.voting;
        row.Sequence = r.seq;
        await RequireSave(row, `${E_ROLE} ${r.name}`);
        ids[r.key] = row.ID;
    }
    return ids;
}

async function loadParliamentaryAgendaTypes(
    ctx: IntegrationCheckContext,
): Promise<Record<string, string>> {
    const rows = await FindRows<{ ID: string; Code: string }>(
        ctx,
        E_TASK_AGENDA_ITEM_TYPE,
        '',
        ['ID', 'Code'],
    );
    const map: Record<string, string> = {};
    for (const row of rows) {
        if (row.Code) {
            map[row.Code] = row.ID;
        }
    }
    return map;
}

async function upsertCommittee(
    ctx: IntegrationCheckContext,
    key: string,
    name: string,
    typeID: string,
    orgID: string,
    rest: string,
    formation?: Date,
    status: mjBizAppsCommitteesCommitteeEntity['Status'] = 'Active',
    dissolution?: Date,
): Promise<string> {
    const desc = WorldDescription(key, rest);
    const existing = await FindId(ctx, E_COMMITTEE, WorldFilter(key));
    const row = await GetTypedEntity<mjBizAppsCommitteesCommitteeEntity>(ctx, E_COMMITTEE);
    if (existing) {
        Assert(await LoadById(row, existing), `could not load committee ${key}`);
    } else {
        row.NewRecord();
        row.SpaceTypeID = CommitteeEntityCustom.SPACE_TYPE_ID;
        row.InheritsMembership = false;
        row.OwnerID = ctx.User.ID;
    }
    row.Name = name;
    row.TypeID = typeID;
    row.OrganizationID = orgID;
    row.Description = desc;
    row.Status = status;
    row.IsPublic = true;
    row.StartedAt = formation ?? UtcDay(-800);
    row.ClosedAt = dissolution ?? null;
    row.MissionStatement = rest;
    await RequireSave(row, name);
    return row.ID;
}

async function upsertTerm(
    ctx: IntegrationCheckContext,
    committeeID: string,
    name: string,
    start: Date,
    end: Date,
    status: mjBizAppsCommitteesTermEntity['Status'],
): Promise<string> {
    const existing = await FindId(ctx, E_TERM, `ParentID = '${committeeID}' AND Name = '${Quote(name)}'`);
    const row = await GetTypedEntity<mjBizAppsCommitteesTermEntity>(ctx, E_TERM);
    if (existing) {
        Assert(await LoadById(row, existing), `could not load term ${name}`);
    } else {
        row.NewRecord();
        row.SpaceTypeID = TermEntityCustom.SPACE_TYPE_ID;
        row.InheritsMembership = true;
        row.OwnerID = ctx.User.ID;
        row.ParentID = committeeID;
        row.Name = name;
    }
    row.StartedAt = start;
    row.PlannedCloseAt = end;
    row.Status = status;
    if (status === 'Completed' && !row.ClosedAt) {
        row.ClosedAt = end;
    }
    await RequireSave(row, `term ${name}`);
    return row.ID;
}

async function seedRoster(
    ctx: IntegrationCheckContext,
    termID: string,
    people: Record<string, string>,
    roles: Record<string, string>,
    seats: Array<[string, SeatRole]>,
    opts?: {
        unansweredRenewal?: string[];
        start?: Date;
        end?: Date;
        status?: mjBizAppsCommitteesMembershipEntity['Status'];
    },
): Promise<Record<string, string>> {
    const memberships: Record<string, string> = {};
    const unanswered = new Set(opts?.unansweredRenewal ?? []);
    const status = opts?.status ?? 'Active';
    for (const [personKey, roleKey] of seats) {
        const personID = people[personKey];
        Assert(!!personID, `roster person ${personKey} missing`);
        const roleID = roles[roleKey];
        Assert(!!roleID, `role ${roleKey} missing`);
        const existing = await FindId(ctx, E_MEMBERSHIP, `TermID = '${termID}' AND PersonID = '${personID}'`);
        const row = await GetTypedEntity<mjBizAppsCommitteesMembershipEntity>(ctx, E_MEMBERSHIP);
        if (existing) {
            Assert(await LoadById(row, existing), `could not load membership ${personKey}`);
        } else {
            row.NewRecord();
            row.TermID = termID;
            row.PersonID = personID;
        }
        row.RoleID = roleID;
        row.StartDate = opts?.start ?? UtcDay(-280);
        row.EndDate = opts?.end ?? null;
        row.Status = status;
        if (status === 'Ended' && !row.EndReason) {
            row.EndReason = 'Term completed';
        }
        if (!unanswered.has(personKey)) {
            row.RenewalIntent = status === 'Ended' ? 'No' : 'Yes';
        } else {
            row.RenewalIntent = null;
        }
        await RequireSave(row, `membership ${personKey}`);
        memberships[personKey] = row.ID;
    }
    return memberships;
}

async function upsertTasksMeeting(
    ctx: IntegrationCheckContext,
    committeeID: string,
    key: string,
    name: string,
    start: Date,
    durationMin: number,
    status: mjBizAppsTasksMeetingEntity['Status'],
    location: mjBizAppsTasksMeetingEntity['LocationType'],
    organizerPersonId: string,
): Promise<{ meetingId: string; linkId: string }> {
    const desc = WorldDescription(key, name);
    const existingId = await FindId(
        ctx,
        E_TASK_MEETING,
        `Description LIKE '${Quote(`COM-WORLD:${key}`)}%'`,
    );
    const row = await GetTypedEntity<mjBizAppsTasksMeetingEntity>(ctx, E_TASK_MEETING);
    if (existingId) {
        Assert(await LoadById(row, existingId), `could not load Tasks meeting ${key}`);
    } else {
        row.NewRecord();
    }
    row.Name = name;
    row.Description = desc;
    row.StartsAt = start;
    row.EndsAt = new Date(start.getTime() + durationMin * 60_000);
    row.TimeZone = 'America/New_York';
    row.LocationType = location;
    row.Status = status;
    row.OrganizerPersonID = organizerPersonId;
    row.Visibility = 'Standard';
    if (location !== 'InPerson') {
        row.VideoJoinURL = 'https://example.test/zoom/com-world';
    } else {
        row.Location = 'Blue Cypress Press, Board Room';
    }
    await RequireSave(row, `Tasks meeting ${name}`);

    const existingLinkId = await FindId(
        ctx,
        E_TASK_MEETING_LINK,
        `MeetingID = '${row.ID}' AND EntityID = '${COMMITTEES_ENTITY_ID}' AND RecordID = '${committeeID}'`,
    );
    let linkId = existingLinkId;
    if (!linkId) {
        const link = await GetTypedEntity<mjBizAppsTasksMeetingLinkEntity>(ctx, E_TASK_MEETING_LINK);
        link.NewRecord();
        link.MeetingID = row.ID;
        link.EntityID = COMMITTEES_ENTITY_ID;
        link.RecordID = committeeID;
        link.Description = `${WORLD_MARK}:${key} committee meeting link`;
        await RequireSave(link, `MeetingLink ${name}`);
        linkId = link.ID;
    }

    return { meetingId: row.ID, linkId };
}

async function upsertMeetingGovernance(
    ctx: IntegrationCheckContext,
    meetingId: string,
    committeeId: string,
    opts?: {
        quorumRequired?: number;
        quorumMet?: boolean | null;
        callToOrderAt?: Date | null;
        adjournedAt?: Date | null;
        hasExecutiveSession?: boolean;
        riskBand?: mjBizAppsCommitteesMeetingGovernanceEntity['PredictedQuorumRiskBand'];
        riskProbability?: number | null;
    },
): Promise<string> {
    const existing = await FindId(ctx, E_MEETING_GOVERNANCE, `MeetingID = '${meetingId}'`);
    const gov = await GetTypedEntity<mjBizAppsCommitteesMeetingGovernanceEntity>(ctx, E_MEETING_GOVERNANCE);
    if (existing) {
        Assert(await LoadById(gov, existing), `load MeetingGovernance ${meetingId}`);
    } else {
        gov.NewRecord();
        gov.MeetingID = meetingId;
    }
    gov.CommitteeID = committeeId;
    gov.QuorumRequired = opts?.quorumRequired ?? null;
    gov.QuorumMet = opts?.quorumMet ?? null;
    gov.CallToOrderAt = opts?.callToOrderAt ?? null;
    gov.AdjournedAt = opts?.adjournedAt ?? null;
    gov.HasExecutiveSession = opts?.hasExecutiveSession ?? false;
    gov.PredictedQuorumRiskBand = opts?.riskBand ?? null;
    gov.PredictedQuorumRiskProbability = opts?.riskProbability ?? null;
    gov.PredictedQuorumRiskScoredAt = opts?.riskBand ? new Date() : null;
    await RequireSave(gov, `MeetingGovernance ${meetingId}`);
    return gov.ID;
}

async function upsertTasksAgenda(
    ctx: IntegrationCheckContext,
    meetingID: string,
    items: Array<{ seq: number; name: string; typeId?: string; mins: number; presenter?: string }>,
): Promise<void> {
    for (const item of items) {
        const existing = await FindId(ctx, E_TASK_AGENDA_ITEM, `MeetingID = '${meetingID}' AND Sequence = ${item.seq}`);
        const row = await GetTypedEntity<mjBizAppsTasksMeetingAgendaItemEntity>(ctx, E_TASK_AGENDA_ITEM);
        if (existing) {
            Assert(await LoadById(row, existing), `agenda ${item.seq}`);
        } else {
            row.NewRecord();
            row.MeetingID = meetingID;
            row.Sequence = item.seq;
        }
        row.Name = item.name;
        row.TypeID = item.typeId ?? null;
        row.DurationMinutes = item.mins;
        row.Status = 'Planned';
        if (item.presenter) row.PresenterPersonID = item.presenter;
        await RequireSave(row, `agenda ${item.name}`);
    }
}

async function upsertMinutes(
    ctx: IntegrationCheckContext,
    meetingID: string,
    status: mjBizAppsCommitteesMinuteEntity['ApprovalStatus'],
    content: string,
): Promise<string> {
    const existing = await FindId(ctx, E_MINUTE, `MeetingID = '${meetingID}'`);
    const row = await GetTypedEntity<mjBizAppsCommitteesMinuteEntity>(ctx, E_MINUTE);
    if (existing) {
        Assert(await LoadById(row, existing), 'minutes');
    } else {
        row.NewRecord();
        row.MeetingID = meetingID;
    }
    row.ApprovalStatus = status;
    row.Content = content;
    if (status === 'Approved') {
        row.ApprovedAt = UtcDay(-30);
    }
    await RequireSave(row, 'minutes');
    return row.ID;
}

async function upsertTasksAttendees(
    ctx: IntegrationCheckContext,
    meetingID: string,
    personIDs: string[],
    acceptedCount: number,
): Promise<void> {
    for (let i = 0; i < personIDs.length; i++) {
        const personID = personIDs[i];
        const existing = await FindId(ctx, E_TASK_ATTENDEE, `MeetingID = '${meetingID}' AND PersonID = '${personID}'`);
        const row = await GetTypedEntity<mjBizAppsTasksMeetingAttendeeEntity>(ctx, E_TASK_ATTENDEE);
        if (existing) {
            Assert(await LoadById(row, existing), 'attendee');
        } else {
            row.NewRecord();
            row.MeetingID = meetingID;
            row.PersonID = personID;
        }
        row.Role = i === 0 ? 'Organizer' : 'Required';
        row.ResponseStatus = i < acceptedCount ? 'Accepted' : 'Declined';
        row.AttendanceStatus = i < acceptedCount ? 'Unknown' : 'Absent';
        await RequireSave(row, 'attendee');
    }
}

async function upsertTasksAttendeesMix(
    ctx: IntegrationCheckContext,
    meetingID: string,
    rows: Array<[string, mjBizAppsTasksMeetingAttendeeEntity['AttendanceStatus']]>,
): Promise<void> {
    for (let i = 0; i < rows.length; i++) {
        const [personID, status] = rows[i];
        const existing = await FindId(ctx, E_TASK_ATTENDEE, `MeetingID = '${meetingID}' AND PersonID = '${personID}'`);
        const row = await GetTypedEntity<mjBizAppsTasksMeetingAttendeeEntity>(ctx, E_TASK_ATTENDEE);
        if (existing) {
            Assert(await LoadById(row, existing), 'attendee mix');
        } else {
            row.NewRecord();
            row.MeetingID = meetingID;
            row.PersonID = personID;
        }
        row.Role = i === 0 ? 'Organizer' : 'Required';
        row.ResponseStatus = status === 'Absent' ? 'Declined' : 'Accepted';
        row.AttendanceStatus = status;
        await RequireSave(row, 'attendee mix');
    }
}

async function upsertTasksMeetingNote(
    ctx: IntegrationCheckContext,
    params: {
        meetingId: string;
        title: string;
        body: string;
        authorPersonId: string;
    },
): Promise<string> {
    const existing = await FindId(
        ctx,
        E_TASK_MEETING_NOTE,
        `MeetingID = '${params.meetingId}' AND Title = '${Quote(params.title)}'`,
    );
    const note = await GetTypedEntity<mjBizAppsTasksMeetingNoteEntity>(ctx, E_TASK_MEETING_NOTE);
    if (existing) {
        Assert(await LoadById(note, existing), `load MeetingNote ${params.title}`);
    } else {
        note.NewRecord();
        note.MeetingID = params.meetingId;
    }
    note.Kind = 'Summary';
    note.Title = params.title;
    note.Body = params.body;
    note.Source = 'Manual';
    note.Status = 'Final';
    note.AuthorPersonID = params.authorPersonId;
    await RequireSave(note, `MeetingNote ${params.title}`);
    return note.ID;
}

async function upsertMotion(
    ctx: IntegrationCheckContext,
    committeeID: string,
    movedBy: string,
    secondedBy: string,
    name: string,
    description: string,
    result: mjBizAppsCommitteesMotionEntity['Result'] = 'Pending',
    meetingID?: string,
    tally?: { yes: number; no: number; abstain: number; summary: string },
): Promise<string> {
    const existing = await FindId(ctx, E_MOTION, `Name = '${Quote(name)}'`);
    const row = await GetTypedEntity<mjBizAppsCommitteesMotionEntity>(ctx, E_MOTION);
    if (existing) {
        Assert(await LoadById(row, existing), name);
    } else {
        row.NewRecord();
    }
    row.Name = name;
    row.Description = description;
    row.CommitteeID = committeeID;
    row.MeetingID = meetingID ?? null;
    row.Sequence = 1;
    row.MovedByMembershipID = movedBy;
    row.SecondedByMembershipID = secondedBy;
    row.Result = result;
    if (tally) {
        row.YesCount = tally.yes;
        row.NoCount = tally.no;
        row.AbstainCount = tally.abstain;
        row.ResultSummary = tally.summary;
    }
    await RequireSave(row, name);
    return row.ID;
}

async function ensureOpenElectionForMotion(
    ctx: IntegrationCheckContext,
    motionId: string,
    committeeId: string,
    termId: string,
): Promise<string> {
    const motion = await GetTypedEntity<mjBizAppsCommitteesMotionEntity>(ctx, E_MOTION);
    Assert(await LoadById(motion, motionId), `load motion ${motionId}`);

    let electionId = motion.VotingElectionID;
    if (!electionId) {
        const launchRes = await new MotionService().LaunchMotionVote(
            {
                MotionID: motionId,
                CommitteeID: committeeId,
                TermID: termId,
                ElectionTypeCode: 'motion',
                SecrecyMode: 'Confidential',
                Threshold: 'Majority',
                ClosesAt: UpcomingWeekday(5, 21, 1).toISOString(),
            },
            ctx.User,
            ProviderOf(ctx),
        );
        Assert(launchRes.Success && !!launchRes.ElectionID, `LaunchMotionVote failed: ${launchRes.ErrorMessage ?? ''}`);
        electionId = launchRes.ElectionID!;
    }

    const openRes = await new VotingOpenElectionOperation().Execute(
        { ElectionID: electionId },
        { provider: ProviderOf(ctx), user: ctx.User },
    );
    // Allow already-Open elections on idempotent re-run
    if (!openRes.Success || !openRes.Output?.Success) {
        const msg = openRes.Output?.Message ?? openRes.ErrorMessage ?? '';
        Assert(
            msg.toLowerCase().includes('open') || msg.toLowerCase().includes('transition'),
            `OpenElection failed unexpectedly: ${msg}`,
        );
    }
    return electionId;
}
