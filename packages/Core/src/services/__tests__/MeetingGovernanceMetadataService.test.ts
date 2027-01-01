import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    CompositeKey,
    DatasetResultType,
    DatasetStatusResultType,
    EntityFieldInfo,
    EntityInfo,
    EntityRecordNameInput,
    EntityRecordNameResult,
    GetRecordDependenciesOptions,
    ILocalStorageProvider,
    IMetadataProvider,
    PotentialDuplicateRequest,
    PotentialDuplicateResponse,
    ProviderBase,
    ProviderType,
    QueryExecutionSpec,
    RecordDependency,
    RecordMergeRequest,
    RecordMergeResult,
    RunQueryParams,
    RunQueryResult,
    RunView,
    RunViewParams,
    RunViewResult,
    ScoredCandidate,
    TransactionGroupBase,
    UserInfo,
} from '@memberjunction/core';
import {
    COMMITTEE_MEETING_TYPE_CODE,
    COMMITTEE_MEETING_TYPE_ID,
    COMMITTEE_MEETING_TYPE_NAME,
    InspectCommitteeMeetingLinks,
    MEETING_GOVERNANCE_ENTITY_NAME,
    MeetingGovernanceMetadataService,
    type MeetingTypeExtensionMetadataRow,
    NormalizeMeetingLinkRecordUuid,
    NormalizeUuid,
    SanitizeCallerErrorMessage,
    StripDiagnosticSql,
    TASKS_MEETING_TYPES_ENTITY_NAME,
    TASKS_MEETINGS_ENTITY_NAME,
} from '../MeetingGovernanceMetadataService.js';

const MEETINGS_ENT_ID = '6666aBcD-6666-4666-8666-6666eFaB6666';
const GOV_ENT_ID = '51239E59-38B2-4229-B664-7374F464CF69';
const TYPES_ENT_ID = '9999aBcD-9999-4999-8999-9999eFaB9999';
const COMMITTEE_ID_A = '2222aBcD-2222-4222-8222-2222cDeF2222';
const COMMITTEE_ID_B = '3333DeFa-3333-4333-8333-3333aBcD3333';
const LINK_ID_1 = '5555aBcD-5555-4555-8555-5555cDeF5551';
const LINK_ID_2 = '5555aBcD-5555-4555-8555-5555cDeF5552';
const USER = new UserInfo(undefined, { ID: '8888aBcD-8888-4888-8888-8888eFaB8888', Name: 'Metadata Auditor' });

function makeEntityInfo(
    id: string,
    name: string,
    options?: {
        parentId?: string;
        fields?: string[];
        childEntities?: EntityInfo[];
    }
): EntityInfo {
    const info = new EntityInfo();
    info.ID = id;
    info.Name = name;
    if (options?.parentId !== undefined) {
        info.ParentID = options.parentId;
    }
    for (const fieldName of options?.fields ?? []) {
        info.Fields.push(
            new EntityFieldInfo({
                Name: fieldName,
                DisplayName: fieldName,
                Type: 'nvarchar',
                AllowsNull: true,
                IsPrimaryKey: fieldName === 'ID',
                AllowUpdateAPI: true,
                IsVirtual: false,
                ReadOnly: false,
            })
        );
    }
    if (options?.childEntities) {
        vi.spyOn(info, 'ChildEntities', 'get').mockReturnValue(options.childEntities);
    }
    return info;
}

class MetadataTestProvider extends ProviderBase {
    private readonly entityList: EntityInfo[];
    private readonly currentUser: UserInfo | undefined;

    constructor(entities: EntityInfo[], currentUser?: UserInfo) {
        super();
        this.entityList = entities;
        this.currentUser = currentUser;
    }

    public override get Entities(): EntityInfo[] {
        return this.entityList;
    }

    public override get CurrentUser(): UserInfo {
        return this.currentUser ?? USER;
    }

    public override EntityByName(entityName: string): EntityInfo {
        const found = this.entityList.find((e) => e.Name.toLowerCase() === entityName.toLowerCase());
        if (!found) {
            throw new Error(`Entity '${entityName}' not found`);
        }
        return found;
    }

