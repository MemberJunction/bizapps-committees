import {
    BaseEntity,
    DatabaseProviderBase,
    EntitySaveOptions,
    IMetadataProvider,
    LogError,
    Metadata,
    RunInEntityTransaction,
    RunView,
    RunViewParams,
    RunViewResult,
    UserInfo,
} from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import {
    COMMITTEES_ENTITY_NAME,
    COMMITTEE_MEETING_TYPE_CODE,
    type CommitteeLinkInspectionResult,
    type CommitteeLinkRow,
    type CommitteeMeetingTypeValidationResult,
    type GovernanceExpectedBaseline,
    InspectCommitteeMeetingLinks,
    MAX_COMMITTEE_LINKS_PER_MEETING,
    MEETING_GOVERNANCE_ENTITY_NAME,
    MeetingGovernanceMetadataService,
    type MeetingTypeExtensionMetadataRow,
    NormalizeMeetingLinkRecordUuid,
    NormalizeUuid,
    SanitizeCallerErrorMessage,
    TASKS_MEETING_ATTENDEES_ENTITY_NAME,
    TASKS_MEETING_LINKS_ENTITY_NAME,
    TASKS_MEETING_TYPES_ENTITY_NAME,
    TASKS_MEETINGS_ENTITY_NAME,
} from '@mj-biz-apps/committees-core';
import type { mjBizAppsCommitteesMeetingGovernanceEntity } from '@mj-biz-apps/committees-entities';
import type {
    mjBizAppsTasksMeetingEntity,
    mjBizAppsTasksMeetingLinkEntity,
} from '@mj-biz-apps/tasks-entities';
import { LoadMeetingGovernanceEntityServer } from '../MeetingGovernanceEntityServer.js';
import { CommitteeOperationSupport } from '../operations/CommitteeOperationSupport.js';
import {
    ExtractSafeEntityErrorMessage,
    FormatSafeThrownError,
    IsConfirmedUniqueConstraintFailure,
    RecordRawProviderSaveError,
    SaveEntityCapturingError,
} from './MeetingErrorClassification.js';
import {
    AcquireMeetingTransactionLock,
    IsInActiveMeetingCorrelation,
    RunWithCorrelationTransactionScope,
} from './MeetingLockSupport.js';
import {
    AnalyzeNullableQuorumMetTransition,
    type AuthoritativeGovernanceRow,
    type AuthoritativeMeetingRow,
    HasAuthoritativeMeetingISAChild,
    ReadAuthoritativeOwnershipState,
    ResolveCommitteeEntityId,
    ValidateCommitteeLinkExclusivity,
    ValidateExpectedBaselineAgainstStored,
    ValidatePreCommitAuthoritativeState,
} from './MeetingOwnershipSupport.js';

export interface EnsureMeetingGovernanceOptions {
    readonly MeetingID: string;
    readonly CommitteeID: string;
    readonly QuorumRequired?: number | null;
    readonly QuorumMet?: boolean | null;
    readonly CallToOrderAt?: Date | null;
    readonly AdjournedAt?: Date | null;
    readonly HasExecutiveSession?: boolean;
    readonly EnsureCommitteeLink?: boolean;
    readonly EnsureCommitteeMeetingType?: boolean;
    readonly ExpectedGovernanceID?: string;
    readonly ExpectedBaseline?: GovernanceExpectedBaseline;
}

export interface EnsureMeetingGovernanceResult {
    readonly Success: boolean;
    readonly MeetingID: string;
    readonly CommitteeID: string;
    readonly GovernanceID: string | null;
    readonly GovernanceCreated: boolean;
    readonly GovernanceUpdated: boolean;
    readonly MeetingLinkID: string | null;
    readonly MeetingLinkCreated: boolean;
    readonly MeetingLinkNormalized: boolean;
    readonly MeetingTypeAssigned: boolean;
    readonly MeetingTypeID: string | null;
    readonly AtomicTransaction: boolean;
    readonly ErrorMessage?: string;
}

interface SimpleMeetingRow {
    readonly ID: string;
    readonly TypeID?: string | null;
}

interface SimpleCommitteeRow {
    readonly ID: string;
}

interface SimpleOrganizerAttendeeRow {
    readonly ID: string;
    readonly PersonID: string | null;
}

interface PinnedCallerContext {
    readonly CallerProvider: DatabaseProviderBase;
    readonly User: UserInfo;
    readonly SystemUser: UserInfo;
}

interface IsolatedTxContext {
    readonly Provider: DatabaseProviderBase;
    readonly User: UserInfo;
    readonly SystemUser: UserInfo;
    readonly RunView: RunView;
}

interface CorrelationParams {
    readonly meetingId: string;
    readonly committeeId: string;
    readonly committeeEntityId: string;
    readonly ensureLink: boolean;
    readonly ensureType: boolean;
    readonly options: EnsureMeetingGovernanceOptions;
}

interface PreloadCorrelationState {
    readonly Success: boolean;
    readonly MeetingRow: SimpleMeetingRow | null;
    readonly AuthoritativeMeetingRow: AuthoritativeMeetingRow | null;
    readonly CallerCanAccessCommittee: boolean;
    readonly CallerVisibleLinkIDs: ReadonlySet<string>;
    readonly AuthoritativeGovernanceRows: readonly AuthoritativeGovernanceRow[];
    readonly AuthoritativeCommitteeLinks: readonly CommitteeLinkRow[];
    readonly CommitteeMeetingType: MeetingTypeExtensionMetadataRow | null;
    readonly ErrorMessage?: string;
}

interface WritePlan {
    readonly Params: CorrelationParams;
    readonly Preloaded: PreloadCorrelationState;
    readonly LinkInspection: CommitteeLinkInspectionResult;
}

interface PreparedGovernance {
    readonly ExistingGovID: string | null;
    readonly GovToSave: mjBizAppsCommitteesMeetingGovernanceEntity | null;
    readonly GovIsNew: boolean;
    readonly ForceFullUpdate: boolean;
    readonly NeedsNullToTrueConcurrencyBaseline: boolean;
}

interface PreparedLink {
    readonly LinkToSave: mjBizAppsTasksMeetingLinkEntity | null;
    readonly LinkIsNew: boolean;
    readonly LinkIsNormalized: boolean;
    readonly ExpectedCanonicalLinkID: string | null;
    readonly CallerVisibleExistingLinkID: string | null;
}

