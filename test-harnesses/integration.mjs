/**
 * Standalone dual-DBMS dispatcher for the C4 committees integration suite.
 *
 *   node test-harnesses/integration.mjs
 *   node test-harnesses/integration.mjs committees-world
 *   node test-harnesses/integration.mjs c4-collaboration-meetings
 *   node test-harnesses/integration.mjs voting-motion-ballots
 *   node test-harnesses/integration.mjs minute-artifact-dual-read
 *   node test-harnesses/integration.mjs pg-parity-and-boundary
 *   node test-harnesses/integration.mjs committee-operations
 *   node test-harnesses/integration.mjs organization-scope
 *   node test-harnesses/integration.mjs seat-holder-writes
 *   DB_PLATFORM=postgresql node test-harnesses/integration.mjs
 *
 * committees-world COMMITS COM-WORLD so Explorer has rows. Exit 0 pass · 1 fail · 2 bootstrap.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { loadEnvFrom } from './load-env.mjs';

// The checks build dates at UTC midnight. node-postgres reads a `date` column as local midnight, so west of UTC a row dated
// today reads as later than "today" and same-day checks fail on PostgreSQL only. Servers run in UTC; so does the suite.
process.env.TZ ??= 'UTC';

if (!process.env.DB_DATABASE && !process.env.PG_DATABASE) {
    loadEnvFrom(import.meta.url);
}

const DEFAULT_BUNDLES = [
    'committees-world',
    'c4-collaboration-meetings',
    'voting-motion-ballots',
    'minute-artifact-dual-read',
    'pg-parity-and-boundary',
    'committee-operations',
    'organization-scope',
    'seat-holder-writes',
];

const args = process.argv.slice(2);
const summaryDirIdx = args.indexOf('--summary-dir');
const summaryDir = summaryDirIdx >= 0 ? args[summaryDirIdx + 1] : null;
// The value after --summary-dir is not a bundle name. Without the flag summaryDirIdx is -1, and the first argument must not be dropped.
const only = args.filter((a, i) => !a.startsWith('-') && (summaryDirIdx < 0 || i !== summaryDirIdx + 1));
const platform = (process.env.DB_PLATFORM ?? 'sqlserver').trim().toLowerCase();
const isPostgres = platform === 'postgresql' || platform === 'postgres' || platform === 'pg';
const coreSchema = process.env.MJ_CORE_SCHEMA || '__mj';

/**
 * Record Access, as MJAPI and `mj test` configure it by default. With it the provider stamps each
 * statement with the acting user, so the database's row policies decide every read and write here
 * as they do on the server. Without it a database that has those policies refuses every write.
 */
const RLS_ENFORCEMENT_ROLLOUT = { Mode: 'sensitive', AllowBootstrapEntities: false };

async function bootstrapProvider() {
    if (isPostgres) {
        const { PostgreSQLDataProvider, PostgreSQLProviderConfigData } = await import(
            '@memberjunction/postgresql-dataprovider'
        );
        const { SetProvider, StartupManager } = await import('@memberjunction/core');
        const { GetServerPrincipal, UserCache } = await import('@memberjunction/generic-database-provider');

        const host = process.env.DB_HOST ?? process.env.PG_HOST ?? process.env.PGHOST ?? 'localhost';
        const port = Number(process.env.DB_PORT ?? process.env.PG_PORT ?? process.env.PGPORT ?? 5432);
        const database = process.env.DB_DATABASE ?? process.env.PG_DATABASE ?? process.env.PGDATABASE;
        const user = process.env.DB_USERNAME ?? process.env.PG_USERNAME ?? process.env.PGUSER;
        const password = process.env.DB_PASSWORD ?? process.env.PG_PASSWORD ?? process.env.PGPASSWORD;

        const provider = new PostgreSQLDataProvider();
        const pgConfig = new PostgreSQLProviderConfigData(
            {
                Host: host,
                Port: port,
                Database: database,
                User: user,
                Password: password,
                MaxConnections: 10,
                MinConnections: 1,
                MJCoreSchemaName: coreSchema,
            },
            coreSchema,
            1,
        );
        pgConfig.RLSEnforcementRolloutConfig = RLS_ENFORCEMENT_ROLLOUT;
        await provider.Config(pgConfig);
        SetProvider(provider);
        await UserCache.Instance.Refresh(provider);
        const systemUser = GetServerPrincipal() ?? undefined;
        await StartupManager.Instance.Startup(false, systemUser, provider);
        return {
            provider,
            pool: provider.DatabaseConnection,
            users: UserCache.Users,
            close: async () => {
                await provider.Dispose();
            },
        };
    }

    const rootReq = createRequire(import.meta.url);
    const sql = createRequire(rootReq.resolve('@memberjunction/sqlserver-dataprovider'))('mssql');
    const { DB_HOST, DB_PORT, DB_DATABASE, DB_USERNAME, DB_PASSWORD } = process.env;
    const pool = await new sql.ConnectionPool({
        server: DB_HOST ?? 'localhost',
        port: Number(DB_PORT ?? 1433),
        database: DB_DATABASE,
        user: DB_USERNAME,
        password: DB_PASSWORD,
        options: { trustServerCertificate: true, encrypt: false },
        pool: { max: 10, min: 1 },
        requestTimeout: 60_000,
    }).connect();

    const { setupSQLServerClient, SQLServerProviderConfigData, UserCache } = await import(
        '@memberjunction/sqlserver-dataprovider'
    );
    const sqlConfig = new SQLServerProviderConfigData(pool, coreSchema);
    sqlConfig.RLSEnforcementRolloutConfig = RLS_ENFORCEMENT_ROLLOUT;
    const provider = await setupSQLServerClient(sqlConfig);
    await UserCache.Instance.Refresh(provider);
    return {
        provider,
        pool,
        users: UserCache.Users,
        close: async () => {
            await pool.close();
        },
    };
}