    public override get ProviderType(): ProviderType { return ProviderType.Network; }
    public override get DatabaseConnection(): object { return {}; }
    public override get InstanceConnectionString(): string { return ''; }
    protected override get AllowRefresh(): boolean { return false; }
    protected override get Metadata(): IMetadataProvider { return this; }
    public override get LocalStorageProvider(): ILocalStorageProvider { throw new Error('Not used in metadata tests'); }

    protected override async GetCurrentUser(): Promise<UserInfo> { return this.CurrentUser; }
    protected override async InternalGetEntityRecordName(_entityName: string, _compositeKey: CompositeKey, _contextUser?: UserInfo): Promise<string> { return ''; }
    protected override async InternalGetEntityRecordNames(_info: EntityRecordNameInput[], _contextUser?: UserInfo): Promise<EntityRecordNameResult[]> { return []; }
    public override async GetRecordFavoriteStatus(): Promise<boolean> { return false; }
    public override async SetRecordFavoriteStatus(): Promise<void> {}
    protected override async InternalRunView<T>(_params: RunViewParams): Promise<RunViewResult<T>> { return makeRunViewResult<T>([]); }
    protected override async InternalRunViews<T>(params: RunViewParams[]): Promise<RunViewResult<T>[]> { return params.map(() => makeRunViewResult<T>([])); }
    protected override async InternalRunQuery(_params: RunQueryParams): Promise<RunQueryResult> { throw new Error('Not used'); }
    protected override async InternalRunQueries(_params: RunQueryParams[]): Promise<RunQueryResult[]> { throw new Error('Not used'); }
    protected override async searchEntitiesSemanticPass(): Promise<ScoredCandidate[]> { return []; }
    protected override async InternalExecuteQueryFromSpec(_spec: QueryExecutionSpec): Promise<RunQueryResult> { throw new Error('Not used'); }
    public override async GetDatasetByName(): Promise<DatasetResultType> {
        return { DatasetID: '', DatasetName: '', Success: true, Status: 'OK', LatestUpdateDate: new Date(0), Results: [] };
    }
    public override async GetDatasetStatusByName(): Promise<DatasetStatusResultType> {
        return { DatasetID: '', DatasetName: '', Success: true, Status: 'OK', LatestUpdateDate: new Date(0), EntityUpdateDates: [] };
    }
    public override async GetRecordDependencies(_entityName: string, _compositeKey: CompositeKey, _contextUser?: UserInfo | GetRecordDependenciesOptions, _options?: GetRecordDependenciesOptions): Promise<RecordDependency[]> { return []; }
    public override async GetRecordDuplicates(_params: PotentialDuplicateRequest): Promise<PotentialDuplicateResponse> { throw new Error('Not used'); }
    public override async MergeRecords(_request: RecordMergeRequest): Promise<RecordMergeResult> { throw new Error('Not used'); }
    public override async CreateTransactionGroup(): Promise<TransactionGroupBase> { throw new Error('Not used'); }
}

function makeRunViewResult<T>(
    results: T[],
    options?: { success?: boolean; errorMessage?: string }
): RunViewResult<T> {
    return {
        Success: options?.success ?? true,
        Results: results,
        UserViewRunID: '',
        RowCount: results.length,
        TotalRowCount: results.length,
        ExecutionTime: 1,
        ErrorMessage: options?.errorMessage ?? '',
    };
}