interface PreparedMeetingType {
    readonly MeetingToSave: mjBizAppsTasksMeetingEntity | null;
    readonly ResolvedMeetingTypeID: string | null;
}

interface PreparedWrites {
    readonly Governance: PreparedGovernance;
    readonly Link: PreparedLink;
    readonly MeetingType: PreparedMeetingType;
}

class CorrelationAbortError extends Error {
    public readonly Entities: readonly BaseEntity[];
    public readonly IsInsertRaceCandidate: boolean;
    public readonly ThrownError?: unknown;

    constructor(
        message: string,
        entities: readonly BaseEntity[] = [],
        isInsertRaceCandidate = false,
        thrownError?: unknown
    ) {
        super(message);
        this.name = 'CorrelationAbortError';
        this.Entities = entities;
        this.IsInsertRaceCandidate = isInsertRaceCandidate;
        this.ThrownError = thrownError;
    }
}

class TransactionIsolationRefusalError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'TransactionIsolationRefusalError';
    }
}

function createEnforcedConcurrencySaveOptions(
    ignoreDirtyState = false,
    needsNullToTrueConcurrencyBaseline = false
): EntitySaveOptions {
    const options = new EntitySaveOptions();
    options.ConcurrencyCheck = 'enforce';
    if (ignoreDirtyState) {
        options.IgnoreDirtyState = true;
    } else if (needsNullToTrueConcurrencyBaseline) {
        options.ConcurrencyBaseline = { QuorumMet: false };
    }
    return options;
}

function datesEqual(a: Date | null | undefined, b: Date | null | undefined): boolean {
    if (a == null && b == null) return true;
    if (a == null || b == null) return false;
    return a.getTime() === b.getTime();
}

function validateOptionalFields(options: EnsureMeetingGovernanceOptions): string | null {
    if (options.QuorumRequired !== undefined && options.QuorumRequired !== null) {
        if (!Number.isInteger(options.QuorumRequired) || options.QuorumRequired < 0) {
            return 'QuorumRequired must be a non-negative integer when provided.';
        }
    }
    if (options.CallToOrderAt instanceof Date && Number.isNaN(options.CallToOrderAt.getTime())) {
        return 'CallToOrderAt must be a valid Date when provided.';
    }
    if (options.AdjournedAt instanceof Date && Number.isNaN(options.AdjournedAt.getTime())) {
        return 'AdjournedAt must be a valid Date when provided.';
    }
    if (options.ExpectedGovernanceID !== undefined && !NormalizeUuid(options.ExpectedGovernanceID)) {
        return 'ExpectedGovernanceID must be a valid UUID when provided.';
    }
    return null;
}

function applyGovernanceFieldEdits(
    gov: mjBizAppsCommitteesMeetingGovernanceEntity,
    options: EnsureMeetingGovernanceOptions
): boolean {
    let changed = false;
    if (options.QuorumRequired !== undefined && gov.QuorumRequired !== options.QuorumRequired) {
        gov.QuorumRequired = options.QuorumRequired;
        changed = true;
    }
    if (options.QuorumMet !== undefined && gov.QuorumMet !== options.QuorumMet) {
        gov.QuorumMet = options.QuorumMet;
        changed = true;
    }
    if (options.CallToOrderAt !== undefined && !datesEqual(gov.CallToOrderAt, options.CallToOrderAt)) {
        gov.CallToOrderAt = options.CallToOrderAt;
        changed = true;
    }
    if (options.AdjournedAt !== undefined && !datesEqual(gov.AdjournedAt, options.AdjournedAt)) {
        gov.AdjournedAt = options.AdjournedAt;
        changed = true;
    }
    if (options.HasExecutiveSession !== undefined && gov.HasExecutiveSession !== options.HasExecutiveSession) {
        gov.HasExecutiveSession = options.HasExecutiveSession;
        changed = true;
    }
    return changed;
}

/**
 * Wraps the dedicated isolated provider's `Save()` method so structured driver exceptions
 * thrown during entity saves are captured privately BEFORE `BaseEntity.Save()` collapses
 * them to plain text messages (M6).
 */
function instrumentIsolatedProviderSaveDiagnostics(isolatedProvider: DatabaseProviderBase): void {
    const originalSave = isolatedProvider.Save.bind(isolatedProvider);
    isolatedProvider.Save = async (entity: BaseEntity, user: UserInfo, options: EntitySaveOptions) => {
        try {
            return await originalSave(entity, user, options);
        } catch (error) {
            RecordRawProviderSaveError(entity, error);
            throw error;
        }
    };
}

function buildFailureResult(
    meetingId: string,
    committeeId: string,
    errorMessage: string,
    partial?: Partial<EnsureMeetingGovernanceResult>
): EnsureMeetingGovernanceResult {
    return {
        Success: false,
        MeetingID: meetingId,
        CommitteeID: committeeId,
        GovernanceID: partial?.GovernanceID ?? null,
        GovernanceCreated: partial?.GovernanceCreated ?? false,
        GovernanceUpdated: partial?.GovernanceUpdated ?? false,
        MeetingLinkID: partial?.MeetingLinkID ?? null,
        MeetingLinkCreated: partial?.MeetingLinkCreated ?? false,
        MeetingLinkNormalized: partial?.MeetingLinkNormalized ?? false,
        MeetingTypeAssigned: partial?.MeetingTypeAssigned ?? false,
        MeetingTypeID: partial?.MeetingTypeID ?? null,
        AtomicTransaction: partial?.AtomicTransaction ?? false,
        ErrorMessage: SanitizeCallerErrorMessage(errorMessage, 'Meeting governance correlation failed.'),
    };
}

/**
 * Server-side transactional correlation service linking canonical
 * `MJ_BizApps_Tasks: Meetings` records to `Committees: Meeting Governances`,
 * canonical lowercase raw-UUID `MJ_BizApps_Tasks: Meeting Links`, and the seeded
 * `COMMITTEE` `MJ_BizApps_Tasks: Meeting Types` row.
 */
export class MeetingGovernanceCorrelationService {
    private readonly metadataService = new MeetingGovernanceMetadataService();

