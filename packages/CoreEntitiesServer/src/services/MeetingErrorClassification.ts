import {
    BaseEntity,
    BaseEntityResult,
    EntitySaveOptions,
    LogError,
    ValidationErrorInfo,
    ValidationErrorType,
} from '@memberjunction/core';
import {
    SanitizeCallerErrorMessage,
    StripDiagnosticSql,
} from '@mj-biz-apps/committees-core';
import { CollectStructuredErrorDiagnostics } from './MeetingLockSupport.js';

const PERMISSION_OR_VALIDATION_PATTERN =
    /\b(permission|insufficient[\s_-]privilege|unauthorized|forbidden|row[\s-]level[\s-]security|rls|access\s+denied|validation\s+failed|not\s+allowed\s+to|may\s+not\s+(create|update|delete|save)|lacks\s+\w+\s+permission)\b/i;
const NON_UNIQUE_MESSAGE_PATTERN =
    /\b(?:SQLSTATE\s*:?\s*(?:42501|23503|23502|23514|40001|40P01|55P03)|(?:Msg|error(?:\s+code)?)\s*:?\s*(?:229|230|297|916|547|515|50000))\b/i;
const UNIQUE_VIOLATION_PHRASE_PATTERN =
    /Violation of UNIQUE KEY constraint|Cannot insert duplicate key (?:row|in object)|duplicate key value violates unique constraint|SQLSTATE\s*:?\s*23505|\b(?:Msg|error(?:\s+code)?)\s*:?\s*(?:2627|2601|23505)\b/i;
const NON_UNIQUE_REJECT_CODES = new Set<string>([
    '42501', // PostgreSQL insufficient_privilege
    '23503', // PostgreSQL foreign_key_violation
    '23502', // PostgreSQL not_null_violation
    '23514', // PostgreSQL check_violation
    '40001', // PostgreSQL serialization_failure
    '40P01', // PostgreSQL deadlock_detected
    '55P03', // PostgreSQL lock_not_available
    '229',   // SQL Server permission denied
    '230',   // SQL Server column permission denied
    '297',   // SQL Server user does not have permission
    '916',   // SQL Server server principal unable to access database
    '547',   // SQL Server FK / CHECK constraint violation
    '515',   // SQL Server cannot insert NULL
    '50000', // SQL Server RAISERROR / custom RLS refusal
]);
const UNIQUE_VIOLATION_CODES = new Set<string>(['2627', '2601', '23505']);

/**
 * Private server-side maps retaining raw `BaseEntityResult` diagnostics and raw provider-thrown
 * exceptions for internal error classification while the entity's public `ResultHistory` and
 * `LatestResult` are scrubbed before leaving the entity boundary (H5, M6).
 */
const rawEntityFailureResults = new WeakMap<BaseEntity, BaseEntityResult>();
const rawProviderSaveErrors = new WeakMap<BaseEntity, unknown>();

export interface SaveCaptureResult {
    readonly Saved: boolean;
    readonly ThrownError?: unknown;
}

/** Captures a raw exception thrown by `provider.Save()` before `BaseEntity.Save()` collapses it to a string (M6). */
export function RecordRawProviderSaveError(entity: BaseEntity, error: unknown): void {
    rawProviderSaveErrors.set(entity, error);
}

/** Clears any prior captured provider save error on `entity` before a new save attempt. */
export function ClearRawProviderSaveError(entity: BaseEntity): void {
    rawProviderSaveErrors.delete(entity);
}

/**
 * Records raw database diagnostics privately for internal server logging & race classification,
 * removes the raw failure entry from the entity's public `ResultHistory` array (H5), preserves
 * safe `ConcurrencyConflict` metadata (L4), and registers a sanitized `BaseEntityResult`.
 */
export function SanitizeAndRecordEntityFailure(
    entity: BaseEntity,
    fallback: string,
    operationType: 'create' | 'update'
): void {
    const raw = entity.LatestResult;
    if (raw) {
        rawEntityFailureResults.set(entity, raw);
        LogError(
            `[Committees] Save failed for '${entity.EntityInfo?.Name ?? 'entity'}': ` +
            `${safeCompleteMessage(raw) ?? raw.Message ?? fallback}`
        );
    }

    const sanitized = new BaseEntityResult();
    sanitized.Success = false;
    sanitized.Type = operationType;
    sanitized.Message = ExtractSafeEntityErrorMessage(entity, fallback);

    // Preserve safe structured ConcurrencyConflict metadata for MJ GraphQL resolvers (L4).
    if (raw?.ConcurrencyConflict) {
        sanitized.ConcurrencyConflict = raw.ConcurrencyConflict;
    }

    if (Array.isArray(raw?.Errors) && raw.Errors.length > 0) {
        const safeValidationErrors: ValidationErrorInfo[] = [];
        for (const entry of raw.Errors) {
            if (entry instanceof ValidationErrorInfo) {
                safeValidationErrors.push(
                    new ValidationErrorInfo(
                        entry.Source,
                        SanitizeCallerErrorMessage(entry.Message, fallback),
                        undefined,
                        entry.Type
                    )
                );
            }
        }
        if (safeValidationErrors.length > 0) {
            sanitized.Errors = safeValidationErrors;
            sanitized.MessageIncludesErrors = true;
        }
    }

    // Remove the raw unsanitized entry from public ResultHistory before registering the sanitized replacement (H5).
    if (raw && Array.isArray(entity.ResultHistory) && entity.ResultHistory[entity.ResultHistory.length - 1] === raw) {
        entity.ResultHistory.pop();
    }
    entity.RegisterResultHistoryEntry(sanitized);
}

