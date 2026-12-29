import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DatabaseProviderBase, RemoteOperationError, UserInfo } from '@memberjunction/core';

vi.mock('@memberjunction/generic-database-provider', () => ({
    UserCache: { Instance: { GetSystemUser: () => null } },
}));

const { CommitteeOperationSupport } = await import('../CommitteeOperationSupport.js');

const ORG_ID = '0A000000-0000-4000-8000-00000000000A';
const user = new UserInfo(null, { ID: '0d000000-0000-4000-8000-00000000000d', UserRoles: [] });

/** What the fake database answers to each statement, in order; an Error is thrown instead. */
let answers: Array<Array<{ Result: number | string }> | Error> = [];
const statements: string[] = [];

/** A database provider that records the SQL it is asked to run and answers from `answers`. */
function providerFor(platform: 'sqlserver' | 'postgresql'): DatabaseProviderBase {
    const fake = Object.create(DatabaseProviderBase.prototype) as DatabaseProviderBase;
    Object.defineProperty(fake, 'PlatformKey', { get: () => platform });
    Object.defineProperty(fake, 'ExecuteSQL', {
        value: async <T>(sql: string): Promise<T[]> => {
            statements.push(sql);
            const next = answers.shift();
            if (next instanceof Error) throw next;
            return (next ?? []) as T[];
        },
    });
    return fake;
}

async function refusal(work: Promise<void>): Promise<string> {
    try {
        await work;
    } catch (error) {
        if (error instanceof RemoteOperationError) return error.message;
        throw error;
    }
    return '';
}

beforeEach(() => {
    answers = [];
    statements.length = 0;
});

describe('CommitteeOperationSupport.Lock', () => {
    describe('on PostgreSQL', () => {
        it('sets the wait limit and takes the advisory lock as two single statements', async () => {
            answers = [[{ Result: '14000ms' }], [{ Result: 0 }]];
            await CommitteeOperationSupport.Lock(providerFor('postgresql'), 'organization', ORG_ID, user);
            expect(statements).toHaveLength(2);
            expect(statements[0]).toMatch(/^SELECT set_config\('lock_timeout', '\d+ms', true\)/);
            expect(statements[1]).toContain(`pg_advisory_xact_lock(hashtextextended('committees:organization:${ORG_ID.toLowerCase()}', 0))`);
            for (const sql of statements) expect(sql).not.toMatch(/;|SET LOCAL/);
        });

        it('tells the caller the committee is busy when the wait runs out (SQLSTATE 55P03)', async () => {
            answers = [[{ Result: '14000ms' }], Object.assign(new Error('canceling statement due to lock timeout'), { code: '55P03' })];
            const message = await refusal(CommitteeOperationSupport.Lock(providerFor('postgresql'), 'committee', ORG_ID, user));
            expect(message).toMatch(/Someone else is changing this committee/);
        });

        it('does not hide another failure of the lock statement', async () => {
            answers = [[{ Result: '14000ms' }], new Error('connection terminated')];
            await expect(CommitteeOperationSupport.Lock(providerFor('postgresql'), 'committee', ORG_ID, user)).rejects.toThrow('connection terminated');
        });

        it('refuses when the lock statement returns no row', async () => {
            answers = [[{ Result: '14000ms' }], []];
            const message = await refusal(CommitteeOperationSupport.Lock(providerFor('postgresql'), 'committee', ORG_ID, user));
            expect(message).toMatch(/could not be taken \(no result\)/);
        });
    });

    describe('on SQL Server', () => {
        it('takes a transaction-owned application lock in one batch', async () => {
            answers = [[{ Result: 0 }]];
            await CommitteeOperationSupport.Lock(providerFor('sqlserver'), 'organization', ORG_ID, user);
            expect(statements).toHaveLength(1);
            expect(statements[0]).toContain(`sp_getapplock @Resource = N'committees:organization:${ORG_ID.toLowerCase()}'`);
        });

        it('tells the caller the committee is busy when the wait runs out (-1)', async () => {
            answers = [[{ Result: -1 }]];
            const message = await refusal(CommitteeOperationSupport.Lock(providerFor('sqlserver'), 'organization', ORG_ID, user));
            expect(message).toMatch(/Someone else is changing this committee/);
        });
    });

    it('needs a UUID', async () => {
        await expect(CommitteeOperationSupport.Lock(providerFor('sqlserver'), 'organization', 'not-a-uuid', user)).rejects.toThrow(/needs a UUID/);
    });
});
