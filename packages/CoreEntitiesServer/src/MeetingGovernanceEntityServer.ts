/**
 * Server-side entity enforcement for `Committees: Meeting Governances`.
 *
 * Enforces mandatory ownership invariants on EVERY direct server-side write:
 * 1. Refuses deferred `TransactionGroup` saves (deferred submission bypasses the per-meeting lock).
 * 2. Serializes concurrent direct saves sharing a `DatabaseProviderBase` via `WithDirectSaveProviderQueue`
 *    (rejecting nested direct saves on the same provider) and reuses an enclosing correlation transaction
 *    ONLY when bound to the exact preauthorized `(isolatedProvider, meetingId, committeeId, userId)`.
 * 3. Verifies caller visibility of BOTH `MJ_BizApps_Tasks: Meetings` and `Committees: Committees`
 *    on direct creation (`!IsSaved`), and rejects duplicate governance creation authoritatively.
 * 4. Handles nullable `QuorumMet` (`null <-> false`) transitions safely via `AnalyzeNullableQuorumMetTransition`
 *    even in mixed-field updates, checking field-level permissions and baseline drift across ALL writable columns.
 * 5. Preserves pre-save entity state through transaction settlement and restores it on postcondition
 *    failure OR commit failure/rollback, and removes/sanitizes raw `ResultHistory` failures.
 */
import {
    BaseEntity,
    BaseEntityResult,
    DatabaseProviderBase,
    EntityFieldState,
    EntitySaveOptions,
    type IMetadataProvider,
    LogError,
    RunInEntityTransaction,
    RunView,
    type RunViewResult,
    type UserInfo,
    ValidationErrorInfo,
    ValidationErrorType,
    type ValidationResult,
} from '@memberjunction/core';
import { RegisterClass, UUIDsEqual } from '@memberjunction/global';
import {
    COMMITTEES_ENTITY_NAME,
    InspectCommitteeMeetingLinks,
    MEETING_GOVERNANCE_ENTITY_NAME,
    NormalizeUuid,
    TASKS_MEETINGS_ENTITY_NAME,
} from '@mj-biz-apps/committees-core';
import { MeetingGovernanceEntityCustom } from '@mj-biz-apps/committees-entities';
import { CommitteeOperationSupport } from './operations/CommitteeOperationSupport.js';
import { ScopedManagerWrites } from './ScopedManagerWrites.js';
import { SanitizeAndRecordEntityFailure } from './services/MeetingErrorClassification.js';
import {
    AcquireMeetingTransactionLock,
    DirectSaveReentrancyError,
    IsAuthorizedCorrelationGovernanceSave,
    WithDirectSaveProviderQueue,
} from './services/MeetingLockSupport.js';
import {
    AnalyzeNullableQuorumMetTransition,
    type AuthoritativeGovernanceRow,
    type AuthoritativeOwnershipSnapshot,
    ReadAuthoritativeOwnershipState,
    ResolveCommitteeEntityId,
    ValidateCommitteeLinkExclusivity,
    ValidatePreCommitAuthoritativeState,
} from './services/MeetingOwnershipSupport.js';

const TRANSACTION_GROUP_REFUSAL =
    `Deferred TransactionGroup saves of '${MEETING_GOVERNANCE_ENTITY_NAME}' are not supported ` +
    `because submission bypasses the per-meeting exclusive ownership lock. Save directly or use MeetingGovernanceCorrelationService.`;

const UNREADABLE_OWNERSHIP_REASON =
    'Meeting governance ownership could not be verified authoritatively, so the change was not saved.';

const LOCK_FAILURE_PUBLIC_REASON =
    'Meeting governance exclusive lock could not be acquired; please try again shortly.';

interface EntityStateSnapshot {
    readonly WasSaved: boolean;
    readonly Fields: ReadonlyArray<{ readonly Name: string; readonly State: EntityFieldState }>;
}

/** Thrown inside the locked transaction when a save or postcondition fails, triggering rollback. */
class GovernanceSaveNotCompleted extends Error {}

@RegisterClass(BaseEntity, MEETING_GOVERNANCE_ENTITY_NAME)
export class MeetingGovernanceEntityServer extends MeetingGovernanceEntityCustom {
    private ownershipVerifiedInActiveSave = false;

