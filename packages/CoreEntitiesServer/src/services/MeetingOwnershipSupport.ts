import {
    BaseEntity,
    EntityInfo,
    EntityPermissionType,
    EntitySaveOptions,
    IMetadataProvider,
    LogError,
    RunView,
    RunViewParams,
    RunViewResult,
    UserInfo,
} from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import {
    COMMITTEES_ENTITY_NAME,
    type CommitteeLinkInspectionResult,
    type CommitteeLinkRow,
    type GovernanceExpectedBaseline,
    InspectCommitteeMeetingLinks,
    MAX_COMMITTEE_LINKS_PER_MEETING,
    MEETING_GOVERNANCE_ENTITY_NAME,
    NormalizeUuid,
    TASKS_MEETING_LINKS_ENTITY_NAME,
    TASKS_MEETINGS_ENTITY_NAME,
} from '@mj-biz-apps/committees-core';

export type GovernanceFieldValue = string | number | boolean | Date | null | undefined;

export interface AuthoritativeGovernanceRow {
    readonly ID: string;
    readonly MeetingID: string;
    readonly CommitteeID: string;
    readonly QuorumRequired?: number | null;
    readonly QuorumMet?: boolean | null;
    readonly CallToOrderAt?: Date | string | null;
    readonly AdjournedAt?: Date | string | null;
    readonly HasExecutiveSession?: boolean;
    readonly PredictedQuorumRiskProbability?: number | null;
    readonly PredictedQuorumRiskBand?: string | null;
    readonly PredictedQuorumRiskScoredAt?: Date | string | null;
}

export interface AuthoritativeMeetingRow {
    readonly ID: string;
    readonly TypeID?: string | null;
}

export interface AuthoritativeOwnershipSnapshot {
    readonly Success: boolean;
    readonly GovernanceRows: readonly AuthoritativeGovernanceRow[];
    readonly StoredGovernanceByID: AuthoritativeGovernanceRow | null;
    readonly CommitteeLinks: readonly CommitteeLinkRow[];
    readonly AuthoritativeMeetingRow: AuthoritativeMeetingRow | null;
    readonly PublicErrorMessage?: string;
}

export interface PostCommitExpectations {
    readonly MeetingID: string;
    readonly CommitteeID: string;
    readonly ExpectedGovernanceID?: string | null;
    readonly RequireCanonicalLink: boolean;
    /** Pinned canonical link ID that must survive through pre-commit verification (H-05). */
    readonly ExpectedCanonicalLinkID?: string | null;
    readonly ExpectedQuorumMet?: boolean | null;
    readonly VerifyQuorumMet?: boolean;
    readonly ExpectedMeetingTypeID?: string | null;
    readonly VerifyMeetingTypeID?: boolean;
}

export interface NullableQuorumAnalysis {
    readonly HasCallerNullableTransition: boolean;
    readonly RequestedQuorumMet: boolean | null;
    readonly NeedsIgnoreDirtyState: boolean;
    /**
     * True when `QuorumMet` transitions `null -> true` on an existing row whose authoritative DB value
     * was verified to be `null`. Supplying `ConcurrencyBaseline: { QuorumMet: false }` aligns MJ's
     * `DetectFieldConcurrencyConflicts` (`StoredValueForComparison(f, null) === false`) so normal
     * `null -> true` updates do not fail with a false concurrency conflict (H9-02).
     */
    readonly NeedsNullToTrueConcurrencyBaseline: boolean;
    readonly Refusal?: string;
}

const GENERIC_OWNERSHIP_READ_FAILURE =
    'Meeting governance ownership could not be verified authoritatively; aborting operation.';

/** Every writable column on `Committees: Meeting Governances` checked for baseline drift before forced full-row saves. */
export const GOVERNANCE_OWNERSHIP_FIELDS: readonly string[] = [
    'ID',
    'MeetingID',
    'CommitteeID',
    'QuorumRequired',
    'QuorumMet',
    'CallToOrderAt',
    'AdjournedAt',
    'HasExecutiveSession',
    'PredictedQuorumRiskProbability',
    'PredictedQuorumRiskBand',
    'PredictedQuorumRiskScoredAt',
];