    constructor() {
        // Ensure `MeetingGovernanceEntityServer` is registered even when loaded via standalone operations entry (M8-03).
        LoadMeetingGovernanceEntityServer();
    }

    /** Delegates to `MeetingGovernanceMetadataService.BuildMeetingTypeFields`. */
    public static BuildMeetingTypeFields(provider?: IMetadataProvider): string[] {
        return MeetingGovernanceMetadataService.BuildMeetingTypeFields(provider);
    }

    /** Delegates to `MeetingGovernanceMetadataService.ValidateMeetingTypeExtensionCompatibility`. */
    public static ValidateMeetingTypeExtensionCompatibility(
        meetingType: MeetingTypeExtensionMetadataRow | null,
        provider?: IMetadataProvider
    ): CommitteeMeetingTypeValidationResult {
        return MeetingGovernanceMetadataService.ValidateMeetingTypeExtensionCompatibility(meetingType, provider);
    }

    /** Delegates to `MeetingGovernanceMetadataService.ValidateCommitteeMeetingTypeMetadata`. */
    public ValidateCommitteeMeetingTypeMetadata(
        contextUser?: UserInfo,
        provider?: IMetadataProvider
    ): Promise<CommitteeMeetingTypeValidationResult> {
        return this.metadataService.ValidateCommitteeMeetingTypeMetadata(contextUser, provider);
    }

    /** Delegates to `MeetingGovernanceMetadataService.ResolveCommitteeMeetingTypeID`. */
    public ResolveCommitteeMeetingTypeID(
        contextUser?: UserInfo,
        provider?: IMetadataProvider
    ): Promise<string | null> {
        return this.metadataService.ResolveCommitteeMeetingTypeID(contextUser, provider);
    }

    /**
     * Idempotently ensures a canonical `MJ_BizApps_Tasks: Meetings` record has its correlated
     * 1:1 `Committees: Meeting Governances` extension record inside an isolated database transaction.
     */
    public async EnsureMeetingGovernance(
        options: EnsureMeetingGovernanceOptions,
        contextUser?: UserInfo,
        provider?: IMetadataProvider
    ): Promise<EnsureMeetingGovernanceResult> {
        const meetingId = NormalizeUuid(options.MeetingID);
        if (!meetingId) {
            return buildFailureResult(options.MeetingID, options.CommitteeID, `Invalid MeetingID '${options.MeetingID}': expected a valid UUID.`);
        }
        const committeeId = NormalizeUuid(options.CommitteeID);
        if (!committeeId) {
            return buildFailureResult(meetingId, options.CommitteeID, `Invalid CommitteeID '${options.CommitteeID}': expected a valid UUID.`);
        }
        const optionalError = validateOptionalFields(options);
        if (optionalError) {
            return buildFailureResult(meetingId, committeeId, optionalError);
        }

        const pinned = this.pinCallerContext(contextUser, provider);
        if (!pinned.Success || !pinned.Context) {
            return buildFailureResult(meetingId, committeeId, pinned.ErrorMessage ?? 'Server DatabaseProviderBase context could not be initialized.');
        }

        const committeeEntityId = ResolveCommitteeEntityId(pinned.Context.CallerProvider);
        if (!committeeEntityId) {
            return buildFailureResult(meetingId, committeeId, `Entity metadata for '${COMMITTEES_ENTITY_NAME}' is not available on the active provider.`);
        }

        return this.runIsolatedCorrelation(
            pinned.Context,
            {
                meetingId,
                committeeId,
                committeeEntityId,
                ensureLink: options.EnsureCommitteeLink ?? true,
                ensureType: options.EnsureCommitteeMeetingType ?? false,
                options,
            },
            true
        );
    }

    private pinCallerContext(
        contextUser?: UserInfo,
        provider?: IMetadataProvider
    ): { Success: boolean; Context: PinnedCallerContext | null; ErrorMessage?: string } {
        try {
            const resolvedProvider = provider ?? Metadata.Provider;
            if (!resolvedProvider) {
                return { Success: false, Context: null, ErrorMessage: 'No active metadata provider is available.' };
            }
            if (!(resolvedProvider instanceof DatabaseProviderBase)) {
                return {
                    Success: false,
                    Context: null,
                    ErrorMessage:
                        'EnsureMeetingGovernance requires a server-side DatabaseProviderBase so authoritative ownership checks, ' +
                        'exclusive meeting locks, and governance/link/type mutations execute inside one isolated database transaction.',
                };
            }
            if (resolvedProvider.SupportsEntityTransactions !== true || typeof resolvedProvider.BeginEntityTransaction !== 'function') {
                return { Success: false, Context: null, ErrorMessage: 'The supplied DatabaseProviderBase does not support entity transactions.' };
            }
            const effectiveUser = contextUser ?? resolvedProvider.CurrentUser;
            if (!effectiveUser) {
                return { Success: false, Context: null, ErrorMessage: 'An acting UserInfo (contextUser or provider.CurrentUser) is required.' };
            }
            return {
                Success: true,
                Context: {
                    CallerProvider: resolvedProvider,
                    User: effectiveUser,
                    SystemUser: CommitteeOperationSupport.SystemUser(),
                },
            };
        } catch (error) {
            return {
                Success: false,
                Context: null,
                ErrorMessage: FormatSafeThrownError(error, 'Failed to initialize server DatabaseProviderBase context.'),
            };
        }
    }

    private validateIsolationPreconditions(callerProvider: DatabaseProviderBase): string | null {
        if (IsInActiveMeetingCorrelation(callerProvider)) {
            return 'Reentrant EnsureMeetingGovernance call detected on the same DatabaseProviderBase; nested correlation calls are not permitted.';
        }
        if (callerProvider.IsInTransaction || callerProvider.TransactionDepth > 0) {
            return (
                `DatabaseProviderBase already has an active ambient transaction (depth ${callerProvider.TransactionDepth}). ` +
                `EnsureMeetingGovernance requires exclusive top-level transaction ownership.`
            );
        }
        return null;
    }

