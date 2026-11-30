/**
 * pluggable-widgets — seeded multi-committee integration checks for the two compiled
 * Angular pluggable dashboard widgets (`CommitteesUpcomingMeetingsWidget` and
 * `CommitteesOpenMotionsWidget`), covering happy paths plus temporal, status, and
 * cross-committee RLS/permission boundaries against COM-WORLD.
 */
import { type AggregateExpression, UserInfo } from '@memberjunction/core';
import {
    Assert,
    IntegrationCheckRegistry,
    type IntegrationCheckContext,
    type NamedCheck,
} from '@memberjunction/testing-integration/registry';
import type { mjBizAppsCommitteesMotionEntity } from '@mj-biz-apps/committees-entities';
import type { mjBizAppsTasksMeetingEntity } from '@mj-biz-apps/tasks-entities';
import {
    DeleteRow,
    E_MEETING_GOVERNANCE,
    E_MOTION,
    E_TASK_MEETING,
    FindRowsAs,
    GetTypedEntity,
    ProviderOf,
    PersonaUser,
    RequireSave,
    UtcDay,
    View,
    WORLD_MARK,
} from '../fixture.js';
import { LoadWorld, WorldUserEmail } from '../world/load-world.js';
import { World } from '../world/world.js';

interface UpcomingMeetingQueryRow {
    ID: mjBizAppsTasksMeetingEntity['ID'];
    Name: mjBizAppsTasksMeetingEntity['Name'];
    StartsAt: mjBizAppsTasksMeetingEntity['StartsAt'] | string;
    EndsAt: mjBizAppsTasksMeetingEntity['EndsAt'] | string | null;
    TimeZone: mjBizAppsTasksMeetingEntity['TimeZone'] | null;
    Status: mjBizAppsTasksMeetingEntity['Status'];
    LocationType: mjBizAppsTasksMeetingEntity['LocationType'] | null;
    Location: mjBizAppsTasksMeetingEntity['Location'] | null;
    VideoJoinURL: mjBizAppsTasksMeetingEntity['VideoJoinURL'] | null;
    Type: mjBizAppsTasksMeetingEntity['Type'] | null;
}

interface OpenMotionQueryRow {
    ID: mjBizAppsCommitteesMotionEntity['ID'];
    Name: mjBizAppsCommitteesMotionEntity['Name'];
    CommitteeID: mjBizAppsCommitteesMotionEntity['CommitteeID'] | null;
    Committee: mjBizAppsCommitteesMotionEntity['Committee'] | null;
    MeetingID: mjBizAppsCommitteesMotionEntity['MeetingID'] | null;
    Meeting: mjBizAppsCommitteesMotionEntity['Meeting'] | null;
    VotingElectionID: mjBizAppsCommitteesMotionEntity['VotingElectionID'] | null;
    Result: mjBizAppsCommitteesMotionEntity['Result'];
    YesCount: mjBizAppsCommitteesMotionEntity['YesCount'] | null;
    NoCount: mjBizAppsCommitteesMotionEntity['NoCount'] | null;
    AbstainCount: mjBizAppsCommitteesMotionEntity['AbstainCount'] | null;
    __mj_CreatedAt: mjBizAppsCommitteesMotionEntity['__mj_CreatedAt'] | string;
}

const UPCOMING_MEETING_FIELDS: string[] = [
    'ID',
    'Name',
    'StartsAt',
    'EndsAt',
    'TimeZone',
    'Status',
    'LocationType',
    'Location',
    'VideoJoinURL',
    'Type',
];

const OPEN_MOTION_FIELDS: string[] = [
    'ID',
    'Name',
    'CommitteeID',
    'Committee',
    'MeetingID',
    'Meeting',
    'VotingElectionID',
    'Result',
    'YesCount',
    'NoCount',
    'AbstainCount',
    '__mj_CreatedAt',
];

const OPEN_MOTIONS_AGGREGATES: AggregateExpression[] = [
    {
        expression: "SUM(CASE WHEN Result = 'Pending' THEN 1 ELSE 0 END)",
        alias: 'PendingCount',
    },
    {
        expression: "SUM(CASE WHEN Result = 'Tabled' THEN 1 ELSE 0 END)",
        alias: 'TabledCount',
    },
    {
        expression: 'SUM(CASE WHEN VotingElectionID IS NOT NULL THEN 1 ELSE 0 END)',
        alias: 'ActiveBallotCount',
    },
];

function buildUpcomingMeetingsFilter(referenceDate: Date): string {
    return `StartsAt >= '${referenceDate.toISOString()}' AND Status NOT IN ('Cancelled', 'Completed')`;
}

function buildOpenMotionsFilter(): string {
    return "Result IN ('Pending', 'Tabled')";
}