const WRITABLE_BASELINE_FIELDS: ReadonlyArray<{
    readonly Name: keyof AuthoritativeGovernanceRow;
    readonly IsDate?: boolean;
}> = [
    { Name: 'QuorumRequired' },
    { Name: 'QuorumMet' },
    { Name: 'CallToOrderAt', IsDate: true },
    { Name: 'AdjournedAt', IsDate: true },
    { Name: 'HasExecutiveSession' },
    { Name: 'PredictedQuorumRiskProbability' },
    { Name: 'PredictedQuorumRiskBand' },
    { Name: 'PredictedQuorumRiskScoredAt', IsDate: true },
];

function datesComparableEqual(a: GovernanceFieldValue, b: GovernanceFieldValue): boolean {
    if (a == null && b == null) return true;
    if (a == null || b == null) return false;
    const tA = a instanceof Date ? a.getTime() : typeof a === 'string' || typeof a === 'number' ? new Date(a).getTime() : NaN;
    const tB = b instanceof Date ? b.getTime() : typeof b === 'string' || typeof b === 'number' ? new Date(b).getTime() : NaN;
    return Number.isFinite(tA) && Number.isFinite(tB) && tA === tB;
}

/**
 * Single source of truth analyzing nullable `QuorumMet` (`null <-> false`, `null -> true`)
 * transitions AND full-row update safety (H8-01, H9-02, H9-04, L8-01):
 * - Restricts forced `IgnoreDirtyState: true` strictly to MJ's actual dirty-tracking discrepancy
 *   (`!quorumField.Dirty` with `null <-> false`), leaving normal dirty transitions such as
 *   `true <-> null` on MJ's delta-update path so unrelated concurrent columns do not conflict.
 * - Matches `GenericDatabaseProvider.GenerateSaveSQL()`'s complete delta eligibility conditions:
 *   enforces full-row baseline drift verification (and fails closed if ANY loaded writable column
 *   is missing from the authoritative baseline projection) for EVERY full-row update — whether
 *   forced for `null <-> false`, requested via `options.IgnoreDirtyState === true` or
 *   `options.ReplayOnly === true`, caused by provider-wide `DeltaUpdates === false`, or caused
 *   by a non-generated/custom update procedure (`entity.EntityInfo.spUpdateGenerated !== true`).
 * - For normal `null -> true` transitions on `QuorumMet`, verifies `stored.QuorumMet === null`
 *   authoritatively under the lock and flags `NeedsNullToTrueConcurrencyBaseline` so MJ's
 *   `DetectFieldConcurrencyConflicts` does not raise a false conflict (H9-02).
 */
