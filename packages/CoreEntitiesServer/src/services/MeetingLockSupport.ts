import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseProviderBase, UserInfo } from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import { NormalizeUuid } from '@mj-biz-apps/committees-core';

/** Milliseconds a meeting correlation or governance writer waits on the per-meeting exclusive DB lock. */
export const MEETING_LOCK_TIMEOUT_MS = 14000;

interface ReentrancyToken {
    Active: boolean;
}

interface AuthorizedCorrelationScope {
    Active: boolean;
    readonly MeetingID: string;
    readonly CommitteeID: string;
    readonly UserID: string;
}

interface CorrelationScopeState {
    /** Providers participating in reentrancy detection (both caller and isolated providers). */
    readonly ReentrancyTokens: Map<DatabaseProviderBase, ReentrancyToken>;
    /** ONLY the dedicated isolated provider, bound strictly to the preauthorized (meeting, committee, user) tuple. */
    readonly AuthorizedTxScopes: Map<DatabaseProviderBase, AuthorizedCorrelationScope>;
    /** Providers currently inside a direct `MeetingGovernanceEntityServer.Save()` queue slot. */
    readonly DirectSaveTokens: Map<DatabaseProviderBase, ReentrancyToken>;
}

const correlationScopeStore = new AsyncLocalStorage<CorrelationScopeState>();
const directSaveQueues = new WeakMap<DatabaseProviderBase, Promise<void>>();

/** Error thrown when a nested direct save attempts to re-enter the same `DatabaseProviderBase` queue. */
export class DirectSaveReentrancyError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'DirectSaveReentrancyError';
    }
}

/**
 * True ONLY when the current async chain is inside an active (unrevoked) correlation work
 * callback for `provider`. Revoked BEFORE `CommitTransaction()` executes post-commit callbacks.
 */
export function IsInActiveMeetingCorrelation(provider: DatabaseProviderBase): boolean {
    return correlationScopeStore.getStore()?.ReentrancyTokens.get(provider)?.Active === true;
}

/**
 * True ONLY when the current async chain is inside an active (unrevoked) correlation transaction
 * on the exact dedicated `isolatedProvider` AND bound to the exact preauthorized
 * `(meetingId, committeeId, userId)` tuple (H4).
 */
export function IsAuthorizedCorrelationGovernanceSave(
    provider: DatabaseProviderBase,
    meetingId: string,
    committeeId: string,
    userId: string
): boolean {
    const scope = correlationScopeStore.getStore()?.AuthorizedTxScopes.get(provider);
    if (!scope || !scope.Active) {
        return false;
    }
    return (
        UUIDsEqual(scope.MeetingID, meetingId) &&
        UUIDsEqual(scope.CommitteeID, committeeId) &&
        UUIDsEqual(scope.UserID, userId)
    );
}

/**
 * Runs `work` inside the transaction body with a revocable scope token bound to the exact
 * `(meetingId, committeeId, userId)` tuple. Expires immediately in `finally` BEFORE
 * `RunInEntityTransaction` invokes `scope.Commit()`.
 */
export async function RunWithCorrelationTransactionScope<T>(
    callerProvider: DatabaseProviderBase,
    isolatedProvider: DatabaseProviderBase,
    binding: { readonly MeetingID: string; readonly CommitteeID: string; readonly UserID: string },
    work: () => Promise<T>
): Promise<T> {
    const reentrancyToken: ReentrancyToken = { Active: true };
    const authScope: AuthorizedCorrelationScope = {
        Active: true,
        MeetingID: binding.MeetingID,
        CommitteeID: binding.CommitteeID,
        UserID: binding.UserID,
    };
    const prev = correlationScopeStore.getStore();

    const reentrancyTokens = new Map(prev?.ReentrancyTokens);
    reentrancyTokens.set(callerProvider, reentrancyToken);
    reentrancyTokens.set(isolatedProvider, reentrancyToken);

    const authScopes = new Map(prev?.AuthorizedTxScopes);
    authScopes.set(isolatedProvider, authScope);

    const nextState: CorrelationScopeState = {
        ReentrancyTokens: reentrancyTokens,
        AuthorizedTxScopes: authScopes,
        DirectSaveTokens: new Map(prev?.DirectSaveTokens),
    };

    try {
        return await correlationScopeStore.run(nextState, work);
    } finally {
        reentrancyToken.Active = false;
        authScope.Active = false;
    }
}