function toTimestampMs(value: Date | string): number {
    return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

export const PluggableWidgetsChecks: NamedCheck[] = [
    {
        Id: 'pluggable-widgets.PW1',
        Name: 'PW1 — Upcoming Meetings widget query returns future active meetings sorted ASC and excludes past/cancelled/completed rows',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const referenceDate = new Date();
            const futureStart = UtcDay(14);
            let futureCancelledId: string | null = null;

            try {
                // Adversarial boundary: a future-dated Cancelled meeting must be excluded by Status NOT IN ('Cancelled', 'Completed')
                const cancelledMeeting = await GetTypedEntity<mjBizAppsTasksMeetingEntity>(ctx, E_TASK_MEETING);
                cancelledMeeting.NewRecord();
                cancelledMeeting.Name = `${WORLD_MARK}:PW1 Future Cancelled Boundary`;
                cancelledMeeting.Description = `${WORLD_MARK}:PW1 adversarial future cancelled meeting`;
                cancelledMeeting.StartsAt = futureStart;
                cancelledMeeting.EndsAt = new Date(futureStart.getTime() + 60 * 60_000);
                cancelledMeeting.TimeZone = 'America/New_York';
                cancelledMeeting.LocationType = 'Virtual';
                cancelledMeeting.Status = 'Cancelled';
                cancelledMeeting.OrganizerPersonID = world.People.priya;
                cancelledMeeting.Visibility = 'Standard';
                cancelledMeeting.VideoJoinURL = 'https://example.test/pw1-cancelled';
                await RequireSave(cancelledMeeting, 'PW1 future cancelled meeting');
                futureCancelledId = cancelledMeeting.ID;

                const result = await View(ctx).RunView<UpcomingMeetingQueryRow>(
                    {
                        EntityName: E_TASK_MEETING,
                        ExtraFilter: buildUpcomingMeetingsFilter(referenceDate),
                        OrderBy: 'StartsAt ASC',
                        Fields: UPCOMING_MEETING_FIELDS,
                        MaxRows: 500,
                        ResultType: 'simple',
                    },
                    ctx.User,
                );
                Assert(result.Success, `Upcoming meetings RunView failed: ${result.ErrorMessage ?? 'unknown error'}`);

                const rows = result.Results ?? [];
                const returnedIds = new Set(rows.map((r) => r.ID.toLowerCase()));

                // Happy path: all 6 seeded future active meetings across Finance, Audit, Membership, Program, Abstracts
                for (const key of [
                    'financeThu',
                    'auditThu',
                    'membershipWed',
                    'programPostponed',
                    'abstractsNext',
                    'financeLive',
                ] as const) {
                    Assert(
                        returnedIds.has(world.Meetings[key].toLowerCase()),
                        `Expected future active COM-WORLD meeting '${key}' in widget query results`,
                    );
                }

                // Adversarial filter boundaries: past meetings + past cancelled + future cancelled must all be excluded
                for (const excludedKey of [
                    'financePast',
                    'governancePast',
                    'boardPast',
                    'pubsCancelled',
                    'abstractsPast',
                    'pandemicKickoff',
                    'pandemicSunset',
                ] as const) {
                    Assert(
                        !returnedIds.has(world.Meetings[excludedKey].toLowerCase()),
                        `Past/closed COM-WORLD meeting '${excludedKey}' must NOT appear in upcoming meetings widget`,
                    );
                }
                Assert(
                    !returnedIds.has(futureCancelledId.toLowerCase()),
                    'Future-dated Cancelled meeting must be excluded by Status NOT IN filter',
                );

                // Every row must be >= referenceDate, active status, and sorted ascending by StartsAt
                let previousMs = -Infinity;
                for (const row of rows) {
                    const startsMs = toTimestampMs(row.StartsAt);
                    Assert(
                        startsMs >= referenceDate.getTime(),
                        `Meeting '${row.Name}' (${row.StartsAt}) is before reference timestamp`,
                    );
                    Assert(
                        row.Status !== 'Cancelled' && row.Status !== 'Completed',
                        `Meeting '${row.Name}' has excluded status '${row.Status}'`,
                    );
                    Assert(
                        startsMs >= previousMs,
                        `Upcoming meetings must be sorted StartsAt ASC (${row.Name} out of order)`,
                    );
                    previousMs = startsMs;
                }
            } finally {
                if (futureCancelledId) {
                    await DeleteRow(ctx, E_TASK_MEETING, futureCancelledId);
                }
            }
        },
    },
    {
        Id: 'pluggable-widgets.PW2',
        Name: 'PW2 — Open Motions widget query + server aggregates return Pending/Tabled motions and exclude Passed/Failed/Withdrawn rows',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const result = await View(ctx).RunView<OpenMotionQueryRow>(
                {
                    EntityName: E_MOTION,
                    ExtraFilter: buildOpenMotionsFilter(),
                    OrderBy: '__mj_CreatedAt DESC',
                    Fields: OPEN_MOTION_FIELDS,
                    Aggregates: OPEN_MOTIONS_AGGREGATES,
                    MaxRows: 500,
                    ResultType: 'simple',
                },
                ctx.User,
            );
            Assert(result.Success, `Open motions RunView failed: ${result.ErrorMessage ?? 'unknown error'}`);

            const rows = result.Results ?? [];
            const returnedIds = new Set(rows.map((r) => r.ID.toLowerCase()));

            // Happy path: both open COM-WORLD motions (Pending + Tabled) appear
            Assert(
                returnedIds.has(world.Motions.governanceOpen.toLowerCase()),
                'Governance Pending motion must appear in Open Motions widget query',
            );
            Assert(
                returnedIds.has(world.Motions.programTabled.toLowerCase()),
                'Program Tabled motion must appear in Open Motions widget query',
            );

            // Adversarial status boundary: closed/resolved statuses must be excluded
            for (const closedKey of [
                'financePassed',
                'abstractsPassed',
                'auditFailed',
                'pubsWithdrawn',
            ] as const) {
                Assert(
                    !returnedIds.has(world.Motions[closedKey].toLowerCase()),
                    `Closed/withdrawn motion '${closedKey}' must NOT appear in Open Motions widget query`,
                );
            }

            for (const row of rows) {
                Assert(
                    row.Result === 'Pending' || row.Result === 'Tabled',
                    `Open Motions widget returned invalid status '${row.Result}' on '${row.Name}'`,
                );
            }

            // Server-side aggregates match returned counts when total <= 500
            const aggValues = new Map<string, number>();
            for (const agg of result.AggregateResults ?? []) {
                aggValues.set(agg.alias, Number(agg.value ?? 0));
            }
            const pendingCount = aggValues.get('PendingCount') ?? 0;
            const tabledCount = aggValues.get('TabledCount') ?? 0;
            const activeBallots = aggValues.get('ActiveBallotCount') ?? 0;
            Assert(pendingCount >= 1, `Expected PendingCount >= 1 from aggregate query, got ${pendingCount}`);
            Assert(tabledCount >= 1, `Expected TabledCount >= 1 from aggregate query, got ${tabledCount}`);
            Assert(activeBallots >= 1, `Expected ActiveBallotCount >= 1 from aggregate query, got ${activeBallots}`);

            if ((result.TotalRowCount ?? rows.length) <= 500) {
                Assert(
                    pendingCount === rows.filter((r) => r.Result === 'Pending').length,
                    'PendingCount aggregate must match returned Pending rows when <= 500',
                );
                Assert(
                    tabledCount === rows.filter((r) => r.Result === 'Tabled').length,
                    'TabledCount aggregate must match returned Tabled rows when <= 500',
                );
            }
        },
    },
    {
        Id: 'pluggable-widgets.PW3',
        Name: 'PW3 — Adversarial cross-committee RLS and entity permission boundaries isolate seeded personas',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const [marcus, ruth, priya, admin] = await Promise.all([
                PersonaUser(ctx, WorldUserEmail('marcus')),
                PersonaUser(ctx, WorldUserEmail('ruth')),
                PersonaUser(ctx, WorldUserEmail('priya')),
                PersonaUser(ctx, WorldUserEmail('admin')),
            ]);

            // 1. Open Motions cross-committee RLS boundary:
            //    Marcus & Priya sit on Governance (see governanceOpen, NOT programTabled).
            //    Ruth sits only on Abstract Review (sees neither governanceOpen nor programTabled).
            //    Admin holds Committee Admin role (sees both).
            const [marcusMotions, priyaMotions, ruthMotions, adminMotions] = await Promise.all([
                FindRowsAs<OpenMotionQueryRow>(ctx, marcus, E_MOTION, buildOpenMotionsFilter(), OPEN_MOTION_FIELDS),
                FindRowsAs<OpenMotionQueryRow>(ctx, priya, E_MOTION, buildOpenMotionsFilter(), OPEN_MOTION_FIELDS),
                FindRowsAs<OpenMotionQueryRow>(ctx, ruth, E_MOTION, buildOpenMotionsFilter(), OPEN_MOTION_FIELDS),
                FindRowsAs<OpenMotionQueryRow>(ctx, admin, E_MOTION, buildOpenMotionsFilter(), OPEN_MOTION_FIELDS),
            ]);

            const marcusMotionIds = new Set(marcusMotions.map((m) => m.ID.toLowerCase()));
            const priyaMotionIds = new Set(priyaMotions.map((m) => m.ID.toLowerCase()));
            const ruthMotionIds = new Set(ruthMotions.map((m) => m.ID.toLowerCase()));
            const adminMotionIds = new Set(adminMotions.map((m) => m.ID.toLowerCase()));

            Assert(
                marcusMotionIds.has(world.Motions.governanceOpen.toLowerCase()),
                'Marcus (Governance Chair) must see Governance open motion',
            );
            Assert(
                !marcusMotionIds.has(world.Motions.programTabled.toLowerCase()),
                'Marcus (not on Program Committee) must NOT see Program tabled motion via RLS',
            );
            Assert(
                priyaMotionIds.has(world.Motions.governanceOpen.toLowerCase()),
                'Priya (Governance member) must see Governance open motion',
            );
            Assert(
                !priyaMotionIds.has(world.Motions.programTabled.toLowerCase()),
                'Priya (not on Program Committee) must NOT see Program tabled motion via RLS',
            );
            Assert(
                !ruthMotionIds.has(world.Motions.governanceOpen.toLowerCase()),
                'Ruth (Abstract Review only) must NOT see Governance open motion via C0300001 RLS',
            );
            Assert(
                !ruthMotionIds.has(world.Motions.programTabled.toLowerCase()),
                'Ruth (Abstract Review only) must NOT see Program tabled motion via C0300001 RLS',
            );
            Assert(
                adminMotionIds.has(world.Motions.governanceOpen.toLowerCase()) &&
                    adminMotionIds.has(world.Motions.programTabled.toLowerCase()),
                'Committee Admin must see open motions across all committees',
            );

            // 2. Committee meeting governance cross-committee boundary:
            //    Ruth sees Abstract Review's upcoming meeting governance, NOT Finance or Audit.
            //    Priya sees Finance & Audit upcoming meeting governances, NOT Abstract Review.
            const [ruthGovs, priyaGovs] = await Promise.all([
                FindRowsAs<{ ID: string; CommitteeID: string; MeetingID: string }>(
                    ctx,
                    ruth,
                    E_MEETING_GOVERNANCE,
                    '',
                    ['ID', 'CommitteeID', 'MeetingID'],
                ),
                FindRowsAs<{ ID: string; CommitteeID: string; MeetingID: string }>(
                    ctx,
                    priya,
                    E_MEETING_GOVERNANCE,
                    '',
                    ['ID', 'CommitteeID', 'MeetingID'],
                ),
            ]);

            const ruthMeetingIds = new Set(ruthGovs.map((g) => g.MeetingID.toLowerCase()));
            const priyaMeetingIds = new Set(priyaGovs.map((g) => g.MeetingID.toLowerCase()));

            Assert(
                ruthMeetingIds.has(world.Meetings.abstractsNext.toLowerCase()),
                'Ruth must see Abstract Review upcoming meeting governance via RLS',
            );
            Assert(
                !ruthMeetingIds.has(world.Meetings.financeThu.toLowerCase()) &&
                    !ruthMeetingIds.has(world.Meetings.auditThu.toLowerCase()),
                'Ruth must NOT see Finance or Audit meeting governances via RLS',
            );
            Assert(
                priyaMeetingIds.has(world.Meetings.financeThu.toLowerCase()) &&
                    priyaMeetingIds.has(world.Meetings.auditThu.toLowerCase()),
                'Priya must see Finance and Audit upcoming meeting governances via RLS',
            );
            Assert(
                !priyaMeetingIds.has(world.Meetings.abstractsNext.toLowerCase()),
                'Priya must NOT see Abstract Review meeting governance via RLS',
            );

            // 3. Entity-level CanRead permission guard (negative boundary for roleless principal)
            const provider = ProviderOf(ctx);
            const rolelessUser = new UserInfo(provider, {
                ID: '00000000-0000-4000-8000-000000000099',
                Name: 'Unprivileged User',
                Email: 'norole@com-world.test',
                IsActive: true,
                Type: 'User',
                UserRoles: [],
            });
            const motionsEntity = provider.EntityByName(E_MOTION);
            const meetingsEntity = provider.EntityByName(E_TASK_MEETING);
            Assert(
                motionsEntity?.GetUserPermisions(rolelessUser)?.CanRead !== true,
                'Roleless user must NOT have CanRead on Committees: Motions',
            );
            Assert(
                meetingsEntity?.GetUserPermisions(rolelessUser)?.CanRead !== true,
                'Roleless user must NOT have CanRead on MJ_BizApps_Tasks: Meetings',
            );
        },
    },
];

for (const check of PluggableWidgetsChecks) {
    IntegrationCheckRegistry.Instance.Register(check);
}

IntegrationCheckRegistry.Instance.RegisterLifecycle('pluggable-widgets', {
    Setup: async (ctx: IntegrationCheckContext) => {
        await LoadWorld(ctx);
    },
    Teardown: async () => undefined,
});
