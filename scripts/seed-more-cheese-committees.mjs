#!/usr/bin/env node
/**
 * International Cheese Federation (ICF) — "More Cheese" Committees 6.3 Showcase Seeder
 *
 * Idempotently seeds a rich, executive-demo-ready governance dataset on top of the C4
 * clean-sheet architecture (Collaboration Spaces IsA + BizApps Tasks Meetings/Tasks +
 * BizApps Voting Elections + Dual-Band MJ Docs).
 *
 * Usage:
 *   pnpm run seed:showcase
 *   node scripts/seed-more-cheese-committees.mjs
 *   node scripts/seed-more-cheese-committees.mjs --presenter you@example.com
 *   DB_PLATFORM=postgresql node scripts/seed-more-cheese-committees.mjs
 *
 * Every write goes through typed MJ BaseEntity subclasses and C4 drivers/services
 * (zero raw SQL mutations). Re-running is 100% idempotent.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadEnvFrom } from '../test-harnesses/load-env.mjs';

const args = process.argv.slice(2);
const argValue = (flag) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : null;
};
const presenterEmail = (argValue('--presenter') ?? process.env.MJ_DEV_AUTH_DEFAULT_EMAIL ?? 'amith@bluecypress.io').trim().toLowerCase();
const summaryDir = argValue('--summary-dir');

if (!process.env.DB_DATABASE && !process.env.PG_DATABASE) {
    loadEnvFrom(import.meta.url);
}

const platform = (process.env.DB_PLATFORM ?? 'sqlserver').trim().toLowerCase();
const isPostgres = platform === 'postgresql' || platform === 'postgres' || platform === 'pg';
const coreSchema = process.env.MJ_CORE_SCHEMA || '__mj';

const MARK = 'ICF-MC-SHOWCASE';
const COMMITTEES_ENTITY_ID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';

const E = {
    USER: 'MJ: Users',
    ROLE: 'MJ: Roles',
    USER_ROLE: 'MJ: User Roles',
    APPLICATION: 'MJ: Applications',
    USER_APP: 'MJ: User Applications',
    ENTITY: 'MJ: Entities',
    MJ_ARTIFACT: 'MJ: Artifacts',
    MJ_ARTIFACT_TYPE: 'MJ: Artifact Types',
    MJ_ARTIFACT_VERSION: 'MJ: Artifact Versions',
    ORG: 'MJ_BizApps_Common: Organizations',
    PERSON: 'MJ_BizApps_Common: People',
    SPACE: 'MJ_BizApps_Collaboration: Spaces',
    SPACE_MEMBER: 'MJ_BizApps_Collaboration: Space Members',
    SPACE_ITEM: 'MJ_BizApps_Collaboration: Space Items',
    TASK: 'MJ_BizApps_Tasks: Tasks',
    TASK_TYPE: 'MJ_BizApps_Tasks: Task Types',
    TASK_LINK: 'MJ_BizApps_Tasks: Task Links',
    TASK_ASSIGNMENT: 'MJ_BizApps_Tasks: Task Assignments',
    TASK_ROLE: 'MJ_BizApps_Tasks: Task Roles',
    MEETING: 'MJ_BizApps_Tasks: Meetings',
    MEETING_LINK: 'MJ_BizApps_Tasks: Meeting Links',
    AGENDA_ITEM: 'MJ_BizApps_Tasks: Meeting Agenda Items',
    AGENDA_TYPE: 'MJ_BizApps_Tasks: Meeting Agenda Item Types',
    ATTENDEE: 'MJ_BizApps_Tasks: Meeting Attendees',
    MEETING_NOTE: 'MJ_BizApps_Tasks: Meeting Notes',
    COMMITTEE: 'Committees: Committees',
    COMMITTEE_TYPE: 'Committees: Types',
    COMMITTEE_ROLE: 'Committees: Roles',
    TERM: 'Committees: Terms',
    MEMBERSHIP: 'Committees: Memberships',
    MEETING_GOV: 'Committees: Meeting Governances',
    MOTION: 'Committees: Motions',
    MINUTE: 'Committees: Minutes',
    ARTIFACT: 'Committees: Artifacts',
    ARTIFACT_TYPE: 'Committees: Artifact Types',
    COMMENT: 'Committees: Comments',
    ELECTION: 'MJ_BizApps_Voting: Elections',
    ELECTION_CONTEST: 'MJ_BizApps_Voting: Election Contests',
    ELECTION_OPTION: 'MJ_BizApps_Voting: Contest Options',
    VOTER: 'MJ_BizApps_Voting: Voters',
};

const q = (v) => String(v ?? '').replace(/'/g, "''");

function utcToday() {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function utcDay(offsetDays, hourUtc = 16) {
    const d = utcToday();
    d.setUTCDate(d.getUTCDate() + offsetDays);
    d.setUTCHours(hourUtc, 0, 0, 0);
    return d;
}

function svgAvatar(initials, bgHex) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">`
        + `<rect width="96" height="96" rx="48" fill="${bgHex}"/>`
        + `<text x="48" y="57" text-anchor="middle" fill="#ffffff" font-family="Inter,system-ui,sans-serif" font-size="34" font-weight="700">${initials}</text>`
        + `</svg>`;
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

async function connect() {
    if (isPostgres) {
        const { PostgreSQLDataProvider, PostgreSQLProviderConfigData } = await import('@memberjunction/postgresql-dataprovider');
        const { SetProvider, StartupManager } = await import('@memberjunction/core');
        const { GetServerPrincipal, UserCache } = await import('@memberjunction/generic-database-provider');
        const provider = new PostgreSQLDataProvider();
        await provider.Config(
            new PostgreSQLProviderConfigData(
                {
                    Host: process.env.DB_HOST ?? process.env.PG_HOST ?? 'localhost',
                    Port: Number(process.env.DB_PORT ?? process.env.PG_PORT ?? 5432),
                    Database: process.env.DB_DATABASE ?? process.env.PG_DATABASE,
                    User: process.env.DB_USERNAME ?? process.env.PG_USERNAME,
                    Password: process.env.DB_PASSWORD ?? process.env.PG_PASSWORD,
                    MaxConnections: 10,
                    MinConnections: 1,
                    MJCoreSchemaName: coreSchema,
                },
                coreSchema,
                1,
            ),
        );
        SetProvider(provider);
        await UserCache.Instance.Refresh(provider);
        await StartupManager.Instance.Startup(false, GetServerPrincipal() ?? undefined, provider);
        return { provider, users: UserCache.Users, close: () => provider.Dispose() };
    }

    const sqlProviderEntry = rootReq.resolve('@memberjunction/sqlserver-dataprovider');
    const sql = createRequire(sqlProviderEntry)('mssql');
    const pool = await new sql.ConnectionPool({
        server: process.env.DB_HOST ?? 'localhost',
        port: Number(process.env.DB_PORT ?? 1433),
        database: process.env.DB_DATABASE,
        user: process.env.DB_USERNAME,
        password: process.env.DB_PASSWORD,
        options: { trustServerCertificate: true, encrypt: false },
        pool: { max: 10, min: 1 },
        requestTimeout: 60_000,
    }).connect();
    const { setupSQLServerClient, SQLServerProviderConfigData, UserCache } = await import('@memberjunction/sqlserver-dataprovider');
    const provider = await setupSQLServerClient(new SQLServerProviderConfigData(pool, coreSchema));
    await UserCache.Instance.Refresh(provider);
    return { provider, users: UserCache.Users, close: () => pool.close() };
}

const rootReq = createRequire(import.meta.url);
const integEntry = rootReq.resolve('@mj-biz-apps/committees-integration-tests');
const integPkgDir = dirname(dirname(integEntry));
const importFromInteg = (specifier) => {
    const pkgDir = join(integPkgDir, 'node_modules', ...specifier.split('/'));
    const pkgJsonPath = join(pkgDir, 'package.json');
    if (existsSync(pkgJsonPath)) {
        const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
        const dot = pkg.exports?.['.'];
        const rel = typeof dot === 'string' ? dot : (dot?.import ?? dot?.default ?? pkg.module ?? pkg.main ?? 'dist/index.js');
        return import(pathToFileURL(join(pkgDir, rel)).href);
    }
    return import(specifier);
};

async function bootstrapServerPackages() {
    const { BootstrapIntegrationRuntime } = await import('@mj-biz-apps/committees-integration-tests');
    BootstrapIntegrationRuntime();
}

async function main() {
    await bootstrapServerPackages();
    const runtime = await connect();

    try {
        const { CompositeKey, RunView } = await import('@memberjunction/core');
        const { UserCache } = await import('@memberjunction/generic-database-provider');
        const { MotionService } = await importFromInteg('@mj-biz-apps/committees-core');
        const { CommitteeSpaceServerDriver } = await importFromInteg('@mj-biz-apps/committees-core-entities-server');
        const { CommitteeEntityCustom, TermEntityCustom } = await import('@mj-biz-apps/committees-entities');
        const { VotingOpenElectionOperation, VotingGetMyBallotOperation, VotingCastBallotOperation } = await importFromInteg('@mj-biz-apps/voting-entities');

        const provider = runtime.provider;
        const systemUser =
            runtime.users.find((u) => u?.Type?.trim().toLowerCase() === 'owner')
            ?? runtime.users.find((u) => u?.Name?.toLowerCase() === 'system')
            ?? runtime.users[0];
        if (!systemUser) throw new Error('No Owner/System user found in UserCache');

        const rv = RunView.FromMetadataProvider(provider);

        async function findRows(entityName, extraFilter, fields, orderBy) {
            const r = await rv.RunView(
                { EntityName: entityName, ExtraFilter: extraFilter || undefined, Fields: fields, OrderBy: orderBy, ResultType: 'simple' },
                systemUser,
            );
            if (!r.Success) throw new Error(`RunView(${entityName}) failed: ${r.ErrorMessage}`);
            return r.Results ?? [];
        }

        async function findId(entityName, extraFilter) {
            const rows = await findRows(entityName, extraFilter, ['ID']);
            return rows[0]?.ID ?? null;
        }

        async function loadById(entity, id) {
            const key = new CompositeKey();
            key.KeyValuePairs.push({ FieldName: 'ID', Value: id });
            return entity.InnerLoad(key);
        }

        async function requireSave(entity, label) {
            const ok = await entity.Save();
            if (!ok) {
                throw new Error(`Save(${label}) failed: ${entity.LatestResult?.CompleteMessage ?? entity.LatestResult?.Message ?? 'unknown error'}`);
            }
        }

        const log = (msg) => console.log(`[ICF-Seed] ${msg}`);

        // 1. Organizations (ICF + authentic More Cheese creameries & guild schools)
        const ORG_SPECS = [
            { key: 'icf', name: 'International Cheese Federation (ICF)', website: 'https://morecheese.example', desc: 'Global trade and professional association of artisan cheesemakers, creameries, affineurs, and dairy educators.' },
            { key: 'verhoeven', name: 'Verhoeven & Daughters Fine Cheese', website: 'https://verhoevendaughtersfine.example', desc: 'Multi-generational washed-rind and alpine farmstead creamery.' },
            { key: 'womack', name: 'Womack Farmstead Creamery', website: 'https://womackfarmsteadcreamery.example', desc: 'Raw-milk pasture-raised alpine and tomme producer.' },
            { key: 'emberlea', name: 'Emberlea Fine Cheese', website: 'https://emberleafinecheese.example', desc: 'Artisan bloomy-rind and goat-milk cheesemakers.' },
            { key: 'elderfen', name: 'Elderfen Creamery', website: 'https://elderfencreamery.example', desc: 'Sheep-milk and cave-aged blue specialty creamery.' },
            { key: 'novacek', name: 'Novacek Cultures Co.', website: 'https://novacekculturesco.example', desc: 'Dairy cultures, starter strains, and aging-room microbiology laboratory.' },
            { key: 'heathercombe', name: 'Heathercombe Cheese School', website: 'https://heathercombecheeseschool.example', desc: 'Accredited affinage, sensory judging, and raw-milk food safety academy.' },
            { key: 'cellarcloth', name: 'Cellar Cloth Affineurs', website: 'https://cellarcloth.example', desc: 'Independent cave-aging and regional distribution guild partner.' },
            { key: 'bluebarn', name: 'Blue Barn Dairy', website: 'https://bluebarn.example', desc: 'Regional cooperative of small-herd farmstead dairies.' },
        ];
        const orgIds = {};
        for (const o of ORG_SPECS) {
            const existing = await findId(E.ORG, `Name = '${q(o.name)}'`);
            const rec = await provider.GetEntityObject(E.ORG, systemUser);
            if (existing) await loadById(rec, existing);
            else rec.NewRecord();
            rec.Name = o.name;
            rec.Website = o.website;
            rec.Status = 'Active';
            await requireSave(rec, `Organization ${o.name}`);
            orgIds[o.key] = rec.ID;
        }
        log(`Upserted ${ORG_SPECS.length} ICF & creamery organizations`);

        // 2. Lookup Committee Types, Roles, Agenda Item Types, Artifact Types, MJ Roles & Apps
        const typeRows = await findRows(E.COMMITTEE_TYPE, '', ['ID', 'Name']);
        const typeByName = new Map(typeRows.map((r) => [r.Name.toLowerCase(), r.ID]));
        const committeeTypes = {
            board: typeByName.get('board of directors') ?? typeRows[0]?.ID,
            standing: typeByName.get('standing committee') ?? typeRows[0]?.ID,
            adHoc: typeByName.get('ad hoc committee') ?? typeRows[0]?.ID,
            workgroup: typeByName.get('workgroup') ?? typeRows[0]?.ID,
            standards: typeByName.get('standards working group') ?? typeByName.get('standing committee') ?? typeRows[0]?.ID,
        };

        const roleRows = await findRows(E.COMMITTEE_ROLE, '', ['ID', 'Name']);
        const roleByName = new Map(roleRows.map((r) => [r.Name.toLowerCase(), r.ID]));
        const committeeRoles = {
            chair: roleByName.get('chair'),
            viceChair: roleByName.get('vice chair'),
            secretary: roleByName.get('secretary'),
            treasurer: roleByName.get('treasurer') ?? roleByName.get('vice chair'),
            member: roleByName.get('member'),
            nonVoting: roleByName.get('non-voting member') ?? roleByName.get('member'),
            liaison: roleByName.get('liaison') ?? roleByName.get('non-voting member'),
            advisor: roleByName.get('advisor') ?? roleByName.get('non-voting member'),
        };

        const agendaTypeRows = await findRows(E.AGENDA_TYPE, '', ['ID', 'Code', 'Name']);
        const agendaTypeByCode = new Map(agendaTypeRows.map((r) => [String(r.Code ?? '').toUpperCase(), r.ID]));

        const mjRoleRows = await findRows(E.ROLE, '', ['ID', 'Name']);
        const mjRoleByName = new Map(mjRoleRows.map((r) => [r.Name.toLowerCase(), r.ID]));

        const mjAppRows = await findRows(E.APPLICATION, '', ['ID', 'Name']);
        const mjAppByName = new Map(mjAppRows.map((r) => [r.Name.toLowerCase(), r.ID]));

        const taskRoleRows = await findRows(E.TASK_ROLE, '', ['ID', 'Name']);
        const defaultTaskRoleId = (taskRoleRows.find((r) => r.Name.toLowerCase() === 'assignee') ?? taskRoleRows[0])?.ID ?? null;

        const taskTypeRows = await findRows(E.TASK_TYPE, '', ['ID', 'Name']);
        const defaultTaskTypeId = (
            taskTypeRows.find((r) => r.Name.toLowerCase().includes('action'))
            ?? taskTypeRows.find((r) => r.Name.toLowerCase() === 'task')
            ?? taskTypeRows[0]
        )?.ID ?? null;

        const peopleEntityId = provider.EntityByName(E.PERSON)?.ID;

        // 3. People & Sign-In Users (including presenter + 3 RLS personas + authentic ICF leaders)
        const PEOPLE_SPECS = [
            { key: 'presenter', first: 'Amith', last: 'Nagarajan', title: 'ICF Board Chair & Governance Architect', email: presenterEmail, color: '#1d4ed8', mjRoles: ['UI', 'Developer', 'Committees Staff', 'Space Admin', 'Voting Administrator'], grantApps: ['Committees', 'Committee Management', 'Collaboration', 'Voting', 'Chat'] },
            { key: 'bianca', first: 'Bianca', last: 'Fonseca', title: 'Head Cheesemaker, Verhoeven & Daughters', email: 'chair.icf@morecheese.example', color: '#0f766e', mjRoles: ['UI', 'Space Participant'], grantApps: ['Committees', 'Collaboration', 'Voting'] },
            { key: 'haruto', first: 'Haruto', last: 'Yamamoto', title: 'Master Affineur, Womack Creamery', email: 'member.icf@morecheese.example', color: '#7c3aed', mjRoles: ['UI', 'Space Participant'], grantApps: ['Committees', 'Collaboration', 'Voting'] },
            { key: 'catarina', first: 'Catarina', last: 'Parisi', title: 'Independent Farmstead Observer', email: 'outsider.icf@morecheese.example', color: '#64748b', mjRoles: ['UI', 'Space Participant'], grantApps: ['Committees', 'Collaboration'] },
            { key: 'marguerite', first: 'Marguerite', last: 'Ashdown', title: 'Chief Executive Officer, ICF', email: 'm.ashdown@morecheese.example', color: '#b45309', mjRoles: ['UI', 'Committees Staff', 'Space Admin'], grantApps: ['Committees', 'Committee Management', 'Collaboration'] },
            { key: 'desmond', first: 'Desmond', last: 'Oyelaran', title: 'VP, Membership, ICF', email: 'd.oyelaran@morecheese.example', color: '#0369a1', mjRoles: ['UI', 'Space Participant'], grantApps: ['Committees', 'Collaboration'] },
            { key: 'ruben', first: 'Ruben', last: 'Castellanos', title: 'Events Director, ICF', email: 'r.castellanos@morecheese.example', color: '#be123c', mjRoles: ['UI', 'Space Participant'], grantApps: ['Committees', 'Collaboration'] },
            { key: 'weilin', first: 'Wei-Lin', last: 'Tsai', title: 'Membership Operations Analyst, ICF', email: 'w.tsai@morecheese.example', color: '#4338ca', mjRoles: ['UI', 'Space Participant'], grantApps: ['Committees', 'Collaboration'] },
            { key: 'duarte', first: 'Duarte', last: 'Carvalho', title: 'Managing Director, Emberlea Cheese', email: 'duarte.carvalho@morecheese.example', color: '#0d9488' },
            { key: 'camille', first: 'Camille', last: 'Charbonneau', title: 'CFO, Blue Barn Dairy Cooperative', email: 'camille.charbonneau@morecheese.example', color: '#2563eb' },
            { key: 'hector', first: 'Hector', last: 'Guerrero', title: 'Quality Director, Emberlea Cheese', email: 'hector.guerrero@morecheese.example', color: '#c2410c' },
            { key: 'satoshi', first: 'Satoshi', last: 'Fujimoto', title: 'Lead Sensory Judge, ICF', email: 'satoshi.fujimoto@morecheese.example', color: '#059669' },
            { key: 'maren', first: 'Maren', last: 'Ravn', title: 'Founder & Affineur, Elderfen Creamery', email: 'maren.ravn@morecheese.example', color: '#9333ea' },
            { key: 'amar', first: 'Amar', last: 'Banerjee', title: 'Chief Microbiologist, Novacek Cultures', email: 'amar.banerjee@morecheese.example', color: '#0284c7' },
            { key: 'adriana', first: 'Adriana', last: 'Jaramillo', title: 'Dean of Affinage, Heathercombe School', email: 'adriana.jaramillo@morecheese.example', color: '#db2777' },
            { key: 'hannah', first: 'Hannah', last: 'Tarleton', title: 'Cave Master, Cellar Cloth Affineurs', email: 'hannah.tarleton@morecheese.example', color: '#65a30d' },
            { key: 'bjorn', first: 'Bjorn', last: 'Andersen', title: 'Nordic Guild Representative', email: 'bjorn.andersen@morecheese.example', color: '#0891b2' },
            { key: 'alejandra', first: 'Alejandra', last: 'Barrera', title: 'Sheep & Goat Dairy Liaison', email: 'alejandra.barrera@morecheese.example', color: '#ea580c' },
            { key: 'grace', first: 'Grace', last: 'Sutton', title: 'Specialty Cheese Retail Director', email: 'grace.sutton@morecheese.example', color: '#4f46e5' },
            { key: 'nicolas', first: 'Nicolas', last: 'Marquez', title: 'Food Safety Auditor, ICF', email: 'nicolas.marquez@morecheese.example', color: '#15803d' },
        ];

        const personIds = {};
        const userIds = {};

        async function ensureUserRole(userId, roleName) {
            const roleId = mjRoleByName.get(roleName.toLowerCase());
            if (!roleId) return;
            const existing = await findId(E.USER_ROLE, `UserID = '${userId}' AND RoleID = '${roleId}'`);
            if (existing) return;
            const ur = await provider.GetEntityObject(E.USER_ROLE, systemUser);
            ur.NewRecord();
            ur.UserID = userId;
            ur.RoleID = roleId;
            await requireSave(ur, `UserRole ${roleName}`);
        }

        async function ensureUserApp(userId, appName) {
            const appId = mjAppByName.get(appName.toLowerCase());
            if (!appId) return;
            const existing = await findId(E.USER_APP, `UserID = '${userId}' AND ApplicationID = '${appId}'`);
            if (existing) return;
            const ua = await provider.GetEntityObject(E.USER_APP, systemUser);
            ua.NewRecord();
            ua.UserID = userId;
            ua.ApplicationID = appId;
            ua.IsActive = true;
            await requireSave(ua, `UserApp ${appName}`);
        }

        for (const p of PEOPLE_SPECS) {
            const initials = `${p.first[0]}${p.last[0]}`.toUpperCase();
            const avatar = svgAvatar(initials, p.color);

            // Upsert MJ: Users if persona needs login OR for SpaceMember seat syncing
            const existingUserId = await findId(E.USER, `LOWER(Email) = '${q(p.email.toLowerCase())}'`);
            const userRec = await provider.GetEntityObject(E.USER, systemUser);
            if (existingUserId) {
                await loadById(userRec, existingUserId);
            } else {
                userRec.NewRecord();
                userRec.Name = `${p.first} ${p.last}`;
                userRec.FirstName = p.first;
                userRec.LastName = p.last;
                userRec.Email = p.email;
                userRec.Type = p.key === 'presenter' ? 'Owner' : 'User';
                userRec.IsActive = true;
            }
            if (!userRec.Title) userRec.Title = p.title;
            if (!userRec.UserImageURL) userRec.UserImageURL = avatar;
            await requireSave(userRec, `User ${p.email}`);
            userIds[p.key] = userRec.ID;

            for (const rn of p.mjRoles ?? ['Space Participant']) {
                await ensureUserRole(userRec.ID, rn);
            }
            for (const an of p.grantApps ?? ['Committees', 'Collaboration']) {
                await ensureUserApp(userRec.ID, an);
            }

            // Upsert MJ_BizApps_Common: People linked to User
            const existingPersonId = await findId(E.PERSON, `LOWER(Email) = '${q(p.email.toLowerCase())}'`);
            const personRec = await provider.GetEntityObject(E.PERSON, systemUser);
            if (existingPersonId) {
                await loadById(personRec, existingPersonId);
            } else {
                personRec.NewRecord();
            }
            personRec.FirstName = p.first;
            personRec.LastName = p.last;
            personRec.Email = p.email;
            personRec.Title = p.title;
            personRec.Status = 'Active';
            personRec.LinkedUserID = userRec.ID;
            personRec.PhotoURL = avatar;
            await requireSave(personRec, `Person ${p.first} ${p.last}`);
            personIds[p.key] = personRec.ID;
        }
        await UserCache.Instance.Refresh(provider);
        const presenterUser = UserCache.Instance.Users.find((u) => u.Email?.toLowerCase() === presenterEmail) ?? systemUser;
        log(`Upserted ${PEOPLE_SPECS.length} ICF leaders, staff & multi-persona RLS accounts (presenter: ${presenterEmail})`);

        // 4. Committees (IsA Collaboration: Spaces) + Hierarchy (ParentID) + Terms (IsA child Spaces)
        async function upsertCommittee(spec) {
            const existingId = await findId(E.COMMITTEE, `Name = '${q(spec.name)}'`);
            const rec = await provider.GetEntityObject(E.COMMITTEE, presenterUser);
            if (existingId) {
                await loadById(rec, existingId);
            } else {
                rec.NewRecord();
                rec.SpaceTypeID = CommitteeEntityCustom.SPACE_TYPE_ID;
                rec.OwnerID = presenterUser.ID;
                rec.StartedAt = spec.startedAt ?? utcDay(-540);
            }
            rec.Name = spec.name;
            rec.Description = spec.description;
            rec.MissionStatement = spec.mission;
            rec.TypeID = spec.typeId;
            rec.OrganizationID = orgIds.icf;
            rec.ParentID = spec.parentId ?? null;
            rec.IsPublic = spec.isPublic;
            rec.Discoverability = spec.isPublic ? 'Listed' : 'Hidden';
            if (!existingId || spec.status) {
                rec.Status = spec.initialStatus ?? spec.status ?? 'Active';
            }
            rec.CharterDocumentURL = spec.charterUrl ?? null;
            await requireSave(rec, `Committee ${spec.name}`);
            return { id: rec.ID, existed: Boolean(existingId), status: rec.Status, closedAt: rec.ClosedAt };
        }

        async function upsertTerm(committeeId, name, start, plannedEnd, status) {
            const existingId = await findId(E.TERM, `ParentID = '${committeeId}' AND Name = '${q(name)}'`);
            const rec = await provider.GetEntityObject(E.TERM, presenterUser);
            if (existingId) {
                await loadById(rec, existingId);
            } else {
                rec.NewRecord();
                rec.SpaceTypeID = TermEntityCustom.SPACE_TYPE_ID;
                rec.ParentID = committeeId;
                rec.OwnerID = presenterUser.ID;
            }
            rec.Name = name;
            rec.Description = `${MARK}: Term ${name}`;
            rec.StartedAt = start;
            rec.PlannedCloseAt = plannedEnd;
            rec.Status = status;
            if (status === 'Completed') {
                rec.ClosedAt = plannedEnd;
            }
            await requireSave(rec, `Term ${name}`);
            return rec.ID;
        }

        async function seedRoster(termId, seats, opts = {}) {
            const memberships = {};
            const undecidedSet = new Set(opts.undecided ?? []);
            const status = opts.status ?? 'Active';
            for (const [personKey, roleKey] of seats) {
                const personId = personIds[personKey];
                const roleId = committeeRoles[roleKey];
                if (!personId || !roleId) throw new Error(`Missing person (${personKey}) or role (${roleKey})`);
                const existing = await findId(E.MEMBERSHIP, `TermID = '${termId}' AND PersonID = '${personId}'`);
                const m = await provider.GetEntityObject(E.MEMBERSHIP, presenterUser);
                if (existing) {
                    await loadById(m, existing);
                } else {
                    m.NewRecord();
                    m.TermID = termId;
                    m.PersonID = personId;
                }
                m.RoleID = roleId;
                m.StartDate = opts.start ?? utcDay(-280);
                m.EndDate = opts.end ?? null;
                m.Status = status;
                if (status === 'Ended') {
                    m.EndReason = 'Term completed';
                    m.RenewalIntent = 'No';
                } else if (undecidedSet.has(personKey)) {
                    m.RenewalIntent = 'Undecided';
                } else {
                    m.RenewalIntent = 'Yes';
                }
                await requireSave(m, `Membership ${personKey}@${termId}`);
                memberships[personKey] = m.ID;
            }
            return memberships;
        }

        const cBoard = await upsertCommittee({
            name: 'ICF Executive Board of Directors',
            typeId: committeeTypes.board,
            ownerKey: 'presenter',
            isPublic: false,
            description: 'Governing board of the International Cheese Federation setting strategic policy, fiscal stewardship, and global dairy advocacy.',
            mission: 'Steward the global artisan cheese guild through transparent bylaws, sustainable endowment management, and member-led governance.',
            charterUrl: 'https://morecheese.example/governance/icf-board-charter',
            startedAt: new Date(Date.UTC(2020, 0, 1)),
        });

        const cStandards = await upsertCommittee({
            name: 'Standards Committee',
            typeId: committeeTypes.standards,
            ownerKey: 'bianca',
            isPublic: true,
            description: 'Maintains ICF technical codes of practice covering raw-milk aging (ICF-STD-101), cut-wedge labeling (ICF-STD-202), and Swiss-type eye formation (ICF-STD-401).',
            mission: 'Publish science-backed, producer-validated artisan cheesemaking standards through open consensus ballots and technical peer review.',
            charterUrl: 'https://morecheese.example/governance/standards-charter',
            startedAt: new Date(Date.UTC(2019, 2, 1)),
        });

        const cRawMilk = await upsertCommittee({
            name: 'Raw-Milk Aging Rule Task Force',
            typeId: committeeTypes.workgroup,
            parentId: cStandards.id,
            ownerKey: 'bianca',
            isPublic: true,
            description: 'Subcommittee of the Standards Committee reviewing validated aging protocols (ICF-STD-101 §3) and seasonal sheep/goat milk annexes (ICF-STD-103).',
            mission: 'Harmonize 60-day minimum raw-milk aging validations with seasonal farmstead dairy realities across North America and Europe.',
            startedAt: utcDay(-180),
        });

        const cAwards = await upsertCommittee({
            name: 'World Cheese Championship & Congress Committee',
            typeId: committeeTypes.standing,
            ownerKey: 'bianca',
            isPublic: true,
            description: 'Oversees blind-judging protocols, sensory category definitions, and stewardship of the annual World Cheese Championship in Madison.',
            mission: 'Uphold impartial, world-class sensory evaluation and celebrate craft excellence across 120+ cheese styles.',
            charterUrl: 'https://morecheese.example/governance/world-championship-rules',
            startedAt: new Date(Date.UTC(2019, 0, 1)),
        });

        const cFinance = await upsertCommittee({
            name: 'Finance, Audit & Endowment Committee',
            typeId: committeeTypes.standing,
            ownerKey: 'presenter',
            isPublic: false,
            description: 'Fiduciary oversight of ICF operating reserves, independent audit liaison, the Hardship Dues Relief Fund, and dues modeling.',
            mission: 'Protect long-term financial resilience while keeping membership accessible for small and emerging farmstead creameries.',
            startedAt: new Date(Date.UTC(2019, 0, 1)),
        });

        const cEthics = await upsertCommittee({
            name: 'Master Affineur Ethics & Credentialing Board',
            typeId: committeeTypes.standing,
            ownerKey: 'presenter',
            isPublic: false,
            description: 'Administers Master Affineur certification rubrics, Heathercombe Cheese School accreditation, and ethical conflict-of-interest reviews.',
            mission: 'Elevate craft mastery through rigorous apprenticeships, fair credentialing exams, and high professional ethics.',
            startedAt: new Date(Date.UTC(2021, 0, 1)),
        });

        const cRelief = await upsertCommittee({
            name: 'Pandemic Creamery Relief Task Force',
            typeId: committeeTypes.adHoc,
            ownerKey: 'presenter',
            isPublic: true,
            initialStatus: 'Active',
            description: 'Emergency ad-hoc task force (2020–2022) that distributed cold-chain grants and retail-pivot toolkits during pandemic closures. Dissolved upon mission completion.',
            mission: 'Deliver rapid bridge grants and cold-storage logistics support to small farmstead creameries during emergency market disruption.',
            startedAt: new Date(Date.UTC(2020, 2, 15)),
            closedAt: new Date(Date.UTC(2022, 11, 31)),
        });

        // Terms (Historical Completed created BEFORE 1 Open Active/Upcoming per committee per C4 max-1-open-term invariant)
        const tBoardPrev = await upsertTerm(cBoard.id, '2024–2025', new Date(Date.UTC(2024, 6, 1)), new Date(Date.UTC(2025, 5, 30)), 'Completed');
        const tBoardAct = await upsertTerm(cBoard.id, '2025–2026', utcDay(-310), utcDay(55), 'Active');

        const tStdPrev = await upsertTerm(cStandards.id, '2024–2025', new Date(Date.UTC(2024, 6, 1)), new Date(Date.UTC(2025, 5, 30)), 'Completed');
        const tStdAct = await upsertTerm(cStandards.id, '2025–2026', utcDay(-327), utcDay(38), 'Active');

        const tRawAct = await upsertTerm(cRawMilk.id, '2026', utcDay(-150), utcDay(215), 'Active');

        const tAwardsPrev = await upsertTerm(cAwards.id, '2025', new Date(Date.UTC(2025, 0, 1)), new Date(Date.UTC(2025, 11, 31)), 'Completed');
        const tAwardsAct = await upsertTerm(cAwards.id, '2026', utcDay(-120), utcDay(245), 'Active');

        const tFinAct = await upsertTerm(cFinance.id, '2025–2026', utcDay(-260), utcDay(105), 'Active');
        const tEthicsAct = await upsertTerm(cEthics.id, '2025–2026', utcDay(-220), utcDay(145), 'Active');

        const tRelief2021 = cRelief.closedAt
            ? await findId(E.TERM, `ParentID = '${cRelief.id}' AND Name = '2020–2022'`)
            : await upsertTerm(cRelief.id, '2020–2022', new Date(Date.UTC(2020, 2, 15)), new Date(Date.UTC(2022, 11, 31)), 'Completed');

        // Also seed an upcoming committee with a staged 'Upcoming' 2026–2027 term so all 3 Term statuses exist
        const cSummit2027 = await upsertCommittee({
            name: '2027 World Cheese Congress Host Committee',
            typeId: committeeTypes.adHoc,
            ownerKey: 'presenter',
            isPublic: true,
            description: 'Staged host committee preparing site selection, international dairy delegations, and keynote curation for the 2027 World Cheese Congress.',
            mission: 'Deliver an unforgettable 2027 international gathering of cheesemakers, affineurs, and dairy researchers.',
            startedAt: utcDay(-15),
        });
        const tSummit2027 = await upsertTerm(cSummit2027.id, '2026–2027', utcDay(30), utcDay(395), 'Upcoming');

        // Rosters (NOTE: haruto is ONLY on Standards Committee; catarina is on ZERO committees for strict RLS!)
        await seedRoster(tBoardPrev, [
            ['bianca', 'chair'], ['camille', 'treasurer'], ['duarte', 'secretary'],
            ['maren', 'member'], ['satoshi', 'member'], ['adriana', 'member'], ['marguerite', 'liaison'],
        ], { start: new Date(Date.UTC(2024, 6, 1)), end: new Date(Date.UTC(2025, 5, 30)), status: 'Ended' });

        const mBoard = await seedRoster(tBoardAct, [
            ['presenter', 'chair'], ['bianca', 'viceChair'], ['duarte', 'secretary'], ['camille', 'treasurer'],
            ['maren', 'member'], ['satoshi', 'member'], ['adriana', 'member'], ['amar', 'member'], ['marguerite', 'liaison'],
        ], { start: utcDay(-310), undecided: ['maren', 'satoshi'] });

        await seedRoster(tStdPrev, [
            ['hector', 'chair'], ['bianca', 'viceChair'], ['amar', 'secretary'],
            ['maren', 'member'], ['alejandra', 'member'], ['nicolas', 'member'],
        ], { start: new Date(Date.UTC(2024, 6, 1)), end: new Date(Date.UTC(2025, 5, 30)), status: 'Ended' });

        const mStd = await seedRoster(tStdAct, [
            ['bianca', 'chair'], ['presenter', 'viceChair'], ['amar', 'secretary'],
            ['haruto', 'member'], ['hector', 'member'], ['maren', 'member'],
            ['alejandra', 'member'], ['hannah', 'member'], ['nicolas', 'member'], ['grace', 'advisor'],
        ], { start: utcDay(-327), undecided: ['haruto', 'hector', 'alejandra'] });

        const mRaw = await seedRoster(tRawAct, [
            ['bianca', 'chair'], ['presenter', 'member'], ['amar', 'secretary'],
            ['hector', 'member'], ['alejandra', 'member'], ['nicolas', 'member'],
        ], { start: utcDay(-150) });

        await seedRoster(tAwardsPrev, [
            ['satoshi', 'chair'], ['bianca', 'viceChair'], ['hannah', 'member'], ['bjorn', 'member'], ['ruben', 'liaison'],
        ], { start: new Date(Date.UTC(2025, 0, 1)), end: new Date(Date.UTC(2025, 11, 31)), status: 'Ended' });

        const mAwards = await seedRoster(tAwardsAct, [
            ['bianca', 'chair'], ['satoshi', 'viceChair'], ['presenter', 'member'],
            ['hannah', 'secretary'], ['bjorn', 'member'], ['grace', 'member'], ['duarte', 'member'], ['ruben', 'liaison'],
        ], { start: utcDay(-120) });

        const mFin = await seedRoster(tFinAct, [
            ['presenter', 'chair'], ['camille', 'treasurer'], ['duarte', 'secretary'],
            ['desmond', 'member'], ['weilin', 'member'], ['bjorn', 'member'], ['marguerite', 'liaison'],
        ], { start: utcDay(-260), undecided: ['bjorn'] });

        const mEthics = await seedRoster(tEthicsAct, [
            ['presenter', 'chair'], ['adriana', 'viceChair'], ['hannah', 'secretary'],
            ['maren', 'member'], ['satoshi', 'member'], ['nicolas', 'member'],
        ], { start: utcDay(-220) });

        await seedRoster(tSummit2027, [
            ['presenter', 'chair'], ['ruben', 'liaison'], ['satoshi', 'member'], ['grace', 'member'],
        ], { start: utcDay(30) });

        if (tRelief2021 && !cRelief.closedAt) {
            await seedRoster(tRelief2021, [
                ['camille', 'chair'], ['marguerite', 'liaison'], ['maren', 'member'], ['duarte', 'member'],
            ], { start: new Date(Date.UTC(2020, 2, 15)), end: new Date(Date.UTC(2022, 11, 31)), status: 'Ended' });
        }

        // Sync Collaboration SpaceMember seats for all active committees
        const spaceDriver = new CommitteeSpaceServerDriver();
        for (const cid of [cBoard.id, cStandards.id, cRawMilk.id, cAwards.id, cFinance.id, cEthics.id, cSummit2027.id]) {
            const syncRes = await spaceDriver.SyncCommitteeSeats(cid, presenterUser, provider);
            if (syncRes.errors.length > 0) {
                log(`Warn SyncCommitteeSeats(${cid}): ${syncRes.errors.join('; ')}`);
            }
        }
        log('Upserted 8 ICF committees (incl. hierarchy, upcoming & dissolved), 11 terms, and synced Collaboration seats');

        // 5. Meetings + MeetingLinks + MeetingGovernance + Parliamentary Agendas + Attendance
        async function upsertMeeting(spec) {
            const existingId = await findId(E.MEETING, `Name = '${q(spec.name)}'`);
            const m = await provider.GetEntityObject(E.MEETING, presenterUser);
            if (existingId) await loadById(m, existingId);
            else m.NewRecord();
            m.Name = spec.name;
            m.Description = `${MARK}: ${spec.description}`;
            m.StartsAt = spec.startsAt;
            m.EndsAt = new Date(spec.startsAt.getTime() + spec.durationMin * 60_000);
            m.TimeZone = 'America/Chicago';
            m.LocationType = spec.locationType;
            m.Status = spec.status;
            m.OrganizerPersonID = personIds[spec.organizerKey];
            m.Visibility = 'Standard';
            if (spec.locationType === 'InPerson') {
                m.Location = spec.location ?? 'Monona Terrace Convention Center, Madison, WI';
            } else if (spec.locationType === 'Hybrid') {
                m.Location = spec.location ?? 'ICF Headquarters Boardroom, Madison, WI + Zoom';
                m.VideoJoinURL = 'https://meet.morecheese.example/icf-governance';
            } else {
                m.VideoJoinURL = 'https://meet.morecheese.example/icf-governance';
            }
            await requireSave(m, `Meeting ${spec.name}`);

            const existingLink = await findId(
                E.MEETING_LINK,
                `MeetingID = '${m.ID}' AND EntityID = '${COMMITTEES_ENTITY_ID}' AND RecordID = '${spec.committeeId}'`,
            );
            if (!existingLink) {
                const link = await provider.GetEntityObject(E.MEETING_LINK, presenterUser);
                link.NewRecord();
                link.MeetingID = m.ID;
                link.EntityID = COMMITTEES_ENTITY_ID;
                link.RecordID = spec.committeeId;
                link.Description = `${MARK} link`;
                await requireSave(link, `MeetingLink ${spec.name}`);
            }

            const existingGov = await findId(E.MEETING_GOV, `MeetingID = '${m.ID}'`);
            const gov = await provider.GetEntityObject(E.MEETING_GOV, presenterUser);
            if (existingGov) await loadById(gov, existingGov);
            else {
                gov.NewRecord();
                gov.MeetingID = m.ID;
            }
            gov.CommitteeID = spec.committeeId;
            gov.QuorumRequired = spec.quorumRequired;
            gov.QuorumMet = spec.quorumMet ?? null;
            gov.CallToOrderAt = spec.callToOrderAt ?? null;
            gov.AdjournedAt = spec.adjournedAt ?? null;
            gov.HasExecutiveSession = spec.hasExecutiveSession ?? false;
            gov.PredictedQuorumRiskBand = spec.riskBand ?? null;
            gov.PredictedQuorumRiskProbability = spec.riskProb ?? null;
            gov.PredictedQuorumRiskScoredAt = spec.riskBand ? new Date() : null;
            await requireSave(gov, `MeetingGovernance ${spec.name}`);

            if (spec.agenda) {
                for (let i = 0; i < spec.agenda.length; i++) {
                    const a = spec.agenda[i];
                    const seq = i + 1;
                    const existingAg = await findId(E.AGENDA_ITEM, `MeetingID = '${m.ID}' AND Sequence = ${seq}`);
                    const ag = await provider.GetEntityObject(E.AGENDA_ITEM, presenterUser);
                    if (existingAg) await loadById(ag, existingAg);
                    else {
                        ag.NewRecord();
                        ag.MeetingID = m.ID;
                        ag.Sequence = seq;
                    }
                    ag.Name = a.name;
                    ag.TypeID = agendaTypeByCode.get(a.code) ?? null;
                    ag.DurationMinutes = a.mins;
                    ag.Status = spec.status === 'Completed' ? 'Completed' : 'Planned';
                    if (a.presenterKey) ag.PresenterPersonID = personIds[a.presenterKey];
                    await requireSave(ag, `AgendaItem ${a.name}`);
                }
            }

            if (spec.attendees) {
                for (let i = 0; i < spec.attendees.length; i++) {
                    const [pKey, attStatus, respStatus] = spec.attendees[i];
                    const pid = personIds[pKey];
                    const existingAtt = await findId(E.ATTENDEE, `MeetingID = '${m.ID}' AND PersonID = '${pid}'`);
                    const att = await provider.GetEntityObject(E.ATTENDEE, presenterUser);
                    if (existingAtt) await loadById(att, existingAtt);
                    else {
                        att.NewRecord();
                        att.MeetingID = m.ID;
                        att.PersonID = pid;
                    }
                    att.Role = i === 0 ? 'Organizer' : 'Required';
                    att.ResponseStatus = respStatus ?? (attStatus === 'Absent' ? 'Declined' : 'Accepted');
                    att.AttendanceStatus = attStatus;
                    await requireSave(att, `Attendee ${pKey}`);
                }
            }

            return m.ID;
        }

        const mtBoardPast = await upsertMeeting({
            committeeId: cBoard.id,
            name: 'ICF Executive Board Q3 Statutory Session',
            description: 'Adopted FY26 Hardship Dues Relief allocation and approved Madison 2026 Congress charter.',
            startsAt: utcDay(-42, 18),
            durationMin: 120,
            locationType: 'Hybrid',
            status: 'Completed',
            organizerKey: 'presenter',
            quorumRequired: 5,
            quorumMet: true,
            callToOrderAt: utcDay(-42, 18),
            adjournedAt: new Date(utcDay(-42, 18).getTime() + 115 * 60_000),
            hasExecutiveSession: true,
            attendees: [
                ['presenter', 'Present'], ['bianca', 'Present'], ['duarte', 'Present'], ['camille', 'Present'],
                ['maren', 'Present'], ['satoshi', 'Excused'], ['adriana', 'Present'], ['amar', 'Present'], ['marguerite', 'Present'],
            ],
        });

        const mtBoardNext = await upsertMeeting({
            committeeId: cBoard.id,
            name: 'ICF Executive Board Q4 Governance & Referendum Review',
            description: 'Review Early-Career Membership ($95/yr) referendum ballot, Q4 reserves, and 2026–2027 officer slate.',
            startsAt: utcDay(2, 18),
            durationMin: 120,
            locationType: 'Hybrid',
            status: 'Scheduled',
            organizerKey: 'presenter',
            quorumRequired: 5,
            hasExecutiveSession: true,
            riskBand: 'Low',
            riskProb: 0.14,
            agenda: [
                { code: 'CALL_TO_ORDER', name: 'Call to Order & Welcome', mins: 5, presenterKey: 'presenter' },
                { code: 'ROLL_CALL', name: 'Roll Call & Quorum Certification', mins: 5, presenterKey: 'duarte' },
                { code: 'APPROVAL_OF_MINUTES', name: 'Approve Q3 Statutory Session Minutes', mins: 10, presenterKey: 'duarte' },
                { code: 'MOTION', name: 'Early-Career Cheesemaker Tier ($95/yr) Referendum Authorization', mins: 30, presenterKey: 'desmond' },
                { code: 'VOTE', name: 'Ratify 2026–2027 Board Slate & Standing Committee Chairs', mins: 25, presenterKey: 'bianca' },
                { code: 'EXECUTIVE_SESSION', name: 'Executive Session — Annual CEO & Endowment Review', mins: 30, presenterKey: 'presenter' },
                { code: 'ADJOURNMENT', name: 'Adjournment', mins: 5, presenterKey: 'presenter' },
            ],
            attendees: [
                ['presenter', 'Unknown', 'Accepted'], ['bianca', 'Unknown', 'Accepted'], ['duarte', 'Unknown', 'Accepted'],
                ['camille', 'Unknown', 'Accepted'], ['maren', 'Unknown', 'Accepted'], ['satoshi', 'Unknown', 'Accepted'],
                ['adriana', 'Unknown', 'Tentative'], ['amar', 'Unknown', 'Accepted'],
            ],
        });

        const mtStdPast = await upsertMeeting({
            committeeId: cStandards.id,
            name: 'Standards Committee — ICF-STD-101 v2.0 Consensus Adoption',
            description: 'Finalized peer-review conflict-of-interest rule and adopted validated raw-milk aging protocols.',
            startsAt: utcDay(-36, 17),
            durationMin: 90,
            locationType: 'Virtual',
            status: 'Completed',
            organizerKey: 'bianca',
            quorumRequired: 6,
            quorumMet: true,
            callToOrderAt: utcDay(-36, 17),
            adjournedAt: new Date(utcDay(-36, 17).getTime() + 90 * 60_000),
            attendees: [
                ['bianca', 'Present'], ['presenter', 'Present'], ['amar', 'Present'], ['haruto', 'Present'],
                ['hector', 'Present'], ['maren', 'Present'], ['alejandra', 'Late'], ['hannah', 'Present'], ['nicolas', 'Excused'],
            ],
        });

        const mtStdLive = await upsertMeeting({
            committeeId: cStandards.id,
            name: 'Standards Committee — ICF-STD-401 Swiss-Type Eye Calibration (Live)',
            description: 'Live working session reviewing cut-face eye counts and ICF-STD-202 moisture-loss allowances.',
            startsAt: utcDay(0, 15),
            durationMin: 90,
            locationType: 'Virtual',
            status: 'InProgress',
            organizerKey: 'bianca',
            quorumRequired: 6,
            quorumMet: true,
            callToOrderAt: utcDay(0, 15),
            riskBand: 'Low',
            riskProb: 0.08,
            agenda: [
                { code: 'CALL_TO_ORDER', name: 'Call to Order & Antitrust Statement', mins: 5, presenterKey: 'bianca' },
                { code: 'ROLL_CALL', name: 'Producer / Retailer / Supplier Balance Check', mins: 5, presenterKey: 'amar' },
                { code: 'MOTION', name: 'ICF-STD-202 v2.0 Net-Weight & Printed Tare Ballot Review', mins: 35, presenterKey: 'haruto' },
                { code: 'ACTION_ITEM', name: 'ICF-STD-401 §2 Eye Density Recirculation Draft', mins: 35, presenterKey: 'hector' },
                { code: 'ADJOURNMENT', name: 'Adjournment', mins: 5, presenterKey: 'bianca' },
            ],
            attendees: [
                ['bianca', 'Present'], ['presenter', 'Present'], ['amar', 'Present'], ['haruto', 'Present'],
                ['hector', 'Present'], ['maren', 'Present'], ['alejandra', 'Present'], ['hannah', 'Excused'],
            ],
        });

        const mtStdNext = await upsertMeeting({
            committeeId: cStandards.id,
            name: 'Standards Committee — Q4 Ballot Resolution & Term Transition',
            description: 'Certify ICF-STD-202 v2.0 e-ballot results and onboard 2026–2027 Standards members.',
            startsAt: utcDay(4, 17),
            durationMin: 90,
            locationType: 'Virtual',
            status: 'Scheduled',
            organizerKey: 'bianca',
            quorumRequired: 6,
            riskBand: 'Medium',
            riskProb: 0.36,
            attendees: [
                ['bianca', 'Unknown', 'Accepted'], ['presenter', 'Unknown', 'Accepted'], ['amar', 'Unknown', 'Accepted'],
                ['haruto', 'Unknown', 'Accepted'], ['hector', 'Unknown', 'Tentative'], ['maren', 'Unknown', 'Accepted'],
                ['alejandra', 'Unknown', 'Declined'], ['hannah', 'Unknown', 'Tentative'],
            ],
        });

        const mtFinPast = await upsertMeeting({
            committeeId: cFinance.id,
            name: 'Finance & Audit Q3 Close & Hardship Relief Reconciliation',
            description: 'Reviewed Q3 audit readiness and verified $145,000 Hardship Dues disbursements.',
            startsAt: utcDay(-28, 19),
            durationMin: 75,
            locationType: 'Virtual',
            status: 'Completed',
            organizerKey: 'presenter',
            quorumRequired: 4,
            quorumMet: true,
            callToOrderAt: utcDay(-28, 19),
            adjournedAt: new Date(utcDay(-28, 19).getTime() + 72 * 60_000),
            attendees: [
                ['presenter', 'Present'], ['camille', 'Present'], ['duarte', 'Present'],
                ['desmond', 'Absent'], ['weilin', 'Absent'], ['bjorn', 'Absent'],
            ],
        });

        const mtFinRisk = await upsertMeeting({
            committeeId: cFinance.id,
            name: 'Finance, Audit & Endowment — Q4 Reserve & Auditor Walkthrough',
            description: 'Independent auditor review and FY27 dues sensitivity model. Quorum currently at risk due to harvest travel.',
            startsAt: utcDay(3, 19),
            durationMin: 90,
            locationType: 'Hybrid',
            status: 'Scheduled',
            organizerKey: 'presenter',
            quorumRequired: 4,
            hasExecutiveSession: true,
            riskBand: 'High',
            riskProb: 0.74,
            agenda: [
                { code: 'CALL_TO_ORDER', name: 'Call to Order', mins: 5, presenterKey: 'presenter' },
                { code: 'APPROVAL_OF_MINUTES', name: 'Approve Q3 Close Minutes (Pending Draft)', mins: 10, presenterKey: 'duarte' },
                { code: 'ACTION_ITEM', name: 'FY27 Early-Career Tier Revenue Impact Model', mins: 30, presenterKey: 'camille' },
                { code: 'EXECUTIVE_SESSION', name: 'Executive Session with Independent Auditor', mins: 35, presenterKey: 'presenter' },
                { code: 'ADJOURNMENT', name: 'Adjournment', mins: 5, presenterKey: 'presenter' },
            ],
            attendees: [
                ['presenter', 'Unknown', 'Accepted'], ['camille', 'Unknown', 'Accepted'], ['duarte', 'Unknown', 'Tentative'],
                ['desmond', 'Unknown', 'Declined'], ['weilin', 'Unknown', 'Declined'], ['bjorn', 'Unknown', 'Declined'],
            ],
        });

        const mtAwardsNext = await upsertMeeting({
            committeeId: cAwards.id,
            name: 'World Cheese Championship — Madison 2026 Judging Protocol Calibration',
            description: 'Finalize blind-judging tables, washed-rind sensory rubrics, and medal ceremony logistics.',
            startsAt: utcDay(5, 16),
            durationMin: 90,
            locationType: 'InPerson',
            location: 'Monona Terrace Convention Center, Hall B, Madison, WI',
            status: 'Scheduled',
            organizerKey: 'bianca',
            quorumRequired: 4,
            riskBand: 'Low',
            riskProb: 0.11,
            attendees: [
                ['bianca', 'Unknown', 'Accepted'], ['satoshi', 'Unknown', 'Accepted'], ['presenter', 'Unknown', 'Accepted'],
                ['hannah', 'Unknown', 'Accepted'], ['bjorn', 'Unknown', 'Accepted'], ['grace', 'Unknown', 'Accepted'],
            ],
        });

        const mtRawNext = await upsertMeeting({
            committeeId: cRawMilk.id,
            name: 'Raw-Milk Aging Rule Task Force — ICF-STD-103 Seasonal Dairy Hearing',
            description: 'Review peer-review validation feedback from sheep and goat farmstead dairies.',
            startsAt: utcDay(6, 17),
            durationMin: 60,
            locationType: 'Virtual',
            status: 'Scheduled',
            organizerKey: 'bianca',
            quorumRequired: 4,
            riskBand: 'Low',
            riskProb: 0.18,
            attendees: [
                ['bianca', 'Unknown', 'Accepted'], ['presenter', 'Unknown', 'Accepted'], ['amar', 'Unknown', 'Accepted'],
                ['hector', 'Unknown', 'Accepted'], ['alejandra', 'Unknown', 'Accepted'],
            ],
        });

        const mtEthicsNext = await upsertMeeting({
            committeeId: cEthics.id,
            name: 'Master Affineur Credentialing — Autumn Examination Board',
            description: 'Certify 18 Master Affineur candidates and hold 2026–2027 Vice Chair election.',
            startsAt: utcDay(9, 18),
            durationMin: 90,
            locationType: 'Hybrid',
            status: 'Scheduled',
            organizerKey: 'presenter',
            quorumRequired: 4,
            riskBand: 'Low',
            riskProb: 0.16,
            attendees: [
                ['presenter', 'Unknown', 'Accepted'], ['adriana', 'Unknown', 'Accepted'], ['hannah', 'Unknown', 'Accepted'],
                ['maren', 'Unknown', 'Accepted'], ['satoshi', 'Unknown', 'Accepted'],
            ],
        });

        // Dissolve historical Pandemic Creamery Relief Task Force after its term/data exist
        if (!cRelief.existed) {
            const reliefRec = await provider.GetEntityObject(E.COMMITTEE, presenterUser);
            await loadById(reliefRec, cRelief.id);
            reliefRec.Status = 'Dissolved';
            reliefRec.ClosedAt = new Date(Date.UTC(2022, 11, 31));
            await requireSave(reliefRec, 'Dissolve Pandemic Creamery Relief Task Force');
        }
        log('Upserted 10 ICF meetings across Completed/InProgress/Scheduled states with governance & quorum risk metrics');

        // 6. Action Items (MJ_BizApps_Tasks: Tasks + Task Links + Task Assignments)
        async function upsertCommitteeTask(spec) {
            const existingId = await findId(E.TASK, `Name = '${q(spec.name)}'`);
            const t = await provider.GetEntityObject(E.TASK, presenterUser);
            if (existingId) await loadById(t, existingId);
            else t.NewRecord();
            t.Name = spec.name;
            t.Description = `${MARK}: ${spec.description}`;
            if (defaultTaskTypeId && !t.TypeID) t.TypeID = defaultTaskTypeId;
            t.Status = spec.status;
            t.Priority = spec.priority;
            t.DueAt = spec.dueAt;
            await requireSave(t, `Task ${spec.name}`);

            const existingLink = await findId(
                E.TASK_LINK,
                `TaskID = '${t.ID}' AND EntityID = '${COMMITTEES_ENTITY_ID}' AND RecordID = '${spec.committeeId}'`,
            );
            if (!existingLink) {
                const tl = await provider.GetEntityObject(E.TASK_LINK, presenterUser);
                tl.NewRecord();
                tl.TaskID = t.ID;
                tl.EntityID = COMMITTEES_ENTITY_ID;
                tl.RecordID = spec.committeeId;
                await requireSave(tl, `TaskLink ${spec.name}`);
            }

            if (spec.assigneeKey && peopleEntityId && defaultTaskRoleId) {
                const pid = personIds[spec.assigneeKey];
                const existingAssn = await findId(
                    E.TASK_ASSIGNMENT,
                    `TaskID = '${t.ID}' AND AssigneeRecordID = '${pid}'`,
                );
                if (!existingAssn) {
                    const ta = await provider.GetEntityObject(E.TASK_ASSIGNMENT, presenterUser);
                    ta.NewRecord();
                    ta.TaskID = t.ID;
                    ta.AssigneeEntityID = peopleEntityId;
                    ta.AssigneeRecordID = pid;
                    ta.TaskRoleID = defaultTaskRoleId;
                    await requireSave(ta, `TaskAssignment ${spec.name}`);
                }
            }
            return t.ID;
        }

        const TASK_SPECS = [
            { committeeId: cStandards.id, name: 'Publish ICF-STD-103 Peer-Review Panel Roster', description: 'Finalize conflict-of-interest attestations for sheep and goat raw-milk aging peer reviewers.', status: 'Open', priority: 'High', dueAt: utcDay(-6), assigneeKey: 'amar' },
            { committeeId: cFinance.id, name: 'Finalize Hardship Dues Reserve Impact Sensitivity Model', description: 'Deliver 3-year cash-reserve stress test covering Early-Career ($95/yr) and Hardship deferral scenarios.', status: 'InProgress', priority: 'High', dueAt: utcDay(-3), assigneeKey: 'camille' },
            { committeeId: cBoard.id, name: 'Circulate Q4 Board Book & Officer Slate Nominee Bios', description: 'Distribute final Q4 Executive Board packet and conflict-of-interest disclosures to all directors.', status: 'InProgress', priority: 'High', dueAt: utcDay(1), assigneeKey: 'presenter' },
            { committeeId: cStandards.id, name: 'Compile ICF-STD-202 Moisture-Loss Reference Table by Cheese Style', description: 'Aggregate monthly weight-loss percentages from 14 member creameries for online retail guidance.', status: 'Open', priority: 'Medium', dueAt: utcDay(5), assigneeKey: 'haruto' },
            { committeeId: cRawMilk.id, name: 'Collect Seasonal Herd Pooled-Sample Lab Benchmarks', description: 'Gather coliform & standard plate count lab pricing for herds under 40 head.', status: 'Open', priority: 'Medium', dueAt: utcDay(8), assigneeKey: 'alejandra' },
            { committeeId: cAwards.id, name: 'Confirm 48 Blind-Judging Stewards for Madison Hall B', description: 'Assign sensory table captains and cold-chain wheel staging slots for World Cheese Championship.', status: 'InProgress', priority: 'High', dueAt: utcDay(4), assigneeKey: 'satoshi' },
            { committeeId: cEthics.id, name: 'Audit Heathercombe Cheese School Practical Affinage Rubric', description: 'Verify blind grading consistency across 2026 Master Affineur cohort examinations.', status: 'Open', priority: 'Medium', dueAt: utcDay(12), assigneeKey: 'adriana' },
            { committeeId: cBoard.id, name: 'File Amended ICF Article IV Electronic Ballot Bylaws', description: 'Archive certified bylaw amendment resolution in permanent corporate record.', status: 'Completed', priority: 'Medium', dueAt: utcDay(-20), assigneeKey: 'duarte' },
        ];
        for (const ts of TASK_SPECS) {
            await upsertCommitteeTask(ts);
        }
        log(`Upserted ${TASK_SPECS.length} governance action items linked to committees`);

        // 7. Motions & Live mj-bizapps-voting Elections + Realistic Votes
        async function upsertMotion(spec) {
            const existingId = await findId(E.MOTION, `CommitteeID = '${spec.committeeId}' AND Name = '${q(spec.name)}'`);
            const mo = await provider.GetEntityObject(E.MOTION, presenterUser);
            if (existingId) await loadById(mo, existingId);
            else {
                mo.NewRecord();
                mo.CommitteeID = spec.committeeId;
                mo.Sequence = spec.sequence ?? 1;
            }
            mo.Name = spec.name;
            mo.Description = spec.description;
            mo.MeetingID = spec.meetingId ?? null;
            mo.MovedByMembershipID = spec.movedBy;
            mo.SecondedByMembershipID = spec.secondedBy;
            mo.Result = spec.result;
            if (spec.tally) {
                mo.YesCount = spec.tally.yes;
                mo.NoCount = spec.tally.no;
                mo.AbstainCount = spec.tally.abstain;
                mo.ResultSummary = spec.tally.summary;
            }
            await requireSave(mo, `Motion ${spec.name}`);
            return mo.ID;
        }

        async function launchAndOpenElection(motionId, committeeId, termId, opts) {
            const mo = await provider.GetEntityObject(E.MOTION, presenterUser);
            await loadById(mo, motionId);
            let electionId = mo.VotingElectionID;
            if (!electionId) {
                const res = await new MotionService().LaunchMotionVote(
                    {
                        MotionID: motionId,
                        CommitteeID: committeeId,
                        TermID: termId,
                        ElectionTypeCode: opts.typeCode ?? 'motion',
                        SecrecyMode: opts.secrecyMode ?? 'Confidential',
                        Threshold: opts.threshold ?? 'Majority',
                        ClosesAt: utcDay(opts.closesInDays ?? 7, 22).toISOString(),
                    },
                    presenterUser,
                    provider,
                );
                if (!res.Success || !res.ElectionID) {
                    throw new Error(`LaunchMotionVote failed for ${mo.Name}: ${res.ErrorMessage ?? 'unknown'}`);
                }
                electionId = res.ElectionID;
            }
            const openRes = await new VotingOpenElectionOperation().Execute(
                { ElectionID: electionId },
                { provider, user: presenterUser },
            );
            if (!openRes.Success || !openRes.Output?.Success) {
                const msg = openRes.Output?.Message ?? openRes.ErrorMessage ?? '';
                if (!msg.toLowerCase().includes('open') && !msg.toLowerCase().includes('transition')) {
                    log(`Note OpenElection(${electionId}): ${msg}`);
                }
            }

            // Cast realistic early votes via VotingGetMyBallotOperation + VotingCastBallotOperation (leaving presenter & haruto open to vote live!)
            if (opts.seedVotes?.length) {
                for (const [pKey, choiceLabel] of opts.seedVotes) {
                    const uid = userIds[pKey];
                    const voterUser = UserCache.Instance.Users.find((u) => u.ID.toLowerCase() === uid?.toLowerCase());
                    if (!voterUser) continue;
                    const ballotRes = await new VotingGetMyBallotOperation().Execute(
                        { ElectionID: electionId },
                        { provider, user: voterUser },
                    );
                    if (!ballotRes.Success || !ballotRes.Output?.Success || !ballotRes.Output.Style) continue;
                    if (ballotRes.Output.HasVoted) continue;
                    const style = ballotRes.Output.Style;
                    const contest = style.Contests?.[0];
                    if (!contest) continue;
                    const chosen = contest.Options.find((o) =>
                        o.Label.toLowerCase().includes(choiceLabel.toLowerCase())
                        || (choiceLabel.toLowerCase() === 'approve' && (o.Label.toLowerCase().includes('yes') || o.Label.toLowerCase().includes('for')))
                    ) ?? contest.Options[0];
                    if (!chosen) continue;
                    try {
                        await new VotingCastBallotOperation().Execute(
                            {
                                ElectionID: electionId,
                                BallotStyleHash: style.Hash,
                                Submission: {
                                    Contests: [{ ContestID: contest.ContestID, Selections: [{ OptionID: chosen.OptionID }] }],
                                },
                            },
                            { provider, user: voterUser },
                        );
                    } catch (castErr) {
                        log(`Note CastBallot(${pKey}): ${castErr?.message ?? castErr}`);
                    }
                }
            }
            return electionId;
        }

        // Open Motion 1 (Standards Committee — Confidential Two-Thirds e-Ballot)
        const moStd202 = await upsertMotion({
            committeeId: cStandards.id,
            meetingId: mtStdLive,
            sequence: 1,
            movedBy: mStd.bianca,
            secondedBy: mStd.amar,
            name: 'Adopt ICF-STD-202 v2.0 Net-Weight & Cut-Wedge Labeling Guidance',
            description: 'Approves printed wrap-tare standards for retail cheese counters and transparent moisture-loss disclosures for online wedge shipments. Requires two-thirds supermajority.',
            result: 'Pending',
        });
        const elStd202 = await launchAndOpenElection(moStd202, cStandards.id, tStdAct, {
            secrecyMode: 'Confidential',
            threshold: 'TwoThirds',
            closesInDays: 6,
            seedVotes: [['bianca', 'Approve'], ['amar', 'Approve'], ['maren', 'Approve'], ['hector', 'Abstain']],
        });

        // Open Motion 2 (Executive Board — Open Roll-Call Majority e-Ballot)
        const moEarlyCareer = await upsertMotion({
            committeeId: cBoard.id,
            meetingId: mtBoardNext,
            sequence: 1,
            movedBy: mBoard.bianca,
            secondedBy: mBoard.camille,
            name: 'Authorize Early-Career Cheesemaker Membership Tier ($95/yr) Referendum',
            description: 'Refers the Next-Generation Working Group proposal for a $95/year voting membership (first five years of cheesemaking or affinage) to the full ICF membership referendum.',
            result: 'Pending',
        });
        const elEarlyCareer = await launchAndOpenElection(moEarlyCareer, cBoard.id, tBoardAct, {
            secrecyMode: 'Open',
            threshold: 'Majority',
            closesInDays: 5,
            seedVotes: [['bianca', 'Approve'], ['duarte', 'Approve'], ['camille', 'Approve'], ['maren', 'Approve']],
        });

        // Open Motion 3 (Master Affineur Ethics Board — Secret Officer Election Ballot)
        const moOfficerElection = await upsertMotion({
            committeeId: cEthics.id,
            meetingId: mtEthicsNext,
            sequence: 1,
            movedBy: mEthics.adriana,
            secondedBy: mEthics.hannah,
            name: '2026–2027 Vice Chair Election — Master Affineur Credentialing Board',
            description: 'Secret electronic ballot electing the 2026–2027 Vice Chair of the Master Affineur Ethics & Credentialing Board.',
            result: 'Pending',
        });
        const elOfficer = await launchAndOpenElection(moOfficerElection, cEthics.id, tEthicsAct, {
            secrecyMode: 'Secret',
            threshold: 'Majority',
            closesInDays: 9,
            seedVotes: [['adriana', 'Approve'], ['hannah', 'Approve']],
        });

        // Passed / Failed / Tabled historical governance motions
        await upsertMotion({
            committeeId: cStandards.id,
            meetingId: mtStdPast,
            sequence: 2,
            movedBy: mStd.bianca,
            secondedBy: mStd.hector,
            name: 'Adopt ICF-STD-101 v2.0 Validated Raw-Milk Aging Protocols',
            description: 'Establishes conflict-of-interest rules for peer reviewers and two-year implementation runway for small-herd farmstead protocols.',
            result: 'Passed',
            tally: { yes: 9, no: 1, abstain: 0, summary: 'Passed 9–1–0 (90% approval, exceeded two-thirds threshold).' },
        });

        await upsertMotion({
            committeeId: cStandards.id,
            meetingId: mtStdPast,
            sequence: 3,
            movedBy: mStd.nicolas,
            secondedBy: mStd.amar,
            name: 'Mandate 90-Day Minimum Aging for Seasonal Goat-Milk Cheeses',
            description: 'Proposed raising the sheep/goat raw-milk aging floor from 60 days to 90 days. Failed two-thirds consensus; referred to Raw-Milk Aging Rule Task Force.',
            result: 'Failed',
            tally: { yes: 2, no: 7, abstain: 1, summary: 'Failed 2–7–1 (22% approval; did not meet two-thirds threshold).' },
        });

        await upsertMotion({
            committeeId: cBoard.id,
            meetingId: mtBoardPast,
            sequence: 2,
            movedBy: mBoard.camille,
            secondedBy: mBoard.duarte,
            name: 'Approve FY26 Hardship Dues Relief Fund Allocation ($145,000)',
            description: 'Allocates $145,000 from operating reserves to underwrite 6-month renewal deferrals for creameries facing extreme feed or cold-chain cost shocks.',
            result: 'Passed',
            tally: { yes: 7, no: 1, abstain: 0, summary: 'Passed 7–1–0 (87.5% roll-call majority).' },
        });

        await upsertMotion({
            committeeId: cAwards.id,
            meetingId: mtAwardsNext,
            sequence: 1,
            movedBy: mAwards.satoshi,
            secondedBy: mAwards.hannah,
            name: 'Ratify Madison 2026 World Cheese Championship Blind-Judging Rubric',
            description: 'Updates washed-rind and alpine sensory scoring weights (Rind 20%, Paste 30%, Aroma & Finish 50%) for 128 competition classes.',
            result: 'Passed',
            tally: { yes: 7, no: 0, abstain: 1, summary: 'Passed 7–0–1 (unanimous among voting members present).' },
        });

        await upsertMotion({
            committeeId: cAwards.id,
            meetingId: mtAwardsNext,
            sequence: 2,
            movedBy: mAwards.bjorn,
            secondedBy: mAwards.grace,
            name: 'Pilot Hybrid Remote Sensory Panels for Regional Prelims',
            description: 'Tabled pending temperature-controlled courier transit validation from Madison 2026 Congress.',
            result: 'Tabled',
            tally: { yes: 0, no: 0, abstain: 0, summary: 'Tabled by unanimous consent until Q1 2027.' },
        });

        log(`Upserted 8 governance motions & 3 live open mj-bizapps-voting elections (${elStd202.slice(0, 8)}, ${elEarlyCareer.slice(0, 8)}, ${elOfficer.slice(0, 8)})`);

        // 8. Dual-Band MJ Docs (Shared Committee Band vs Team Officer Band) + Minutes + Artifacts
        const mjArtTypes = await findRows(E.MJ_ARTIFACT_TYPE, '', ['ID', 'Name', 'ContentType', 'IsEnabled']);
        const mjDocTypeId = (
            mjArtTypes.find((r) => r.IsEnabled && r.Name.toLowerCase() === 'markdown')
            ?? mjArtTypes.find((r) => r.IsEnabled && String(r.ContentType ?? '').toLowerCase().includes('markdown'))
            ?? mjArtTypes.find((r) => r.IsEnabled)
            ?? mjArtTypes[0]
        )?.ID;

        const comArtTypes = await findRows(E.ARTIFACT_TYPE, '', ['ID', 'Name']);
        const comArtTypeByName = new Map(comArtTypes.map((r) => [r.Name.toLowerCase(), r.ID]));
        const artTypeDoc = comArtTypeByName.get('document') ?? comArtTypes[0]?.ID;
        const artTypePres = comArtTypeByName.get('presentation') ?? artTypeDoc;

        const spaceItemsEntityId = provider.EntityByName(E.SPACE_ITEM)?.ID;
        const mjArtifactsEntityId = provider.EntityByName(E.MJ_ARTIFACT)?.ID;

        async function upsertMJDoc(spec) {
            const existingArtId = await findId(E.MJ_ARTIFACT, `Name = '${q(spec.name)}'`);
            const art = await provider.GetEntityObject(E.MJ_ARTIFACT, presenterUser);
            if (existingArtId) await loadById(art, existingArtId);
            else art.NewRecord();
            art.Name = spec.name;
            art.Description = spec.description;
            art.TypeID = mjDocTypeId;
            art.UserID = presenterUser.ID;
            art.Visibility = 'Always';
            await requireSave(art, `MJ: Artifacts ${spec.name}`);

            let latestVersionId = null;
            let pinnedVersionId = null;
            for (const v of spec.versions) {
                const existingVerId = await findId(E.MJ_ARTIFACT_VERSION, `ArtifactID = '${art.ID}' AND VersionNumber = ${v.num}`);
                const ver = await provider.GetEntityObject(E.MJ_ARTIFACT_VERSION, presenterUser);
                if (existingVerId) await loadById(ver, existingVerId);
                else {
                    ver.NewRecord();
                    ver.ArtifactID = art.ID;
                    ver.VersionNumber = v.num;
                }
                ver.Name = v.title;
                ver.Description = `${MARK} v${v.num}`;
                ver.Content = v.markdown;
                ver.ContentMode = 'Text';
                ver.UserID = presenterUser.ID;
                await requireSave(ver, `MJ: Artifact Version ${spec.name} v${v.num}`);
                latestVersionId = ver.ID;
                if (v.pinned) pinnedVersionId = ver.ID;
            }

            if (spaceItemsEntityId && mjArtifactsEntityId) {
                const existingSI = await findId(
                    E.SPACE_ITEM,
                    `SpaceID = '${spec.spaceId}' AND EntityID = '${mjArtifactsEntityId}' AND (RecordID = '${art.ID}' OR RecordID = 'ID|${art.ID}')`,
                );
                const si = await provider.GetEntityObject(E.SPACE_ITEM, presenterUser);
                if (existingSI) await loadById(si, existingSI);
                else {
                    si.NewRecord();
                    si.SpaceID = spec.spaceId;
                    si.EntityID = mjArtifactsEntityId;
                    si.RecordID = `ID|${art.ID}`;
                }
                si.Band = spec.band;
                si.Folder = spec.folder;
                si.ArtifactVersionID = pinnedVersionId ?? latestVersionId;
                if (spec.band === 'Shared') {
                    si.PromotedAt = si.PromotedAt ?? new Date();
                    si.PromotedByUserID = si.PromotedByUserID ?? presenterUser.ID;
                }
                await requireSave(si, `SpaceItem ${spec.name}`);

                if (art.DelegateEntityID?.toLowerCase() !== spaceItemsEntityId.toLowerCase() || art.DelegateRecordID?.toLowerCase() !== si.ID.toLowerCase()) {
                    art.DelegateEntityID = spaceItemsEntityId;
                    art.DelegateRecordID = si.ID;
                    await requireSave(art, `Delegate binding ${spec.name}`);
                }
            }
            return { artifactId: art.ID, pinnedVersionId, latestVersionId };
        }

        async function upsertMinute(spec) {
            const existing = await findId(E.MINUTE, `MeetingID = '${spec.meetingId}'`);
            const rec = await provider.GetEntityObject(E.MINUTE, presenterUser);
            if (existing) await loadById(rec, existing);
            else {
                rec.NewRecord();
                rec.MeetingID = spec.meetingId;
            }
            rec.ApprovalStatus = spec.status;
            rec.Content = spec.content;
            rec.MJArtifactID = spec.mjArtifactId ?? null;
            rec.ApprovedArtifactVersionID = spec.approvedVersionId ?? null;
            rec.ApprovedAt = spec.status === 'Approved' ? utcDay(-20) : null;
            await requireSave(rec, `Minute ${spec.meetingId}`);
            return rec.ID;
        }

        async function upsertCommitteeArtifact(spec) {
            const existing = await findId(E.ARTIFACT, `CommitteeID = '${spec.committeeId}' AND Name = '${q(spec.name)}'`);
            const rec = await provider.GetEntityObject(E.ARTIFACT, presenterUser);
            if (existing) await loadById(rec, existing);
            else {
                rec.NewRecord();
                rec.CommitteeID = spec.committeeId;
            }
            rec.Name = spec.name;
            rec.Description = spec.description;
            rec.MeetingID = spec.meetingId ?? null;
            rec.ArtifactTypeID = spec.artifactTypeId ?? artTypeDoc;
            rec.Provider = spec.provider ?? 'URL';
            rec.URL = spec.url;
            rec.UploadedByPersonID = personIds[spec.uploadedByKey];
            rec.MJArtifactID = spec.mjArtifactId ?? null;
            await requireSave(rec, `CommitteeArtifact ${spec.name}`);
            return rec.ID;
        }

        // Shared Band MJ Docs: Approved Board Minutes (Pinned v1!)
        const docBoardMinutes = await upsertMJDoc({
            spaceId: cBoard.id,
            band: 'Shared',
            folder: 'Minutes',
            name: 'ICF Executive Board Q3 Statutory Minutes',
            description: 'Approved and pinned official Q3 board minutes recording the $145,000 Hardship Dues Relief resolution.',
            versions: [
                {
                    num: 1,
                    pinned: true,
                    title: 'ICF Executive Board Q3 Statutory Minutes — Approved v1',
                    markdown: `# ICF Executive Board — Q3 Statutory Session Minutes\n\n**Status:** Approved & Pinned (v1)  \n**Presiding:** Amith Nagarajan, Chair · **Secretary:** Duarte Carvalho  \n**Quorum:** Certified (8 of 9 directors present; minimum required: 5)\n\n## Key Resolutions Adopted\n\n| Resolution | Moved / Seconded | Roll-Call Tally | Outcome |\n| --- | --- | --- | --- |\n| FY26 Hardship Dues Relief Fund ($145,000) | C. Charbonneau / D. Carvalho | 7 Yea · 1 Nay · 0 Abstain | **Passed** |\n| Madison 2026 Congress Venue Charter | B. Fonseca / A. Jaramillo | 8 Yea · 0 Nay · 0 Abstain | **Passed** |\n\n## Summary of Deliberations\n\n1. **Endowment & Reserves:** Treasurer Camille Charbonneau confirmed operating reserves sit at 11.4 months of runway following Q3 member renewals.\n2. **Early-Career Membership Referral:** Board directed Membership & Finance to co-author the fiscal impact memo ahead of the Q4 electronic ballot.\n3. **Executive Session:** Entered executive session at 19:35 CT; adjourned at 19:55 CT with no actions taken in closed session.`,
                },
            ],
        });

        await upsertMinute({
            meetingId: mtBoardPast,
            status: 'Approved',
            content: 'Approved Q3 Executive Board minutes adopting the $145,000 Hardship Dues Relief Fund.',
            mjArtifactId: docBoardMinutes.artifactId,
            approvedVersionId: docBoardMinutes.pinnedVersionId,
        });

        // Shared Band MJ Docs: Standards Committee Q3 Approved Minutes
        const docStdMinutes = await upsertMJDoc({
            spaceId: cStandards.id,
            band: 'Shared',
            folder: 'Minutes',
            name: 'Standards Committee — ICF-STD-101 v2.0 Adoption Minutes',
            description: 'Approved minutes adopting Validated Raw-Milk Aging Protocols (9–1–0) and referring the 90-day goat-milk proposal to Task Force.',
            versions: [
                {
                    num: 1,
                    pinned: true,
                    title: 'Standards Committee Adoption Minutes — Approved v1',
                    markdown: `# ICF Standards Committee — Consensus Adoption Minutes\n\n**Chair:** Bianca Fonseca · **Secretary:** Amar Banerjee  \n**Quorum:** Met (8 of 9 voting members present)\n\n## Decisions Recorded\n- **ICF-STD-101 v2.0 Validated Raw-Milk Aging Protocols:** **Passed 9–1–0** (two-thirds threshold met). Producers receive a 24-month runway to complete first protocol validation.\n- **90-Day Goat-Milk Aging Floor:** **Failed 2–7–1**. Referred to the *Raw-Milk Aging Rule Task Force* to draft a seasonal risk-based annex (*ICF-STD-103*).\n- **Next Action:** Circulate *ICF-STD-202 v2.0* cut-wedge labeling draft for Confidential e-ballot.`,
                },
            ],
        });

        await upsertMinute({
            meetingId: mtStdPast,
            status: 'Approved',
            content: 'Standards Committee adopted ICF-STD-101 v2.0 (9-1-0) and referred ICF-STD-103 seasonal annex to Task Force.',
            mjArtifactId: docStdMinutes.artifactId,
            approvedVersionId: docStdMinutes.pinnedVersionId,
        });

        // Team Band (Officers Only!) MJ Docs: Finance Q3 Pre-Approval Draft Minutes
        const docFinDraft = await upsertMJDoc({
            spaceId: cFinance.id,
            band: 'Team',
            folder: 'Minutes',
            name: 'Finance & Audit Q3 Close — Working Draft Minutes',
            description: 'Officer working draft minutes pending Treasurer reconciliation and Chair sign-off.',
            versions: [
                {
                    num: 1,
                    title: 'Finance Q3 Close Working Draft — v1',
                    markdown: `# Finance, Audit & Endowment — Q3 Working Draft Minutes\n\n> **OFFICER TEAM BAND — PRE-APPROVAL DRAFT**\n\n- Reviewed Q3 dues renewal velocity (+6.4% YoY across Small Business creameries).\n- Flagged 2 overdue compliance filings from regional chapters.\n- **Pending Chair Sign-Off:** Reconcile Hardship Dues reserve drawdown schedule before publishing to Shared band.`,
                },
            ],
        });

        await upsertMinute({
            meetingId: mtFinPast,
            status: 'Draft',
            content: null,
            mjArtifactId: docFinDraft.artifactId,
            approvedVersionId: null,
        });

        // Shared Band MJ Docs: Board Book & Draft Standards
        const docBoardBook = await upsertMJDoc({
            spaceId: cBoard.id,
            band: 'Shared',
            folder: 'Board Books',
            name: 'ICF Board Book — Q4 2026 Governance Packet',
            description: 'Complete executive reading packet for the Q4 Board session including membership KPIs, referendum language, and committee updates.',
            versions: [
                {
                    num: 1,
                    title: 'ICF Q4 2026 Board Book — v1',
                    markdown: `# International Cheese Federation — Q4 2026 Board Book\n\n## 1. Executive Dashboard\n- **Active Member Creameries:** 1,420 (+8.2% YoY)\n- **Standards Ballots Certified (YTD):** 4 (` + '`ICF-STD-101`, `ICF-STD-103`, `ICF-STD-201`, `ICF-STD-302`' + `)\n- **Operating Reserve Ratio:** 11.4 months (Policy Floor: 9.0 months)\n\n## 2. Referendum Item — Early-Career Membership ($95/yr)\nProposed by the Next-Generation Makers Working Group so apprentices in their first five years of cheesemaking or affinage hold full individual voting rights.\n\n## 3. Madison 2026 World Cheese Championship\n- **Entries Registered:** 3,840 wheels across 128 sensory classes\n- **International Judges Confirmed:** 48 accredited affineurs and educators`,
                },
            ],
        });

        const docStd202 = await upsertMJDoc({
            spaceId: cStandards.id,
            band: 'Shared',
            folder: 'Standards Drafts',
            name: 'ICF-STD-202 v2.0 — Net-Weight & Cut-Wedge Labeling Standard',
            description: 'Ballot-ready technical specification covering printed wrap tare, monthly moisture-loss tables, and e-commerce wedge disclosures.',
            versions: [
                {
                    num: 1,
                    title: 'ICF-STD-202 v2.0 Ballot Draft',
                    markdown: `# ICF-STD-202 v2.0 — Net-Weight & Cut-Wedge Labeling Guidance\n\n**Committee:** ICF Standards Committee · **Ballot Threshold:** Two-Thirds Supermajority\n\n## §1 Whole-Wheel Net Weight\nWhole wheels carry net weight at packing excluding wax, cloth bandages, and outer rind parchment.\n\n## §2 Cut-and-Wrap Retail Wedges (Revised)\nSpecialty counters may apply a manufacturer-printed tare table per wrap SKU rather than zeroing individual cut sheets.\n\n## §3 Style Moisture-Loss Allowance\n| Cheese Family | Typical Monthly Moisture Loss | Recommended Label Disclosure |\n| --- | --- | --- |\n| Bloomy Rind (Soft) | 1.8% – 2.5% | Packed net weight; natural affineur weight variance |\n| Washed Rind (Semi-Soft) | 1.2% – 1.9% | Packed net weight; keep at 38–42°F |\n| Alpine / Hard Aged | 0.4% – 0.8% | Minimum age + net weight at cut |\n\n## §4 Shipped & Online Orders\nOnline listings must state net weight at packing and disclose expected transit moisture variance.`,
                },
            ],
        });

        // Team Band (Officers Only!) MJ Docs: Confidential Succession Memo (proves Team vs Shared RLS!)
        const docSuccessionMemo = await upsertMJDoc({
            spaceId: cStandards.id,
            band: 'Team',
            folder: 'Officer Briefings',
            name: 'Standards Officer Succession & Slate Memo (2026–2027)',
            description: 'CONFIDENTIAL (Team Band): Officer succession analysis, expiring seat risk, and Vice Chair rotation nominees.',
            versions: [
                {
                    num: 1,
                    title: 'Officer Succession Memo — Confidential Team Draft',
                    markdown: `# Standards Committee — 2026–2027 Officer Succession Memo\n\n> **RESTRICTED TO TEAM BAND (OFFICERS & STAFF ONLY)**\n\n## Expiring Seats & Renewal Risks\n- **3 voting members** (` + '`Haruto Yamamoto`, `Hector Guerrero`, `Alejandra Barrera`' + `) have not yet confirmed renewal intent for the ` + '`2026–2027`' + ` term (expiring in 38 days).\n- **Producer / Retailer Balance:** Must maintain ≥40% Producer seats under ICF Standards Charter §4.2.\n\n## Recommended Slate\n1. **Chair:** Bianca Fonseca (Term 2 renewal confirmed)\n2. **Vice Chair:** Amar Banerjee (Microbiology & lab validation lead)\n3. **Secretary:** Maren Ravn (Elderfen Creamery)`,
                },
            ],
        });

        const docBoardExecMemo = await upsertMJDoc({
            spaceId: cBoard.id,
            band: 'Team',
            folder: 'Executive Session',
            name: 'Board Executive Session — Auditor & Reserve Sensitivity Memo',
            description: 'CONFIDENTIAL (Team Band): Pre-read memo for Executive Board & Finance Officers ahead of independent auditor review.',
            versions: [
                {
                    num: 1,
                    title: 'Executive Session Auditor Briefing — Team Only',
                    markdown: `# Executive Session Briefing — Independent Audit & Reserve Floor\n\n> **TEAM BAND CONFIDENTIAL — DO NOT DISTRIBUTE OUTSIDE BOARD OFFICERS**\n\n- Independent auditor confirmed **clean unqualified opinion** with zero material weaknesses.\n- Recommended adding a $50,000 liquidity buffer to the Hardship Dues Relief Fund if creamery closures exceed Q1 baseline by >15%.`,
                },
            ],
        });

        // Link both Native MJ Docs and External URLs in Committees: Artifacts
        await upsertCommitteeArtifact({
            committeeId: cBoard.id,
            meetingId: mtBoardNext,
            name: 'ICF Board Book — Q4 2026 Governance Packet (MJ Doc)',
            description: 'Native MJ Docs executive reading packet for Q4 Board session.',
            artifactTypeId: artTypeDoc,
            provider: 'URL',
            url: `https://mj.local/artifacts/${docBoardBook.artifactId}`,
            uploadedByKey: 'presenter',
            mjArtifactId: docBoardBook.artifactId,
        });
        await upsertCommitteeArtifact({
            committeeId: cStandards.id,
            meetingId: mtStdLive,
            name: 'ICF-STD-202 v2.0 Net-Weight & Cut-Wedge Standard (MJ Doc)',
            description: 'Native MJ Docs ballot specification open for two-thirds consensus vote.',
            artifactTypeId: artTypeDoc,
            provider: 'URL',
            url: `https://mj.local/artifacts/${docStd202.artifactId}`,
            uploadedByKey: 'bianca',
            mjArtifactId: docStd202.artifactId,
        });
        await upsertCommitteeArtifact({
            committeeId: cStandards.id,
            meetingId: mtStdNext,
            name: 'Standards Officer Succession Memo — 2026–2027 (Team MJ Doc)',
            description: 'Officer-band succession briefing stored in Collaboration Team Band.',
            artifactTypeId: artTypeDoc,
            provider: 'URL',
            url: `https://mj.local/artifacts/${docSuccessionMemo.artifactId}`,
            uploadedByKey: 'bianca',
            mjArtifactId: docSuccessionMemo.artifactId,
        });
        await upsertCommitteeArtifact({
            committeeId: cAwards.id,
            meetingId: mtAwardsNext,
            name: 'Madison 2026 Hall B Sensory Floorplan & Cold-Chain Spec.pdf',
            description: 'External Google Drive venue blueprint for 128 blind-judging classes.',
            artifactTypeId: artTypePres,
            provider: 'GoogleDrive',
            url: 'https://drive.google.com/file/d/icf-madison-2026-floorplan/view',
            uploadedByKey: 'ruben',
            mjArtifactId: null,
        });
        await upsertCommitteeArtifact({
            committeeId: cFinance.id,
            meetingId: mtFinRisk,
            name: 'FY27 Early-Career Dues Financial Model.xlsx',
            description: 'External SharePoint workbook comparing $95/yr Early-Career uptake scenarios.',
            artifactTypeId: artTypeDoc,
            provider: 'SharePoint',
            url: 'https://morecheese.sharepoint.com/sites/finance/FY27-Early-Career-Model.xlsx',
            uploadedByKey: 'camille',
            mjArtifactId: null,
        });

        // 9. Realistic Committee Comments / Discussion Threads
        const COMMENT_SPECS = [
            { committeeId: cStandards.id, meetingId: mtStdLive, personKey: 'haruto', text: 'Womack Farmstead tested printed wrap-tare across 420 cut wedges last month — variance stayed under 0.3g. Strongly support §2.', resolved: false },
            { committeeId: cStandards.id, meetingId: mtStdLive, personKey: 'hector', text: 'Before closing ICF-STD-401 §2, can we add a footnote for 8-pound alpine wheels where eyes run slightly larger and fewer?', resolved: false },
            { committeeId: cBoard.id, meetingId: mtBoardNext, personKey: 'camille', text: 'Finance model confirms the $95 Early-Career tier breaks even at 260 net-new apprentice enrollments in Year 1.', resolved: true },
        ];
        for (const cs of COMMENT_SPECS) {
            const existing = await findId(E.COMMENT, `CommitteeID = '${cs.committeeId}' AND CommentText = '${q(cs.text)}'`);
            if (!existing) {
                const cm = await provider.GetEntityObject(E.COMMENT, presenterUser);
                cm.NewRecord();
                cm.CommitteeID = cs.committeeId;
                cm.MeetingID = cs.meetingId;
                cm.PersonID = personIds[cs.personKey];
                cm.CommentText = cs.text;
                cm.IsResolved = cs.resolved;
                await requireSave(cm, 'Committee Comment');
            }
        }

        const summary = {
            dataset: 'International Cheese Federation (ICF) — More Cheese Governance Showcase',
            platform: isPostgres ? 'postgresql' : 'sqlserver',
            presenterEmail,
            personas: {
                presenter: presenterEmail,
                chair: 'chair.icf@morecheese.example',
                member: 'member.icf@morecheese.example',
                outsider: 'outsider.icf@morecheese.example',
            },
            committees: {
                executiveBoard: cBoard.id,
                standards: cStandards.id,
                rawMilkSubcommittee: cRawMilk.id,
                worldChampionship: cAwards.id,
                financeAudit: cFinance.id,
                masterAffineurEthics: cEthics.id,
                summit2027Upcoming: cSummit2027.id,
                pandemicReliefDissolved: cRelief.id,
            },
            openElections: {
                std202: elStd202,
                earlyCareer: elEarlyCareer,
                officerElection: elOfficer,
            },
            mjDocs: {
                boardMinutesShared: docBoardMinutes.artifactId,
                standardsMinutesShared: docStdMinutes.artifactId,
                financeDraftTeam: docFinDraft.artifactId,
                boardBookShared: docBoardBook.artifactId,
                std202DraftShared: docStd202.artifactId,
                successionMemoTeam: docSuccessionMemo.artifactId,
                boardExecMemoTeam: docBoardExecMemo.artifactId,
            },
            counts: {
                organizations: ORG_SPECS.length,
                people: PEOPLE_SPECS.length,
                committees: 8,
                terms: 11,
                meetings: 10,
                tasks: TASK_SPECS.length,
                motions: 8,
                openElections: 3,
                mjDocs: 7,
                comments: COMMENT_SPECS.length,
            },
        };

        if (summaryDir) {
            mkdirSync(summaryDir, { recursive: true });
            writeFileSync(join(summaryDir, 'more-cheese-seed-summary.json'), JSON.stringify(summary, null, 2));
        }

        console.log('\n=== More Cheese (ICF) Committees Showcase Seed Complete ===');
        console.log(JSON.stringify(summary.counts, null, 2));
    } finally {
        // Allow async post-commit notification hooks to settle before closing pool
        await new Promise((r) => setTimeout(r, 400));
        await runtime.close();
    }
}

main()
    .then(() => process.exit(0))
    .catch((err) => {
        console.error('[ICF-Seed] FAILED:', err);
        process.exit(1);
    });
