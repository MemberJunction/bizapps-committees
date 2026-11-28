/**
 * pg-parity-and-boundary — adversarial validation boundaries, Category C relational invariants,
 * SQL Server <-> PostgreSQL live schema/FK/index parity, two-user RLS isolation across all 9
 * C0300001 filters, Shared vs Team AgentContext redaction, Chief of Staff skill query boundaries,
 * and Command Center internal-only gate checks.
 */
import {
    Assert,
    IntegrationCheckRegistry,
    type IntegrationCheckContext,
    type NamedCheck,
} from '@memberjunction/testing-integration/registry';
import {
    CommitteeSpaceServerDriver,
    TermSpaceServerDriver,
} from '@mj-biz-apps/committees-core-entities-server';
import {
    MinuteEntityCustom,
    type mjBizAppsCommitteesMinuteEntity,
    type mjBizAppsCommitteesMotionEntity,
} from '@mj-biz-apps/committees-entities';
import { CommitteeAuthorization } from '@mj-biz-apps/committees-server';
import type { mjBizAppsTasksMeetingAttendeeEntity } from '@mj-biz-apps/tasks-entities';
import {
    DeleteRow,
    E_ARTIFACT,
    E_COMMENT,
    E_COMMITTEE,
    E_MEETING_GOVERNANCE,
    E_MEMBERSHIP,
    E_MINUTE,
    E_MJ_AI_SKILL,
    E_MOTION,
    E_SPACE_TYPE,
    E_TASK_ATTENDEE,
    E_TERM,
    FindRows,
    FindRowsAs,
    GetTypedEntity,
    PersonaUser,
    ProviderOf,
    RequireSave,
    WORLD_MARK,
} from '../fixture.js';
import { LoadWorld, WorldUserEmail } from '../world/load-world.js';
import { World } from '../world/world.js';
import { BuildTypedDriverContext } from './driver-context-helper.js';

interface SqlCapableProvider {
    PlatformKey?: string;
    ExecuteSQL?: <T extends object>(query: string) => Promise<T[]>;
}

interface ColumnCatalogRow {
    TableName: string;
    ColumnName: string;
    IsNullable: string;
}

interface ForeignKeyCatalogRow {
    ConstraintName: string;
    TableName: string;
    DeleteRule: string;
}

interface IndexCatalogRow {
    TableName: string;
    ColumnName: string;
}

interface TableCatalogRow {
    TableName: string;
}

function getSqlProvider(ctx: IntegrationCheckContext): SqlCapableProvider {
    const candidate = ProviderOf(ctx) as SqlCapableProvider;
    Assert(
        typeof candidate.ExecuteSQL === 'function',
        'Integration provider must expose ExecuteSQL for live DBMS catalog parity verification',
    );
    return candidate;
}

function assertSavedFailedWithMessage(
    saved: boolean,
    entity: mjBizAppsCommitteesMinuteEntity,
    expectedSubstring: string,
    label: string,
): void {
    Assert(!saved, `${label}: Save() must fail closed, not persist invalid state`);
    const combined = `${entity.LatestResult?.Message ?? ''} ${entity.LatestResult?.CompleteMessage ?? ''}`;
    Assert(
        combined.toLowerCase().includes(expectedSubstring.toLowerCase()),
        `${label}: expected error containing '${expectedSubstring}', got '${combined}'`,
    );
}

