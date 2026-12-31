import {
    EntityInfo,
    IMetadataProvider,
    Metadata,
    RedactConstraintValues,
    RunView,
    RunViewResult,
    StripExecutedSQL,
    UserInfo,
} from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';

/** Deterministic primary key for the seeded Committee Meeting type in `metadata/meeting-types/.meeting-types.json`. */
export const COMMITTEE_MEETING_TYPE_ID = '4E9C34B3-B69F-490B-B5B5-EB24E3BF9541';

/** Canonical `MJ_BizApps_Tasks: Meeting Types.Code` for committee meetings. */
export const COMMITTEE_MEETING_TYPE_CODE = 'COMMITTEE';

/** Canonical `MJ_BizApps_Tasks: Meeting Types.Name` for committee meetings. */
export const COMMITTEE_MEETING_TYPE_NAME = 'Committee Meeting';

/** Exact MemberJunction entity name for the 1:1 committee parliamentary governance extension. */
export const MEETING_GOVERNANCE_ENTITY_NAME = 'Committees: Meeting Governances';

/** Canonical BizApps Tasks meeting spine entity names. */
export const TASKS_MEETINGS_ENTITY_NAME = 'MJ_BizApps_Tasks: Meetings';
export const TASKS_MEETING_TYPES_ENTITY_NAME = 'MJ_BizApps_Tasks: Meeting Types';
export const TASKS_MEETING_LINKS_ENTITY_NAME = 'MJ_BizApps_Tasks: Meeting Links';
export const TASKS_MEETING_ATTENDEES_ENTITY_NAME = 'MJ_BizApps_Tasks: Meeting Attendees';
export const COMMITTEES_ENTITY_NAME = 'Committees: Committees';