    public override async Save(options?: EntitySaveOptions): Promise<boolean> {
        const provider = ScopedManagerWrites.ProviderOf(this);
        if (!(provider instanceof DatabaseProviderBase)) {
            return super.Save(options);
        }

        const guardError = this.validateDirectSaveGuards();
        if (guardError) {
            this.pushGovernanceSaveFailure(guardError);
            return false;
        }

        const effectiveUser = this.ActiveUser!;
        const meetingId = NormalizeUuid(this.MeetingID)!;
        const committeeId = NormalizeUuid(this.CommitteeID)!;

        // Reuse enclosing correlation transaction ONLY for the exact preauthorized (provider, meeting, committee, user) (H4).
        if (
            IsAuthorizedCorrelationGovernanceSave(provider, meetingId, committeeId, effectiveUser.ID) &&
            provider.TransactionDepth > 0
        ) {
            return this.saveUnderLockedTransaction(provider, effectiveUser, meetingId, committeeId, options, true);
        }

        return this.executeQueuedDirectSave(provider, effectiveUser, meetingId, committeeId, options);
    }

    public override async ValidateAsync(): Promise<ValidationResult> {
        const result = await super.ValidateAsync();
        if (this.ownershipVerifiedInActiveSave) {
            return result;
        }
        if (this.TransactionGroup != null) {
            result.Success = false;
            result.Errors.push(
                new ValidationErrorInfo('CommitteeID', TRANSACTION_GROUP_REFUSAL, this.CommitteeID, ValidationErrorType.Failure)
            );
            return result;
        }
        const provider = ScopedManagerWrites.ProviderOf(this);
        if (provider == null) {
            return result;
        }
        const preCheck = await this.evaluateAuthoritativePreWrite(provider, this.ActiveUser, false);
        if (preCheck.Refusal != null) {
            result.Success = false;
            result.Errors.push(
                new ValidationErrorInfo('CommitteeID', preCheck.Refusal, this.CommitteeID, ValidationErrorType.Failure)
            );
        }
        return result;
    }

    private validateDirectSaveGuards(): string | null {
        if (this.TransactionGroup != null) return TRANSACTION_GROUP_REFUSAL;
        if (!this.ActiveUser) return 'An acting user is required to save meeting governance.';
        if (!NormalizeUuid(this.MeetingID) || !NormalizeUuid(this.CommitteeID)) {
            return 'MeetingGovernance requires valid UUID values for MeetingID and CommitteeID.';
        }
        return null;
    }

    private async executeQueuedDirectSave(
        provider: DatabaseProviderBase,
        effectiveUser: UserInfo,
        meetingId: string,
        committeeId: string,
        options: EntitySaveOptions | undefined
    ): Promise<boolean> {
        try {
            return await WithDirectSaveProviderQueue(provider, async () => {
                // Capture pre-save snapshot INSIDE the acquired queue slot so overlapping queued
                // saves on the same instance never restore an obsolete pre-first-commit state (M8-01).
                const preSaveSnapshot = this.capturePreSaveState();
                let superSaveCompleted = false;
                let stateAlreadyRestored = false;

                try {
                    return await RunInEntityTransaction(provider, async () => {
                        const ok = await this.saveUnderLockedTransaction(
                            provider,
                            effectiveUser,
                            meetingId,
                            committeeId,
                            options,
                            false,
                            {
                                PreSaveSnapshot: preSaveSnapshot,
                                OnSuperSaveSucceeded: () => {
                                    superSaveCompleted = true;
                                },
                                OnStateRestored: () => {
                                    stateAlreadyRestored = true;
                                },
                            }
                        );
                        if (!ok) {
                            throw new GovernanceSaveNotCompleted();
                        }
                        return true;
                    });
                } catch (txError) {
                    // Restore at most ONCE, and ALWAYS before pushing a failure entry so NewRecord()
                    // never wipes out the freshly registered diagnostic (M8-02).
                    if (superSaveCompleted && !stateAlreadyRestored) {
                        this.restorePreSaveState(preSaveSnapshot);
                    }
                    if (txError instanceof GovernanceSaveNotCompleted) {
                        return false;
                    }
                    LogError(
                        `[Committees] Transaction settlement or save failed for '${MEETING_GOVERNANCE_ENTITY_NAME}' ` +
                        `on meeting '${meetingId}': ${txError instanceof Error ? txError.message : String(txError)}`
                    );
                    this.pushGovernanceSaveFailure(UNREADABLE_OWNERSHIP_REASON);
                    return false;
                }
            });
        } catch (error) {
            if (error instanceof DirectSaveReentrancyError) {
                this.pushGovernanceSaveFailure(error.message);
                return false;
            }
            LogError(
                `[Committees] Queued direct save failed for '${MEETING_GOVERNANCE_ENTITY_NAME}' ` +
                `on meeting '${meetingId}': ${error instanceof Error ? error.message : String(error)}`
            );
            this.pushGovernanceSaveFailure(UNREADABLE_OWNERSHIP_REASON);
            return false;
        }
    }