    private async allocateIsolatedProvider(
        callerProvider: DatabaseProviderBase,
        meetingId: string
    ): Promise<{ Provider: DatabaseProviderBase | null; ErrorMessage?: string }> {
        try {
            const isolated = await callerProvider.CreateIndependentInstance();
            instrumentIsolatedProviderSaveDiagnostics(isolated);
            return { Provider: isolated };
        } catch (error) {
            LogError(
                `[Committees] CreateIndependentInstance failed for meeting '${meetingId}': ` +
                `${error instanceof Error ? error.message : String(error)}`
            );
            return {
                Provider: null,
                ErrorMessage: FormatSafeThrownError(
                    error,
                    'DatabaseProviderBase could not allocate an independent transaction instance for meeting correlation.'
                ),
            };
        }
    }

    private async releaseIsolatedProviderSafely(isolatedProvider: DatabaseProviderBase, meetingId: string): Promise<void> {
        try {
            await isolatedProvider.ReleaseIndependentInstance();
        } catch (releaseErr) {
            LogError(
                `[Committees] ReleaseIndependentInstance failed for meeting '${meetingId}': ` +
                `${releaseErr instanceof Error ? releaseErr.message : String(releaseErr)}`
            );
        }
    }

    private async runIsolatedCorrelation(
        callerCtx: PinnedCallerContext,
        params: CorrelationParams,
        allowRaceRetry: boolean
    ): Promise<EnsureMeetingGovernanceResult> {
        const isolationRefusal = this.validateIsolationPreconditions(callerCtx.CallerProvider);
        if (isolationRefusal) {
            return buildFailureResult(params.meetingId, params.committeeId, isolationRefusal, { AtomicTransaction: false });
        }

        const allocated = await this.allocateIsolatedProvider(callerCtx.CallerProvider, params.meetingId);
        if (!allocated.Provider) {
            return buildFailureResult(params.meetingId, params.committeeId, allocated.ErrorMessage ?? 'Failed to allocate isolated provider.', {
                AtomicTransaction: false,
            });
        }

        const outcome = await this.executeIsolatedTransactionAttempt(callerCtx, allocated.Provider, params, allowRaceRetry);
        if (outcome.ShouldRetry) {
            return this.runIsolatedCorrelation(callerCtx, params, false);
        }
        return outcome.Result;
    }

    private async executeIsolatedTransactionAttempt(
        callerCtx: PinnedCallerContext,
        isolatedProvider: DatabaseProviderBase,
        params: CorrelationParams,
        allowRaceRetry: boolean
    ): Promise<{ ShouldRetry: boolean; Result: EnsureMeetingGovernanceResult }> {
        const txCtx: IsolatedTxContext = {
            Provider: isolatedProvider,
            User: callerCtx.User,
            SystemUser: callerCtx.SystemUser,
            RunView: RunView.FromMetadataProvider(isolatedProvider),
        };
        let transactionEstablished = false;

        try {
            const result = await RunInEntityTransaction(isolatedProvider, () =>
                RunWithCorrelationTransactionScope(
                    callerCtx.CallerProvider,
                    isolatedProvider,
                    { MeetingID: params.meetingId, CommitteeID: params.committeeId, UserID: callerCtx.User.ID },
                    async () => {
                        if (isolatedProvider.TransactionDepth > 1) {
                            throw new TransactionIsolationRefusalError(
                                `Independent provider opened at unexpected transaction depth ${isolatedProvider.TransactionDepth}; aborting.`
                            );
                        }
                        transactionEstablished = true;
                        const lock = await AcquireMeetingTransactionLock(isolatedProvider, params.meetingId, txCtx.SystemUser);
                        if (!lock.Acquired) {
                            throw new CorrelationAbortError(lock.ErrorMessage ?? 'Could not acquire exclusive meeting transaction lock.');
                        }
                        return this.executeLockedCorrelation(txCtx, params);
                    }
                )
            );
            return { ShouldRetry: false, Result: result };
        } catch (error) {
            return this.classifyTransactionError(error, params, allowRaceRetry, transactionEstablished);
        } finally {
            await this.releaseIsolatedProviderSafely(isolatedProvider, params.meetingId);
        }
    }

    private classifyTransactionError(
        error: unknown,
        params: CorrelationParams,
        allowRaceRetry: boolean,
        transactionEstablished: boolean
    ): { ShouldRetry: boolean; Result: EnsureMeetingGovernanceResult } {
        if (error instanceof TransactionIsolationRefusalError) {
            return {
                ShouldRetry: false,
                Result: buildFailureResult(params.meetingId, params.committeeId, error.message, { AtomicTransaction: false }),
            };
        }
        if (error instanceof CorrelationAbortError) {
            if (
                allowRaceRetry &&
                error.IsInsertRaceCandidate &&
                IsConfirmedUniqueConstraintFailure(error.Entities, error.message, error.ThrownError)
            ) {
                return {
                    ShouldRetry: true,
                    Result: buildFailureResult(params.meetingId, params.committeeId, error.message, { AtomicTransaction: transactionEstablished }),
                };
            }
            return {
                ShouldRetry: false,
                Result: buildFailureResult(params.meetingId, params.committeeId, error.message, { AtomicTransaction: transactionEstablished }),
            };
        }
        return {
            ShouldRetry: false,
            Result: buildFailureResult(
                params.meetingId,
                params.committeeId,
                FormatSafeThrownError(error, 'Database transaction failed during meeting governance correlation.'),
                { AtomicTransaction: transactionEstablished }
            ),
        };
    }

    private async executeLockedCorrelation(
        ctx: IsolatedTxContext,
        params: CorrelationParams
    ): Promise<EnsureMeetingGovernanceResult> {
        const preloaded = await this.preloadCorrelationState(ctx, params);
        if (!preloaded.Success) {
            throw new CorrelationAbortError(
                SanitizeCallerErrorMessage(preloaded.ErrorMessage, 'Failed to preload meeting correlation state.')
            );
        }

        const linkInspection = InspectCommitteeMeetingLinks(preloaded.AuthoritativeCommitteeLinks, params.committeeId);
        const preCheckError = this.validatePreconditions(preloaded, linkInspection, params, ctx.Provider);
        if (preCheckError) {
            throw new CorrelationAbortError(preCheckError);
        }

        const plan: WritePlan = { Params: params, Preloaded: preloaded, LinkInspection: linkInspection };
        const prepared = await this.prepareAllWrites(ctx, plan);
        return this.persistAndVerifyInTransaction(ctx, plan, prepared);
    }