/**
 * Serializes concurrent direct `MeetingGovernanceEntityServer.Save()` calls sharing the same
 * `DatabaseProviderBase` instance, and rejects nested/reentrant direct saves on the same provider
 * so concurrent descendant saves can never bypass serialization into overlapping savepoints (M1).
 */
export async function WithDirectSaveProviderQueue<T>(
    provider: DatabaseProviderBase,
    work: () => Promise<T>
): Promise<T> {
    const prevStore = correlationScopeStore.getStore();
    if (prevStore?.DirectSaveTokens.get(provider)?.Active === true) {
        throw new DirectSaveReentrancyError(
            'Nested direct MeetingGovernance.Save() on the same DatabaseProviderBase is not permitted; use an independent provider instance.'
        );
    }

    const previous = directSaveQueues.get(provider) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    const tail = previous.then(() => gate, () => gate);
    directSaveQueues.set(provider, tail);

    await previous.catch(() => undefined);
    const token: ReentrancyToken = { Active: true };
    const nextDirect = new Map(prevStore?.DirectSaveTokens);
    nextDirect.set(provider, token);
    const nextState: CorrelationScopeState = {
        ReentrancyTokens: new Map(prevStore?.ReentrancyTokens),
        AuthorizedTxScopes: new Map(prevStore?.AuthorizedTxScopes),
        DirectSaveTokens: nextDirect,
    };
    try {
        return await correlationScopeStore.run(nextState, work);
    } finally {
        token.Active = false;
        release();
        if (directSaveQueues.get(provider) === tail) {
            directSaveQueues.delete(provider);
        }
    }
}

/** Builds the canonical transaction-scoped lock resource identifier for a meeting. */
export function BuildMeetingLockResource(meetingId: string): string {
    const normalized = NormalizeUuid(meetingId);
    if (!normalized) {
        throw new Error(`A meeting transaction lock requires a valid UUID, not '${meetingId}'.`);
    }
    return `committees:meeting:${normalized}`;
}

/**
 * Single cycle-safe recursive traversal collecting ALL structured SQL Server `number` /
 * PostgreSQL `code` identifiers AND nested error messages across `originalError`, `info`,
 * `cause`, `innerError`, `errors`, and `precedingErrors` without an arbitrary depth cutoff.
 */
export function CollectStructuredErrorDiagnostics(
    value: unknown,
    codesOut: Set<string>,
    messagesOut: string[],
    visited: Set<object> = new Set()
): void {
    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed.length > 0) messagesOut.push(trimmed);
        return;
    }
    if (typeof value !== 'object' || value === null || visited.has(value)) {
        return;
    }
    visited.add(value);

    if (value instanceof Error && value.message.trim().length > 0) {
        messagesOut.push(value.message.trim());
    }

    const record = value as Record<string, unknown>;
    const num = record['number'];
    if (typeof num === 'number' || typeof num === 'string') {
        codesOut.add(String(num).trim().toUpperCase());
    }
    const code = record['code'];
    if (typeof code === 'string' || typeof code === 'number') {
        codesOut.add(String(code).trim().toUpperCase());
    }
    for (const msgKey of ['message', 'Message']) {
        const rawMsg = record[msgKey];
        if (typeof rawMsg === 'string' && rawMsg.trim().length > 0) {
            messagesOut.push(rawMsg.trim());
        }
    }
    for (const key of ['originalError', 'info', 'cause', 'innerError']) {
        if (key in record) {
            CollectStructuredErrorDiagnostics(record[key], codesOut, messagesOut, visited);
        }
    }
    for (const listKey of ['precedingErrors', 'errors']) {
        const list = record[listKey];
        if (Array.isArray(list)) {
            for (const item of list) {
                CollectStructuredErrorDiagnostics(item, codesOut, messagesOut, visited);
            }
        }
    }
}

/** Collects structured SQL Server `number` and PostgreSQL `code` error identifiers safely. */
export function CollectStructuredErrorCodes(
    value: unknown,
    out: Set<string>,
    visited: Set<object> = new Set()
): void {
    CollectStructuredErrorDiagnostics(value, out, [], visited);
}