export function AnalyzeNullableQuorumMetTransition(
    entity: BaseEntity,
    stored: AuthoritativeGovernanceRow | null,
    effectiveUser: UserInfo,
    options?: EntitySaveOptions,
    provider?: IMetadataProvider
): NullableQuorumAnalysis {
    const quorumField = entity.GetFieldByName('QuorumMet');
    const currentQuorumMet = (quorumField?.Value as boolean | null | undefined) ?? null;

    if (!entity.IsSaved) {
        return {
            HasCallerNullableTransition: false,
            RequestedQuorumMet: currentQuorumMet,
            NeedsIgnoreDirtyState: false,
            NeedsNullToTrueConcurrencyBaseline: false,
        };
    }

    const oldQuorumMet = quorumField && !quorumField.NotLoaded
        ? ((quorumField.OldValue as boolean | null | undefined) ?? null)
        : null;
    const isSilentNullFalseTransition =
        quorumField != null &&
        !quorumField.NotLoaded &&
        !quorumField.Dirty &&
        ((oldQuorumMet === null && currentQuorumMet === false) || (oldQuorumMet === false && currentQuorumMet === null));
    const isNullToTrueTransition =
        quorumField != null &&
        !quorumField.NotLoaded &&
        oldQuorumMet === null &&
        currentQuorumMet === true;

    const callerRequestedFullRow = options?.IgnoreDirtyState === true || options?.ReplayOnly === true;
    const providerDisablesDelta = isDeltaUpdatesDisabled(provider);
    const customUpdateProcedure = entity.EntityInfo?.spUpdateGenerated !== true;
    const willExecuteFullRowUpdate =
        isSilentNullFalseTransition ||
        callerRequestedFullRow ||
        providerDisablesDelta ||
        customUpdateProcedure;
    const quorumChanged =
        quorumField != null && !quorumField.NotLoaded && oldQuorumMet !== currentQuorumMet;

    if (!willExecuteFullRowUpdate) {
        // On ANY direct QuorumMet change (null->true, false->true, true->false, true->null),
        // verify exact authoritative stored.QuorumMet === oldQuorumMet under the lock so MJ's
        // null<->false boolean coercion in DetectFieldConcurrencyConflicts never misses a
        // concurrent change (H9-02, H10-01).
        if (quorumChanged) {
            if (!stored || !Object.prototype.hasOwnProperty.call(stored, 'QuorumMet') || stored.QuorumMet === undefined) {
                return {
                    HasCallerNullableTransition: true,
                    RequestedQuorumMet: currentQuorumMet,
                    NeedsIgnoreDirtyState: false,
                    NeedsNullToTrueConcurrencyBaseline: false,
                    Refusal: `Could not verify stored QuorumMet baseline on '${MEETING_GOVERNANCE_ENTITY_NAME}'; aborting save.`,
                };
            }
            if ((stored.QuorumMet ?? null) !== oldQuorumMet) {
                return {
                    HasCallerNullableTransition: true,
                    RequestedQuorumMet: currentQuorumMet,
                    NeedsIgnoreDirtyState: false,
                    NeedsNullToTrueConcurrencyBaseline: false,
                    Refusal:
                        `MeetingGovernance record was modified concurrently (QuorumMet) before saving; ` +
                        `reload the record and retry.`,
                };
            }
        }
        return {
            HasCallerNullableTransition: quorumChanged,
            RequestedQuorumMet: currentQuorumMet,
            NeedsIgnoreDirtyState: false,
            NeedsNullToTrueConcurrencyBaseline: isNullToTrueTransition,
        };
    }

    if (!stored) {
        return {
            HasCallerNullableTransition: isSilentNullFalseTransition || quorumChanged,
            RequestedQuorumMet: currentQuorumMet,
            NeedsIgnoreDirtyState: false,
            NeedsNullToTrueConcurrencyBaseline: false,
            Refusal: `Could not verify stored baseline on '${MEETING_GOVERNANCE_ENTITY_NAME}'; aborting full-row save.`,
        };
    }

    if (isSilentNullFalseTransition && (!Object.prototype.hasOwnProperty.call(stored, 'QuorumMet') || stored.QuorumMet === undefined)) {
        return {
            HasCallerNullableTransition: true,
            RequestedQuorumMet: currentQuorumMet,
            NeedsIgnoreDirtyState: false,
            NeedsNullToTrueConcurrencyBaseline: false,
            Refusal: `Could not verify stored QuorumMet baseline on '${MEETING_GOVERNANCE_ENTITY_NAME}'; aborting save.`,
        };
    }

    if (!entity.CheckPermissions(EntityPermissionType.Update, false)) {
        return {
            HasCallerNullableTransition: isSilentNullFalseTransition || quorumChanged,
            RequestedQuorumMet: currentQuorumMet,
            NeedsIgnoreDirtyState: false,
            NeedsNullToTrueConcurrencyBaseline: false,
            Refusal: `User does not have update permission on '${MEETING_GOVERNANCE_ENTITY_NAME}'.`,
        };
    }

    const deniedUpdate = entity.EntityInfo?.GetDeniedUpdateFields?.(effectiveUser);
    if (
        isSilentNullFalseTransition &&
        quorumField != null &&
        (quorumField.ReadOnly ||
            quorumField.EntityFieldInfo.AllowUpdateAPI === false ||
            deniedUpdate?.has('quorummet'))
    ) {
        return {
            HasCallerNullableTransition: true,
            RequestedQuorumMet: currentQuorumMet,
            NeedsIgnoreDirtyState: false,
            NeedsNullToTrueConcurrencyBaseline: false,
            Refusal: `User does not have permission to update QuorumMet on '${MEETING_GOVERNANCE_ENTITY_NAME}'.`,
        };
    }

    for (const field of entity.Fields) {
        const changed = field.Dirty || (!field.NotLoaded && (field.OldValue ?? null) !== (field.Value ?? null));
        if (changed && deniedUpdate?.has(field.Name.trim().toLowerCase())) {
            return {
                HasCallerNullableTransition: isSilentNullFalseTransition || quorumChanged,
                RequestedQuorumMet: currentQuorumMet,
                NeedsIgnoreDirtyState: false,
                NeedsNullToTrueConcurrencyBaseline: false,
                Refusal: `User does not have permission to update '${field.Name}' on '${MEETING_GOVERNANCE_ENTITY_NAME}'.`,
            };
        }
    }

    const baselineCheck = checkWritableBaseline(entity, stored);
    if (baselineCheck.Refusal) {
        return {
            HasCallerNullableTransition: isSilentNullFalseTransition || quorumChanged,
            RequestedQuorumMet: currentQuorumMet,
            NeedsIgnoreDirtyState: false,
            NeedsNullToTrueConcurrencyBaseline: false,
            Refusal: baselineCheck.Refusal,
        };
    }

    return {
        HasCallerNullableTransition: isSilentNullFalseTransition || quorumChanged,
        RequestedQuorumMet: currentQuorumMet,
        NeedsIgnoreDirtyState: isSilentNullFalseTransition,
        NeedsNullToTrueConcurrencyBaseline: !isSilentNullFalseTransition && isNullToTrueTransition,
    };
}