    private async saveUnderLockedTransaction(
        provider: DatabaseProviderBase,
        effectiveUser: UserInfo,
        meetingId: string,
        committeeId: string,
        options: EntitySaveOptions | undefined,
        inAuthorizedCorrelationTx: boolean,
        rollbackTracker?: {
            readonly PreSaveSnapshot: EntityStateSnapshot;
            readonly OnSuperSaveSucceeded: () => void;
            readonly OnStateRestored: () => void;
        }
    ): Promise<boolean> {
        const systemUser = this.tryGetSystemUser();
        if (!systemUser) {
            this.pushGovernanceSaveFailure(UNREADABLE_OWNERSHIP_REASON);
            return false;
        }
        if (!(await this.acquireLockSafe(provider, meetingId, systemUser))) {
            return false;
        }

        const preCheck = await this.evaluateAuthoritativePreWrite(provider, effectiveUser, inAuthorizedCorrelationTx);
        if (preCheck.Refusal != null) {
            this.pushGovernanceSaveFailure(preCheck.Refusal);
            return false;
        }

        // Single source of truth for nullable QuorumMet (null <-> false) & full-row baseline drift (H8-01, L8-01).
        const quorumAnalysis = AnalyzeNullableQuorumMetTransition(this, preCheck.StoredRow, effectiveUser, options, provider);
        if (quorumAnalysis.Refusal) {
            this.pushGovernanceSaveFailure(quorumAnalysis.Refusal);
            return false;
        }

        const effectiveOptions = this.buildEffectiveSaveOptions(
            options,
            quorumAnalysis.NeedsIgnoreDirtyState,
            quorumAnalysis.NeedsNullToTrueConcurrencyBaseline
        );
        const preSaveSnapshot = rollbackTracker?.PreSaveSnapshot ?? this.capturePreSaveState();
        const opType: 'create' | 'update' = this.IsSaved ? 'update' : 'create';

        const saved = await this.invokeBaseSave(effectiveOptions, opType);
        if (!saved) {
            return false;
        }
        rollbackTracker?.OnSuperSaveSucceeded();

        return this.verifyPostSaveOwnership(
            provider,
            systemUser,
            meetingId,
            committeeId,
            quorumAnalysis.HasCallerNullableTransition,
            quorumAnalysis.RequestedQuorumMet,
            preSaveSnapshot,
            rollbackTracker?.OnStateRestored
        );
    }

    private async invokeBaseSave(
        effectiveOptions: EntitySaveOptions | undefined,
        opType: 'create' | 'update'
    ): Promise<boolean> {
        this.ownershipVerifiedInActiveSave = true;
        let saved: boolean;
        try {
            saved = await super.Save(effectiveOptions);
        } finally {
            this.ownershipVerifiedInActiveSave = false;
        }
        if (!saved) {
            SanitizeAndRecordEntityFailure(this, `Failed to save '${MEETING_GOVERNANCE_ENTITY_NAME}'.`, opType);
            return false;
        }
        return true;
    }

    private async verifyPostSaveOwnership(
        provider: DatabaseProviderBase,
        systemUser: UserInfo,
        meetingId: string,
        committeeId: string,
        verifyQuorumMet: boolean,
        requestedQuorumMet: boolean | null,
        preSaveSnapshot: EntityStateSnapshot,
        onStateRestored?: () => void
    ): Promise<boolean> {
        const committeeEntityId = ResolveCommitteeEntityId(provider);
        if (!committeeEntityId) {
            this.restorePreSaveState(preSaveSnapshot);
            onStateRestored?.();
            this.pushGovernanceSaveFailure(UNREADABLE_OWNERSHIP_REASON);
            return false;
        }

        const postSnapshot = await ReadAuthoritativeOwnershipState(provider, meetingId, committeeEntityId, systemUser);
        const postCheck = ValidatePreCommitAuthoritativeState(postSnapshot, {
            MeetingID: meetingId,
            CommitteeID: committeeId,
            ExpectedGovernanceID: NormalizeUuid(this.ID),
            RequireCanonicalLink: false,
            VerifyQuorumMet: verifyQuorumMet,
            ExpectedQuorumMet: requestedQuorumMet,
        });
        if (!postCheck.Valid) {
            this.restorePreSaveState(preSaveSnapshot);
            onStateRestored?.();
            this.pushGovernanceSaveFailure(postCheck.ErrorMessage ?? UNREADABLE_OWNERSHIP_REASON);
            return false;
        }
        return true;
    }

