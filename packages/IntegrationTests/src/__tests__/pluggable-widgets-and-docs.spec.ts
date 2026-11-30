import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
    process.env.DB_DATABASE = process.env.DB_DATABASE || 'vitest_unit_placeholder';
    process.env.DB_USERNAME = process.env.DB_USERNAME || 'vitest_unit_placeholder';
    process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'vitest_unit_placeholder';
});

vi.mock('@memberjunction/server', () => ({
    BaseServerMiddleware: class BaseServerMiddleware {},
    configInfo: {},
}));
vi.mock('@mj-biz-apps/tasks-server', () => ({
    LoadBizAppsTasksServer: (): void => {},
}));
vi.mock('@mj-biz-apps/collaboration-server', () => ({
    LoadBizAppsCollaborationServer: (): void => {},
}));
vi.mock('@mj-biz-apps/voting-server', () => ({
    LoadBizAppsVotingServer: (): void => {},
}));

import {
    type EntityInfo,
    type EntityUserPermissionInfo,
    type IMetadataProvider,
    type RunViewParams,
    type UserInfo,
} from '@memberjunction/core';
import type { IntegrationCheckContext } from '@memberjunction/testing-integration/registry';
import {
    E_MEETING_GOVERNANCE,
    E_MOTION,
    E_TASK_MEETING,
    E_USER,
    E_USER_ROLE,
} from '../entity-names.js';
import { PluggableWidgetsChecks } from '../checks/pluggable-widgets.checks.js';
import { SetWorld } from '../world/world.js';

const REPO_ROOT = resolve(__dirname, '../../../..');
const ANGULAR_README = resolve(REPO_ROOT, 'packages/Angular/README.md');
const WIDGETS_DOC = resolve(REPO_ROOT, 'docs/WIDGETS.md');
const UPCOMING_WIDGET_TS = resolve(
    REPO_ROOT,
    'packages/Angular/src/lib/widgets/committees-upcoming-meetings-widget.component.ts',
);
const OPEN_MOTIONS_WIDGET_TS = resolve(
    REPO_ROOT,
    'packages/Angular/src/lib/widgets/committees-open-motions-widget.component.ts',
);

interface SeedMeetingRecord {
    ID: string;
    Name: string;
    StartsAt: Date;
    EndsAt: Date;
    TimeZone: string;
    Status: string;
    LocationType: string;
    Location: string | null;
    VideoJoinURL: string | null;
    Type: string | null;
}

interface SeedMotionRecord {
    ID: string;
    Name: string;
    CommitteeID: string;
    Committee: string;
    MeetingID: string | null;
    Meeting: string | null;
    VotingElectionID: string | null;
    Result: string;
    YesCount: number;
    NoCount: number;
    AbstainCount: number;
    __mj_CreatedAt: Date;
}

interface SeedGovernanceRecord {
    ID: string;
    CommitteeID: string;
    MeetingID: string;
}