/**
 * Validates an explicit client-supplied `ExpectedBaseline` against the authoritative stored
 * governance row under the exclusive per-meeting advisory lock (H9-03, L10-01). Preserves exact `null`
 * vs `false` distinction without `ClientOldValueToFieldValue` coercion and reports exact conflicting fields.
 */
export function ValidateExpectedBaselineAgainstStored(
    expected: GovernanceExpectedBaseline,
    stored: AuthoritativeGovernanceRow
): { Valid: boolean; ConflictingFields?: string[]; Refusal?: string } {
    const conflictingFields: string[] = [];
    for (const spec of WRITABLE_BASELINE_FIELDS) {
        const fieldName = spec.Name as keyof GovernanceExpectedBaseline;
        if (!Object.prototype.hasOwnProperty.call(expected, fieldName) || expected[fieldName] === undefined) {
            continue;
        }
        if (!Object.prototype.hasOwnProperty.call(stored, spec.Name) || stored[spec.Name] === undefined) {
            return {
                Valid: false,
                Refusal: `Could not verify stored ${spec.Name} baseline on '${MEETING_GOVERNANCE_ENTITY_NAME}'; aborting save.`,
            };
        }
        const expectedVal: GovernanceFieldValue = expected[fieldName];
        const storedVal: GovernanceFieldValue = stored[spec.Name];
        const matches = spec.IsDate
            ? datesComparableEqual(expectedVal, storedVal)
            : (expectedVal ?? null) === (storedVal ?? null);
        if (!matches) {
            conflictingFields.push(spec.Name);
        }
    }
    if (conflictingFields.length > 0) {
        return {
            Valid: false,
            ConflictingFields: conflictingFields,
            Refusal:
                `MeetingGovernance record was modified concurrently (${conflictingFields.join(', ')}) before saving; ` +
                `reload the record and retry.`,
        };
    }
    return { Valid: true };
}

function isDeltaUpdatesDisabled(provider: IMetadataProvider | undefined): boolean {
    if (!provider || typeof provider !== 'object' || !('DeltaUpdates' in provider)) {
        return false;
    }
    return (provider as { DeltaUpdates?: boolean }).DeltaUpdates === false;
}