    private validatePreconditions(
        preloaded: PreloadCorrelationState,
        linkInspection: CommitteeLinkInspectionResult,
        params: CorrelationParams,
        md: IMetadataProvider
    ): string | null {
        if (!preloaded.MeetingRow) {
            return `Meeting '${params.meetingId}' was not found or is not accessible to the caller.`;
        }
        if (!preloaded.CallerCanAccessCommittee) {
            return `Committee '${params.committeeId}' was not found or is not accessible to the caller.`;
        }
        if (params.ensureType) {
            const validation = MeetingGovernanceMetadataService.ValidateMeetingTypeExtensionCompatibility(
                preloaded.CommitteeMeetingType,
                md
            );
            if (!validation.Valid) {
                return validation.Issues.map((i) => i.Message).join(' ');
            }
            const hasCallerTypeId =
                Object.prototype.hasOwnProperty.call(preloaded.MeetingRow, 'TypeID') &&
                preloaded.MeetingRow.TypeID !== undefined;
            const authMtg = preloaded.AuthoritativeMeetingRow;
            const hasAuthTypeId =
                authMtg != null &&
                Object.prototype.hasOwnProperty.call(authMtg, 'TypeID') &&
                authMtg.TypeID !== undefined;
            if (!hasCallerTypeId || !hasAuthTypeId) {
                return `Meeting '${params.meetingId}' TypeID projection was omitted; cannot verify whether MeetingType is unset.`;
            }
        }
        if (preloaded.AuthoritativeGovernanceRows.length > 1) {
            return `Meeting '${params.meetingId}' returned multiple governance rows; cannot determine exclusive ownership safely.`;
        }
        const existingGov = preloaded.AuthoritativeGovernanceRows[0] ?? null;
        if (existingGov && !UUIDsEqual(existingGov.CommitteeID, params.committeeId)) {
            return (
                `Meeting '${params.meetingId}' is already governed by another committee; ` +
                `cross-committee reassignment is not permitted by EnsureMeetingGovernance.`
            );
        }
        return ValidateCommitteeLinkExclusivity(params.meetingId, linkInspection, true);
    }

    private async preloadCorrelationState(
        ctx: IsolatedTxContext,
        params: CorrelationParams
    ): Promise<PreloadCorrelationState> {
        const callerState = await this.readCallerScopedState(ctx, params);
        if (!callerState.Success) {
            return this.preloadError(callerState.ErrorMessage ?? 'Failed to read caller-scoped meeting state.');
        }

        const authSnapshot = await ReadAuthoritativeOwnershipState(
            ctx.Provider,
            params.meetingId,
            params.committeeEntityId,
            ctx.SystemUser,
            { IncludeMeetingRow: params.ensureType }
        );
        if (!authSnapshot.Success) {
            return this.preloadError(
                authSnapshot.PublicErrorMessage ?? 'Meeting governance ownership could not be verified authoritatively.'
            );
        }

        return {
            Success: true,
            MeetingRow: callerState.MeetingRow,
            AuthoritativeMeetingRow: authSnapshot.AuthoritativeMeetingRow,
            CallerCanAccessCommittee: callerState.CallerCanAccessCommittee,
            CallerVisibleLinkIDs: callerState.CallerVisibleLinkIDs,
            AuthoritativeGovernanceRows: authSnapshot.GovernanceRows,
            AuthoritativeCommitteeLinks: authSnapshot.CommitteeLinks,
            CommitteeMeetingType: callerState.CommitteeMeetingType,
        };
    }

    private buildCallerQueries(ctx: IsolatedTxContext, params: CorrelationParams): RunViewParams[] {
        const queries: RunViewParams[] = [
            { EntityName: TASKS_MEETINGS_ENTITY_NAME, ExtraFilter: `ID = '${params.meetingId}'`, Fields: ['ID', 'TypeID'], MaxRows: 1, BypassCache: true, ResultType: 'simple' },
            { EntityName: COMMITTEES_ENTITY_NAME, ExtraFilter: `ID = '${params.committeeId}'`, Fields: ['ID'], MaxRows: 1, BypassCache: true, ResultType: 'simple' },
            { EntityName: TASKS_MEETING_LINKS_ENTITY_NAME, ExtraFilter: `MeetingID = '${params.meetingId}' AND EntityID = '${params.committeeEntityId}'`, Fields: ['ID'], MaxRows: MAX_COMMITTEE_LINKS_PER_MEETING + 1, BypassCache: true, ResultType: 'simple' },
        ];
        if (params.ensureType) {
            queries.push({
                EntityName: TASKS_MEETING_TYPES_ENTITY_NAME,
                ExtraFilter: `Code = '${COMMITTEE_MEETING_TYPE_CODE}'`,
                Fields: MeetingGovernanceMetadataService.BuildMeetingTypeFields(ctx.Provider),
                MaxRows: 1,
                BypassCache: true,
                ResultType: 'simple',
            });
        }
        return queries;
    }