const runtime = await bootstrapProvider();
const user = runtime.users.find((u) => u?.Type?.trim().toLowerCase() === 'owner') ?? runtime.users[0];
if (!user) {
    console.error('BOOTSTRAP: no context user in UserCache');
    await runtime.close();
    process.exit(2);
}

const { IntegrationCheckRegistry } = await import('@memberjunction/testing-integration');
const { BootstrapIntegrationRuntime } = await import('@mj-biz-apps/committees-integration-tests');
BootstrapIntegrationRuntime();

const registry = IntegrationCheckRegistry.Instance;
const baseContext = {
    User: user,
    Provider: runtime.provider,
    Pool: runtime.pool,
    Schema: coreSchema,
    Storage: undefined,
};

console.log(`\nCommittees C4 Integration Suite (${isPostgres ? 'PostgreSQL' : 'SQL Server'})`);

const requested = only.length ? only : DEFAULT_BUNDLES;
let pass = 0;
let fail = 0;
const failures = [];
const checkResults = [];

for (const request of requested) {
    const [bundle, localId] = request.includes('.') ? [request.split('.')[0], request] : [request, null];
    const checks = registry.GetBundle(bundle).filter((c) => !localId || c.Id === localId);
    if (checks.length === 0) {
        console.error(`\n✖ no checks matched '${request}' — known bundles: ${registry.GetBundleNames().join(', ')}`);
        fail++;
        continue;
    }

    console.log(`\n=== ${bundle} (${checks.length} check${checks.length === 1 ? '' : 's'}) ===`);
    const ctx = { ...baseContext };
    const lifecycle = registry.GetLifecycle(bundle);

    try {
        if (lifecycle) await lifecycle.Setup(ctx);
        for (const check of checks) {
            const started = Date.now();
            try {
                await check.Fn(ctx);
                const durationMs = Date.now() - started;
                pass++;
                checkResults.push({ bundle, id: check.Id, name: check.Name, passed: true, durationMs });
                console.log(`  ✔ ${check.Name}  (${durationMs}ms)`);
            } catch (e) {
                const durationMs = Date.now() - started;
                fail++;
                const message = String(e?.message ?? e).split('\n')[0];
                failures.push({ Id: check.Id, message });
                checkResults.push({ bundle, id: check.Id, name: check.Name, passed: false, durationMs, error: message });
                console.log(`  ✖ ${check.Name}\n      ${message}`);
                const nested = e?.originalError?.message ?? e?.precedingErrors?.[0]?.message;
                if (nested && nested !== message) console.log(`      ↳ ${nested}`);
            }
        }
    } catch (e) {
        fail++;
        const message = String(e?.message ?? e).split('\n')[0];
        failures.push({ Id: `${bundle} (setup)`, message });
        console.log(`  ✖ ${bundle} SETUP FAILED\n      ${message}`);
    } finally {
        if (lifecycle) await lifecycle.Teardown(ctx).catch((e) => console.warn(`  teardown warn: ${e.message}`));
    }
}

const platformName = isPostgres ? 'postgresql' : 'sqlserver';
if (summaryDir) {
    mkdirSync(summaryDir, { recursive: true });
    writeFileSync(
        join(summaryDir, `integration-${platformName}.json`),
        JSON.stringify({ platform: platformName, passed: pass, failed: fail, bundles: requested, failures, checks: checkResults }, null, 2),
    );
}

console.log(`\n${fail === 0 ? 'PASS' : 'FAIL'} [${platformName}] — ${pass} passed, ${fail} failed`);
if (fail) failures.forEach((f) => console.log(`  · ${f.Id}: ${f.message}`));
await runtime.close();
process.exit(fail === 0 ? 0 : 1);