function checkWritableBaseline(
    entity: BaseEntity,
    stored: AuthoritativeGovernanceRow
): { Refusal?: string } {
    const driftedFields: string[] = [];
    for (const spec of WRITABLE_BASELINE_FIELDS) {
        const field = entity.GetFieldByName(spec.Name);
        if (!field || field.NotLoaded) {
            continue;
        }
        // Fail closed if the authoritative baseline omitted any loaded writable column (H8-01).
        if (!Object.prototype.hasOwnProperty.call(stored, spec.Name) || stored[spec.Name] === undefined) {
            return {
                Refusal: `Could not verify stored ${spec.Name} baseline on '${MEETING_GOVERNANCE_ENTITY_NAME}'; aborting full-row save.`,
            };
        }
        const storedVal: GovernanceFieldValue = stored[spec.Name];
        const loadedOld: GovernanceFieldValue = field.OldValue as GovernanceFieldValue;
        const matches = spec.IsDate
            ? datesComparableEqual(loadedOld, storedVal)
            : (loadedOld ?? null) === (storedVal ?? null);
        if (!matches) {
            driftedFields.push(spec.Name);
        }
    }
    if (driftedFields.length > 0) {
        return {
            Refusal:
                `MeetingGovernance record was modified concurrently (${driftedFields.join(', ')}) before saving; ` +
                `reload the record and retry.`,
        };
    }
    return {};
}

/** Resolves the UUID of `Committees: Committees` from `provider` metadata safely. */
export function ResolveCommitteeEntityId(provider: IMetadataProvider): string | null {
    try {
        const entity = provider.EntityByName(COMMITTEES_ENTITY_NAME);
        return NormalizeUuid(entity?.ID);
    } catch {
        return null;
    }
}

/**
 * Executes a SINGLE batched `RunViews()` call as `systemUser` (`BypassCache: true`) to read
 * authoritative `Committees: Meeting Governances`, `MJ_BizApps_Tasks: Meeting Links`, and
 * optionally a stored governance row by ID and/or the authoritative `MJ_BizApps_Tasks: Meetings` row.
 */