    private capturePreSaveState(): EntityStateSnapshot {
        return {
            WasSaved: this.IsSaved,
            Fields: this.Fields.map((f) => ({ Name: f.Name, State: f.GetState() })),
        };
    }

    private restorePreSaveState(snapshot: EntityStateSnapshot): void {
        if (!snapshot.WasSaved) {
            this.NewRecord();
        }
        for (const entry of snapshot.Fields) {
            const field = this.GetFieldByName(entry.Name);
            if (field) {
                field.RestoreState(entry.State);
            }
        }
    }

    private buildEffectiveSaveOptions(
        options: EntitySaveOptions | undefined,
        needsIgnoreDirtyState: boolean,
        needsNullToTrueConcurrencyBaseline: boolean
    ): EntitySaveOptions | undefined {
        if (!needsIgnoreDirtyState && !needsNullToTrueConcurrencyBaseline) {
            return options;
        }
        const merged = new EntitySaveOptions();
        if (options) {
            Object.assign(merged, options);
        }
        if (needsIgnoreDirtyState) {
            merged.IgnoreDirtyState = true;
        } else if (needsNullToTrueConcurrencyBaseline) {
            // Align MJ's DetectFieldConcurrencyConflicts (StoredValueForComparison(f, null) === false)
            // so a verified null -> true transition does not raise a false concurrency conflict (H9-02).
            merged.ConcurrencyBaseline = {
                ...(options?.ConcurrencyBaseline ?? {}),
                QuorumMet: false,
            };
        }
        return merged;
    }

    private async acquireLockSafe(
        provider: DatabaseProviderBase,
        meetingId: string,
        systemUser: UserInfo
    ): Promise<boolean> {
        try {
            const lock = await AcquireMeetingTransactionLock(provider, meetingId, systemUser);
            if (!lock.Acquired) {
                this.pushGovernanceSaveFailure(
                    lock.TimedOut ? (lock.ErrorMessage ?? LOCK_FAILURE_PUBLIC_REASON) : LOCK_FAILURE_PUBLIC_REASON
                );
                return false;
            }
            return true;
        } catch (error) {
            LogError(
                `[Committees] Lock acquisition failed for meeting '${meetingId}': ` +
                `${error instanceof Error ? error.message : String(error)}`
            );
            this.pushGovernanceSaveFailure(LOCK_FAILURE_PUBLIC_REASON);
            return false;
        }
    }

    private tryGetSystemUser(): UserInfo | null {
        try {
            return CommitteeOperationSupport.SystemUser();
        } catch (error) {
            LogError(
                `[Committees] System user unavailable during '${MEETING_GOVERNANCE_ENTITY_NAME}' ownership check: ` +
                `${error instanceof Error ? error.message : String(error)}`
            );
            return null;
        }
    }

    private async evaluateAuthoritativePreWrite(
        provider: IMetadataProvider,
        effectiveUser: UserInfo | undefined,
        inAuthorizedCorrelationTx: boolean
    ): Promise<{ Refusal: string | null; StoredRow: AuthoritativeGovernanceRow | null }> {
        const meetingId = NormalizeUuid(this.MeetingID);
        const committeeId = NormalizeUuid(this.CommitteeID);
        if (!meetingId || !committeeId) {
            return { Refusal: null, StoredRow: null };
        }

        if (!this.IsSaved && !inAuthorizedCorrelationTx) {
            const callerRefusal = await this.verifyDirectCreateCallerAccess(provider, effectiveUser, meetingId, committeeId);
            if (callerRefusal) {
                return { Refusal: callerRefusal, StoredRow: null };
            }
        }

        const systemUser = this.tryGetSystemUser();
        const committeeEntityId = ResolveCommitteeEntityId(provider);
        if (!systemUser || !committeeEntityId) {
            return { Refusal: UNREADABLE_OWNERSHIP_REASON, StoredRow: null };
        }

        const storedGovernanceId = this.IsSaved ? NormalizeUuid(this.ID) : null;
        if (this.IsSaved && !storedGovernanceId) {
            return { Refusal: 'Saved MeetingGovernance record is missing a valid UUID primary key.', StoredRow: null };
        }

        const snapshot: AuthoritativeOwnershipSnapshot = await ReadAuthoritativeOwnershipState(
            provider,
            meetingId,
            committeeEntityId,
            systemUser,
            { StoredGovernanceID: storedGovernanceId }
        );
        if (!snapshot.Success) {
            return { Refusal: snapshot.PublicErrorMessage ?? UNREADABLE_OWNERSHIP_REASON, StoredRow: null };
        }

        return this.checkSnapshotOwnershipRules(snapshot, meetingId, committeeId);
    }

