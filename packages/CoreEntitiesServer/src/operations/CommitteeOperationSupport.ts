import {
    BaseEntity,
    DatabaseProviderBase,
    RemoteOperationError,
    RunInEntityTransaction,
    RunView,
    type IMetadataProvider,
    type RunViewParams,
    type UserInfo,
} from '@memberjunction/core';
import { UserCache } from '@memberjunction/generic-database-provider';
import { EscapeSQLString, IsValidUUID } from '@memberjunction/global';
import { COMMITTEES_OPERATION_REFUSED, CommitteeOperationRules } from '@mj-biz-apps/committees-core';

/** The `ResultCode` of an operation the caller is not allowed to run on the record it named. */
export const COMMITTEES_OPERATION_FORBIDDEN = 'FORBIDDEN';

/** Milliseconds a writer waits for another writer's lock; below MJAPI's and mssql's request timeouts. */
const LOCK_TIMEOUT_MS = 14000;

/** What a writer is told when another write held the same lock past the wait. */
const LOCK_BUSY_REASON = 'Someone else is changing this committee right now. Try again in a moment.';

/**
 * Shared plumbing of the Committees Remote Operations: one transaction per call, transaction-owned
 * locks, the system user they write as, and refusals the caller reads as a sentence.
 */
export class CommitteeOperationSupport {
    /**
     * Runs `work` as one unit of work on the provider's transaction: committed when it returns, rolled
     * back when it throws (a refusal included). Only a database provider holds a transaction.
     */
    public static InTransaction<T>(provider: IMetadataProvider, work: () => Promise<T>): Promise<T> {
        if (!(provider instanceof DatabaseProviderBase)) {
            throw new Error('This operation runs only on the server, inside a database transaction.');
        }
        return RunInEntityTransaction(provider, work);
    }

    /**
     * Takes an exclusive lock on `committees:<kind>:<id>` owned by the surrounding transaction, so two
     * calls that check and write the same rows run one after the other. Released at commit or rollback.
     */
    public static async Lock(provider: IMetadataProvider, kind: 'organization' | 'committee', id: string, user: UserInfo): Promise<void> {
        if (!(provider instanceof DatabaseProviderBase)) {
            throw new Error('A committee lock needs the database provider.');
        }
        if (!IsValidUUID(id)) {
            throw new Error(`A committee lock needs a UUID, not '${id}'.`);
        }
        const resource = `committees:${kind}:${id.toLowerCase()}`;
        const result = provider.PlatformKey === 'postgresql'
            ? await CommitteeOperationSupport.postgresLock(provider, resource, user)
            : await CommitteeOperationSupport.sqlServerLock(provider, resource, user);
        if (result == null || result < 0) {
            CommitteeOperationSupport.Refuse(result === -1 ? LOCK_BUSY_REASON : `The lock ${resource} could not be taken (${result ?? 'no result'}).`);
        }
    }

    /** `sp_getapplock`'s return code: 0 or 1 when the lock was taken, -1 when the wait ran out. */
    private static async sqlServerLock(provider: DatabaseProviderBase, resource: string, user: UserInfo): Promise<number | undefined> {
        const sql = `DECLARE @Result INT; EXEC @Result = sp_getapplock @Resource = N'${resource}', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = ${LOCK_TIMEOUT_MS}; SELECT @Result AS Result;`;
        const rows = await provider.ExecuteSQL<{ Result: number }>(sql, undefined, { description: `Committees lock ${resource}` }, user);
        return rows?.[0]?.Result;
    }