export async function ReadAuthoritativeOwnershipState(
    provider: IMetadataProvider,
    meetingId: string,
    committeeEntityId: string,
    systemUser: UserInfo,
    options?: { readonly StoredGovernanceID?: string | null; readonly IncludeMeetingRow?: boolean }
): Promise<AuthoritativeOwnershipSnapshot> {
    const queries: RunViewParams[] = [
        {
            EntityName: MEETING_GOVERNANCE_ENTITY_NAME,
            ExtraFilter: `MeetingID = '${meetingId}'`,
            Fields: [...GOVERNANCE_OWNERSHIP_FIELDS],
            MaxRows: 2,
            BypassCache: true,
            ResultType: 'simple',
        },
        {
            EntityName: TASKS_MEETING_LINKS_ENTITY_NAME,
            ExtraFilter: `MeetingID = '${meetingId}' AND EntityID = '${committeeEntityId}'`,
            Fields: ['ID', 'RecordID'],
            MaxRows: MAX_COMMITTEE_LINKS_PER_MEETING + 1,
            BypassCache: true,
            ResultType: 'simple',
        },
    ];

    const storedId = options?.StoredGovernanceID ?? null;
    const storedIdx = storedId ? queries.length : -1;
    if (storedIdx >= 0 && storedId) {
        queries.push({
            EntityName: MEETING_GOVERNANCE_ENTITY_NAME,
            ExtraFilter: `ID = '${storedId}'`,
            Fields: [...GOVERNANCE_OWNERSHIP_FIELDS],
            MaxRows: 1,
            BypassCache: true,
            ResultType: 'simple',
        });
    }

    const meetingIdx = options?.IncludeMeetingRow ? queries.length : -1;
    if (meetingIdx >= 0) {
        queries.push({
            EntityName: TASKS_MEETINGS_ENTITY_NAME,
            ExtraFilter: `ID = '${meetingId}'`,
            Fields: ['ID', 'TypeID'],
            MaxRows: 1,
            BypassCache: true,
            ResultType: 'simple',
        });
    }

    try {
        const results = await RunView.FromMetadataProvider(provider).RunViews(queries, systemUser);
        if (!Array.isArray(results) || results.length < queries.length) {
            LogError(`[Committees] Incomplete authoritative RunViews batch for meeting '${meetingId}'.`);
            return snapshotError(GENERIC_OWNERSHIP_READ_FAILURE);
        }

        const govRes = results[0] as RunViewResult<AuthoritativeGovernanceRow> | undefined;
        const linkRes = results[1] as RunViewResult<CommitteeLinkRow> | undefined;
        const storedRes = storedIdx >= 0 ? (results[storedIdx] as RunViewResult<AuthoritativeGovernanceRow> | undefined) : undefined;
        const mtgRes = meetingIdx >= 0 ? (results[meetingIdx] as RunViewResult<AuthoritativeMeetingRow> | undefined) : undefined;

        if (
            !govRes?.Success ||
            !linkRes?.Success ||
            (storedIdx >= 0 && !storedRes?.Success) ||
            (meetingIdx >= 0 && !mtgRes?.Success)
        ) {
            LogError(
                `[Committees] Authoritative ownership read failed for meeting '${meetingId}': ` +
                `gov=${govRes?.ErrorMessage ?? 'ok'} | links=${linkRes?.ErrorMessage ?? 'ok'} | stored=${storedRes?.ErrorMessage ?? 'ok'} | mtg=${mtgRes?.ErrorMessage ?? 'ok'}`
            );
            return snapshotError(GENERIC_OWNERSHIP_READ_FAILURE);
        }

        const links = linkRes.Results ?? [];
        const truncated =
            links.length > MAX_COMMITTEE_LINKS_PER_MEETING ||
            (typeof linkRes.TotalRowCount === 'number' && linkRes.TotalRowCount > links.length);
        if (truncated) {
            return snapshotError(
                `Meeting '${meetingId}' has more than ${MAX_COMMITTEE_LINKS_PER_MEETING} committee links; cannot verify exclusive ownership safely.`
            );
        }

        return {
            Success: true,
            GovernanceRows: govRes.Results ?? [],
            StoredGovernanceByID: storedRes?.Results?.[0] ?? null,
            CommitteeLinks: links,
            AuthoritativeMeetingRow: mtgRes?.Results?.[0] ?? null,
        };
    } catch (error) {
        LogError(
            `[Committees] Authoritative ownership read threw for meeting '${meetingId}': ` +
            `${error instanceof Error ? error.message : String(error)}`
        );
        return snapshotError(GENERIC_OWNERSHIP_READ_FAILURE);
    }
}

/** Validates committee links consistently across all write paths. Never exposes authoritative link or committee UUIDs. */
export function ValidateCommitteeLinkExclusivity(
    meetingId: string,
    inspection: CommitteeLinkInspectionResult,
    rejectAmbiguousDuplicates = true
): string | null {
    if (inspection.MalformedLinkID) {
        return (
            `Meeting '${meetingId}' has a committee link with a missing or malformed RecordID; ` +
            `cannot verify exclusive ownership safely.`
        );
    }
    if (inspection.ConflictingCommitteeID) {
        return (
            `Meeting '${meetingId}' is already linked to another committee; ` +
            `cross-committee reassignment is not permitted.`
        );
    }
    if (rejectAmbiguousDuplicates && inspection.HasAmbiguousDuplicateLinks) {
        return (
            `Meeting '${meetingId}' has multiple duplicate committee links (including non-canonical representations); ` +
            `deduplicate the existing links before correlating.`
        );
    }
    return null;
}

/**
 * Pre-commit postcondition validator verifying governance identity, explicitly projected
 * `QuorumMet` (when requested), pinned canonical link ID (when requested), and explicitly
 * projected `Meeting.TypeID` (when requested).
 */