describe('MeetingGovernanceMetadataService', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('aligns canonical constants with metadata/meeting-types/.meeting-types.json', () => {
        const seedPath = resolve(process.cwd(), '../../metadata/meeting-types/.meeting-types.json');
        const entries = JSON.parse(readFileSync(seedPath, 'utf8')) as Array<{
            primaryKey: { ID: string };
            fields: { Code: string; Name: string; ExtensionEntity?: string | null };
        }>;
        expect(entries).toHaveLength(1);
        expect(entries[0].primaryKey.ID).toBe(COMMITTEE_MEETING_TYPE_ID);
        expect(entries[0].fields.Code).toBe(COMMITTEE_MEETING_TYPE_CODE);
        expect(entries[0].fields.Name).toBe(COMMITTEE_MEETING_TYPE_NAME);
        expect('ExtensionEntity' in entries[0].fields).toBe(false);
    });

    it('BuildMeetingTypeFields includes ExtensionEntity only when populated metadata explicitly declares it (M5)', () => {
        const wave1Provider = new MetadataTestProvider([
            makeEntityInfo(TYPES_ENT_ID, TASKS_MEETING_TYPES_ENTITY_NAME, {
                fields: ['ID', 'Code', 'Name', 'IsActive', 'ExtensionEntity'],
            }),
        ]);
        expect(MeetingGovernanceMetadataService.BuildMeetingTypeFields(wave1Provider)).toEqual([
            'ID',
            'Code',
            'Name',
            'IsActive',
            'ExtensionEntity',
        ]);

        const tasks70Provider = new MetadataTestProvider([
            makeEntityInfo(TYPES_ENT_ID, TASKS_MEETING_TYPES_ENTITY_NAME, {
                fields: ['ID', 'Code', 'Name', 'IsActive'],
            }),
        ]);
        expect(MeetingGovernanceMetadataService.BuildMeetingTypeFields(tasks70Provider)).toEqual([
            'ID',
            'Code',
            'Name',
            'IsActive',
        ]);

        const unpopulatedProvider = new MetadataTestProvider([]);
        expect(MeetingGovernanceMetadataService.BuildMeetingTypeFields(unpopulatedProvider)).toEqual([
            'ID',
            'Code',
            'Name',
            'IsActive',
        ]);
    });

    it('distinguishes confirmed legacy schema, explicit SQL NULL on Wave 1+, and omitted ExtensionEntity projection (M5)', () => {
        const meetings = makeEntityInfo(MEETINGS_ENT_ID, TASKS_MEETINGS_ENTITY_NAME);
        const governance = makeEntityInfo(GOV_ENT_ID, MEETING_GOVERNANCE_ENTITY_NAME);

        const wave1Provider = new MetadataTestProvider([
            meetings,
            governance,
            makeEntityInfo(TYPES_ENT_ID, TASKS_MEETING_TYPES_ENTITY_NAME, {
                fields: ['ID', 'Code', 'Name', 'IsActive', 'ExtensionEntity'],
            }),
        ]);
        const tasks70Provider = new MetadataTestProvider([
            meetings,
            governance,
            makeEntityInfo(TYPES_ENT_ID, TASKS_MEETING_TYPES_ENTITY_NAME, {
                fields: ['ID', 'Code', 'Name', 'IsActive'],
            }),
        ]);
        const emptyMetaProvider = new MetadataTestProvider([meetings, governance]);

        const rowWithNull: MeetingTypeExtensionMetadataRow = {
            ID: COMMITTEE_MEETING_TYPE_ID,
            Code: COMMITTEE_MEETING_TYPE_CODE,
            Name: COMMITTEE_MEETING_TYPE_NAME,
            IsActive: true,
            ExtensionEntity: null,
        };
        const rowOmitted: MeetingTypeExtensionMetadataRow = {
            ID: COMMITTEE_MEETING_TYPE_ID,
            Code: COMMITTEE_MEETING_TYPE_CODE,
            Name: COMMITTEE_MEETING_TYPE_NAME,
            IsActive: true,
        };

        // 1. Wave 1+ with explicit SQL NULL -> valid
        const wave1Null = MeetingGovernanceMetadataService.ValidateMeetingTypeExtensionCompatibility(rowWithNull, wave1Provider);
        expect(wave1Null.Valid).toBe(true);
        expect(wave1Null.MatchesCanonicalSeedID).toBe(true);
        expect(wave1Null.ExtensionEntity).toBeNull();
        expect(wave1Null.IsMeetingGovernanceDeclaredISAChild).toBe(false);

        // 2. Wave 1+ with omitted ExtensionEntity (e.g. FLS narrowing) -> INVALID (EXTENSION_ENTITY_UNAVAILABLE)
        const wave1Omitted = MeetingGovernanceMetadataService.ValidateMeetingTypeExtensionCompatibility(rowOmitted, wave1Provider);
        expect(wave1Omitted.Valid).toBe(false);
        expect(wave1Omitted.Issues.map((i) => i.Code)).toEqual(['EXTENSION_ENTITY_UNAVAILABLE']);

        // 3. Confirmed Tasks 7.0.x schema (fields populated without ExtensionEntity) with omitted field -> VALID
        const legacyOmitted = MeetingGovernanceMetadataService.ValidateMeetingTypeExtensionCompatibility(rowOmitted, tasks70Provider);
        expect(legacyOmitted.Valid).toBe(true);

        // 4. Unpopulated Meeting Types metadata with omitted field -> fail closed (EXTENSION_ENTITY_UNAVAILABLE)
        const emptyOmitted = MeetingGovernanceMetadataService.ValidateMeetingTypeExtensionCompatibility(rowOmitted, emptyMetaProvider);
        expect(emptyOmitted.Valid).toBe(false);
        expect(emptyOmitted.Issues.map((i) => i.Code)).toEqual(['EXTENSION_ENTITY_UNAVAILABLE']);

        // 5. Unpopulated Meeting Types metadata with explicit null -> valid
        const emptyNull = MeetingGovernanceMetadataService.ValidateMeetingTypeExtensionCompatibility(rowWithNull, emptyMetaProvider);
        expect(emptyNull.Valid).toBe(true);
    });

    it('rejects non-IS-A ExtensionEntity, undeclared ExtensionEntity, inactive rows, invalid IDs, and code mismatches', () => {
        const meetings = makeEntityInfo(MEETINGS_ENT_ID, TASKS_MEETINGS_ENTITY_NAME);
        const governance = makeEntityInfo(GOV_ENT_ID, MEETING_GOVERNANCE_ENTITY_NAME);
        const wave1Types = makeEntityInfo(TYPES_ENT_ID, TASKS_MEETING_TYPES_ENTITY_NAME, {
            fields: ['ID', 'Code', 'Name', 'IsActive', 'ExtensionEntity'],
        });
        const provider = new MetadataTestProvider([meetings, governance, wave1Types]);

        const nonIsa = MeetingGovernanceMetadataService.ValidateMeetingTypeExtensionCompatibility(
            {
                ID: COMMITTEE_MEETING_TYPE_ID,
                Code: COMMITTEE_MEETING_TYPE_CODE,
                Name: COMMITTEE_MEETING_TYPE_NAME,
                IsActive: true,
                ExtensionEntity: MEETING_GOVERNANCE_ENTITY_NAME,
            },
            provider
        );
        expect(nonIsa.Valid).toBe(false);
        expect(nonIsa.Issues.map((i) => i.Code)).toEqual(['NON_ISA_EXTENSION_ENTITY']);

        const undeclared = MeetingGovernanceMetadataService.ValidateMeetingTypeExtensionCompatibility(
            {
                ID: COMMITTEE_MEETING_TYPE_ID,
                Code: COMMITTEE_MEETING_TYPE_CODE,
                Name: COMMITTEE_MEETING_TYPE_NAME,
                IsActive: true,
                ExtensionEntity: 'Committees: Nonexistent Subtype',
            },
            provider
        );
        expect(undeclared.Valid).toBe(false);
        expect(undeclared.Issues.map((i) => i.Code)).toEqual(['UNDECLARED_EXTENSION_ENTITY']);

        const multiBad = MeetingGovernanceMetadataService.ValidateMeetingTypeExtensionCompatibility(
            {
                ID: 'not-a-uuid',
                Code: 'OTHER',
                Name: 'Other',
                IsActive: false,
                ExtensionEntity: null,
            },
            provider
        );
        expect(multiBad.Valid).toBe(false);
        expect(multiBad.Issues.map((i) => i.Code)).toEqual([
            'MEETING_TYPE_INVALID_ID',
            'MEETING_TYPE_INACTIVE',
            'MEETING_TYPE_CODE_MISMATCH',
        ]);

        // Future v8+ declared IS-A child (ParentID = Meetings.ID) passes
        const futureGov = makeEntityInfo(GOV_ENT_ID, MEETING_GOVERNANCE_ENTITY_NAME, { parentId: MEETINGS_ENT_ID });
        const futureProvider = new MetadataTestProvider([meetings, futureGov, wave1Types]);
        const futureOk = MeetingGovernanceMetadataService.ValidateMeetingTypeExtensionCompatibility(
            {
                ID: COMMITTEE_MEETING_TYPE_ID,
                Code: COMMITTEE_MEETING_TYPE_CODE,
                Name: COMMITTEE_MEETING_TYPE_NAME,
                IsActive: true,
                ExtensionEntity: MEETING_GOVERNANCE_ENTITY_NAME,
            },
            futureProvider
        );
        expect(futureOk.Valid).toBe(true);
        expect(futureOk.IsMeetingGovernanceDeclaredISAChild).toBe(true);
    });

    it('contains throwing EntityInfo.ChildEntities getter and resolves live COMMITTEE type via RunView.FromMetadataProvider', async () => {
        const throwingParent = makeEntityInfo(MEETINGS_ENT_ID, TASKS_MEETINGS_ENTITY_NAME);
        vi.spyOn(throwingParent, 'ChildEntities', 'get').mockImplementation(() => {
            throw new Error('ChildEntities getter exploded');
        });
        const provider = new MetadataTestProvider([
            throwingParent,
            makeEntityInfo(GOV_ENT_ID, MEETING_GOVERNANCE_ENTITY_NAME),
            makeEntityInfo(TYPES_ENT_ID, TASKS_MEETING_TYPES_ENTITY_NAME, {
                fields: ['ID', 'Code', 'Name', 'IsActive'],
            }),
        ]);

        const rv = new RunView();
        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(rv);
        const runViewSpy = vi.spyOn(rv, 'RunView').mockResolvedValueOnce(
            makeRunViewResult<MeetingTypeExtensionMetadataRow>([
                {
                    ID: COMMITTEE_MEETING_TYPE_ID,
                    Code: COMMITTEE_MEETING_TYPE_CODE,
                    Name: COMMITTEE_MEETING_TYPE_NAME,
                    IsActive: true,
                },
            ])
        );

        const service = new MeetingGovernanceMetadataService();
        const resolvedId = await service.ResolveCommitteeMeetingTypeID(USER, provider);
        expect(resolvedId).toBe(COMMITTEE_MEETING_TYPE_ID.toLowerCase());
        expect(runViewSpy).toHaveBeenCalledTimes(1);
        const params = runViewSpy.mock.calls[0][0] as RunViewParams;
        expect(params.BypassCache).toBe(true);
        expect(params.Fields).toEqual(['ID', 'Code', 'Name', 'IsActive']);
    });

    it('InspectCommitteeMeetingLinks fails closed on malformed/empty/null/omitted RecordID and partitions canonical vs non-canonical links (M2, M3)', () => {
        expect(NormalizeUuid(`  ${COMMITTEE_ID_A}  `)).toBe(COMMITTEE_ID_A.toLowerCase());
        expect(NormalizeUuid('not-a-uuid')).toBeNull();
        expect(NormalizeMeetingLinkRecordUuid(`ID|${COMMITTEE_ID_A}`)).toBe(COMMITTEE_ID_A.toLowerCase());
        expect(NormalizeMeetingLinkRecordUuid('ID|bad-value')).toBeNull();

        // Fail closed on malformed, empty, null, and omitted RecordID (M2)
        for (const badRow of [
            { ID: LINK_ID_1, RecordID: 'not-a-uuid' },
            { ID: LINK_ID_1, RecordID: '' },
            { ID: LINK_ID_1, RecordID: null },
            { ID: LINK_ID_1 },
        ]) {
            const inspected = InspectCommitteeMeetingLinks([badRow], COMMITTEE_ID_A);
            expect(inspected.MalformedLinkID).toBe(LINK_ID_1);
            expect(inspected.CanonicalMatchingLinkID).toBeNull();
        }

        // Cross-committee conflict
        const conflict = InspectCommitteeMeetingLinks(
            [{ ID: LINK_ID_1, RecordID: COMMITTEE_ID_B.toLowerCase() }],
            COMMITTEE_ID_A
        );
        expect(conflict.ConflictingCommitteeID).toBe(COMMITTEE_ID_B.toLowerCase());
        expect(conflict.MalformedLinkID).toBeNull();

        // Partition canonical lowercase raw UUID vs composite/uppercase variants and flag ambiguous duplicates (M3)
        const singleNonCanonical = InspectCommitteeMeetingLinks(
            [{ ID: LINK_ID_1, RecordID: `ID|${COMMITTEE_ID_A}` }],
            COMMITTEE_ID_A
        );
        expect(singleNonCanonical.CanonicalMatchingLinkID).toBeNull();
        expect(singleNonCanonical.NonCanonicalMatchingLinkIDs).toEqual([LINK_ID_1]);
        expect(singleNonCanonical.HasAmbiguousDuplicateLinks).toBe(false);

        const multipleNonCanonical = InspectCommitteeMeetingLinks(
            [
                { ID: LINK_ID_1, RecordID: `ID|${COMMITTEE_ID_A}` },
                { ID: LINK_ID_2, RecordID: COMMITTEE_ID_A.toUpperCase() },
            ],
            COMMITTEE_ID_A
        );
        expect(multipleNonCanonical.HasAmbiguousDuplicateLinks).toBe(true);

        const withCanonicalAndDuplicate = InspectCommitteeMeetingLinks(
            [
                { ID: LINK_ID_1, RecordID: `ID|${COMMITTEE_ID_A}` },
                { ID: LINK_ID_2, RecordID: COMMITTEE_ID_A.toLowerCase() },
            ],
            COMMITTEE_ID_A
        );
        expect(withCanonicalAndDuplicate.CanonicalMatchingLinkID).toBe(LINK_ID_2);
        expect(withCanonicalAndDuplicate.NonCanonicalMatchingLinkIDs).toEqual([LINK_ID_1]);
        expect(withCanonicalAndDuplicate.HasAmbiguousDuplicateLinks).toBe(true);

        const twoCanonicalDuplicates = InspectCommitteeMeetingLinks(
            [
                { ID: LINK_ID_1, RecordID: COMMITTEE_ID_A.toLowerCase() },
                { ID: LINK_ID_2, RecordID: COMMITTEE_ID_A.toLowerCase() },
            ],
            COMMITTEE_ID_A
        );
        expect(twoCanonicalDuplicates.CanonicalMatchingLinkID).toBe(LINK_ID_1);
        expect(twoCanonicalDuplicates.HasAmbiguousDuplicateLinks).toBe(true);
    });

    it('sanitizes SQL diagnostics, nested JSON driver objects, and constraint values (RedactConstraintValues + StripExecutedSQL) in metadata query failures (H-05, H-07, M-04)', async () => {
        expect(StripDiagnosticSql("SQL Error: Error updating record, no MATCHING rows found within the database: DECLARE @X INT = 1")).not.toContain('DECLARE @X');
        expect(
            StripDiagnosticSql('Save failed {"code":"EREQUEST","info":{"message":"internal details"},"query":"SELECT sensitive FROM dbo.Secret"}')
        ).toBe('Save failed');
        expect(
            SanitizeCallerErrorMessage('{"code":"EREQUEST","info":{"message":"internal"},"sql":"SELECT 1"}', 'safe fallback')
        ).toBe('safe fallback');
        expect(SanitizeCallerErrorMessage('Key (meetingid)=(1111abcd) already exists.', 'fallback')).not.toContain('1111abcd');
        expect(SanitizeCallerErrorMessage('Failing row contains (1111, secret-value, 42).', 'fallback')).not.toContain('secret-value');
        expect(SanitizeCallerErrorMessage("String or binary data would be truncated. Truncated value: 'sensitive-data'.", 'fallback')).not.toContain('sensitive-data');

        const provider = new MetadataTestProvider([
            makeEntityInfo(MEETINGS_ENT_ID, TASKS_MEETINGS_ENTITY_NAME),
            makeEntityInfo(GOV_ENT_ID, MEETING_GOVERNANCE_ENTITY_NAME),
        ]);
        const rv = new RunView();
        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(rv);
        vi.spyOn(rv, 'RunView').mockResolvedValueOnce(
            makeRunViewResult<MeetingTypeExtensionMetadataRow>([], {
                success: false,
                errorMessage: "Database failure\nQuery: SELECT SecretCol FROM dbo.PrivateTable\nParameters: [\"token\"]",
            })
        );

        const service = new MeetingGovernanceMetadataService();
        const res = await service.ValidateCommitteeMeetingTypeMetadata(USER, provider);
        expect(res.Valid).toBe(false);
        expect(res.Issues[0].Code).toBe('METADATA_QUERY_FAILED');
        expect(res.Issues[0].Message).not.toContain('SELECT SecretCol');
        expect(res.Issues[0].Message).not.toContain('token');
    });
});