function extractConstStringArray(source: string, constName: string): string[] {
    const match = source.match(new RegExp(`export const ${constName}[^=]*=\\s*\\[([\\s\\S]*?)\\];`));
    if (!match) {
        throw new Error(`Could not extract array constant ${constName}`);
    }
    return [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

function createSeededMultiCommitteeProvider(): IMetadataProvider {
    const now = Date.now();
    const hour = 3_600_000;
    const day = 86_400_000;

    const committees = {
        finance: '10000000-0000-4000-8000-000000000001',
        governance: '10000000-0000-4000-8000-000000000002',
        audit: '10000000-0000-4000-8000-000000000003',
        membership: '10000000-0000-4000-8000-000000000004',
        program: '10000000-0000-4000-8000-000000000005',
        publications: '10000000-0000-4000-8000-000000000006',
        board: '10000000-0000-4000-8000-000000000007',
        pandemic: '10000000-0000-4000-8000-000000000008',
        abstracts: '10000000-0000-4000-8000-000000000009',
    };

    const meetingsIds = {
        financePast: '20000000-0000-4000-8000-000000000001',
        financeThu: '20000000-0000-4000-8000-000000000002',
        auditThu: '20000000-0000-4000-8000-000000000003',
        membershipWed: '20000000-0000-4000-8000-000000000004',
        governancePast: '20000000-0000-4000-8000-000000000005',
        boardPast: '20000000-0000-4000-8000-000000000006',
        programPostponed: '20000000-0000-4000-8000-000000000007',
        pubsCancelled: '20000000-0000-4000-8000-000000000008',
        abstractsPast: '20000000-0000-4000-8000-000000000009',
        abstractsNext: '20000000-0000-4000-8000-000000000010',
        pandemicKickoff: '20000000-0000-4000-8000-000000000011',
        pandemicSunset: '20000000-0000-4000-8000-000000000012',
        financeLive: '20000000-0000-4000-8000-000000000013',
    };

    const motionsIds = {
        governanceOpen: '30000000-0000-4000-8000-000000000001',
        financePassed: '30000000-0000-4000-8000-000000000002',
        abstractsPassed: '30000000-0000-4000-8000-000000000003',
        auditFailed: '30000000-0000-4000-8000-000000000004',
        pubsWithdrawn: '30000000-0000-4000-8000-000000000005',
        programTabled: '30000000-0000-4000-8000-000000000006',
    };

    const electionsIds = {
        governanceOpen: '40000000-0000-4000-8000-000000000001',
    };

    const users = [
        { ID: 'u-marcus', Name: 'Marcus Lee', FirstName: 'Marcus', LastName: 'Lee', Email: 'marcus.lee@com-world.test', Type: 'User', IsActive: true, Role: 'Space Participant' },
        { ID: 'u-ruth', Name: 'Ruth Adeleke', FirstName: 'Ruth', LastName: 'Adeleke', Email: 'ruth.adeleke@com-world.test', Type: 'User', IsActive: true, Role: 'Space Participant' },
        { ID: 'u-priya', Name: 'Priya Shah', FirstName: 'Priya', LastName: 'Shah', Email: 'priya.shah@com-world.test', Type: 'User', IsActive: true, Role: 'Space Participant' },
        { ID: 'u-admin', Name: 'Avery Staff', FirstName: 'Avery', LastName: 'Staff', Email: 'avery.staff@com-world.test', Type: 'Owner', IsActive: true, Role: 'Committee Admin' },
    ];

    const userCommitteeMemberships: Record<string, Set<string>> = {
        'u-marcus': new Set([committees.governance, committees.audit]),
        'u-ruth': new Set([committees.abstracts]),
        'u-priya': new Set([committees.finance, committees.governance, committees.audit, committees.board]),
    };

    const meetings: SeedMeetingRecord[] = [
        { ID: meetingsIds.financePast, Name: 'Q1 close review', StartsAt: new Date(now - 80 * day), EndsAt: new Date(now - 80 * day + hour), TimeZone: 'America/New_York', Status: 'Completed', LocationType: 'Virtual', Location: null, VideoJoinURL: 'https://example.test/1', Type: 'Committee' },
        { ID: meetingsIds.governancePast, Name: 'Bylaws working session', StartsAt: new Date(now - 35 * day), EndsAt: new Date(now - 35 * day + hour), TimeZone: 'America/New_York', Status: 'Completed', LocationType: 'Virtual', Location: null, VideoJoinURL: 'https://example.test/2', Type: 'Committee' },
        { ID: meetingsIds.boardPast, Name: 'Annual board meeting', StartsAt: new Date(now - 70 * day), EndsAt: new Date(now - 70 * day + hour), TimeZone: 'America/New_York', Status: 'Completed', LocationType: 'InPerson', Location: 'Board Room', VideoJoinURL: null, Type: 'Board' },
        { ID: meetingsIds.pubsCancelled, Name: 'Printer walkthrough', StartsAt: new Date(now - 12 * day), EndsAt: new Date(now - 12 * day + hour), TimeZone: 'America/New_York', Status: 'Cancelled', LocationType: 'InPerson', Location: 'Room B', VideoJoinURL: null, Type: 'Workgroup' },
        { ID: meetingsIds.abstractsPast, Name: 'Round 1 scoring', StartsAt: new Date(now - 50 * day), EndsAt: new Date(now - 50 * day + hour), TimeZone: 'America/New_York', Status: 'Completed', LocationType: 'Virtual', Location: null, VideoJoinURL: 'https://example.test/3', Type: 'Committee' },
        { ID: meetingsIds.pandemicKickoff, Name: 'Remote-ops kickoff', StartsAt: new Date(now - 1800 * day), EndsAt: new Date(now - 1800 * day + hour), TimeZone: 'America/New_York', Status: 'Completed', LocationType: 'Virtual', Location: null, VideoJoinURL: null, Type: 'Task Force' },
        { ID: meetingsIds.pandemicSunset, Name: 'Sunset and lessons learned', StartsAt: new Date(now - 1400 * day), EndsAt: new Date(now - 1400 * day + hour), TimeZone: 'America/New_York', Status: 'Completed', LocationType: 'Hybrid', Location: null, VideoJoinURL: null, Type: 'Task Force' },
        { ID: meetingsIds.financeLive, Name: 'Budget amendment working session', StartsAt: new Date(now + 1 * day), EndsAt: new Date(now + 1 * day + hour), TimeZone: 'America/New_York', Status: 'InProgress', LocationType: 'Virtual', Location: null, VideoJoinURL: 'https://example.test/live', Type: 'Committee' },
        { ID: meetingsIds.membershipWed, Name: 'Fall recruitment working session', StartsAt: new Date(now + 2 * day), EndsAt: new Date(now + 2 * day + hour), TimeZone: 'America/New_York', Status: 'Scheduled', LocationType: 'Virtual', Location: null, VideoJoinURL: 'https://example.test/mem', Type: 'Committee' },
        { ID: meetingsIds.financeThu, Name: 'Q2 close', StartsAt: new Date(now + 3 * day), EndsAt: new Date(now + 3 * day + hour), TimeZone: 'America/New_York', Status: 'Scheduled', LocationType: 'Virtual', Location: null, VideoJoinURL: 'https://example.test/fin', Type: 'Committee' },
        { ID: meetingsIds.auditThu, Name: 'Internal controls walkthrough', StartsAt: new Date(now + 4 * day), EndsAt: new Date(now + 4 * day + hour), TimeZone: 'America/New_York', Status: 'Scheduled', LocationType: 'Hybrid', Location: 'Room 204', VideoJoinURL: 'https://example.test/aud', Type: 'Committee' },
        { ID: meetingsIds.abstractsNext, Name: 'Round 2 calibration', StartsAt: new Date(now + 5 * day), EndsAt: new Date(now + 5 * day + hour), TimeZone: 'America/New_York', Status: 'Scheduled', LocationType: 'InPerson', Location: 'Board Room', VideoJoinURL: null, Type: 'Committee' },
        { ID: meetingsIds.programPostponed, Name: 'Site visit dry-run', StartsAt: new Date(now + 10 * day), EndsAt: new Date(now + 10 * day + hour), TimeZone: 'America/New_York', Status: 'Postponed', LocationType: 'Hybrid', Location: null, VideoJoinURL: 'https://example.test/prog', Type: 'Committee' },
    ];

    const motions: SeedMotionRecord[] = [
        { ID: motionsIds.governanceOpen, Name: 'Adopt revised conflict-of-interest policy', CommitteeID: committees.governance, Committee: 'Governance Committee', MeetingID: null, Meeting: null, VotingElectionID: electionsIds.governanceOpen, Result: 'Pending', YesCount: 0, NoCount: 0, AbstainCount: 0, __mj_CreatedAt: new Date(now - 2 * day) },
        { ID: motionsIds.programTabled, Name: 'Move the 2027 conference to a hybrid venue', CommitteeID: committees.program, Committee: 'Program Committee', MeetingID: null, Meeting: null, VotingElectionID: null, Result: 'Tabled', YesCount: 0, NoCount: 0, AbstainCount: 0, __mj_CreatedAt: new Date(now - 5 * day) },
        { ID: motionsIds.financePassed, Name: 'Approve FY27 budget amendment', CommitteeID: committees.finance, Committee: 'Finance Committee', MeetingID: meetingsIds.financePast, Meeting: 'Q1 close review', VotingElectionID: null, Result: 'Passed', YesCount: 5, NoCount: 1, AbstainCount: 1, __mj_CreatedAt: new Date(now - 20 * day) },
        { ID: motionsIds.abstractsPassed, Name: 'Adopt double-blind scoring rubric', CommitteeID: committees.abstracts, Committee: 'Abstract Review Committee', MeetingID: meetingsIds.abstractsPast, Meeting: 'Round 1 scoring', VotingElectionID: null, Result: 'Passed', YesCount: 8, NoCount: 0, AbstainCount: 0, __mj_CreatedAt: new Date(now - 30 * day) },
        { ID: motionsIds.auditFailed, Name: 'Engage a second external auditor this cycle', CommitteeID: committees.audit, Committee: 'Audit Committee', MeetingID: null, Meeting: null, VotingElectionID: null, Result: 'Failed', YesCount: 2, NoCount: 4, AbstainCount: 1, __mj_CreatedAt: new Date(now - 40 * day) },
        { ID: motionsIds.pubsWithdrawn, Name: 'Retire the print newsletter', CommitteeID: committees.publications, Committee: 'Publications Workgroup', MeetingID: null, Meeting: null, VotingElectionID: null, Result: 'Withdrawn', YesCount: 0, NoCount: 0, AbstainCount: 0, __mj_CreatedAt: new Date(now - 10 * day) },
    ];

    const governances: SeedGovernanceRecord[] = [
        { ID: 'gov-fin-thu', CommitteeID: committees.finance, MeetingID: meetingsIds.financeThu },
        { ID: 'gov-aud-thu', CommitteeID: committees.audit, MeetingID: meetingsIds.auditThu },
        { ID: 'gov-abs-next', CommitteeID: committees.abstracts, MeetingID: meetingsIds.abstractsNext },
    ];

    SetWorld({
        OrganizationID: '00000000-0000-4000-8000-000000000001',
        People: { priya: 'p-priya', marcus: 'p-marcus', ruth: 'p-ruth' },
        Users: { marcus: 'u-marcus', ruth: 'u-ruth', priya: 'u-priya', admin: 'u-admin' },
        Roles: {},
        Types: {},
        Committees: committees,
        Terms: {},
        Meetings: meetingsIds,
        MeetingGovernances: {},
        Motions: motionsIds,
        Elections: electionsIds,
        Minutes: {},
        Artifacts: {},
        MJArtifacts: {},
        MJArtifactVersions: {},
        MeetingNotes: {},
    });

    const isPrivilegedUser = (user?: UserInfo): boolean => {
        if (!user) return true;
        return user.ID === 'u-admin' || (user.UserRoles ?? []).some((r) => r.Role === 'Committee Admin' || r.Role === 'Owner');
    };

    const makeEntityInfo = (name: string): EntityInfo =>
        ({
            Name: name,
            GetUserPermisions: (user: UserInfo) =>
                ({
                    CanRead: (user.UserRoles ?? []).length > 0,
                }) as Partial<EntityUserPermissionInfo> as EntityUserPermissionInfo,
        }) as Partial<EntityInfo> as EntityInfo;

    const entities = [
        makeEntityInfo(E_TASK_MEETING),
        makeEntityInfo(E_MOTION),
        makeEntityInfo(E_MEETING_GOVERNANCE),
    ];

    const provider: Pick<IMetadataProvider, 'Entities' | 'EntityByName' | 'RunView' | 'RunViews' | 'GetEntityObject'> = {
        Entities: entities,
        EntityByName: (name: string) => entities.find((e) => e.Name === name),
        RunViews: async (paramsList: RunViewParams[], contextUser?: UserInfo) =>
            Promise.all(paramsList.map((p) => provider.RunView(p, contextUser))),
        GetEntityObject: async <T,>(entityName: string) => {
            if (entityName !== E_TASK_MEETING) {
                throw new Error(`Unexpected GetEntityObject(${entityName})`);
            }
            const record: SeedMeetingRecord = {
                ID: '20000000-0000-4000-8000-999999999999',
                Name: '',
                StartsAt: new Date(now + 14 * day),
                EndsAt: new Date(now + 14 * day + hour),
                TimeZone: 'America/New_York',
                Status: 'Scheduled',
                LocationType: 'Virtual',
                Location: null,
                VideoJoinURL: null,
                Type: 'Committee',
            };
            let deleted = false;
            const stub = {
                NewRecord: () => undefined,
                InnerLoad: async () => !deleted,
                Save: async () => {
                    meetings.push({ ...record });
                    return true;
                },
                Delete: async () => {
                    deleted = true;
                    const idx = meetings.findIndex((m) => m.ID === record.ID);
                    if (idx >= 0) meetings.splice(idx, 1);
                    return true;
                },
                LatestResult: { Message: '', CompleteMessage: '' },
                get ID() { return record.ID; },
                set ID(v: string) { record.ID = v; },
                get Name() { return record.Name; },
                set Name(v: string) { record.Name = v; },
                get StartsAt() { return record.StartsAt; },
                set StartsAt(v: Date) { record.StartsAt = v; },
                get EndsAt() { return record.EndsAt; },
                set EndsAt(v: Date) { record.EndsAt = v; },
                get TimeZone() { return record.TimeZone; },
                set TimeZone(v: string) { record.TimeZone = v; },
                get LocationType() { return record.LocationType; },
                set LocationType(v: string) { record.LocationType = v; },
                get Status() { return record.Status; },
                set Status(v: string) { record.Status = v; },
                get VideoJoinURL() { return record.VideoJoinURL; },
                set VideoJoinURL(v: string | null) { record.VideoJoinURL = v; },
                Description: '',
                OrganizerPersonID: '',
                Visibility: 'Standard',
            };
            return stub as Partial<T> as T;
        },
        RunView: async <T,>(params: RunViewParams, contextUser?: UserInfo) => {
            const filter = params.ExtraFilter ?? '';
            if (params.EntityName === E_USER) {
                const emailMatch = filter.match(/Email = '([^']+)'/);
                const matched = emailMatch ? users.filter((u) => u.Email === emailMatch[1]) : users;
                return { Success: true, Results: matched as T[], RowCount: matched.length, TotalRowCount: matched.length, ExecutionTime: 1, ErrorMessage: '', UserViewRunID: '' };
            }
            if (params.EntityName === E_USER_ROLE) {
                const uidMatch = filter.match(/UserID = '([^']+)'/);
                const user = users.find((u) => u.ID === uidMatch?.[1]);
                const roles = user ? [{ RoleID: `role-${user.Role}`, Role: user.Role }] : [];
                return { Success: true, Results: roles as T[], RowCount: roles.length, TotalRowCount: roles.length, ExecutionTime: 1, ErrorMessage: '', UserViewRunID: '' };
            }
            if (params.EntityName === E_TASK_MEETING) {
                const tsMatch = filter.match(/StartsAt >= '([^']+)'/);
                const minTs = tsMatch ? new Date(tsMatch[1]).getTime() : -Infinity;
                const excludeCancelledCompleted = filter.includes("Status NOT IN ('Cancelled', 'Completed')");
                const filtered = meetings
                    .filter((m) => m.StartsAt.getTime() >= minTs)
                    .filter((m) => !excludeCancelledCompleted || (m.Status !== 'Cancelled' && m.Status !== 'Completed'))
                    .sort((a, b) => a.StartsAt.getTime() - b.StartsAt.getTime());
                return { Success: true, Results: filtered as T[], RowCount: filtered.length, TotalRowCount: filtered.length, ExecutionTime: 1, ErrorMessage: '', UserViewRunID: '' };
            }
            if (params.EntityName === E_MOTION) {
                const allowedCommittees = isPrivilegedUser(contextUser)
                    ? null
                    : userCommitteeMemberships[contextUser?.ID ?? ''] ?? new Set<string>();
                const openOnly = filter.includes("Result IN ('Pending', 'Tabled')");
                const filtered = motions
                    .filter((m) => !allowedCommittees || allowedCommittees.has(m.CommitteeID))
                    .filter((m) => !openOnly || m.Result === 'Pending' || m.Result === 'Tabled')
                    .sort((a, b) => b.__mj_CreatedAt.getTime() - a.__mj_CreatedAt.getTime());
                const aggregateResults = (params.Aggregates ?? []).map((agg, idx) => {
                    let value = 0;
                    if (agg.alias === 'PendingCount') value = filtered.filter((m) => m.Result === 'Pending').length;
                    else if (agg.alias === 'TabledCount') value = filtered.filter((m) => m.Result === 'Tabled').length;
                    else if (agg.alias === 'ActiveBallotCount') value = filtered.filter((m) => m.VotingElectionID != null).length;
                    return { expression: agg.expression, alias: agg.alias, value, error: null, index: idx };
                });
                return {
                    Success: true,
                    Results: filtered as T[],
                    AggregateResults: aggregateResults,
                    RowCount: filtered.length,
                    TotalRowCount: filtered.length,
                    ExecutionTime: 1,
                    ErrorMessage: '',
                    UserViewRunID: '',
                };
            }
            if (params.EntityName === E_MEETING_GOVERNANCE) {
                const allowedCommittees = isPrivilegedUser(contextUser)
                    ? null
                    : userCommitteeMemberships[contextUser?.ID ?? ''] ?? new Set<string>();
                const filtered = governances.filter((g) => !allowedCommittees || allowedCommittees.has(g.CommitteeID));
                return { Success: true, Results: filtered as T[], RowCount: filtered.length, TotalRowCount: filtered.length, ExecutionTime: 1, ErrorMessage: '', UserViewRunID: '' };
            }
            return { Success: true, Results: [] as T[], RowCount: 0, TotalRowCount: 0, ExecutionTime: 1, ErrorMessage: '', UserViewRunID: '' };
        },
    };
    return provider as Partial<IMetadataProvider> as IMetadataProvider;
}