export function ValidatePreCommitAuthoritativeState(
    snapshot: AuthoritativeOwnershipSnapshot,
    expect: PostCommitExpectations
): { Valid: boolean; LinkInspection: CommitteeLinkInspectionResult | null; ErrorMessage?: string } {
    if (!snapshot.Success) {
        return { Valid: false, LinkInspection: null, ErrorMessage: snapshot.PublicErrorMessage ?? GENERIC_OWNERSHIP_READ_FAILURE };
    }
    if (snapshot.GovernanceRows.length !== 1) {
        return {
            Valid: false,
            LinkInspection: null,
            ErrorMessage: `Meeting '${expect.MeetingID}' pre-commit governance verification expected 1 row but found ${snapshot.GovernanceRows.length}; rolling back transaction.`,
        };
    }

    const gov = snapshot.GovernanceRows[0];
    if (!UUIDsEqual(gov.MeetingID, expect.MeetingID) || !UUIDsEqual(gov.CommitteeID, expect.CommitteeID)) {
        return {
            Valid: false,
            LinkInspection: null,
            ErrorMessage: `Meeting '${expect.MeetingID}' pre-commit governance ownership mismatch; rolling back transaction.`,
        };
    }
    if (expect.ExpectedGovernanceID && !UUIDsEqual(gov.ID, expect.ExpectedGovernanceID)) {
        return {
            Valid: false,
            LinkInspection: null,
            ErrorMessage: `Meeting '${expect.MeetingID}' pre-commit governance record mismatch; rolling back transaction.`,
        };
    }
    if (expect.VerifyQuorumMet) {
        if (!Object.prototype.hasOwnProperty.call(gov, 'QuorumMet') || gov.QuorumMet === undefined) {
            return {
                Valid: false,
                LinkInspection: null,
                ErrorMessage: `Meeting '${expect.MeetingID}' pre-commit QuorumMet projection was omitted; rolling back transaction.`,
            };
        }
        if (gov.QuorumMet !== (expect.ExpectedQuorumMet ?? null)) {
            return {
                Valid: false,
                LinkInspection: null,
                ErrorMessage: `Meeting '${expect.MeetingID}' pre-commit QuorumMet postcondition failed (persisted value did not match requested value); rolling back transaction.`,
            };
        }
    }
    if (expect.VerifyMeetingTypeID) {
        const mtg = snapshot.AuthoritativeMeetingRow;
        if (!mtg || !Object.prototype.hasOwnProperty.call(mtg, 'TypeID') || mtg.TypeID === undefined) {
            return {
                Valid: false,
                LinkInspection: null,
                ErrorMessage: `Meeting '${expect.MeetingID}' pre-commit TypeID projection was unavailable; rolling back transaction.`,
            };
        }
        const expectedType = expect.ExpectedMeetingTypeID ?? null;
        const matches = expectedType == null ? mtg.TypeID == null : mtg.TypeID != null && UUIDsEqual(mtg.TypeID, expectedType);
        if (!matches) {
            return {
                Valid: false,
                LinkInspection: null,
                ErrorMessage: `Meeting '${expect.MeetingID}' pre-commit Meeting.TypeID postcondition failed; rolling back transaction.`,
            };
        }
    }

    const inspection = InspectCommitteeMeetingLinks(snapshot.CommitteeLinks, expect.CommitteeID);
    const linkError = ValidateCommitteeLinkExclusivity(expect.MeetingID, inspection, true);
    if (linkError) {
        return { Valid: false, LinkInspection: inspection, ErrorMessage: linkError };
    }
    if (expect.RequireCanonicalLink) {
        if (!inspection.CanonicalMatchingLinkID) {
            return {
                Valid: false,
                LinkInspection: inspection,
                ErrorMessage: `Meeting '${expect.MeetingID}' pre-commit canonical committee link verification failed; rolling back transaction.`,
            };
        }
        if (expect.ExpectedCanonicalLinkID && !UUIDsEqual(inspection.CanonicalMatchingLinkID, expect.ExpectedCanonicalLinkID)) {
            return {
                Valid: false,
                LinkInspection: inspection,
                ErrorMessage: `Meeting '${expect.MeetingID}' canonical committee link was replaced concurrently before commit; rolling back transaction.`,
            };
        }
    }

    return { Valid: true, LinkInspection: inspection };
}