    private async readCallerScopedState(
        ctx: IsolatedTxContext,
        params: CorrelationParams
    ): Promise<{
        Success: boolean;
        MeetingRow: SimpleMeetingRow | null;
        CallerCanAccessCommittee: boolean;
        CallerVisibleLinkIDs: ReadonlySet<string>;
        CommitteeMeetingType: MeetingTypeExtensionMetadataRow | null;
        ErrorMessage?: string;
    }> {
        const queries = this.buildCallerQueries(ctx, params);
        const results = await ctx.RunView.RunViews(queries, ctx.User);
        const meetingRes = results[0] as RunViewResult<SimpleMeetingRow> | undefined;
        const committeeRes = results[1] as RunViewResult<SimpleCommitteeRow> | undefined;
        const callerLinkRes = results[2] as RunViewResult<{ ID: string }> | undefined;
        const typeRes = params.ensureType ? (results[3] as RunViewResult<MeetingTypeExtensionMetadataRow> | undefined) : undefined;

        const failedErr =
            !meetingRes?.Success
                ? SanitizeCallerErrorMessage(meetingRes?.ErrorMessage, `Failed to query '${TASKS_MEETINGS_ENTITY_NAME}'.`)
                : !committeeRes?.Success
                    ? SanitizeCallerErrorMessage(committeeRes?.ErrorMessage, `Failed to query '${COMMITTEES_ENTITY_NAME}'.`)
                    : params.ensureType && !typeRes?.Success
                        ? SanitizeCallerErrorMessage(typeRes?.ErrorMessage, `Failed to query '${TASKS_MEETING_TYPES_ENTITY_NAME}'.`)
                        : null;
        if (failedErr) {
            return {
                Success: false, MeetingRow: null, CallerCanAccessCommittee: false,
                CallerVisibleLinkIDs: new Set(), CommitteeMeetingType: null, ErrorMessage: failedErr,
            };
        }

        const visibleLinks = new Set<string>();
        if (callerLinkRes?.Success) {
            for (const row of callerLinkRes.Results ?? []) {
                const id = NormalizeUuid(row.ID);
                if (id) visibleLinks.add(id);
            }
        }
        return {
            Success: true,
            MeetingRow: meetingRes?.Results?.[0] ?? null,
            CallerCanAccessCommittee: (committeeRes?.Results?.length ?? 0) > 0,
            CallerVisibleLinkIDs: visibleLinks,
            CommitteeMeetingType: typeRes?.Results?.[0] ?? null,
        };
    }

    private preloadError(message: string): PreloadCorrelationState {
        return {
            Success: false,
            MeetingRow: null,
            AuthoritativeMeetingRow: null,
            CallerCanAccessCommittee: false,
            CallerVisibleLinkIDs: new Set(),
            AuthoritativeGovernanceRows: [],
            AuthoritativeCommitteeLinks: [],
            CommitteeMeetingType: null,
            ErrorMessage: message,
        };
    }

    private async getEntityOrAbort<T extends BaseEntity>(ctx: IsolatedTxContext, entityName: string): Promise<T> {
        let entity: T | null;
        try {
            entity = await ctx.Provider.GetEntityObject<T>(entityName, ctx.User);
        } catch (error) {
            throw new CorrelationAbortError(FormatSafeThrownError(error, `Failed to instantiate '${entityName}'.`));
        }
        if (!entity) {
            throw new CorrelationAbortError(`Provider returned null when instantiating '${entityName}'.`);
        }
        return entity;
    }

    private async loadPrivilegedIdOrAbort(
        entity: { Load(id: string): Promise<boolean> },
        privilegedId: string,
        fixedPublicFailure: string,
        contextLabel: string
    ): Promise<void> {
        let loaded = false;
        try {
            loaded = await entity.Load(privilegedId);
        } catch (error) {
            LogError(
                `[Committees] Caller-scoped load threw for ${contextLabel}: ` +
                `${error instanceof Error ? error.message : String(error)}`
            );
            throw new CorrelationAbortError(fixedPublicFailure);
        }
        if (!loaded) {
            throw new CorrelationAbortError(fixedPublicFailure);
        }
    }

    private async prepareAllWrites(ctx: IsolatedTxContext, plan: WritePlan): Promise<PreparedWrites> {
        const governance = await this.prepareGovernanceWrite(ctx, plan);
        const link = await this.prepareLinkWrite(ctx, plan);
        const meetingType = await this.prepareMeetingTypeWrite(ctx, plan);
        return { Governance: governance, Link: link, MeetingType: meetingType };
    }

    private async prepareGovernanceWrite(ctx: IsolatedTxContext, plan: WritePlan): Promise<PreparedGovernance> {
        const existingGovRow = plan.Preloaded.AuthoritativeGovernanceRows[0] ?? null;
        const expectedGovId = plan.Params.options.ExpectedGovernanceID
            ? NormalizeUuid(plan.Params.options.ExpectedGovernanceID)
            : null;
        const expectsExistingRow = expectedGovId != null || plan.Params.options.ExpectedBaseline != null;

        // H10-02: Never recreate a deleted governance record or mutate a replacement record when the caller
        // supplied ExpectedGovernanceID or ExpectedBaseline for an update!
        if (expectsExistingRow && !existingGovRow) {
            throw new CorrelationAbortError(
                'The target MeetingGovernance record no longer exists; reload the record and retry.'
            );
        }
        if (expectedGovId && existingGovRow && !UUIDsEqual(existingGovRow.ID, expectedGovId)) {
            throw new CorrelationAbortError(
                'The target MeetingGovernance record was replaced concurrently; reload the record and retry.'
            );
        }

        const gov = await this.getEntityOrAbort<mjBizAppsCommitteesMeetingGovernanceEntity>(ctx, MEETING_GOVERNANCE_ENTITY_NAME);

        if (existingGovRow) {
            if (plan.Params.options.ExpectedBaseline) {
                const baselineValidation = ValidateExpectedBaselineAgainstStored(
                    plan.Params.options.ExpectedBaseline,
                    existingGovRow
                );
                if (!baselineValidation.Valid) {
                    throw new CorrelationAbortError(
                        baselineValidation.Refusal ??
                            'MeetingGovernance record was modified concurrently before saving; reload the record and retry.'
                    );
                }
            }
            await this.loadPrivilegedIdOrAbort(
                gov,
                existingGovRow.ID,
                `An existing governance record for meeting '${plan.Params.meetingId}' is not accessible to the caller.`,
                `governance on meeting '${plan.Params.meetingId}'`
            );
            const changed = applyGovernanceFieldEdits(gov, plan.Params.options);
            const quorumAnalysis = AnalyzeNullableQuorumMetTransition(gov, existingGovRow, ctx.User, undefined, ctx.Provider);
            if (quorumAnalysis.Refusal) {
                throw new CorrelationAbortError(quorumAnalysis.Refusal);
            }
            return {
                ExistingGovID: existingGovRow.ID,
                GovToSave: changed ? gov : null,
                GovIsNew: false,
                ForceFullUpdate: quorumAnalysis.NeedsIgnoreDirtyState,
                NeedsNullToTrueConcurrencyBaseline: quorumAnalysis.NeedsNullToTrueConcurrencyBaseline,
            };
        }

        gov.NewRecord();
        gov.MeetingID = plan.Params.meetingId;
        gov.CommitteeID = plan.Params.committeeId;
        applyGovernanceFieldEdits(gov, plan.Params.options);
        return {
            ExistingGovID: null,
            GovToSave: gov,
            GovIsNew: true,
            ForceFullUpdate: false,
            NeedsNullToTrueConcurrencyBaseline: false,
        };
    }