function safeCompleteMessage(result: BaseEntityResult | null | undefined): string | undefined {
    if (!result) return undefined;
    try {
        return result.CompleteMessage;
    } catch {
        return undefined;
    }
}

/** Extracts a sanitized caller-facing error message from `entity.LatestResult` safely even on cyclic driver errors. */
export function ExtractSafeEntityErrorMessage(entity: BaseEntity, fallback: string): string {
    const latest = entity.LatestResult;
    const complete = safeCompleteMessage(latest);
    const primary = SanitizeCallerErrorMessage(complete, '');
    if (primary.length > 0) return primary;
    const secondary = SanitizeCallerErrorMessage(latest?.Message, '');
    if (secondary.length > 0) return secondary;
    return fallback;
}

/** Formats a thrown exception for callers using shared SQL stripping and constraint redaction. */
export function FormatSafeThrownError(error: unknown, fallback: string): string {
    if (error instanceof Error) {
        return SanitizeCallerErrorMessage(error.message, fallback);
    }
    if (typeof error === 'string') {
        return SanitizeCallerErrorMessage(error, fallback);
    }
    return fallback;
}

/** Executes `entity.Save(options)` while capturing directly thrown database exceptions. */
export async function SaveEntityCapturingError(
    entity: BaseEntity,
    options?: EntitySaveOptions
): Promise<SaveCaptureResult> {
    ClearRawProviderSaveError(entity);
    try {
        const saved = await entity.Save(options);
        return { Saved: saved };
    } catch (error) {
        return { Saved: false, ThrownError: error };
    }
}

function hasValidationErrorsInResult(result: BaseEntityResult | null | undefined): boolean {
    const errors = result?.Errors;
    if (!Array.isArray(errors) || errors.length === 0) {
        return false;
    }
    return errors.some((entry) => {
        if (entry instanceof ValidationErrorInfo) {
            return entry.Type === ValidationErrorType.Failure;
        }
        if (typeof entry === 'object' && entry !== null) {
            const obj = entry as Record<string, unknown>;
            return typeof obj['Source'] === 'string' && obj['Type'] === ValidationErrorType.Failure;
        }
        return false;
    });
}

function collectFromResult(
    result: BaseEntityResult | null | undefined,
    codesOut: Set<string>,
    messagesOut: string[]
): void {
    if (!result) return;
    if (result.Message && result.Message.trim().length > 0) {
        messagesOut.push(result.Message.trim());
    }
    const complete = safeCompleteMessage(result);
    if (complete && complete.trim().length > 0) {
        messagesOut.push(complete.trim());
    }
    if (result.Error !== undefined) {
        CollectStructuredErrorDiagnostics(result.Error, codesOut, messagesOut);
    }
    if (Array.isArray(result.Errors)) {
        for (const entry of result.Errors) {
            CollectStructuredErrorDiagnostics(entry, codesOut, messagesOut);
        }
    }
}

/**
 * Returns `true` ONLY when an insert failure is a confirmed database unique-constraint
 * violation across ALL failure channels (private raw provider exceptions, private raw
 * failure results, public `LatestResult`, and `thrownError`).
 */
export function IsConfirmedUniqueConstraintFailure(
    entities: readonly BaseEntity[],
    rawMessage: string,
    thrownError?: unknown
): boolean {
    const allCodes = new Set<string>();
    const allMessages: string[] = [];
    if (rawMessage.trim().length > 0) {
        allMessages.push(rawMessage.trim());
    }

    for (const entity of entities) {
        const privateRaw = rawEntityFailureResults.get(entity);
        if (hasValidationErrorsInResult(privateRaw) || hasValidationErrorsInResult(entity.LatestResult)) {
            return false;
        }
        collectFromResult(privateRaw, allCodes, allMessages);
        if (entity.LatestResult !== privateRaw) {
            collectFromResult(entity.LatestResult, allCodes, allMessages);
        }
        const providerErr = rawProviderSaveErrors.get(entity);
        if (providerErr !== undefined) {
            CollectStructuredErrorDiagnostics(providerErr, allCodes, allMessages);
        }
    }

    if (thrownError !== undefined) {
        CollectStructuredErrorDiagnostics(thrownError, allCodes, allMessages);
    }

    const strippedMessages = allMessages.map((m) => StripDiagnosticSql(m)).filter((m) => m.length > 0);
    for (const text of strippedMessages) {
        if (PERMISSION_OR_VALIDATION_PATTERN.test(text) || NON_UNIQUE_MESSAGE_PATTERN.test(text)) {
            return false;
        }
    }
    for (const code of allCodes) {
        if (NON_UNIQUE_REJECT_CODES.has(code)) {
            return false;
        }
    }
    for (const code of allCodes) {
        if (UNIQUE_VIOLATION_CODES.has(code)) {
            return true;
        }
    }
    return strippedMessages.some((text) => UNIQUE_VIOLATION_PHRASE_PATTERN.test(text));
}