/** Maximum number of committee `Meeting Links` verified before failing closed on truncation. */
export const MAX_COMMITTEE_LINKS_PER_MEETING = 50;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMPOSITE_ID_PREFIX = /^ID\|([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const BASE_MEETING_TYPE_FIELDS: readonly string[] = ['ID', 'Code', 'Name', 'IsActive'];
const DIAGNOSTIC_SQL_SPLIT_PATTERN = /(?:^|\r?\n|\s+)(?:SQL|Query|Statement|Parameters)\s*:|\r?\n--\s*SQL\b/i;
const DRIVER_OBJECT_KEY_PATTERN =
    /"(?:query|sql|statement|parameters|originalError|stack|sqlState|sqlMessage|procName|serverName)"\s*:/i;

/**
 * Strips executed SQL statements, diagnostic blocks (`SQL:`, `Query:`, `Statement:`, `Parameters:`),
 * and serialized raw database-driver JSON objects (including nested objects) using MJ Core's `StripExecutedSQL`.
 */
export function StripDiagnosticSql(raw: string): string {
    const coreStripped = StripExecutedSQL(raw) ?? '';
    const sqlMatch = DIAGNOSTIC_SQL_SPLIT_PATTERN.exec(coreStripped);
    const beforeSql = sqlMatch ? coreStripped.slice(0, sqlMatch.index) : coreStripped;
    const strippedJson = stripSerializedDriverJson(beforeSql);
    return strippedJson.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

function stripSerializedDriverJson(text: string): string {
    const braceIdx = text.indexOf('{');
    if (braceIdx >= 0 && DRIVER_OBJECT_KEY_PATTERN.test(text.slice(braceIdx))) {
        return text.slice(0, braceIdx).trim();
    }
    return text.trim();
}

/**
 * Browser- and server-safe caller error sanitizer composing MJ Core's `StripExecutedSQL`
 * and `RedactConstraintValues` (redacting PostgreSQL `Key (...)=(...)`, `Failing row contains (...)`,
 * SQL Server `The duplicate key value is (...)`, `Truncated value: '...'`, etc.) with
 * diagnostic SQL tail stripping.
 */
export function SanitizeCallerErrorMessage(raw: string | null | undefined, fallback: string): string {
    if (typeof raw !== 'string') {
        return fallback;
    }
    const stripped = StripDiagnosticSql(raw);
    const redacted = (RedactConstraintValues(stripped) ?? stripped).replace(/\s{2,}/g, ' ').trim();
    return redacted.length > 0 ? redacted : fallback;
}

/**
 * Strongly typed `ResultType: 'simple'` projection of `MJ_BizApps_Tasks: Meeting Types`.
 * Uses optional `ExtensionEntity` so this package compiles cleanly across both Tasks 7.0.x
 * and Wave-1+ `@mj-biz-apps/tasks-entities` versions without `any` or `.Get()`.
 */
export interface MeetingTypeExtensionMetadataRow {
    readonly ID: string;
    readonly Code: string;
    readonly Name: string;
    readonly ExtensionEntity?: string | null;
    readonly IsActive?: boolean;
}

export type CommitteeMeetingTypeValidationIssueCode =
    | 'MEETING_TYPE_NOT_FOUND'
    | 'MEETING_TYPE_INVALID_ID'
    | 'MEETING_TYPE_INACTIVE'
    | 'MEETING_TYPE_CODE_MISMATCH'
    | 'EXTENSION_ENTITY_UNAVAILABLE'
    | 'NON_ISA_EXTENSION_ENTITY'
    | 'UNDECLARED_EXTENSION_ENTITY'
    | 'METADATA_QUERY_FAILED';

export interface CommitteeMeetingTypeValidationIssue {
    readonly Code: CommitteeMeetingTypeValidationIssueCode;
    readonly Message: string;
}

export interface CommitteeMeetingTypeValidationResult {
    readonly Valid: boolean;
    readonly MeetingTypeID: string | null;
    readonly MeetingTypeCode: string | null;
    readonly MatchesCanonicalSeedID: boolean;
    readonly ExtensionEntity: string | null;
    readonly IsMeetingGovernanceDeclaredISAChild: boolean;
    readonly Issues: readonly CommitteeMeetingTypeValidationIssue[];
}

export interface CommitteeLinkRow {
    readonly ID: string;
    readonly RecordID?: string | null;
}

export interface CommitteeLinkInspectionResult {
    /** Existing link whose `RecordID` already equals the canonical lowercase target committee UUID. */
    readonly CanonicalMatchingLinkID: string | null;
    /** Existing links matching the target committee via composite `ID|<uuid>` or non-lowercase UUID text. */
    readonly NonCanonicalMatchingLinkIDs: readonly string[];
    /**
     * `true` when multiple equivalent representations exist for the target committee
     * (e.g. both a canonical raw UUID and a composite/uppercase duplicate, or >1 non-canonical link),
     * requiring explicit deduplication rather than leaving inconsistent links for raw-UUID readers.
     */
    readonly HasAmbiguousDuplicateLinks: boolean;
    /** First conflicting committee UUID found on a committee-scoped link, if any. */
    readonly ConflictingCommitteeID: string | null;
    /** ID of the first committee-scoped link with a null, empty, or malformed `RecordID` (fail-closed). */
    readonly MalformedLinkID: string | null;
}

type ExtensionSchemaState = 'extension_declared' | 'legacy_no_extension' | 'metadata_unavailable';

function sameEntityName(a: string | null | undefined, b: string | null | undefined): boolean {
    return (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
}

/** Validates and normalizes a UUID string to canonical lowercase, or returns `null` if invalid. */
export function NormalizeUuid(value: string | null | undefined): string | null {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    return UUID_PATTERN.test(trimmed) ? trimmed.toLowerCase() : null;
}

/**
 * Extracts a canonical lowercase UUID from either a raw `<uuid>` or Tasks' composite
 * `ID|<uuid>` representation so link inspection works identically across SQL Server
 * and PostgreSQL's case-sensitive `VARCHAR(450)` `RecordID` column.
 */
export function NormalizeMeetingLinkRecordUuid(recordId: string | null | undefined): string | null {
    if (typeof recordId !== 'string') {
        return null;
    }
    const trimmed = recordId.trim();
    if (UUID_PATTERN.test(trimmed)) {
        return trimmed.toLowerCase();
    }
    const match = COMPOSITE_ID_PREFIX.exec(trimmed);
    return match ? match[1].toLowerCase() : null;
}

/**
 * Inspects all `Committees: Committees` rows in `MJ_BizApps_Tasks: Meeting Links` for a meeting.
 *
 * Fail-closed guarantees:
 * - Any link row with an omitted, null, empty, or non-UUID `RecordID` sets `MalformedLinkID`.
 * - Any link row pointing to a different committee sets `ConflictingCommitteeID`.
 * - Matching links are partitioned into canonical lowercase raw UUID (`CanonicalMatchingLinkID`)
 *   versus composite `ID|<uuid>` or uppercase variants (`NonCanonicalMatchingLinkIDs`) so server
 *   writers can normalize non-canonical links in-place for raw-UUID readers.
 */
export function InspectCommitteeMeetingLinks(
    links: readonly CommitteeLinkRow[],
    targetCommitteeId: string
): CommitteeLinkInspectionResult {
    const normalizedTarget = NormalizeUuid(targetCommitteeId);
    if (!normalizedTarget) {
        return {
            CanonicalMatchingLinkID: null,
            NonCanonicalMatchingLinkIDs: [],
            HasAmbiguousDuplicateLinks: false,
            ConflictingCommitteeID: null,
            MalformedLinkID: links[0]?.ID ?? null,
        };
    }

    let canonicalMatchingLinkId: string | null = null;
    let canonicalCount = 0;
    const nonCanonicalMatchingLinkIds: string[] = [];

    for (const row of links) {
        const linkedUuid = NormalizeMeetingLinkRecordUuid(row.RecordID);
        if (!linkedUuid) {
            return {
                CanonicalMatchingLinkID: null,
                NonCanonicalMatchingLinkIDs: [],
                HasAmbiguousDuplicateLinks: false,
                ConflictingCommitteeID: null,
                MalformedLinkID: row.ID || '<unknown>',
            };
        }
        if (!UUIDsEqual(linkedUuid, normalizedTarget)) {
            return {
                CanonicalMatchingLinkID: null,
                NonCanonicalMatchingLinkIDs: [],
                HasAmbiguousDuplicateLinks: false,
                ConflictingCommitteeID: linkedUuid,
                MalformedLinkID: null,
            };
        }
        if (row.RecordID === normalizedTarget) {
            canonicalCount++;
            if (!canonicalMatchingLinkId) {
                canonicalMatchingLinkId = row.ID;
            }
        } else {
            nonCanonicalMatchingLinkIds.push(row.ID);
        }
    }

    const hasAmbiguousDuplicates =
        canonicalCount > 1 ||
        (canonicalCount >= 1 && nonCanonicalMatchingLinkIds.length > 0) ||
        nonCanonicalMatchingLinkIds.length > 1;

    return {
        CanonicalMatchingLinkID: canonicalMatchingLinkId,
        NonCanonicalMatchingLinkIDs: nonCanonicalMatchingLinkIds,
        HasAmbiguousDuplicateLinks: hasAmbiguousDuplicates,
        ConflictingCommitteeID: null,
        MalformedLinkID: null,
    };
}

function safeEntityByName(md: IMetadataProvider | null | undefined, entityName: string): EntityInfo | undefined {
    if (!md || typeof md.EntityByName !== 'function') {
        return undefined;
    }
    try {
        return md.EntityByName(entityName);
    } catch {
        return undefined;
    }
}

function detectExtensionSchemaState(md: IMetadataProvider | null | undefined): ExtensionSchemaState {
    const typeEntity = safeEntityByName(md, TASKS_MEETING_TYPES_ENTITY_NAME);
    const fields = typeEntity?.Fields;
    if (!Array.isArray(fields) || fields.length === 0) {
        return 'metadata_unavailable';
    }
    const hasExtension = fields.some((f) => sameEntityName(f.Name, 'ExtensionEntity'));
    return hasExtension ? 'extension_declared' : 'legacy_no_extension';
}

function isDeclaredISAChildOf(
    childEntity: EntityInfo | null | undefined,
    parentEntity: EntityInfo | null | undefined
): boolean {
    if (!childEntity || !parentEntity) {
        return false;
    }
    try {
        if (childEntity.ParentID && parentEntity.ID && UUIDsEqual(childEntity.ParentID, parentEntity.ID)) {
            return true;
        }
        return (parentEntity.ChildEntities ?? []).some((c) => sameEntityName(c.Name, childEntity.Name));
    } catch {
        return false;
    }
}

function resolveExtensionEntityValue(
    meetingType: MeetingTypeExtensionMetadataRow,
    schemaState: ExtensionSchemaState,
    issues: CommitteeMeetingTypeValidationIssue[]
): string | null {
    const hasOwnProperty =
        Object.prototype.hasOwnProperty.call(meetingType, 'ExtensionEntity') &&
        meetingType.ExtensionEntity !== undefined;

    if (!hasOwnProperty) {
        if (schemaState === 'legacy_no_extension') {
            return null;
        }
        const reason =
            schemaState === 'extension_declared'
                ? `MeetingType.ExtensionEntity is declared in metadata for '${TASKS_MEETING_TYPES_ENTITY_NAME}' ` +
                  `but was omitted from the row projection (e.g., field-level security narrowing or partial select); ` +
                  `cannot verify IS-A compatibility.`
                : `Metadata for '${TASKS_MEETING_TYPES_ENTITY_NAME}' is unavailable and the row omitted ` +
                  `ExtensionEntity; cannot verify whether the schema carries ExtensionEntity or whether it is unset.`;
        issues.push({ Code: 'EXTENSION_ENTITY_UNAVAILABLE', Message: reason });
        return null;
    }

    const rawExt = meetingType.ExtensionEntity;
    return typeof rawExt === 'string' && rawExt.trim().length > 0 ? rawExt.trim() : null;
}

/**
 * Browser-safe metadata validation and canonical constant service for the
 * `COMMITTEE` `MJ_BizApps_Tasks: Meeting Types` row and `Committees: Meeting Governances`
 * IS-A compatibility invariant.
 *
 * For server-side transactional correlation and ownership enforcement, use
 * `MeetingGovernanceCorrelationService` and `MeetingGovernanceEntityServer` from
 * `@mj-biz-apps/committees-core-entities-server`.
 */
export class MeetingGovernanceMetadataService {
    /**
     * Returns the safe `Fields` projection for querying `MJ_BizApps_Tasks: Meeting Types`.
     * Includes `ExtensionEntity` ONLY when populated metadata for `MJ_BizApps_Tasks: Meeting Types`
     * explicitly declares `ExtensionEntity` (Wave 1+), avoiding unknown-column errors on Tasks 7.0.x
     * or when metadata discovery is unavailable.
     */
    public static BuildMeetingTypeFields(provider?: IMetadataProvider): string[] {
        const md = provider ?? Metadata.Provider;
        return detectExtensionSchemaState(md) === 'extension_declared'
            ? [...BASE_MEETING_TYPE_FIELDS, 'ExtensionEntity']
            : [...BASE_MEETING_TYPE_FIELDS];
    }

    /**
     * Pure validator checking a `COMMITTEE` `MeetingType` row against MJ Core's IS-A
     * `SubtypeSelector` invariant (`BaseEntity.validateSubtypeTypeRowFields`).
     *
     * Distinguishes three schema states:
     * - Confirmed legacy Tasks 7.0.x schema (`Meeting Types` fields populated without `ExtensionEntity`):
     *   omitted `ExtensionEntity` is valid.
     * - Wave 1+ schema (`Meeting Types` fields include `ExtensionEntity`): row MUST project
     *   `ExtensionEntity` (`null` or empty string for v7.x FK-backed governance; otherwise must
     *   resolve to a declared IS-A child of `MJ_BizApps_Tasks: Meetings`). An omitted property fails
     *   closed with `EXTENSION_ENTITY_UNAVAILABLE`.
     * - Unpopulated metadata: an explicit `ExtensionEntity: null` (or declared IS-A child) is validated,
     *   while an omitted property fails closed with `EXTENSION_ENTITY_UNAVAILABLE`.
     */
    public static ValidateMeetingTypeExtensionCompatibility(
        meetingType: MeetingTypeExtensionMetadataRow | null,
        provider?: IMetadataProvider
    ): CommitteeMeetingTypeValidationResult {
        const md = provider ?? Metadata.Provider;
        const meetingsEntity = safeEntityByName(md, TASKS_MEETINGS_ENTITY_NAME);
        const governanceEntity = safeEntityByName(md, MEETING_GOVERNANCE_ENTITY_NAME);
        const govIsISAChild = isDeclaredISAChildOf(governanceEntity, meetingsEntity);

        if (!meetingType) {
            return {
                Valid: false,
                MeetingTypeID: null,
                MeetingTypeCode: null,
                MatchesCanonicalSeedID: false,
                ExtensionEntity: null,
                IsMeetingGovernanceDeclaredISAChild: govIsISAChild,
                Issues: [
                    {
                        Code: 'MEETING_TYPE_NOT_FOUND',
                        Message: `MeetingType with Code='${COMMITTEE_MEETING_TYPE_CODE}' was not found in '${TASKS_MEETING_TYPES_ENTITY_NAME}'.`,
                    },
                ],
            };
        }

        const issues: CommitteeMeetingTypeValidationIssue[] = [];
        const normalizedId = MeetingGovernanceMetadataService.validateCoreTypeRowFields(meetingType, issues);
        const extensionEntityName = resolveExtensionEntityValue(meetingType, detectExtensionSchemaState(md), issues);
        if (extensionEntityName) {
            MeetingGovernanceMetadataService.validateExtensionEntityTarget(extensionEntityName, md, meetingsEntity, issues);
        }

        return {
            Valid: issues.length === 0,
            MeetingTypeID: normalizedId,
            MeetingTypeCode: meetingType.Code,
            MatchesCanonicalSeedID: normalizedId != null && UUIDsEqual(normalizedId, COMMITTEE_MEETING_TYPE_ID),
            ExtensionEntity: extensionEntityName,
            IsMeetingGovernanceDeclaredISAChild: govIsISAChild,
            Issues: issues,
        };
    }

    private static validateCoreTypeRowFields(
        meetingType: MeetingTypeExtensionMetadataRow,
        issues: CommitteeMeetingTypeValidationIssue[]
    ): string | null {
        const normalizedId = NormalizeUuid(meetingType.ID);
        if (!normalizedId) {
            issues.push({
                Code: 'MEETING_TYPE_INVALID_ID',
                Message: `MeetingType '${meetingType.Code}' has an invalid or missing UUID primary key '${meetingType.ID}'.`,
            });
        }
        if (meetingType.IsActive !== true) {
            issues.push({
                Code: 'MEETING_TYPE_INACTIVE',
                Message: `MeetingType '${meetingType.Code}' must be active (IsActive === true) before assignment.`,
            });
        }
        if ((meetingType.Code ?? '').trim().toUpperCase() !== COMMITTEE_MEETING_TYPE_CODE) {
            issues.push({
                Code: 'MEETING_TYPE_CODE_MISMATCH',
                Message: `Expected MeetingType.Code='${COMMITTEE_MEETING_TYPE_CODE}', found '${meetingType.Code}'.`,
            });
        }
        return normalizedId;
    }

    /**
     * Loads the live `COMMITTEE` row from `MJ_BizApps_Tasks: Meeting Types` (`BypassCache: true`)
     * via the supplied or active `IMetadataProvider` and validates IS-A `ExtensionEntity` compatibility.
     */
    public async ValidateCommitteeMeetingTypeMetadata(
        contextUser?: UserInfo,
        provider?: IMetadataProvider
    ): Promise<CommitteeMeetingTypeValidationResult> {
        const resolvedProvider = provider ?? Metadata.Provider;
        if (!resolvedProvider) {
            return this.metadataQueryFailure(null, 'No active metadata provider is available.');
        }
        const effectiveUser = contextUser ?? resolvedProvider.CurrentUser;
        if (!effectiveUser) {
            return this.metadataQueryFailure(
                resolvedProvider,
                'An acting UserInfo (contextUser or provider.CurrentUser) is required.'
            );
        }

        try {
            const rv = RunView.FromMetadataProvider(resolvedProvider);
            const res: RunViewResult<MeetingTypeExtensionMetadataRow> = await rv.RunView<MeetingTypeExtensionMetadataRow>(
                {
                    EntityName: TASKS_MEETING_TYPES_ENTITY_NAME,
                    ExtraFilter: `Code = '${COMMITTEE_MEETING_TYPE_CODE}'`,
                    Fields: MeetingGovernanceMetadataService.BuildMeetingTypeFields(resolvedProvider),
                    MaxRows: 1,
                    BypassCache: true,
                    ResultType: 'simple',
                },
                effectiveUser
            );

            if (!res.Success) {
                const msg = SanitizeCallerErrorMessage(
                    res.ErrorMessage,
                    `Failed to query '${TASKS_MEETING_TYPES_ENTITY_NAME}'.`
                );
                return this.metadataQueryFailure(resolvedProvider, msg);
            }

            const row = res.Results?.[0] ?? null;
            return MeetingGovernanceMetadataService.ValidateMeetingTypeExtensionCompatibility(row, resolvedProvider);
        } catch (error) {
            const rawMsg = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
            const msg = SanitizeCallerErrorMessage(
                rawMsg,
                `Unexpected failure querying '${TASKS_MEETING_TYPES_ENTITY_NAME}'.`
            );
            return this.metadataQueryFailure(resolvedProvider, msg);
        }
    }

    /**
     * Resolves and validates the canonical `COMMITTEE` `MeetingType.ID`, returning `null`
     * if missing, inactive, or misconfigured with an incompatible `ExtensionEntity`.
     */
    public async ResolveCommitteeMeetingTypeID(
        contextUser?: UserInfo,
        provider?: IMetadataProvider
    ): Promise<string | null> {
        const validation = await this.ValidateCommitteeMeetingTypeMetadata(contextUser, provider);
        return validation.Valid ? validation.MeetingTypeID : null;
    }

    private static validateExtensionEntityTarget(
        extensionEntityName: string,
        md: IMetadataProvider | null | undefined,
        meetingsEntity: EntityInfo | undefined,
        issues: CommitteeMeetingTypeValidationIssue[]
    ): void {
        const targetEntity = safeEntityByName(md, extensionEntityName);
        if (!targetEntity) {
            issues.push({
                Code: 'UNDECLARED_EXTENSION_ENTITY',
                Message: `MeetingType.ExtensionEntity '${extensionEntityName}' does not resolve to any entity in metadata.`,
            });
            return;
        }
        if (!isDeclaredISAChildOf(targetEntity, meetingsEntity)) {
            issues.push({
                Code: 'NON_ISA_EXTENSION_ENTITY',
                Message:
                    `MeetingType.ExtensionEntity '${targetEntity.Name}' is not a declared IS-A child entity of ` +
                    `'${TASKS_MEETINGS_ENTITY_NAME}' (Entity.ParentID must reference '${TASKS_MEETINGS_ENTITY_NAME}' with a shared PK). ` +
                    `Keep ExtensionEntity unset (NULL) for 1:1 FK-backed extensions such as '${MEETING_GOVERNANCE_ENTITY_NAME}'.`,
            });
        }
    }

    private metadataQueryFailure(
        provider: IMetadataProvider | null,
        message: string
    ): CommitteeMeetingTypeValidationResult {
        const meetingsEntity = safeEntityByName(provider, TASKS_MEETINGS_ENTITY_NAME);
        const governanceEntity = safeEntityByName(provider, MEETING_GOVERNANCE_ENTITY_NAME);
        return {
            Valid: false,
            MeetingTypeID: null,
            MeetingTypeCode: null,
            MatchesCanonicalSeedID: false,
            ExtensionEntity: null,
            IsMeetingGovernanceDeclaredISAChild: isDeclaredISAChildOf(governanceEntity, meetingsEntity),
            Issues: [{ Code: 'METADATA_QUERY_FAILED', Message: message }],
        };
    }
}