    private async prepareLinkWrite(ctx: IsolatedTxContext, plan: WritePlan): Promise<PreparedLink> {
        if (!plan.Params.ensureLink) {
            return { LinkToSave: null, LinkIsNew: false, LinkIsNormalized: false, ExpectedCanonicalLinkID: null, CallerVisibleExistingLinkID: null };
        }

        const canonicalId = plan.LinkInspection.CanonicalMatchingLinkID;
        if (canonicalId) {
            const normalizedId = NormalizeUuid(canonicalId);
            const callerCanSee = normalizedId != null && plan.Preloaded.CallerVisibleLinkIDs.has(normalizedId);
            return {
                LinkToSave: null, LinkIsNew: false, LinkIsNormalized: false,
                ExpectedCanonicalLinkID: canonicalId, CallerVisibleExistingLinkID: callerCanSee ? canonicalId : null,
            };
        }

        const link = await this.getEntityOrAbort<mjBizAppsTasksMeetingLinkEntity>(ctx, TASKS_MEETING_LINKS_ENTITY_NAME);
        if (plan.LinkInspection.NonCanonicalMatchingLinkIDs.length === 1) {
            const targetLinkId = plan.LinkInspection.NonCanonicalMatchingLinkIDs[0];
            await this.loadPrivilegedIdOrAbort(
                link,
                targetLinkId,
                `An existing committee link for meeting '${plan.Params.meetingId}' could not be loaded for canonical RecordID normalization.`,
                `committee link on meeting '${plan.Params.meetingId}'`
            );
            const loadedCommitteeUuid = NormalizeMeetingLinkRecordUuid(link.RecordID);
            if (
                !UUIDsEqual(link.MeetingID, plan.Params.meetingId) ||
                !UUIDsEqual(link.EntityID, plan.Params.committeeEntityId) ||
                !loadedCommitteeUuid ||
                !UUIDsEqual(loadedCommitteeUuid, plan.Params.committeeId)
            ) {
                throw new CorrelationAbortError(
                    `Committee link identity changed before canonical normalization for meeting '${plan.Params.meetingId}'; aborting transaction.`
                );
            }
            link.RecordID = plan.Params.committeeId;
            return {
                LinkToSave: link, LinkIsNew: false, LinkIsNormalized: true,
                ExpectedCanonicalLinkID: targetLinkId, CallerVisibleExistingLinkID: targetLinkId,
            };
        }

        link.NewRecord();
        link.MeetingID = plan.Params.meetingId;
        link.EntityID = plan.Params.committeeEntityId;
        link.RecordID = plan.Params.committeeId;
        return { LinkToSave: link, LinkIsNew: true, LinkIsNormalized: false, ExpectedCanonicalLinkID: null, CallerVisibleExistingLinkID: null };
    }

    private async prepareMeetingTypeWrite(ctx: IsolatedTxContext, plan: WritePlan): Promise<PreparedMeetingType> {
        const currentTypeId = plan.Preloaded.AuthoritativeMeetingRow?.TypeID ?? plan.Preloaded.MeetingRow?.TypeID ?? null;
        if (!plan.Params.ensureType || !plan.Preloaded.CommitteeMeetingType || currentTypeId) {
            return { MeetingToSave: null, ResolvedMeetingTypeID: currentTypeId };
        }

        const meeting = await this.getEntityOrAbort<mjBizAppsTasksMeetingEntity>(ctx, TASKS_MEETINGS_ENTITY_NAME);
        const loaded = await meeting.Load(plan.Params.meetingId);
        if (!loaded) {
            throw new CorrelationAbortError(
                ExtractSafeEntityErrorMessage(meeting, `Meeting '${plan.Params.meetingId}' could not be loaded to assign MeetingType.`)
            );
        }

        const liveTypeId = meeting.TypeID ?? null;
        const hasLoadedISAChild = meeting.ISAChild != null || (meeting.ISAChildren?.length ?? 0) > 0;
        if (liveTypeId || hasLoadedISAChild) {
            return { MeetingToSave: null, ResolvedMeetingTypeID: liveTypeId };
        }

        const isaCheck = await HasAuthoritativeMeetingISAChild(ctx.Provider, plan.Params.meetingId, ctx.SystemUser);
        if (!isaCheck.Checked) {
            throw new CorrelationAbortError(
                `Could not verify IS-A subtype state for meeting '${plan.Params.meetingId}'; aborting MeetingType assignment.`
            );
        }
        if (isaCheck.HasISAChild) {
            return { MeetingToSave: null, ResolvedMeetingTypeID: null };
        }

        meeting.TypeID = plan.Preloaded.CommitteeMeetingType.ID;
        return { MeetingToSave: meeting, ResolvedMeetingTypeID: plan.Preloaded.CommitteeMeetingType.ID };
    }