/**
 * Authoritatively checks (as `systemUser`, `BypassCache: true`) whether ANY declared IS-A child
 * entity of `MJ_BizApps_Tasks: Meetings` already owns a row for `meetingId`.
 *
 * Fails CLOSED (`{ Checked: false, HasISAChild: true }`) whenever the entity catalog is unpopulated,
 * parent metadata is missing/throws, `ChildEntities` is unavailable, any child lacks a declared
 * primary key column, any child query fails, or the batch result count is incomplete (M2).
 */
export async function HasAuthoritativeMeetingISAChild(
    provider: IMetadataProvider,
    meetingId: string,
    systemUser: UserInfo
): Promise<{ Checked: boolean; HasISAChild: boolean }> {
    let childEntities: EntityInfo[];
    let queries: RunViewParams[];
    try {
        if (!Array.isArray(provider.Entities) || provider.Entities.length === 0) {
            LogError(`[Committees] Provider entity catalog is unpopulated during IS-A child check for meeting '${meetingId}'.`);
            return { Checked: false, HasISAChild: true };
        }
        const meetingsEntity = provider.EntityByName(TASKS_MEETINGS_ENTITY_NAME);
        if (!meetingsEntity || !Array.isArray(meetingsEntity.ChildEntities)) {
            LogError(`[Committees] Metadata for '${TASKS_MEETINGS_ENTITY_NAME}' is missing or incomplete during IS-A child check.`);
            return { Checked: false, HasISAChild: true };
        }
        childEntities = meetingsEntity.ChildEntities;
        queries = [];
        for (const child of childEntities) {
            const pkName = child.FirstPrimaryKey?.Name?.trim();
            if (!pkName) {
                LogError(`[Committees] Child entity '${child.Name}' lacks declared primary key metadata during IS-A check.`);
                return { Checked: false, HasISAChild: true };
            }
            queries.push({
                EntityName: child.Name,
                ExtraFilter: `${pkName} = '${meetingId}'`,
                Fields: [pkName],
                MaxRows: 1,
                BypassCache: true,
                ResultType: 'simple',
            });
        }
    } catch (error) {
        LogError(
            `[Committees] Metadata lookup failed during IS-A child check for meeting '${meetingId}': ` +
            `${error instanceof Error ? error.message : String(error)}`
        );
        return { Checked: false, HasISAChild: true };
    }

    if (queries.length === 0) {
        return { Checked: true, HasISAChild: false };
    }

    try {
        const results = await RunView.FromMetadataProvider(provider).RunViews<Record<string, unknown>>(queries, systemUser);
        if (!Array.isArray(results) || results.length !== queries.length) {
            LogError(
                `[Committees] Incomplete IS-A child RunViews batch for meeting '${meetingId}' ` +
                `(expected ${queries.length}, received ${Array.isArray(results) ? results.length : 0}).`
            );
            return { Checked: false, HasISAChild: true };
        }
        for (const res of results) {
            if (!res?.Success) {
                LogError(`[Committees] Authoritative IS-A child check failed for meeting '${meetingId}': ${res?.ErrorMessage ?? 'unknown'}`);
                return { Checked: false, HasISAChild: true };
            }
            if ((res.Results?.length ?? 0) > 0) {
                return { Checked: true, HasISAChild: true };
            }
        }
        return { Checked: true, HasISAChild: false };
    } catch (error) {
        LogError(
            `[Committees] Authoritative IS-A child check threw for meeting '${meetingId}': ` +
            `${error instanceof Error ? error.message : String(error)}`
        );
        return { Checked: false, HasISAChild: true };
    }
}

function snapshotError(publicMessage: string): AuthoritativeOwnershipSnapshot {
    return {
        Success: false,
        GovernanceRows: [],
        StoredGovernanceByID: null,
        CommitteeLinks: [],
        AuthoritativeMeetingRow: null,
        PublicErrorMessage: publicMessage,
    };
}
