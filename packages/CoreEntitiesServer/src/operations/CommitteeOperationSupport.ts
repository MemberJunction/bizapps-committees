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
        const sql = provider.PlatformKey === 'postgresql'
            ? `SET LOCAL lock_timeout = '${LOCK_TIMEOUT_MS}ms'; SELECT 0 AS "Result" FROM (SELECT pg_advisory_xact_lock(hashtextextended('${resource}', 0))) AS l;`
            : `DECLARE @Result INT; EXEC @Result = sp_getapplock @Resource = N'${resource}', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = ${LOCK_TIMEOUT_MS}; SELECT @Result AS Result;`;
        const rows = await provider.ExecuteSQL<{ Result: number }>(sql, undefined, { description: `Committees lock ${resource}` }, user);
        const result = rows?.[0]?.Result;
        if (result == null || result < 0) {
            CommitteeOperationSupport.Refuse(result === -1 ? LOCK_BUSY_REASON : `The lock ${resource} could not be taken (${result ?? 'no result'}).`);
        }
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