    private async persistAndVerifyInTransaction(
        ctx: IsolatedTxContext,
        plan: WritePlan,
        prepared: PreparedWrites
    ): Promise<EnsureMeetingGovernanceResult> {
        await this.persistGovernance(prepared.Governance);
        await this.persistLink(prepared.Link);
        await this.persistMeetingType(ctx, plan.Params.meetingId, prepared.MeetingType);

        const expectedGovId = prepared.Governance.GovToSave?.ID ?? prepared.Governance.ExistingGovID;
        const pinnedLinkId = prepared.Link.LinkToSave?.ID ?? prepared.Link.ExpectedCanonicalLinkID;
        const assignedType = prepared.MeetingType.MeetingToSave != null;

        const postSnapshot = await ReadAuthoritativeOwnershipState(
            ctx.Provider,
            plan.Params.meetingId,
            plan.Params.committeeEntityId,
            ctx.SystemUser,
            { IncludeMeetingRow: assignedType }
        );
        const postCheck = ValidatePreCommitAuthoritativeState(postSnapshot, {
            MeetingID: plan.Params.meetingId,
            CommitteeID: plan.Params.committeeId,
            ExpectedGovernanceID: expectedGovId,
            RequireCanonicalLink: plan.Params.ensureLink,
            ExpectedCanonicalLinkID: pinnedLinkId,
            ExpectedQuorumMet: plan.Params.options.QuorumMet,
            VerifyQuorumMet: plan.Params.options.QuorumMet !== undefined,
            ExpectedMeetingTypeID: prepared.MeetingType.ResolvedMeetingTypeID,
            VerifyMeetingTypeID: assignedType,
        });
        if (!postCheck.Valid) {
            throw new CorrelationAbortError(
                postCheck.ErrorMessage ?? `Pre-commit verification failed for meeting '${plan.Params.meetingId}'.`
            );
        }

        if (assignedType) {
            const postIsa = await HasAuthoritativeMeetingISAChild(ctx.Provider, plan.Params.meetingId, ctx.SystemUser);
            if (!postIsa.Checked || postIsa.HasISAChild) {
                throw new CorrelationAbortError(
                    `Meeting '${plan.Params.meetingId}' IS-A subtype postcondition failed before commit; rolling back transaction.`
                );
            }
        }

        return {
            Success: true,
            MeetingID: plan.Params.meetingId,
            CommitteeID: plan.Params.committeeId,
            GovernanceID: expectedGovId,
            GovernanceCreated: prepared.Governance.GovIsNew,
            GovernanceUpdated: prepared.Governance.GovToSave != null && !prepared.Governance.GovIsNew,
            MeetingLinkID: prepared.Link.LinkToSave?.ID ?? prepared.Link.CallerVisibleExistingLinkID,
            MeetingLinkCreated: prepared.Link.LinkIsNew,
            MeetingLinkNormalized: prepared.Link.LinkIsNormalized,
            MeetingTypeAssigned: assignedType,
            MeetingTypeID: prepared.MeetingType.ResolvedMeetingTypeID,
            AtomicTransaction: true,
        };
    }

    private async persistGovernance(gov: PreparedGovernance): Promise<void> {
        if (!gov.GovToSave) return;
        const saveOptions = gov.GovIsNew
            ? undefined
            : createEnforcedConcurrencySaveOptions(gov.ForceFullUpdate, gov.NeedsNullToTrueConcurrencyBaseline);
        const outcome = await SaveEntityCapturingError(gov.GovToSave, saveOptions);
        if (!outcome.Saved) {
            const fallback = ExtractSafeEntityErrorMessage(gov.GovToSave, `Failed to save '${MEETING_GOVERNANCE_ENTITY_NAME}'.`);
            const msg = outcome.ThrownError !== undefined ? FormatSafeThrownError(outcome.ThrownError, fallback) : fallback;
            throw new CorrelationAbortError(msg, [gov.GovToSave], gov.GovIsNew, outcome.ThrownError);
        }
    }

    private async persistLink(link: PreparedLink): Promise<void> {
        if (!link.LinkToSave) return;
        const saveOptions = link.LinkIsNew ? undefined : createEnforcedConcurrencySaveOptions(false);
        const outcome = await SaveEntityCapturingError(link.LinkToSave, saveOptions);
        if (!outcome.Saved) {
            const fallback = ExtractSafeEntityErrorMessage(link.LinkToSave, `Failed to save '${TASKS_MEETING_LINKS_ENTITY_NAME}'.`);
            const msg = outcome.ThrownError !== undefined ? FormatSafeThrownError(outcome.ThrownError, fallback) : fallback;
            throw new CorrelationAbortError(msg, [link.LinkToSave], link.LinkIsNew, outcome.ThrownError);
        }
    }

    private async persistMeetingType(
        ctx: IsolatedTxContext,
        meetingId: string,
        meetingType: PreparedMeetingType
    ): Promise<void> {
        if (!meetingType.MeetingToSave) return;
        const outcome = await SaveEntityCapturingError(meetingType.MeetingToSave, createEnforcedConcurrencySaveOptions(false));
        if (!outcome.Saved) {
            const fallback = ExtractSafeEntityErrorMessage(
                meetingType.MeetingToSave,
                `Failed to assign MeetingType on '${TASKS_MEETINGS_ENTITY_NAME}'.`
            );
            const msg = outcome.ThrownError !== undefined ? FormatSafeThrownError(outcome.ThrownError, fallback) : fallback;
            throw new CorrelationAbortError(msg, [meetingType.MeetingToSave], false, outcome.ThrownError);
        }
        await this.verifyOrganizerAttendeePostcondition(ctx, meetingId, meetingType.MeetingToSave);
    }

    private async verifyOrganizerAttendeePostcondition(
        ctx: IsolatedTxContext,
        meetingId: string,
        meeting: mjBizAppsTasksMeetingEntity
    ): Promise<void> {
        const organizerPersonId = NormalizeUuid(meeting.OrganizerPersonID);
        if (!organizerPersonId) {
            throw new CorrelationAbortError(
                `Meeting '${meetingId}' has a missing or invalid OrganizerPersonID after Meeting.Save(); ` +
                `cannot verify organizer attendee postcondition, rolling back transaction.`
            );
        }
        const res = await ctx.RunView.RunView<SimpleOrganizerAttendeeRow>(
            {
                EntityName: TASKS_MEETING_ATTENDEES_ENTITY_NAME,
                ExtraFilter: `MeetingID = '${meetingId}' AND Role = 'Organizer'`,
                Fields: ['ID', 'PersonID'],
                MaxRows: 2,
                BypassCache: true,
                ResultType: 'simple',
            },
            ctx.User
        );
        if (!res.Success) {
            throw new CorrelationAbortError(
                SanitizeCallerErrorMessage(
                    res.ErrorMessage,
                    `Failed to verify organizer attendee postcondition for meeting '${meetingId}'.`
                )
            );
        }
        const organizers = res.Results ?? [];
        const hasExpectedOrganizer =
            organizers.length === 1 &&
            organizers[0].PersonID != null &&
            UUIDsEqual(organizers[0].PersonID, organizerPersonId);
        if (!hasExpectedOrganizer) {
            throw new CorrelationAbortError(
                `Meeting '${meetingId}' organizer attendee postcondition failed after Meeting.Save(); rolling back transaction.`
            );
        }
    }
}