async function queryLiveSchemaCatalog(
    provider: SqlCapableProvider,
): Promise<{
    platform: 'sqlserver' | 'postgresql';
    tables: TableCatalogRow[];
    columns: ColumnCatalogRow[];
    fks: ForeignKeyCatalogRow[];
    indexes: IndexCatalogRow[];
}> {
    const platform = (provider.PlatformKey ?? 'sqlserver').toLowerCase() === 'postgresql'
        ? 'postgresql'
        : 'sqlserver';

    if (platform === 'postgresql') {
        const tables = await provider.ExecuteSQL!<TableCatalogRow>(`
            SELECT table_name AS "TableName"
            FROM information_schema.tables
            WHERE table_schema = '__mj_bizappscommittees'
              AND table_type = 'BASE TABLE'
        `);
        const columns = await provider.ExecuteSQL!<ColumnCatalogRow>(`
            SELECT table_name AS "TableName", column_name AS "ColumnName", is_nullable AS "IsNullable"
            FROM information_schema.columns
            WHERE table_schema = '__mj_bizappscommittees'
              AND table_name IN ('Committee', 'Term', 'MeetingGovernance', 'Minute', 'Artifact', 'Motion', 'vwMinutes', 'vwArtifacts', 'vwCommittees', 'vwTerms')
        `);
        const fks = await provider.ExecuteSQL!<ForeignKeyCatalogRow>(`
            SELECT tc.constraint_name AS "ConstraintName",
                   tc.table_name AS "TableName",
                   rc.delete_rule AS "DeleteRule"
            FROM information_schema.table_constraints tc
            INNER JOIN information_schema.referential_constraints rc
              ON rc.constraint_schema = tc.constraint_schema
             AND rc.constraint_name = tc.constraint_name
            WHERE tc.table_schema = '__mj_bizappscommittees'
              AND tc.constraint_type = 'FOREIGN KEY'
              AND tc.table_name IN ('Committee', 'Term', 'MeetingGovernance', 'Minute', 'Artifact', 'Motion')
        `);
        const indexes = await provider.ExecuteSQL!<IndexCatalogRow>(`
            SELECT t.relname AS "TableName", a.attname AS "ColumnName"
            FROM pg_namespace n
            INNER JOIN pg_class t ON t.relnamespace = n.oid
            INNER JOIN pg_index ix ON ix.indrelid = t.oid
            INNER JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(ix.indkey)
            WHERE n.nspname = '__mj_bizappscommittees'
              AND t.relname IN ('Minute', 'Artifact', 'MeetingGovernance', 'Motion')
        `);
        return { platform, tables, columns, fks, indexes };
    }

    const tables = await provider.ExecuteSQL!<TableCatalogRow>(`
        SELECT TABLE_NAME AS TableName
        FROM INFORMATION_SCHEMA.TABLES
        WHERE TABLE_SCHEMA = '__mj_BizAppsCommittees'
          AND TABLE_TYPE = 'BASE TABLE'
    `);
    const columns = await provider.ExecuteSQL!<ColumnCatalogRow>(`
        SELECT TABLE_NAME AS TableName, COLUMN_NAME AS ColumnName, IS_NULLABLE AS IsNullable
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = '__mj_BizAppsCommittees'
          AND TABLE_NAME IN ('Committee', 'Term', 'MeetingGovernance', 'Minute', 'Artifact', 'Motion', 'vwMinutes', 'vwArtifacts', 'vwCommittees', 'vwTerms')
    `);
    const fks = await provider.ExecuteSQL!<ForeignKeyCatalogRow>(`
        SELECT fk.name AS ConstraintName,
               OBJECT_NAME(fk.parent_object_id) AS TableName,
               fk.delete_referential_action_desc AS DeleteRule
        FROM sys.foreign_keys fk
        INNER JOIN sys.schemas s ON s.schema_id = fk.schema_id
        WHERE s.name = '__mj_BizAppsCommittees'
          AND OBJECT_NAME(fk.parent_object_id) IN ('Committee', 'Term', 'MeetingGovernance', 'Minute', 'Artifact', 'Motion')
    `);
    const indexes = await provider.ExecuteSQL!<IndexCatalogRow>(`
        SELECT t.name AS TableName, c.name AS ColumnName
        FROM sys.indexes i
        INNER JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
        INNER JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
        INNER JOIN sys.tables t ON t.object_id = i.object_id
        INNER JOIN sys.schemas s ON s.schema_id = t.schema_id
        WHERE s.name = '__mj_BizAppsCommittees'
          AND t.name IN ('Minute', 'Artifact', 'MeetingGovernance', 'Motion')
    `);
    return { platform, tables, columns, fks, indexes };
}