    private checkSnapshotOwnershipRules(
        snapshot: AuthoritativeOwnershipSnapshot,
        meetingId: string,
        committeeId: string
    ): { Refusal: string | null; StoredRow: AuthoritativeGovernanceRow | null } {
        if (this.IsSaved) {
            const stored = snapshot.StoredGovernanceByID;
            if (stored == null) {
                return { Refusal: 'The stored MeetingGovernance record could not be found to verify ownership.', StoredRow: null };
            }
            if (!UUIDsEqual(stored.MeetingID, meetingId)) {
                return { Refusal: 'MeetingGovernance.MeetingID cannot be reassigned to a different meeting.', StoredRow: stored };
            }
            if (!UUIDsEqual(stored.CommitteeID, committeeId)) {
                return { Refusal: 'MeetingGovernance.CommitteeID cannot be reassigned to a different committee.', StoredRow: stored };
            }
            const inspection = InspectCommitteeMeetingLinks(snapshot.CommitteeLinks, committeeId);
            return { Refusal: ValidateCommitteeLinkExclusivity(meetingId, inspection, true), StoredRow: stored };
        }

        if (snapshot.GovernanceRows.length > 0) {
            return { Refusal: `Meeting '${meetingId}' already has a governance record.`, StoredRow: null };
        }
        const inspection = InspectCommitteeMeetingLinks(snapshot.CommitteeLinks, committeeId);
        return { Refusal: ValidateCommitteeLinkExclusivity(meetingId, inspection, true), StoredRow: null };
    }

    private async verifyDirectCreateCallerAccess(
        provider: IMetadataProvider,
        effectiveUser: UserInfo | undefined,
        meetingId: string,
        committeeId: string
    ): Promise<string | null> {
        if (!effectiveUser) {
            return 'An acting user is required to verify access to the target meeting and committee.';
        }
        try {
            const results = await RunView.FromMetadataProvider(provider).RunViews<{ ID: string }>(
                [
                    { EntityName: TASKS_MEETINGS_ENTITY_NAME, ExtraFilter: `ID = '${meetingId}'`, Fields: ['ID'], MaxRows: 1, BypassCache: true, ResultType: 'simple' },
                    { EntityName: COMMITTEES_ENTITY_NAME, ExtraFilter: `ID = '${committeeId}'`, Fields: ['ID'], MaxRows: 1, BypassCache: true, ResultType: 'simple' },
                ],
                effectiveUser
            );
            const mtgRes = results[0] as RunViewResult<{ ID: string }> | undefined;
            const commRes = results[1] as RunViewResult<{ ID: string }> | undefined;
            if (!mtgRes?.Success || !commRes?.Success) {
                LogError(
                    `[Committees] Direct create caller access check failed for meeting '${meetingId}': ` +
                    `meeting=${mtgRes?.ErrorMessage ?? 'ok'} | committee=${commRes?.ErrorMessage ?? 'ok'}`
                );
                return UNREADABLE_OWNERSHIP_REASON;
            }
            if ((mtgRes.Results?.length ?? 0) === 0) return `Meeting '${meetingId}' was not found or is not accessible to the caller.`;
            if ((commRes.Results?.length ?? 0) === 0) return `Committee '${committeeId}' was not found or is not accessible to the caller.`;
            return null;
        } catch (error) {
            LogError(
                `[Committees] Direct create caller access check threw for meeting '${meetingId}': ` +
                `${error instanceof Error ? error.message : String(error)}`
            );
            return UNREADABLE_OWNERSHIP_REASON;
        }
    }

    private pushGovernanceSaveFailure(message: string): void {
        const result = new BaseEntityResult();
        result.Success = false;
        result.Type = this.IsSaved ? 'update' : 'create';
        result.Message = message;
        this.RegisterResultHistoryEntry(result);
    }
}

/** Names the class so a host's bundler keeps its `@RegisterClass` registration. */
export function LoadMeetingGovernanceEntityServer(): void {}