    /**
     * A transaction-level advisory lock, as two statements: the wait limit for this transaction, then the lock.
     * One call with both returns no row for the second, and the provider quotes the keyword of `SET LOCAL`.
     * PostgreSQL reports a wait that ran out as an error (SQLSTATE 55P03), which is answered as -1, the same
     * code SQL Server returns.
     */
    private static async postgresLock(provider: DatabaseProviderBase, resource: string, user: UserInfo): Promise<number | undefined> {
        const options = { description: `Committees lock ${resource}` };
        await provider.ExecuteSQL<{ Result: string }>(`SELECT set_config('lock_timeout', '${LOCK_TIMEOUT_MS}ms', true) AS "Result"`, undefined, options, user);
        try {
            const rows = await provider.ExecuteSQL<{ Result: number }>(
                `SELECT 0 AS "Result" FROM (SELECT pg_advisory_xact_lock(hashtextextended('${resource}', 0))) AS l`, undefined, options, user);
            return rows?.[0]?.Result;
        } catch (error) {
            if (CommitteeOperationSupport.IsPostgresLockTimeout(error)) return -1;
            throw error;
        }
    }

    /** True when `error` is PostgreSQL's lock-wait timeout: SQLSTATE 55P03, or its message when the code is not carried. */
    public static IsPostgresLockTimeout(error: unknown): boolean {
        if (error == null || typeof error !== 'object') return false;
        const code = 'code' in error ? error.code : undefined;
        const message = 'message' in error && typeof error.message === 'string' ? error.message : '';
        return code === '55P03' || /lock timeout/i.test(message);
    }

    /**
     * The server's system user, which the operations write as once Committees' own rules allowed the
     * call: the caller of a dependent app usually holds no permission on Committees' entities.
     */
    public static SystemUser(): UserInfo {
        const system = UserCache.Instance.GetSystemUser();
        if (system == null) {
            throw new Error('The system user is not available; the Committees operations cannot write.');
        }
        return system;
    }

    /** Refuses the operation with a sentence for the caller; the transaction rolls back. */
    public static Refuse(message: string): never {
        throw new RemoteOperationError(COMMITTEES_OPERATION_REFUSED, message);
    }

    /** Refuses the operation because the caller may not act on what it named. */
    public static Forbid(message: string): never {
        throw new RemoteOperationError(COMMITTEES_OPERATION_FORBIDDEN, message);
    }

    /** A new entity object of `entityName`, acting as `user`. */
    public static async NewRecord<T extends BaseEntity>(provider: IMetadataProvider, entityName: string, user: UserInfo): Promise<T> {
        const entity = await provider.GetEntityObject<T>(entityName, user);
        entity.NewRecord();
        return entity;
    }

    /** Saves `entity`, refusing the operation with the save's message when it fails. */
    public static async Save(entity: BaseEntity): Promise<void> {
        if (!(await entity.Save())) {
            CommitteeOperationSupport.Refuse(entity.LatestResult?.CompleteMessage || `The ${entity.EntityInfo?.Name ?? 'record'} was not saved.`);
        }
    }

    /**
     * The filter for an organization's committees whose name can match `name` and that are not Dissolved,
     * narrowed in SQL by {@link CommitteeOperationRules.NameLikePattern}. `name` is already normalized.
     */
    public static SameNameFilter(organizationID: string, name: string, provider: IMetadataProvider): string {
        const pattern = EscapeSQLString(CommitteeOperationRules.NameLikePattern(name));
        // N'…' on SQL Server, so a name outside the code page is compared as written, not as '?'.
        const unicodePrefix = provider instanceof DatabaseProviderBase && provider.PlatformKey === 'postgresql' ? '' : 'N';
        return `OrganizationID = '${organizationID}' AND Status <> 'Dissolved' ` +
            `AND LOWER(Name) LIKE LOWER(${unicodePrefix}'${pattern}') ESCAPE '\\'`;
    }

    /** Reads several views in one call, throwing (not refusing) when a read fails. */
    public static async Read<T>(params: RunViewParams[], provider: IMetadataProvider, user: UserInfo, what: string): Promise<T[][]> {
        const results = await RunView.FromMetadataProvider(provider).RunViews<T>(params, user);
        const failed = results.find((r) => !r.Success);
        if (failed != null) {
            throw new Error(`Reading the ${what} failed: ${failed.ErrorMessage ?? 'no result'}.`);
        }
        return results.map((r) => r.Results ?? []);
    }
}