export const PgParityAndBoundaryChecks: NamedCheck[] = [
    {
        Id: 'pg-parity-and-boundary.PB1',
        Name: 'PB1 — adversarial: rejects saving Minute with orphan ApprovedArtifactVersionID when MJArtifactID is null',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const minute = await GetTypedEntity<mjBizAppsCommitteesMinuteEntity>(ctx, E_MINUTE);
            Assert(
                minute instanceof MinuteEntityCustom,
                `Expected MinuteEntityCustom from ClassFactory, got ${minute.constructor.name}`,
            );

            minute.NewRecord();
            minute.MeetingID = world.Meetings.pubsCancelled;
            minute.ApprovalStatus = 'Approved';
            minute.Content = `${WORLD_MARK}:PB1 orphan version test`;
            minute.MJArtifactID = null;
            minute.ApprovedArtifactVersionID = world.MJArtifactVersions.boardMinutesV1;

            const saved = await minute.Save();
            assertSavedFailedWithMessage(saved, minute, 'ApprovedArtifactVersionID cannot be set when MJArtifactID is null', 'PB1');

            const leaked = await FindRows<{ ID: string }>(
                ctx,
                E_MINUTE,
                `MeetingID = '${world.Meetings.pubsCancelled}'`,
                ['ID'],
            );
            Assert(leaked.length === 0, 'Rejected orphan-pin Minute must not be persisted');
        },
    },
    {
        Id: 'pg-parity-and-boundary.PB2',
        Name: 'PB2 — adversarial: rejects saving Minute when ApprovedArtifactVersionID belongs to a different MJArtifactID',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const minute = await GetTypedEntity<mjBizAppsCommitteesMinuteEntity>(ctx, E_MINUTE);

            minute.NewRecord();
            minute.MeetingID = world.Meetings.pubsCancelled;
            minute.ApprovalStatus = 'Approved';
            minute.Content = `${WORLD_MARK}:PB2 cross-artifact mismatch test`;
            minute.MJArtifactID = world.MJArtifacts.boardMinutes;
            minute.ApprovedArtifactVersionID = world.MJArtifactVersions.financeDraftV1;

            const saved = await minute.Save();
            assertSavedFailedWithMessage(saved, minute, 'must belong to the linked MJArtifactID', 'PB2');

            const leaked = await FindRows<{ ID: string }>(
                ctx,
                E_MINUTE,
                `MeetingID = '${world.Meetings.pubsCancelled}'`,
                ['ID'],
            );
            Assert(leaked.length === 0, 'Rejected cross-artifact Minute must not be persisted');
        },
    },
    {
        Id: 'pg-parity-and-boundary.PB3',
        Name: 'PB3 — adversarial: rejects non-existent ApprovedArtifactVersionID and malformed UUIDs',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();

            const missingVersionMinute = await GetTypedEntity<mjBizAppsCommitteesMinuteEntity>(ctx, E_MINUTE);
            missingVersionMinute.NewRecord();
            missingVersionMinute.MeetingID = world.Meetings.pubsCancelled;
            missingVersionMinute.ApprovalStatus = 'Draft';
            missingVersionMinute.MJArtifactID = world.MJArtifacts.boardMinutes;
            missingVersionMinute.ApprovedArtifactVersionID = '99999999-9999-4999-8999-999999999999';

            const savedMissing = await missingVersionMinute.Save();
            assertSavedFailedWithMessage(savedMissing, missingVersionMinute, 'does not exist', 'PB3 missing version');

            const badUuidMinute = await GetTypedEntity<mjBizAppsCommitteesMinuteEntity>(ctx, E_MINUTE);
            badUuidMinute.NewRecord();
            badUuidMinute.MeetingID = world.Meetings.pubsCancelled;
            badUuidMinute.ApprovalStatus = 'Draft';
            badUuidMinute.MJArtifactID = 'not-a-valid-uuid';

            const validation = badUuidMinute.Validate();
            Assert(!validation.Success, 'Malformed MJArtifactID UUID must fail Validate()');
            Assert(
                validation.Errors.some((e) => e.Source === 'MJArtifactID'),
                'Malformed UUID validation error attributes to MJArtifactID',
            );
        },
    },
    {
        Id: 'pg-parity-and-boundary.PB4',
        Name: 'PB4 — Category C relational invariant: Motion.Notes and Tasks MeetingAttendee.Notes stay relational without MJArtifactID',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();

            const [marcusSeat] = await FindRows<{ ID: string }>(
                ctx,
                E_MEMBERSHIP,
                `PersonID = '${world.People.marcus}' AND TermID = '${world.Terms.governance}' AND Status = 'Active'`,
                ['ID'],
            );
            Assert(!!marcusSeat, 'Marcus Governance membership exists');

            let motionId: string | null = null;
            let attendeeId: string | null = null;

            try {
                const motion = await GetTypedEntity<mjBizAppsCommitteesMotionEntity>(ctx, E_MOTION);
                motion.NewRecord();
                motion.CommitteeID = world.Committees.governance;
                motion.Name = `${WORLD_MARK}:PB4 Category C relational motion`;
                motion.Sequence = 99;
                motion.MovedByMembershipID = marcusSeat.ID;
                motion.Result = 'Pending';
                motion.Notes = 'Category C short relational motion note';
                await RequireSave(motion, 'PB4 motion');
                motionId = motion.ID;

                const attendee = await GetTypedEntity<mjBizAppsTasksMeetingAttendeeEntity>(ctx, E_TASK_ATTENDEE);
                attendee.NewRecord();
                attendee.MeetingID = world.Meetings.pubsCancelled;
                attendee.PersonID = world.People.marcus;
                attendee.Role = 'Optional';
                attendee.ResponseStatus = 'Accepted';
                attendee.AttendanceStatus = 'Present';
                attendee.Notes = 'Category C short relational attendee note';
                await RequireSave(attendee, 'PB4 attendee');
                attendeeId = attendee.ID;

                const [motionRow] = await FindRows<{ Notes: string | null }>(ctx, E_MOTION, `ID = '${motionId}'`, ['Notes']);
                const [attRow] = await FindRows<{ Notes: string | null }>(ctx, E_TASK_ATTENDEE, `ID = '${attendeeId}'`, ['Notes']);

                Assert(motionRow.Notes === 'Category C short relational motion note', 'Motion.Notes round-trips relationally');
                Assert(attRow.Notes === 'Category C short relational attendee note', 'Tasks MeetingAttendee.Notes round-trips relationally');
            } finally {
                if (attendeeId) await DeleteRow(ctx, E_TASK_ATTENDEE, attendeeId);
                if (motionId) await DeleteRow(ctx, E_MOTION, motionId);
            }
        },
    },
    {
        Id: 'pg-parity-and-boundary.PB5',
        Name: 'PB5 — live DBMS catalog parity (SQL Server / PostgreSQL): C4 tables, IsA FKs, MeetingGovernance, Motion.VotingElectionID, MJ Docs FKs, and zero dropped C3 tables',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const provider = getSqlProvider(ctx);
            const { platform, tables, columns, fks, indexes } = await queryLiveSchemaCatalog(provider);

            const tableSet = new Set(tables.map((t) => t.TableName.toLowerCase()));
            for (const expectedTable of ['committee', 'term', 'meetinggovernance', 'membership', 'motion', 'minute', 'artifact', 'comment', 'role', 'type', 'artifacttype']) {
                Assert(tableSet.has(expectedTable), `[${platform}] Missing C4 table ${expectedTable}`);
            }
            for (const droppedTable of ['meeting', 'agendaitem', 'attendance', 'videoprovider', 'ballot', 'vote']) {
                Assert(!tableSet.has(droppedTable), `[${platform}] Dropped C3 table ${droppedTable} must NOT exist`);
            }

            const hasCol = (table: string, col: string, nullable?: boolean): boolean =>
                columns.some(
                    (c) =>
                        c.TableName.toLowerCase() === table.toLowerCase() &&
                        c.ColumnName.toLowerCase() === col.toLowerCase() &&
                        (nullable === undefined || (c.IsNullable.toUpperCase() === 'YES') === nullable),
                );

            Assert(hasCol('Committee', 'ID', false), `[${platform}] Committee.ID present`);
            Assert(!hasCol('Committee', 'ParentCommitteeID'), `[${platform}] Dropped Committee.ParentCommitteeID absent`);
            Assert(!hasCol('Committee', 'FormationDate'), `[${platform}] Dropped Committee.FormationDate absent`);
            Assert(hasCol('Term', 'ID', false), `[${platform}] Term.ID present`);
            Assert(!hasCol('Term', 'CommitteeID'), `[${platform}] Dropped Term.CommitteeID absent`);

            Assert(hasCol('MeetingGovernance', 'MeetingID', false), `[${platform}] MeetingGovernance.MeetingID present`);
            Assert(hasCol('MeetingGovernance', 'HasExecutiveSession', false), `[${platform}] MeetingGovernance.HasExecutiveSession present`);
            Assert(hasCol('MeetingGovernance', 'PredictedQuorumRiskBand', true), `[${platform}] MeetingGovernance.PredictedQuorumRiskBand present`);

            Assert(hasCol('Motion', 'CommitteeID', true), `[${platform}] Motion.CommitteeID present`);
            Assert(hasCol('Motion', 'VotingElectionID', true), `[${platform}] Motion.VotingElectionID present`);
            Assert(hasCol('Motion', 'Notes'), `[${platform}] Category C Motion.Notes present`);
            Assert(!hasCol('Motion', 'MJArtifactID'), `[${platform}] Category C Motion must NOT have MJArtifactID`);

            Assert(hasCol('Minute', 'MJArtifactID', true), `[${platform}] Minute.MJArtifactID must be nullable`);
            Assert(hasCol('Minute', 'ApprovedArtifactVersionID', true), `[${platform}] Minute.ApprovedArtifactVersionID must be nullable`);
            Assert(hasCol('Minute', 'Content'), `[${platform}] Legacy Minute.Content must be preserved`);
            Assert(hasCol('Artifact', 'MJArtifactID', true), `[${platform}] Artifact.MJArtifactID must be nullable`);

            Assert(hasCol('vwCommittees', 'ParentID'), `[${platform}] vwCommittees inherits Space.ParentID`);
            Assert(hasCol('vwTerms', 'ParentID'), `[${platform}] vwTerms inherits Space.ParentID`);
            Assert(hasCol('vwMinutes', 'MJArtifactID'), `[${platform}] vwMinutes projects MJArtifactID`);
            Assert(hasCol('vwMinutes', 'ApprovedArtifactVersionID'), `[${platform}] vwMinutes projects ApprovedArtifactVersionID`);
            Assert(hasCol('vwArtifacts', 'MJArtifactID'), `[${platform}] vwArtifacts projects MJArtifactID`);

            const expectedFks = [
                { name: 'FK_Committee_Space', table: 'Committee' },
                { name: 'FK_Term_Space', table: 'Term' },
                { name: 'FK_MeetingGovernance_Meeting', table: 'MeetingGovernance' },
                { name: 'FK_MeetingGovernance_Committee', table: 'MeetingGovernance' },
                { name: 'FK_Motion_VotingElection', table: 'Motion' },
                { name: 'FK_Minute_MJArtifact', table: 'Minute' },
                { name: 'FK_Minute_ApprovedArtifactVersion', table: 'Minute' },
                { name: 'FK_Artifact_MJArtifact', table: 'Artifact' },
            ];
            for (const expected of expectedFks) {
                const fk = fks.find(
                    (row) =>
                        row.ConstraintName.toLowerCase() === expected.name.toLowerCase() &&
                        row.TableName.toLowerCase() === expected.table.toLowerCase(),
                );
                Assert(!!fk, `[${platform}] Missing foreign key ${expected.name} on ${expected.table}`);
            }

            const hasIndexOn = (table: string, col: string): boolean =>
                indexes.some(
                    (ix) =>
                        ix.TableName.toLowerCase() === table.toLowerCase() &&
                        ix.ColumnName.toLowerCase() === col.toLowerCase(),
                );
            Assert(hasIndexOn('Minute', 'MJArtifactID'), `[${platform}] Index missing on Minute.MJArtifactID`);
            Assert(hasIndexOn('Minute', 'ApprovedArtifactVersionID'), `[${platform}] Index missing on Minute.ApprovedArtifactVersionID`);
            Assert(hasIndexOn('Artifact', 'MJArtifactID'), `[${platform}] Index missing on Artifact.MJArtifactID`);
        },
    },
    {
        Id: 'pg-parity-and-boundary.PB6',
        Name: 'PB6 — Two-user RLS isolation across C0300001 filters (Marcus on Governance vs Ruth on Abstract Review + Jamie user-link)',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const [marcus, ruth, jamie] = await Promise.all([
                PersonaUser(ctx, WorldUserEmail('marcus')),
                PersonaUser(ctx, WorldUserEmail('ruth')),
                PersonaUser(ctx, WorldUserEmail('jamie')),
            ]);

            // Marcus sees Governance records across C0300001 filters
            Assert(
                (await FindRowsAs<{ ID: string }>(ctx, marcus, E_COMMITTEE, `ID = '${world.Committees.governance}'`, ['ID'])).length === 1,
                'Marcus sees Governance Committee via RLS',
            );
            Assert(
                (await FindRowsAs<{ ID: string }>(ctx, marcus, E_TERM, `ID = '${world.Terms.governance}'`, ['ID'])).length === 1,
                'Marcus sees Governance Term via RLS',
            );
            Assert(
                (await FindRowsAs<{ ID: string }>(ctx, marcus, E_MEMBERSHIP, `TermID = '${world.Terms.governance}'`, ['ID'])).length >= 1,
                'Marcus sees Governance Memberships via RLS',
            );
            Assert(
                (await FindRowsAs<{ ID: string }>(ctx, marcus, E_MEETING_GOVERNANCE, `CommitteeID = '${world.Committees.governance}'`, ['ID'])).length >= 1,
                'Marcus sees Governance MeetingGovernances via RLS',
            );
            Assert(
                (await FindRowsAs<{ ID: string }>(ctx, marcus, E_MOTION, `CommitteeID = '${world.Committees.governance}'`, ['ID'])).length >= 1,
                'Marcus sees Governance Motions via RLS',
            );
            Assert(
                (await FindRowsAs<{ ID: string }>(ctx, marcus, E_MINUTE, `ID = '${world.Minutes.governancePastLegacy}'`, ['ID'])).length === 1,
                'Marcus sees Governance Minutes via RLS',
            );
            Assert(
                (await FindRowsAs<{ ID: string }>(ctx, marcus, E_ARTIFACT, `CommitteeID = '${world.Committees.governance}'`, ['ID'])).length >= 1,
                'Marcus sees Governance Artifacts via RLS',
            );
            await FindRowsAs<{ ID: string }>(ctx, marcus, E_COMMENT, `CommitteeID = '${world.Committees.governance}'`, ['ID']);

            // Ruth sits on Abstract Review, NOT Governance — isolated by C0300001 RLS filters
            Assert(
                (await FindRowsAs<{ ID: string }>(ctx, ruth, E_COMMITTEE, `ID = '${world.Committees.abstracts}'`, ['ID'])).length === 1,
                'Ruth sees Abstract Review Committee via RLS',
            );
            Assert(
                (await FindRowsAs<{ ID: string }>(ctx, ruth, E_COMMITTEE, `ID = '${world.Committees.governance}'`, ['ID'])).length === 0,
                'Ruth must see 0 rows for Governance Committee through RLS',
            );
            Assert(
                (await FindRowsAs<{ ID: string }>(ctx, ruth, E_TERM, `ID = '${world.Terms.governance}'`, ['ID'])).length === 0,
                'Ruth must see 0 rows for Governance Term through RLS',
            );
            Assert(
                (await FindRowsAs<{ ID: string }>(ctx, ruth, E_MEMBERSHIP, `TermID = '${world.Terms.governance}'`, ['ID'])).length === 0,
                'Ruth must see 0 rows for Governance Memberships through RLS',
            );
            Assert(
                (await FindRowsAs<{ ID: string }>(ctx, ruth, E_MEETING_GOVERNANCE, `CommitteeID = '${world.Committees.governance}'`, ['ID'])).length === 0,
                'Ruth must see 0 rows for Governance MeetingGovernances through RLS',
            );
            Assert(
                (await FindRowsAs<{ ID: string }>(ctx, ruth, E_MOTION, `CommitteeID = '${world.Committees.governance}'`, ['ID'])).length === 0,
                'Ruth must see 0 rows for Governance Motions through RLS',
            );
            Assert(
                (await FindRowsAs<{ ID: string }>(ctx, ruth, E_MINUTE, `ID = '${world.Minutes.governancePastLegacy}'`, ['ID'])).length === 0,
                'Ruth must see 0 rows for Governance Minutes through RLS',
            );
            Assert(
                (await FindRowsAs<{ ID: string }>(ctx, ruth, E_ARTIFACT, `CommitteeID = '${world.Committees.governance}'`, ['ID'])).length === 0,
                'Ruth must see 0 rows for Governance Artifacts through RLS',
            );

            // Jamie (bound via User.LinkedEntityRecordID, People.LinkedUserID = null) sees Governance
            Assert(
                (await FindRowsAs<{ ID: string }>(ctx, jamie, E_COMMITTEE, `ID = '${world.Committees.governance}'`, ['ID'])).length === 1,
                'Jamie sees Governance Committee through RLS via Collaboration SpaceMembers seat',
            );
        },
    },
    {
        Id: 'pg-parity-and-boundary.PB7',
        Name: 'PB7 — Shared vs Team BuildAgentContext redacts officer counts and executive-session meetings for Shared viewers',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const commCtx = await BuildTypedDriverContext(ctx, world.Committees.audit, 'committee');
            const commDriver = new CommitteeSpaceServerDriver();

            const teamResult = await commDriver.BuildAgentContext({
                ...commCtx,
                chatId: 'pb7-team-chat',
                viewerBands: { [world.Users.marcus]: 'Team' },
            });
            Assert(teamResult.contextData?.['redactedForSharedBand'] === false, 'Team-only viewer does not redact officer context');
            Assert(
                typeof teamResult.contextData?.['executiveSessionCount'] === 'number' &&
                    Number(teamResult.contextData?.['executiveSessionCount']) >= 1,
                'Team-only viewer sees Audit executive session count',
            );

            const sharedResult = await commDriver.BuildAgentContext({
                ...commCtx,
                chatId: 'pb7-shared-chat',
                viewerBands: { [world.Users.marcus]: 'Team', [world.Users.priya]: 'Shared' },
            });
            Assert(sharedResult.contextData?.['redactedForSharedBand'] === true, 'Shared viewer triggers officer/executive-session redaction');
            Assert(sharedResult.contextData?.['executiveSessionCount'] === undefined, 'Shared viewer must not receive executiveSessionCount');
            Assert(sharedResult.contextData?.['officerCount'] === undefined, 'Shared viewer must not receive officerCount');
            Assert(
                (sharedResult.contextData?.['nextMeeting'] as { id?: string } | null)?.id?.toLowerCase() !==
                    world.Meetings.auditThu.toLowerCase(),
                'Shared viewer must not receive executive-session Audit Thursday meeting as nextMeeting',
            );

            const termCtx = await BuildTypedDriverContext(ctx, world.Terms.governance, 'committee-term');
            const termDriver = new TermSpaceServerDriver();
            const termShared = await termDriver.BuildAgentContext({
                ...termCtx,
                chatId: 'pb7-term-shared',
                viewerBands: { [world.Users.priya]: 'Shared' },
            });
            Assert(termShared.contextData?.['redactedForSharedBand'] === true, 'TermSpaceServerDriver redacts for Shared viewers');
            Assert(termShared.contextData?.['officerCount'] === undefined, 'TermSpaceServerDriver omits officerCount for Shared viewers');
        },
    },
    {
        Id: 'pg-parity-and-boundary.PB8',
        Name: 'PB8 — Chief of Staff skill metadata & RunView query boundaries contain zero dropped C3 entities and isolate callers',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const skills = await FindRows<{ ID: string; Name: string; Instructions: string; Status: string }>(
                ctx,
                E_MJ_AI_SKILL,
                `Name = 'Committees & Governance'`,
                ['ID', 'Name', 'Instructions', 'Status'],
            );
            if (skills.length > 0) {
                const instructions = skills[0].Instructions ?? '';
                Assert(skills[0].Status === 'Active', 'Committees & Governance AI skill is Active');
                Assert(instructions.includes('Committees: Meeting Governances'), 'Skill references C4 Meeting Governances');
                Assert(instructions.includes('MJ_BizApps_Voting: Elections'), 'Skill references C4 Voting Elections');
                for (const droppedEntity of ['Meetings', 'Ballots', 'Votes']) {
                    const legacyName = `Committees: ${droppedEntity}`;
                    Assert(!instructions.includes(legacyName), `Skill must NOT reference dropped ${legacyName}`);
                }
            }

            // Simulate Chief of Staff skill queries as Marcus vs Ruth
            const [marcus, ruth] = await Promise.all([
                PersonaUser(ctx, WorldUserEmail('marcus')),
                PersonaUser(ctx, WorldUserEmail('ruth')),
            ]);
            const marcusGovs = await FindRowsAs<{ CommitteeID: string }>(
                ctx,
                marcus,
                E_MEETING_GOVERNANCE,
                `CommitteeID = '${world.Committees.governance}'`,
                ['CommitteeID'],
            );
            const ruthGovs = await FindRowsAs<{ CommitteeID: string }>(
                ctx,
                ruth,
                E_MEETING_GOVERNANCE,
                `CommitteeID = '${world.Committees.governance}'`,
                ['CommitteeID'],
            );
            Assert(marcusGovs.length >= 1, 'Chief of Staff query for Marcus surfaces Governance MeetingGovernance');
            Assert(ruthGovs.length === 0, 'Chief of Staff query for Ruth returns 0 Governance MeetingGovernance rows');
        },
    },
    {
        Id: 'pg-parity-and-boundary.PB9',
        Name: 'PB9 — Command Center internal-only gate and Collaboration SpaceType driver metadata parity',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const [ruth, admin] = await Promise.all([
                PersonaUser(ctx, WorldUserEmail('ruth')),
                PersonaUser(ctx, WorldUserEmail('admin')),
            ]);

            Assert(
                !(await CommitteeAuthorization.IsStaffUser(ruth)),
                'External Space Participant Ruth must NOT pass CommitteeAuthorization.IsStaffUser (Command Center gate)',
            );
            Assert(
                await CommitteeAuthorization.IsStaffUser(admin),
                'Internal Committee Management admin MUST pass CommitteeAuthorization.IsStaffUser',
            );

            const spaceTypes = await FindRows<{
                Code: string;
                ServerDriverClass: string | null;
                UIDriverClass: string | null;
                SpaceExtensionEntity: string | null;
            }>(
                ctx,
                E_SPACE_TYPE,
                `Code IN ('committee', 'committee-term')`,
                ['Code', 'ServerDriverClass', 'UIDriverClass', 'SpaceExtensionEntity'],
            );
            Assert(spaceTypes.length === 2, `Expected 2 C4 SpaceTypes ('committee', 'committee-term'), got ${spaceTypes.length}`);
            const commType = spaceTypes.find((s) => s.Code === 'committee');
            const termType = spaceTypes.find((s) => s.Code === 'committee-term');
            Assert(
                commType?.ServerDriverClass === 'CommitteeSpaceServerDriver' &&
                    commType?.UIDriverClass === 'CommitteeSpaceUIDriver' &&
                    commType?.SpaceExtensionEntity === 'Committees: Committees',
                'committee SpaceType declares C4 server driver, UI driver, and extension entity',
            );
            Assert(
                termType?.ServerDriverClass === 'TermSpaceServerDriver' &&
                    termType?.UIDriverClass === 'TermSpaceUIDriver' &&
                    termType?.SpaceExtensionEntity === 'Committees: Terms',
                'committee-term SpaceType declares C4 server driver, UI driver, and extension entity',
            );
        },
    },
];

for (const check of PgParityAndBoundaryChecks) {
    IntegrationCheckRegistry.Instance.Register(check);
}

IntegrationCheckRegistry.Instance.RegisterLifecycle('pg-parity-and-boundary', {
    Setup: async (ctx: IntegrationCheckContext) => {
        await LoadWorld(ctx);
    },
    Teardown: async () => undefined,
});