describe('Slice 2: Pluggable Widgets Seeded Checks & README Catalog Parity (S2-AC-1, S2-AC-2)', () => {
    it('keeps README.md and docs/WIDGETS.md supportedSurfaces, registration keys, icons, defaultSpan, and entities byte-identical to WidgetDiscoveryMetadata (S2-AC-1)', () => {
        const angularReadme = readFileSync(ANGULAR_README, 'utf8');
        const widgetsDoc = readFileSync(WIDGETS_DOC, 'utf8');
        const upcomingSrc = readFileSync(UPCOMING_WIDGET_TS, 'utf8');
        const motionsSrc = readFileSync(OPEN_MOTIONS_WIDGET_TS, 'utf8');

        const upcomingSurfaces = extractConstStringArray(upcomingSrc, 'UPCOMING_MEETINGS_SUPPORTED_SURFACES');
        const motionsSurfaces = extractConstStringArray(motionsSrc, 'OPEN_MOTIONS_SUPPORTED_SURFACES');

        const upcomingSurfacesLiteral = `[${upcomingSurfaces.map((s) => `'${s}'`).join(', ')}]`;
        const motionsSurfacesLiteral = `[${motionsSurfaces.map((s) => `'${s}'`).join(', ')}]`;

        expect(angularReadme).toContain('## Pluggable Dashboard Widgets');
        expect(angularReadme).toContain('`CommitteesUpcomingMeetingsWidget`');
        expect(angularReadme).toContain('`fa-solid fa-calendar-days`');
        expect(angularReadme).toContain(`\`${upcomingSurfacesLiteral}\``);
        expect(angularReadme).toContain('`MJ_BizApps_Tasks: Meetings`');

        expect(angularReadme).toContain('`CommitteesOpenMotionsWidget`');
        expect(angularReadme).toContain('`fa-solid fa-gavel`');
        expect(angularReadme).toContain(`\`${motionsSurfacesLiteral}\``);
        expect(angularReadme).toContain('`Committees: Motions`');

        expect(angularReadme).toContain('{ colSpan: 4, rowSpan: 2 }');
        expect(angularReadme.toLowerCase()).toContain('mobile experience comes from responsive layout');

        expect(widgetsDoc).toContain(`\`${upcomingSurfacesLiteral}\``);
        expect(widgetsDoc).toContain(`\`${motionsSurfacesLiteral}\``);
        expect(widgetsDoc).toContain('{ colSpan: 4, rowSpan: 2 }');
    });

    it('executes PW1, PW2, and PW3 seeded multi-committee widget checks cleanly including temporal, status, and cross-committee RLS boundaries (S2-AC-2)', async () => {
        const provider = createSeededMultiCommitteeProvider();
        const adminUser = {
            ID: 'u-admin',
            Name: 'Avery Staff',
            Email: 'avery.staff@com-world.test',
            UserRoles: [{ UserID: 'u-admin', RoleID: 'role-admin', Role: 'Committee Admin' }],
        } as Partial<UserInfo> as UserInfo;

        const ctx: IntegrationCheckContext = {
            User: adminUser,
            Provider: provider,
            Pool: undefined,
            Schema: '__mj',
            Storage: undefined,
        };

        expect(PluggableWidgetsChecks.map((c) => c.Id)).toEqual([
            'pluggable-widgets.PW1',
            'pluggable-widgets.PW2',
            'pluggable-widgets.PW3',
        ]);

        for (const check of PluggableWidgetsChecks) {
            await expect(check.Fn(ctx)).resolves.toBeUndefined();
        }
    });
});