/** True when `error` is PostgreSQL's lock-wait timeout (`SQLSTATE 55P03` or lock timeout message). */
export function IsPostgresLockTimeout(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) {
        return false;
    }
    const codes = new Set<string>();
    const messages: string[] = [];
    CollectStructuredErrorDiagnostics(error, codes, messages);
    if (codes.has('55P03')) return true;
    return messages.some((m) => /lock timeout/i.test(m));
}

export interface MeetingLockAcquisitionResult {
    readonly Acquired: boolean;
    readonly TimedOut: boolean;
    readonly Code: number | undefined;
    readonly ErrorMessage?: string;
}

/**
 * Acquires a transaction-scoped exclusive advisory lock on `committees:meeting:<meetingId>`.
 */
export async function AcquireMeetingTransactionLock(
    provider: DatabaseProviderBase,
    meetingId: string,
    user: UserInfo
): Promise<MeetingLockAcquisitionResult> {
    const resource = BuildMeetingLockResource(meetingId);
    const code =
        provider.PlatformKey === 'postgresql'
            ? await acquirePostgresMeetingLock(provider, resource, user)
            : await acquireSqlServerMeetingLock(provider, resource, user);

    if (code != null && code >= 0) {
        return { Acquired: true, TimedOut: false, Code: code };
    }
    if (code === -1) {
        return {
            Acquired: false,
            TimedOut: true,
            Code: -1,
            ErrorMessage: `Meeting '${NormalizeUuid(meetingId) ?? meetingId}' is currently being modified by another operation. Try again shortly.`,
        };
    }
    return {
        Acquired: false,
        TimedOut: false,
        Code: code,
        ErrorMessage: `Could not acquire exclusive transaction lock '${resource}' (code: ${code ?? 'none'}).`,
    };
}

async function acquireSqlServerMeetingLock(
    provider: DatabaseProviderBase,
    resource: string,
    user: UserInfo
): Promise<number | undefined> {
    const sql =
        `DECLARE @Result INT; ` +
        `EXEC @Result = sp_getapplock @Resource = N'${resource}', @LockMode = 'Exclusive', ` +
        `@LockOwner = 'Transaction', @LockTimeout = ${MEETING_LOCK_TIMEOUT_MS}; ` +
        `SELECT @Result AS Result;`;
    const rows = await provider.ExecuteSQL<{ Result: number }>(
        sql,
        undefined,
        { description: `Committees meeting lock ${resource}` },
        user
    );
    return rows?.[0]?.Result;
}

async function acquirePostgresMeetingLock(
    provider: DatabaseProviderBase,
    resource: string,
    user: UserInfo
): Promise<number | undefined> {
    const execOpts = { description: `Committees meeting lock ${resource}` };
    const prevRows = await provider.ExecuteSQL<{ Result: string | null }>(
        `SELECT current_setting('lock_timeout', true) AS "Result"`,
        undefined,
        execOpts,
        user
    );
    const rawPrev = prevRows?.[0]?.Result;
    const previousTimeout =
        typeof rawPrev === 'string' && /^[0-9]+(?:ms|s|min|h|d)?$/i.test(rawPrev.trim()) ? rawPrev.trim() : '0';

    await provider.ExecuteSQL<{ Result: string }>(
        `SELECT set_config('lock_timeout', '${MEETING_LOCK_TIMEOUT_MS}ms', true) AS "Result"`,
        undefined,
        execOpts,
        user
    );

    let lockResult: number | undefined;
    try {
        const rows = await provider.ExecuteSQL<{ Result: number }>(
            `SELECT 0 AS "Result" FROM (SELECT pg_advisory_xact_lock(hashtextextended('${resource}', 0))) AS l`,
            undefined,
            execOpts,
            user
        );
        lockResult = rows?.[0]?.Result;
    } catch (error) {
        if (IsPostgresLockTimeout(error)) {
            return -1;
        }
        throw error;
    }

    await provider.ExecuteSQL<{ Result: string }>(
        `SELECT set_config('lock_timeout', '${previousTimeout}', true) AS "Result"`,
        undefined,
        execOpts,
        user
    );
    return lockResult;
}
