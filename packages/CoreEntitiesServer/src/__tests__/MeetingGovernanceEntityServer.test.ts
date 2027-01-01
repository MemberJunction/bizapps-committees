import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    BaseEntity,
    BaseEntityResult,
    CompositeKey,
    DatabasePlatform,
    DatabaseProviderBase,
    DatasetResultType,
    DatasetStatusResultType,
    DeleteSQLResult,
    EntityDeleteOptions,
    EntityDependency,
    EntityFieldInfo,
    EntityInfo,
    EntityPermissionType,
    EntityRecordNameInput,
    EntityRecordNameResult,
    EntitySaveOptions,
    ExecuteSQLOptions,
    GetRecordDependenciesOptions,
    IEntityDataProvider,
    ILocalStorageProvider,
    IMetadataProvider,
    PotentialDuplicateRequest,
    PotentialDuplicateResponse,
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
    SaveSQLResult,
    ScoredCandidate,
    TransactionGroupBase,
    UserInfo,
} from '@memberjunction/core';
import { DetectFieldConcurrencyConflicts, UserCache } from '@memberjunction/generic-database-provider';
import {
    COMMITTEES_ENTITY_NAME,
    type CommitteeLinkRow,
    MEETING_GOVERNANCE_ENTITY_NAME,
} from '@mj-biz-apps/committees-core';
import { MeetingGovernanceEntityServer } from '../MeetingGovernanceEntityServer.js';
import { HasAuthoritativeMeetingISAChild } from '../services/MeetingOwnershipSupport.js';
import {
    IsAuthorizedCorrelationGovernanceSave,
    RunWithCorrelationTransactionScope,
} from '../services/MeetingLockSupport.js';

const MEETING_ID = '1111aBcD-1111-4111-8111-1111eFaB1111';
const OTHER_MEETING_ID = '1111aBcD-1111-4111-8111-1111eFaB9999';
const COMMITTEE_ID_A = '2222aBcD-2222-4222-8222-2222cDeF2222';
const COMMITTEE_ID_B = '3333DeFa-3333-4333-8333-3333aBcD3333';
const GOVERNANCE_ID = '4444aBcD-4444-4444-8444-4444eFaB4444';
const LINK_ID = '5555aBcD-5555-4555-8555-5555cDeF5555';
const LINK_ID_2 = '5555aBcD-5555-4555-8555-5555cDeF5556';
const COMMITTEES_ENT_ID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';
const GOV_ENT_ID = '51239E59-38B2-4229-B664-7374F464CF69';
const CALLER_USER = new UserInfo(undefined, { ID: '8888aBcD-8888-4888-8888-8888eFaB8888', Name: 'Committee Chair' });
const OTHER_USER = new UserInfo(undefined, { ID: '7777aBcD-7777-4777-8777-7777eFaB7777', Name: 'Other Member' });
const SYSTEM_USER = new UserInfo(undefined, { ID: '9999aBcD-9999-4999-8999-9999eFaB9999', Name: 'System' });

function makeEntityInfo(
    id: string,
    name: string,
    fields: Array<string | { name: string; type: string }> = [],
    spUpdateGenerated: boolean | undefined = true
): EntityInfo {
    const info = new EntityInfo();
    info.ID = id;
    info.Name = name;
    info.AllowCreateAPI = true;
    info.AllowUpdateAPI = true;
    info.AllowDeleteAPI = true;
    info.IncludeInAPI = true;
    if (spUpdateGenerated !== undefined) {
        info.spUpdateGenerated = spUpdateGenerated;
    }
    for (const def of fields) {
        const f = typeof def === 'string' ? def : def.name;
        const type = typeof def === 'string' ? 'uniqueidentifier' : def.type;
        info.Fields.push(
            new EntityFieldInfo({
                Name: f,
                DisplayName: f,
                Type: type,
                AllowsNull: f !== 'ID' && f !== 'MeetingID' && f !== 'CommitteeID',
                IsPrimaryKey: f === 'ID',
                AllowUpdateAPI: true,
                IsVirtual: false,
                ReadOnly: false,
            })
        );
    }
    return info;
}

interface GovernanceRow {
    ID: string;
    MeetingID: string;
    CommitteeID: string;
    QuorumRequired: number | null;
    QuorumMet: boolean | null;
    CallToOrderAt: Date | null;
    AdjournedAt: Date | null;
    HasExecutiveSession: boolean;
    PredictedQuorumRiskProbability: number | null;
    PredictedQuorumRiskBand: string | null;
    PredictedQuorumRiskScoredAt: Date | null;
}

function makeStoredGovernance(overrides?: Partial<GovernanceRow>): GovernanceRow {
    return {
        ID: GOVERNANCE_ID.toLowerCase(),
        MeetingID: MEETING_ID.toLowerCase(),
        CommitteeID: COMMITTEE_ID_A.toLowerCase(),
        QuorumRequired: 3,
        QuorumMet: null,
        CallToOrderAt: null,
        AdjournedAt: null,
        HasExecutiveSession: false,
        PredictedQuorumRiskProbability: null,
        PredictedQuorumRiskBand: null,
        PredictedQuorumRiskScoredAt: null,
        ...overrides,
    };
}

class EntityServerTestProvider extends DatabaseProviderBase implements IEntityDataProvider {
    public readonly ExecutedSQL: string[] = [];
    public readonly ProviderSaveCalls: Array<{
        options: EntitySaveOptions;
        quorumRequired: number | null;
        quorumMet: boolean | null;
        persistedRow: GovernanceRow;
    }> = [];
    public BeginCalls = 0;
    public CommitCalls = 0;
    public RollbackCalls = 0;
    public MaxConcurrentTx = 0;
    public StoredRow: GovernanceRow | null = null;
    public DeltaUpdates = true;
    private txDepth = 0;
    private commitThrowsQueue: Array<Error | null>;
    private readonly lockReturnCode: number;
    private readonly lockThrows?: Error;
    private readonly entities: EntityInfo[];
    private readonly platform: DatabasePlatform;
    private readonly currentUserValue: UserInfo | undefined;
    private readonly onProviderSave?: (
        entity: MeetingGovernanceEntityServer,
        options: EntitySaveOptions
    ) => Promise<Record<string, unknown> | void>;

    constructor(options?: {
        lockReturnCode?: number;
        lockThrows?: Error;
        platform?: DatabasePlatform;
        currentUser?: UserInfo | null;
        storedRow?: GovernanceRow | null;
        commitThrowsQueue?: Array<Error | null>;
        onProviderSave?: (
            entity: MeetingGovernanceEntityServer,
            options: EntitySaveOptions
        ) => Promise<Record<string, unknown> | void>;
    }) {
        super();
        this.lockReturnCode = options?.lockReturnCode ?? 0;
        this.lockThrows = options?.lockThrows;
        this.platform = options?.platform ?? 'sqlserver';
        this.currentUserValue = options?.currentUser === null ? undefined : (options?.currentUser ?? CALLER_USER);
        this.StoredRow = options?.storedRow ?? null;
        this.commitThrowsQueue = [...(options?.commitThrowsQueue ?? [])];
        this.onProviderSave = options?.onProviderSave;
        this.entities = [
            makeEntityInfo(COMMITTEES_ENT_ID, COMMITTEES_ENTITY_NAME),
            makeEntityInfo(GOV_ENT_ID, MEETING_GOVERNANCE_ENTITY_NAME, [
                { name: 'ID', type: 'uniqueidentifier' },
                { name: 'MeetingID', type: 'uniqueidentifier' },
                { name: 'CommitteeID', type: 'uniqueidentifier' },
                { name: 'QuorumRequired', type: 'int' },
                { name: 'QuorumMet', type: 'bit' },
                { name: 'CallToOrderAt', type: 'datetimeoffset' },
                { name: 'AdjournedAt', type: 'datetimeoffset' },
                { name: 'HasExecutiveSession', type: 'bit' },
                { name: 'PredictedQuorumRiskProbability', type: 'decimal' },
                { name: 'PredictedQuorumRiskBand', type: 'nvarchar' },
                { name: 'PredictedQuorumRiskScoredAt', type: 'datetimeoffset' },
            ]),
        ];
    }

    public override get PlatformKey(): DatabasePlatform { return this.platform; }
    public override get Entities(): EntityInfo[] { return this.entities; }
    public override get CurrentUser(): UserInfo { return this.currentUserValue as UserInfo; }
    public override get ProviderType(): ProviderType { return ProviderType.Database; }
    public override get DatabaseConnection(): object { return {}; }
    public override get InstanceConnectionString(): string { return ''; }
    public override get SupportsEntityTransactions(): boolean { return true; }
    public override get IsInTransaction(): boolean { return this.txDepth > 0; }
    protected override get CurrentTransactionDepth(): number { return this.txDepth; }
    protected override get AllowRefresh(): boolean { return false; }
    protected override get Metadata(): IMetadataProvider { return this; }
    public override get LocalStorageProvider(): ILocalStorageProvider { throw new Error('Not used'); }
    protected override get UUIDFunctionPattern(): RegExp { return /NEWID/i; }
    protected override get DBDefaultFunctionPattern(): RegExp { return /GETDATE/i; }

    public override EntityByName(name: string): EntityInfo {
        const found = this.entities.find((e) => e.Name.toLowerCase() === name.toLowerCase());
        if (!found) throw new Error(`Entity '${name}' not found`);
        return found;
    }

    public override async BeginTransaction(): Promise<void> {
        this.BeginCalls++;
        this.txDepth++;
        if (this.txDepth > this.MaxConcurrentTx) {
            this.MaxConcurrentTx = this.txDepth;
        }
    }

    public override async CommitTransaction(): Promise<void> {
        this.CommitCalls++;
        const nextErr = this.commitThrowsQueue.shift() ?? null;
        this.txDepth = Math.max(0, this.txDepth - 1);
        if (nextErr) {
            throw nextErr;
        }
    }

    public override async RollbackTransaction(): Promise<void> {
        this.RollbackCalls++;
        this.txDepth = Math.max(0, this.txDepth - 1);
    }

    public override async ExecuteSQL<T = Record<string, unknown>>(
        sql?: string,
        _parameters?: unknown[],
        _options?: ExecuteSQLOptions,
        _contextUser?: UserInfo
    ): Promise<Array<T>> {
        const text = sql ?? '';
        this.ExecutedSQL.push(text);
        if (text.includes('sp_getapplock') || text.includes('pg_advisory_xact_lock')) {
            if (this.lockThrows) throw this.lockThrows;
            return [{ Result: this.lockReturnCode } as T];
        }
        if (text.includes("current_setting('lock_timeout'")) {
            return [{ Result: '0' } as T];
        }
        return [{ Result: 'ok' } as T];
    }

    public override async Save(entity: BaseEntity, _user: UserInfo, options: EntitySaveOptions): Promise<Record<string, unknown>> {
        const gov = entity as MeetingGovernanceEntityServer;
        if (this.onProviderSave) {
            const custom = await this.onProviderSave(gov, options);
            if (custom) {
                return custom;
            }
        }

        // Simulate REAL MJ delta-update semantics: on updates without IgnoreDirtyState (and DeltaUpdates !== false),
        // only fields with field.Dirty === true are sent to SQL!
        let persisted: GovernanceRow;
        if (gov.IsSaved && this.DeltaUpdates && !options.IgnoreDirtyState && this.StoredRow) {
            persisted = { ...this.StoredRow };
            if (gov.GetFieldByName('QuorumRequired')?.Dirty) persisted.QuorumRequired = gov.QuorumRequired ?? null;
            if (gov.GetFieldByName('QuorumMet')?.Dirty) persisted.QuorumMet = gov.QuorumMet ?? null;
            if (gov.GetFieldByName('CallToOrderAt')?.Dirty) persisted.CallToOrderAt = gov.CallToOrderAt ?? null;
            if (gov.GetFieldByName('AdjournedAt')?.Dirty) persisted.AdjournedAt = gov.AdjournedAt ?? null;
            if (gov.GetFieldByName('HasExecutiveSession')?.Dirty) persisted.HasExecutiveSession = gov.HasExecutiveSession ?? false;
            if (gov.GetFieldByName('PredictedQuorumRiskProbability')?.Dirty) persisted.PredictedQuorumRiskProbability = gov.PredictedQuorumRiskProbability ?? null;
            if (gov.GetFieldByName('PredictedQuorumRiskBand')?.Dirty) persisted.PredictedQuorumRiskBand = gov.PredictedQuorumRiskBand ?? null;
            if (gov.GetFieldByName('PredictedQuorumRiskScoredAt')?.Dirty) persisted.PredictedQuorumRiskScoredAt = gov.PredictedQuorumRiskScoredAt ?? null;
        } else {
            persisted = {
                ID: (gov.ID || GOVERNANCE_ID).toLowerCase(),
                MeetingID: gov.MeetingID,
                CommitteeID: gov.CommitteeID,
                QuorumRequired: gov.QuorumRequired ?? null,
                QuorumMet: gov.QuorumMet ?? null,
                CallToOrderAt: gov.CallToOrderAt ?? null,
                AdjournedAt: gov.AdjournedAt ?? null,
                HasExecutiveSession: gov.HasExecutiveSession ?? false,
                PredictedQuorumRiskProbability: gov.PredictedQuorumRiskProbability ?? null,
                PredictedQuorumRiskBand: gov.PredictedQuorumRiskBand ?? null,
                PredictedQuorumRiskScoredAt: gov.PredictedQuorumRiskScoredAt ?? null,
            };
        }

        this.StoredRow = persisted;
        this.ProviderSaveCalls.push({
            options,
            quorumRequired: persisted.QuorumRequired,
            quorumMet: persisted.QuorumMet,
            persistedRow: persisted,
        });
        return { ...persisted };
    }

    protected override async GetCurrentUser(): Promise<UserInfo> { return this.CurrentUser; }
    protected override async InternalGetEntityRecordName(): Promise<string> { return ''; }
    protected override async InternalGetEntityRecordNames(_info: EntityRecordNameInput[]): Promise<EntityRecordNameResult[]> { return []; }
    public override async GetRecordFavoriteStatus(): Promise<boolean> { return false; }
    public override async SetRecordFavoriteStatus(): Promise<void> {}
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
    protected override async InternalRunView<T = Record<string, unknown>>(_params: RunViewParams, _contextUser?: UserInfo): Promise<RunViewResult<T>> {
        return { Success: true, Results: [], UserViewRunID: '', RowCount: 0, TotalRowCount: 0, ExecutionTime: 1, ErrorMessage: '' };
    }
    protected override async InternalRunViews<T = Record<string, unknown>>(params: RunViewParams[], _contextUser?: UserInfo): Promise<RunViewResult<T>[]> {
        return params.map(() => ({ Success: true, Results: [], UserViewRunID: '', RowCount: 0, TotalRowCount: 0, ExecutionTime: 1, ErrorMessage: '' }));
    }
    protected override async InternalRunQuery(_params: RunQueryParams, _contextUser?: UserInfo): Promise<RunQueryResult> { throw new Error('Not used'); }
    protected override async InternalRunQueries(_params: RunQueryParams[], _contextUser?: UserInfo): Promise<RunQueryResult[]> { throw new Error('Not used'); }
    protected override async searchEntitiesSemanticPass(): Promise<ScoredCandidate[]> { return []; }
    protected override async InternalExecuteQueryFromSpec(_spec: QueryExecutionSpec, _contextUser?: UserInfo): Promise<RunQueryResult> { throw new Error('Not used'); }
    public override QuoteIdentifier(name: string): string { return name; }
    public override QuoteSchemaAndView(schemaName: string, objectName: string): string { return `${schemaName}.${objectName}`; }
    protected override BuildChildDiscoverySQL(_childEntities: EntityInfo[], _recordPKValue: string): string { return ''; }
    protected override BuildHardLinkDependencySQL(_entityDependencies: EntityDependency[] | string, _compositeKey: CompositeKey): string { return ''; }
    protected override BuildSoftLinkDependencySQL(_entityName: string, _compositeKey: CompositeKey): string { return ''; }
    public async Load(_entity: BaseEntity, _compositeKey: CompositeKey, _relationships: string[], _user: UserInfo): Promise<Record<string, unknown>> { return {}; }
    public override async Delete(_entity: BaseEntity, _options: EntityDeleteOptions, _user: UserInfo): Promise<boolean> { return true; }
    protected override async GenerateSaveSQL(_entity: BaseEntity, _isNew: boolean, _user: UserInfo, _options?: EntitySaveOptions): Promise<SaveSQLResult> { throw new Error('Not used'); }
    protected override GenerateDeleteSQL(_entity: BaseEntity, _user: UserInfo, _options?: EntityDeleteOptions): DeleteSQLResult { throw new Error('Not used'); }
    protected override async CheckRecordRLS(_entity: BaseEntity, _user: UserInfo, _type: EntityPermissionType): Promise<boolean> { return true; }
    protected override async CheckCreateRLS(_entity: BaseEntity, _user: UserInfo): Promise<boolean> { return true; }
    protected override async CheckUpdateRLSPostImage(_entity: BaseEntity, _user: UserInfo): Promise<boolean> { return true; }
    protected override BuildRecordChangeSQL(): { sql: string; parameters?: unknown[] } { return { sql: '' }; }
    protected override BuildSiblingRecordChangeSQL(): string { return ''; }
}

async function makeRealGovernance(
    provider: EntityServerTestProvider,
    options: {
        isSaved: boolean;
        meetingId?: string;
        committeeId?: string;
        id?: string;
        quorumRequired?: number | null;
        quorumMet?: boolean | null;
        riskBand?: string | null;
        contextUser?: UserInfo | null;
    }
): Promise<MeetingGovernanceEntityServer> {
    const info = provider.EntityByName(MEETING_GOVERNANCE_ENTITY_NAME);
    const gov = new MeetingGovernanceEntityServer(info);
    if (options.contextUser !== null) {
        gov.ContextCurrentUser = options.contextUser ?? CALLER_USER;
    }
    vi.spyOn(gov, 'ProviderToUse', 'get').mockReturnValue(provider);
    vi.spyOn(gov, 'CheckPermissions').mockReturnValue(true);

    if (options.isSaved) {
        const data = makeStoredGovernance({
            ID: (options.id ?? GOVERNANCE_ID).toLowerCase(),
            MeetingID: (options.meetingId ?? MEETING_ID).toLowerCase(),
            CommitteeID: (options.committeeId ?? COMMITTEE_ID_A).toLowerCase(),
            QuorumRequired: options.quorumRequired ?? 3,
            QuorumMet: options.quorumMet ?? null,
            PredictedQuorumRiskBand: options.riskBand ?? null,
        });
        await gov.LoadFromData(data);
    } else {
        gov.NewRecord();
        gov.ID = (options.id ?? GOVERNANCE_ID).toLowerCase();
        gov.MeetingID = (options.meetingId ?? MEETING_ID).toLowerCase();
        gov.CommitteeID = (options.committeeId ?? COMMITTEE_ID_A).toLowerCase();
        if (options.quorumRequired !== undefined) gov.QuorumRequired = options.quorumRequired;
        if (options.quorumMet !== undefined) gov.QuorumMet = options.quorumMet;
        gov.HasExecutiveSession = false;
    }
    return gov;
}

function makeBatchResult<T>(rows: T[], totalRowCount?: number, success = true, errorMessage = ''): RunViewResult<T> {
    return {
        Success: success,
        Results: rows,
        UserViewRunID: '',
        RowCount: rows.length,
        TotalRowCount: totalRowCount ?? rows.length,
        ExecutionTime: 1,
        ErrorMessage: errorMessage,
    };
}

describe('MeetingGovernanceEntityServer (real BaseEntity lifecycle)', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('verifies caller Meeting & Committee access on direct creation and rejects duplicate governance authoritatively (H-01, L2)', async () => {
        vi.spyOn(UserCache.Instance, 'GetSystemUser').mockReturnValue(SYSTEM_USER);
        const provider = new EntityServerTestProvider();
        const rv = new RunView();
        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(rv);

        // 1. Caller cannot see Meeting -> refused
        vi.spyOn(rv, 'RunViews').mockResolvedValueOnce([
            makeBatchResult([]),
            makeBatchResult([{ ID: COMMITTEE_ID_A.toLowerCase() }]),
        ]);
        const govNoMtg = await makeRealGovernance(provider, { isSaved: false });
        expect(await govNoMtg.Save()).toBe(false);
        expect(govNoMtg.LatestResult?.Message).toContain('Meeting');
        expect(provider.ProviderSaveCalls).toHaveLength(0);

        // 2. Caller sees Meeting but CANNOT see Committee -> refused (L2)
        vi.spyOn(rv, 'RunViews').mockResolvedValueOnce([
            makeBatchResult([{ ID: MEETING_ID.toLowerCase() }]),
            makeBatchResult([]),
        ]);
        const govNoComm = await makeRealGovernance(provider, { isSaved: false });
        expect(await govNoComm.Save()).toBe(false);
        expect(govNoComm.LatestResult?.Message).toContain('Committee');
        expect(provider.ProviderSaveCalls).toHaveLength(0);

        // 3. Authoritative duplicate governance -> refused without leaking COMMITTEE_ID_B
        vi.spyOn(rv, 'RunViews')
            .mockResolvedValueOnce([
                makeBatchResult([{ ID: MEETING_ID.toLowerCase() }]),
                makeBatchResult([{ ID: COMMITTEE_ID_A.toLowerCase() }]),
            ])
            .mockResolvedValueOnce([
                makeBatchResult([makeStoredGovernance({ CommitteeID: COMMITTEE_ID_B.toLowerCase() })]),
                makeBatchResult([]),
            ]);
        const govDup = await makeRealGovernance(provider, { isSaved: false });
        expect(await govDup.Save()).toBe(false);
        expect(govDup.LatestResult?.Message).toContain('already has a governance record');
        expect(govDup.LatestResult?.Message.toLowerCase()).not.toContain(COMMITTEE_ID_B.toLowerCase());
        expect(provider.ProviderSaveCalls).toHaveLength(0);
    });

    it('restores full pre-save entity state on postcondition failure AND CommitTransaction failure for both updates and inserts (H3)', async () => {
        vi.spyOn(UserCache.Instance, 'GetSystemUser').mockReturnValue(SYSTEM_USER);
        const storedRow = makeStoredGovernance({ QuorumRequired: 3 });
        const provider = new EntityServerTestProvider({
            storedRow,
            // First commit throws (UPDATE commit failure), second succeeds, third throws (INSERT commit failure), fourth succeeds
            commitThrowsQueue: [new Error('Serialization failure on commit'), null, new Error('Deadlock on insert commit'), null],
        });
        const rv = new RunView();
        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(rv);

        // 1. UPDATE commit failure restores Dirty & OldValue so retry ACTUALLY persists!
        const govUpdate = await makeRealGovernance(provider, { isSaved: true, quorumRequired: 3 });
        govUpdate.QuorumRequired = 5;
        vi.spyOn(rv, 'RunViews')
            .mockResolvedValueOnce([makeBatchResult([storedRow]), makeBatchResult([]), makeBatchResult([storedRow])])
            .mockResolvedValueOnce([makeBatchResult([{ ...storedRow, QuorumRequired: 5 }]), makeBatchResult([])])
            .mockResolvedValueOnce([makeBatchResult([storedRow]), makeBatchResult([]), makeBatchResult([storedRow])])
            .mockResolvedValueOnce([makeBatchResult([{ ...storedRow, QuorumRequired: 5 }]), makeBatchResult([])]);

        expect(await govUpdate.Save()).toBe(false);
        expect(govUpdate.Dirty).toBe(true);
        expect(govUpdate.QuorumRequired).toBe(5);
        expect(govUpdate.GetFieldByName('QuorumRequired')?.OldValue).toBe(3);

        // Retry succeeds on the same instance
        expect(await govUpdate.Save()).toBe(true);
        expect(provider.ProviderSaveCalls).toHaveLength(2);
        expect(govUpdate.Dirty).toBe(false);

        // 2. INSERT commit failure restores IsSaved=false so retry executes INSERT!
        const govInsert = await makeRealGovernance(provider, { isSaved: false, quorumRequired: 7 });
        vi.spyOn(rv, 'RunViews')
            .mockResolvedValueOnce([makeBatchResult([{ ID: MEETING_ID.toLowerCase() }]), makeBatchResult([{ ID: COMMITTEE_ID_A.toLowerCase() }])])
            .mockResolvedValueOnce([makeBatchResult([]), makeBatchResult([])])
            .mockResolvedValueOnce([makeBatchResult([{ ...storedRow, QuorumRequired: 7 }]), makeBatchResult([])])
            .mockResolvedValueOnce([makeBatchResult([{ ID: MEETING_ID.toLowerCase() }]), makeBatchResult([{ ID: COMMITTEE_ID_A.toLowerCase() }])])
            .mockResolvedValueOnce([makeBatchResult([]), makeBatchResult([])])
            .mockResolvedValueOnce([makeBatchResult([{ ...storedRow, QuorumRequired: 7 }]), makeBatchResult([])]);

        expect(await govInsert.Save()).toBe(false);
        expect(govInsert.IsSaved).toBe(false);
        expect(govInsert.QuorumRequired).toBe(7);

        expect(await govInsert.Save()).toBe(true);
        expect(govInsert.IsSaved).toBe(true);
        expect(provider.ProviderSaveCalls).toHaveLength(4);
    });

    it('persists mixed-field QuorumRequired + QuorumMet (null -> false), guards stale QuorumMet & PredictedQuorumRisk* drift, and enforces field permissions (H1, H2)', async () => {
        vi.spyOn(UserCache.Instance, 'GetSystemUser').mockReturnValue(SYSTEM_USER);
        const storedRow = makeStoredGovernance({ QuorumRequired: 3, QuorumMet: null, PredictedQuorumRiskBand: 'Low' });
        const provider = new EntityServerTestProvider({ storedRow });
        const rv = new RunView();
        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(rv);

        // 1. H1: Mixed-field update (QuorumRequired: 3 -> 5 AND QuorumMet: null -> false) MUST set IgnoreDirtyState: true!
        const govMixed = await makeRealGovernance(provider, { isSaved: true, quorumRequired: 3, quorumMet: null, riskBand: 'Low' });
        govMixed.QuorumRequired = 5;
        govMixed.QuorumMet = false;
        expect(govMixed.Dirty).toBe(true);
        expect(govMixed.GetFieldByName('QuorumMet')?.Dirty).toBe(false); // REAL MJ BIT quirk!
        vi.spyOn(rv, 'RunViews')
            .mockResolvedValueOnce([makeBatchResult([storedRow]), makeBatchResult([]), makeBatchResult([storedRow])])
            .mockResolvedValueOnce([makeBatchResult([{ ...storedRow, QuorumRequired: 5, QuorumMet: false }]), makeBatchResult([])]);

        expect(await govMixed.Save()).toBe(true);
        expect(provider.ProviderSaveCalls[0].options.IgnoreDirtyState).toBe(true);
        expect(provider.ProviderSaveCalls[0].persistedRow.QuorumRequired).toBe(5);
        expect(provider.ProviderSaveCalls[0].persistedRow.QuorumMet).toBe(false);

        // 2. H2: Stale entity where caller did NOT touch QuorumMet (OldValue=null, Value=null) while DB concurrently changed QuorumMet=false ->
        // MUST NOT force IgnoreDirtyState: true and MUST NOT clobber DB's QuorumMet=false!
        const dbNowFalse = makeStoredGovernance({ QuorumRequired: 3, QuorumMet: false, PredictedQuorumRiskBand: 'Low' });
        provider.StoredRow = dbNowFalse;
        const govStale = await makeRealGovernance(provider, { isSaved: true, quorumRequired: 3, quorumMet: null, riskBand: 'Low' });
        govStale.QuorumRequired = 6; // Caller ONLY changed QuorumRequired!
        vi.spyOn(rv, 'RunViews')
            .mockResolvedValueOnce([makeBatchResult([dbNowFalse]), makeBatchResult([]), makeBatchResult([dbNowFalse])])
            .mockResolvedValueOnce([makeBatchResult([{ ...dbNowFalse, QuorumRequired: 6 }]), makeBatchResult([])]);

        expect(await govStale.Save()).toBe(true);
        expect(provider.ProviderSaveCalls[1].options.IgnoreDirtyState).toBe(false);
        expect(provider.ProviderSaveCalls[1].persistedRow.QuorumRequired).toBe(6);
        expect(provider.ProviderSaveCalls[1].persistedRow.QuorumMet).toBe(false);

        // 3. H2: PredictedQuorumRiskBand drift blocks forced IgnoreDirtyState write!
        const govRiskDrift = await makeRealGovernance(provider, { isSaved: true, quorumRequired: 3, quorumMet: null, riskBand: 'Low' });
        govRiskDrift.QuorumMet = false;
        const driftedRiskRow = makeStoredGovernance({ QuorumRequired: 3, QuorumMet: null, PredictedQuorumRiskBand: 'High' });
        vi.spyOn(rv, 'RunViews').mockResolvedValueOnce([makeBatchResult([driftedRiskRow]), makeBatchResult([]), makeBatchResult([driftedRiskRow])]);
        expect(await govRiskDrift.Save()).toBe(false);
        expect(govRiskDrift.LatestResult?.Message).toContain('modified concurrently');

        // 4. H2: Denied update permission on another dirty field (QuorumRequired) during mixed-field QuorumMet null -> false save blocks write!
        const govDeniedField = await makeRealGovernance(provider, { isSaved: true, quorumRequired: 3, quorumMet: null, riskBand: 'Low' });
        govDeniedField.QuorumRequired = 8;
        govDeniedField.QuorumMet = false;
        vi.spyOn(govDeniedField.EntityInfo, 'GetDeniedUpdateFields').mockReturnValueOnce(new Set(['quorumrequired']));
        vi.spyOn(rv, 'RunViews').mockResolvedValueOnce([makeBatchResult([storedRow]), makeBatchResult([]), makeBatchResult([storedRow])]);
        expect(await govDeniedField.Save()).toBe(false);
        expect(govDeniedField.LatestResult?.Message).toContain('QuorumRequired');

        // 5. H2: Missing QuorumMet in pre-write stored row fails closed!
        const govMissingPreWrite = await makeRealGovernance(provider, { isSaved: true, quorumRequired: 3, quorumMet: null, riskBand: 'Low' });
        govMissingPreWrite.QuorumMet = false;
        const incompleteStored = { ID: GOVERNANCE_ID.toLowerCase(), MeetingID: MEETING_ID.toLowerCase(), CommitteeID: COMMITTEE_ID_A.toLowerCase() };
        vi.spyOn(rv, 'RunViews').mockResolvedValueOnce([makeBatchResult([incompleteStored]), makeBatchResult([]), makeBatchResult([incompleteStored])]);
        expect(await govMissingPreWrite.Save()).toBe(false);
        expect(govMissingPreWrite.LatestResult?.Message).toContain('Could not verify stored QuorumMet baseline');
    });

    it('scrubs raw SQL & nested JSON driver errors from public ResultHistory, preserves ConcurrencyConflict, serializes concurrent direct saves, and blocks direct reentrancy (H5, M1, L4)', async () => {
        vi.spyOn(UserCache.Instance, 'GetSystemUser').mockReturnValue(SYSTEM_USER);
        const rv = new RunView();
        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(rv);

        // 1. H5 & L4: Raw driver JSON + SQL diagnostic in super.Save() -> scrubbed from ALL entries in ResultHistory, ConcurrencyConflict preserved!
        const failProvider = new EntityServerTestProvider({
            onProviderSave: async (ent) => {
                const rawRes = new BaseEntityResult();
                rawRes.Success = false;
                rawRes.ConcurrencyConflict = { ConflictingFields: ['QuorumRequired'] };
                rawRes.Message = 'Optimistic conflict {"code":"EREQUEST","info":{"message":"secret"},"query":"SELECT SecretCol FROM dbo.PrivateGov"}';
                ent.RegisterResultHistoryEntry(rawRes);
                throw new Error('Optimistic conflict {"code":"EREQUEST","info":{"message":"secret"},"query":"SELECT SecretCol FROM dbo.PrivateGov"}');
            },
        });
        vi.spyOn(rv, 'RunViews')
            .mockResolvedValueOnce([makeBatchResult([{ ID: MEETING_ID.toLowerCase() }]), makeBatchResult([{ ID: COMMITTEE_ID_A.toLowerCase() }])])
            .mockResolvedValueOnce([makeBatchResult([]), makeBatchResult([])]);
        const govLeak = await makeRealGovernance(failProvider, { isSaved: false });
        expect(await govLeak.Save()).toBe(false);
        expect(govLeak.LatestResult?.ConcurrencyConflict).toEqual({ ConflictingFields: ['QuorumRequired'] });
        for (const entry of govLeak.ResultHistory) {
            expect(entry.Message).not.toContain('SELECT SecretCol');
            expect(entry.CompleteMessage).not.toContain('SELECT SecretCol');
            expect(entry.CompleteMessage).not.toContain('EREQUEST');
        }

        // 2. M1: Two concurrent direct saves on the SAME provider serialize (never overlap transactions)
        const storedA = makeStoredGovernance({ QuorumRequired: 3 });
        const concurrentProvider = new EntityServerTestProvider({
            storedRow: storedA,
            onProviderSave: async () => {
                await new Promise((r) => setTimeout(r, 15));
            },
        });
        vi.spyOn(rv, 'RunViews').mockImplementation(async (params) => {
            if (params.length === 3) {
                return [makeBatchResult([storedA]), makeBatchResult([]), makeBatchResult([storedA])];
            }
            return [makeBatchResult([concurrentProvider.StoredRow ?? storedA]), makeBatchResult([])];
        });
        const g1 = await makeRealGovernance(concurrentProvider, { isSaved: true, quorumRequired: 3 });
        const g2 = await makeRealGovernance(concurrentProvider, { isSaved: true, quorumRequired: 3 });
        g1.QuorumRequired = 4;
        g2.QuorumRequired = 5;
        const [ok1, ok2] = await Promise.all([g1.Save(), g2.Save()]);
        expect(ok1).toBe(true);
        expect(ok2).toBe(true);
        expect(concurrentProvider.MaxConcurrentTx).toBe(1);

        // 3. M1: Nested direct save on the SAME provider inside onProviderSave is refused cleanly (no deadlock!)
        let nestedSaveResult: boolean | null = null;
        let nestedError = '';
        let triggeredNested = false;
        const reentrantProvider = new EntityServerTestProvider({
            storedRow: storedA,
            onProviderSave: async () => {
                if (!triggeredNested) {
                    triggeredNested = true;
                    const nestedGov = await makeRealGovernance(reentrantProvider, { isSaved: true, quorumRequired: 3 });
                    nestedGov.QuorumRequired = 9;
                    nestedSaveResult = await nestedGov.Save();
                    nestedError = nestedGov.LatestResult?.Message ?? '';
                }
            },
        });
        const outerGov = await makeRealGovernance(reentrantProvider, { isSaved: true, quorumRequired: 3 });
        outerGov.QuorumRequired = 7;
        expect(await outerGov.Save()).toBe(true);
        expect(nestedSaveResult).toBe(false);
        expect(nestedError).toContain('Nested direct MeetingGovernance.Save()');
    });

    it('binds correlation transaction scope strictly to (provider, MeetingID, CommitteeID, UserID) and keeps internal helpers off the public barrel (H4)', async () => {
        vi.spyOn(UserCache.Instance, 'GetSystemUser').mockReturnValue(SYSTEM_USER);

        // Internal helpers MUST NOT be exported from the public package barrel (H4, L8-04)
        const barrelSource = readFileSync(resolve(process.cwd(), 'src/index.ts'), 'utf8');
        expect(barrelSource).not.toContain('RunWithCorrelationTransactionScope');
        expect(barrelSource).not.toContain('IsInActiveCorrelationTransaction');
        expect(barrelSource).not.toContain('WithDirectSaveProviderQueue');
        expect(barrelSource).not.toContain('IsInActiveMeetingCorrelation');

        const callerProvider = new EntityServerTestProvider();
        const isolated = new EntityServerTestProvider();
        const rv = new RunView();
        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(rv);

        let descendantActive!: Promise<boolean>;
        await RunWithCorrelationTransactionScope(
            callerProvider,
            isolated,
            {
                MeetingID: MEETING_ID,
                CommitteeID: COMMITTEE_ID_A,
                UserID: CALLER_USER.ID,
            },
            async () => {
                // Exact 4-tuple matches
                expect(IsAuthorizedCorrelationGovernanceSave(isolated, MEETING_ID, COMMITTEE_ID_A, CALLER_USER.ID)).toBe(true);
                // Mismatched provider, MeetingID, CommitteeID, or UserID all return false
                expect(IsAuthorizedCorrelationGovernanceSave(callerProvider, MEETING_ID, COMMITTEE_ID_A, CALLER_USER.ID)).toBe(false);
                expect(IsAuthorizedCorrelationGovernanceSave(isolated, OTHER_MEETING_ID, COMMITTEE_ID_A, CALLER_USER.ID)).toBe(false);
                expect(IsAuthorizedCorrelationGovernanceSave(isolated, MEETING_ID, COMMITTEE_ID_B, CALLER_USER.ID)).toBe(false);
                expect(IsAuthorizedCorrelationGovernanceSave(isolated, MEETING_ID, COMMITTEE_ID_A, OTHER_USER.ID)).toBe(false);

                // Attempting to save a DIFFERENT meeting's governance inside this scope still requires caller access check!
                vi.spyOn(rv, 'RunViews').mockResolvedValueOnce([
                    makeBatchResult([]), // Caller cannot see OTHER_MEETING_ID
                    makeBatchResult([{ ID: COMMITTEE_ID_A.toLowerCase() }]),
                ]);
                const otherGov = await makeRealGovernance(isolated, { isSaved: false, meetingId: OTHER_MEETING_ID });
                expect(await otherGov.Save()).toBe(false);
                expect(otherGov.LatestResult?.Message).toContain('not accessible');

                descendantActive = new Promise<boolean>((resolve) => {
                    setTimeout(
                        () => resolve(IsAuthorizedCorrelationGovernanceSave(isolated, MEETING_ID, COMMITTEE_ID_A, CALLER_USER.ID)),
                        15
                    );
                });
            }
        );
        expect(await descendantActive).toBe(false);

        // SkipAsyncValidation & TransactionGroup refusal still enforced
        const govDup = await makeRealGovernance(callerProvider, { isSaved: true, contextUser: null });
        const storedRow = makeStoredGovernance();
        vi.spyOn(rv, 'RunViews').mockResolvedValueOnce([
            makeBatchResult([storedRow]),
            makeBatchResult<CommitteeLinkRow>([
                { ID: LINK_ID, RecordID: COMMITTEE_ID_A.toLowerCase() },
                { ID: LINK_ID_2, RecordID: `ID|${COMMITTEE_ID_A}` },
            ]),
            makeBatchResult([storedRow]),
        ]);
        const skipOpts = new EntitySaveOptions();
        skipOpts.SkipAsyncValidation = true;
        expect(await govDup.Save(skipOpts)).toBe(false);
        expect(govDup.LatestResult?.Message).toContain('duplicate committee links');

        const govGrouped = await makeRealGovernance(callerProvider, { isSaved: false });
        vi.spyOn(govGrouped, 'TransactionGroup', 'get').mockReturnValue({} as TransactionGroupBase);
        expect(await govGrouped.Save()).toBe(false);
        expect(govGrouped.LatestResult?.Message).toContain('TransactionGroup');
    });

    it('preserves insert postcondition diagnostics, guards forced/DeltaUpdates=false full-row saves & incomplete baselines, keeps true->null delta free of unrelated conflicts, and preserves first committed insert on queued second failure (H8-01, M8-01, M8-02, L8-01)', async () => {
        vi.spyOn(UserCache.Instance, 'GetSystemUser').mockReturnValue(SYSTEM_USER);
        const rv = new RunView();
        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(rv);

        // 1. M8-02: Insert postcondition failure restores IsSaved=false ONCE and preserves diagnostic in LatestResult!
        const pPostFail = new EntityServerTestProvider();
        const govPostFail = await makeRealGovernance(pPostFail, { isSaved: false, quorumRequired: 7 });
        vi.spyOn(rv, 'RunViews')
            .mockResolvedValueOnce([makeBatchResult([{ ID: MEETING_ID.toLowerCase() }]), makeBatchResult([{ ID: COMMITTEE_ID_A.toLowerCase() }])])
            .mockResolvedValueOnce([makeBatchResult([]), makeBatchResult([])])
            .mockResolvedValueOnce([makeBatchResult([]), makeBatchResult([])]);
        expect(await govPostFail.Save()).toBe(false);
        expect(govPostFail.IsSaved).toBe(false);
        expect(govPostFail.LatestResult?.Message).toContain('pre-commit governance verification');

        // 2. H8-01: Explicit caller IgnoreDirtyState=true with stale untouched QuorumMet=false while DB is true -> REFUSED, DB stays true!
        const rowTrue = makeStoredGovernance({ QuorumMet: true });
        const pForcedStale = new EntityServerTestProvider({ storedRow: rowTrue });
        const govForcedStale = await makeRealGovernance(pForcedStale, { isSaved: true, quorumMet: false });
        govForcedStale.QuorumRequired = 8;
        vi.spyOn(rv, 'RunViews').mockResolvedValueOnce([
            makeBatchResult([rowTrue]),
            makeBatchResult([]),
            makeBatchResult([rowTrue]),
        ]);
        const forcedOpts = new EntitySaveOptions();
        forcedOpts.IgnoreDirtyState = true;
        expect(await govForcedStale.Save(forcedOpts)).toBe(false);
        expect(pForcedStale.StoredRow?.QuorumMet).toBe(true);
        expect(pForcedStale.ProviderSaveCalls).toHaveLength(0);

        // 3. H8-01: Provider-wide DeltaUpdates=false with stale untouched QuorumMet=false while DB is true -> REFUSED!
        const pNoDelta = new EntityServerTestProvider({ storedRow: rowTrue });
        pNoDelta.DeltaUpdates = false;
        const govNoDelta = await makeRealGovernance(pNoDelta, { isSaved: true, quorumMet: false });
        govNoDelta.QuorumRequired = 8;
        vi.spyOn(rv, 'RunViews').mockResolvedValueOnce([
            makeBatchResult([rowTrue]),
            makeBatchResult([]),
            makeBatchResult([rowTrue]),
        ]);
        expect(await govNoDelta.Save()).toBe(false);
        expect(pNoDelta.StoredRow?.QuorumMet).toBe(true);

        // 4. H8-01: Omitted loaded writable column (PredictedQuorumRiskBand) in authoritative baseline -> REFUSED!
        const rowHighRisk = makeStoredGovernance({ PredictedQuorumRiskBand: 'High' });
        const { PredictedQuorumRiskBand: _omitted, ...projectedWithoutRisk } = rowHighRisk;
        const pOmittedRisk = new EntityServerTestProvider({ storedRow: rowHighRisk });
        const govOmittedRisk = await makeRealGovernance(pOmittedRisk, { isSaved: true, quorumMet: null, riskBand: 'Low' });
        govOmittedRisk.QuorumRequired = 8;
        govOmittedRisk.QuorumMet = false;
        vi.spyOn(rv, 'RunViews').mockResolvedValueOnce([
            makeBatchResult([projectedWithoutRisk]),
            makeBatchResult([]),
            makeBatchResult([projectedWithoutRisk]),
        ]);
        expect(await govOmittedRisk.Save()).toBe(false);
        expect(pOmittedRisk.StoredRow?.PredictedQuorumRiskBand).toBe('High');

        // 5. L8-01: Normal true -> null delta (which MJ ALREADY marks dirty!) succeeds even with independent risk-band change!
        const rowTrueHighRisk = makeStoredGovernance({ QuorumMet: true, PredictedQuorumRiskBand: 'High' });
        const pNormalDelta = new EntityServerTestProvider({ storedRow: rowTrueHighRisk });
        const govNormalDelta = await makeRealGovernance(pNormalDelta, { isSaved: true, quorumMet: true, riskBand: 'Low' });
        govNormalDelta.QuorumMet = null;
        expect(govNormalDelta.GetFieldByName('QuorumMet')?.Dirty).toBe(true);
        vi.spyOn(rv, 'RunViews')
            .mockResolvedValueOnce([makeBatchResult([rowTrueHighRisk]), makeBatchResult([]), makeBatchResult([rowTrueHighRisk])])
            .mockResolvedValueOnce([makeBatchResult([{ ...rowTrueHighRisk, QuorumMet: null }]), makeBatchResult([])]);
        expect(await govNormalDelta.Save()).toBe(true);
        expect(pNormalDelta.StoredRow?.QuorumMet).toBeNull();
        expect(pNormalDelta.StoredRow?.PredictedQuorumRiskBand).toBe('High');

        // 6. H8-01: Mixed false -> null with no drift persists both QuorumMet=null and QuorumRequired=8!
        const rowFalse = makeStoredGovernance({ QuorumMet: false });
        const pMixedFalseToNull = new EntityServerTestProvider({ storedRow: rowFalse });
        const govMixedFalseToNull = await makeRealGovernance(pMixedFalseToNull, { isSaved: true, quorumMet: false });
        govMixedFalseToNull.QuorumMet = null;
        govMixedFalseToNull.QuorumRequired = 8;
        vi.spyOn(rv, 'RunViews')
            .mockResolvedValueOnce([makeBatchResult([rowFalse]), makeBatchResult([]), makeBatchResult([rowFalse])])
            .mockImplementationOnce(async () => [makeBatchResult([pMixedFalseToNull.StoredRow]), makeBatchResult([])]);
        expect(await govMixedFalseToNull.Save()).toBe(true);
        expect(pMixedFalseToNull.StoredRow?.QuorumMet).toBeNull();
        expect(pMixedFalseToNull.StoredRow?.QuorumRequired).toBe(8);

        // 7. M8-01: Two concurrent queued saves on same new instance where 1st commits and 2nd commit fails -> IsSaved stays true!
        const pQueuedDouble = new EntityServerTestProvider({ commitThrowsQueue: [null, new Error('second commit failed')] });
        const govQueuedDouble = await makeRealGovernance(pQueuedDouble, { isSaved: false, quorumRequired: 7 });
        vi.spyOn(rv, 'RunViews')
            .mockResolvedValueOnce([makeBatchResult([{ ID: MEETING_ID.toLowerCase() }]), makeBatchResult([{ ID: COMMITTEE_ID_A.toLowerCase() }])])
            .mockResolvedValueOnce([makeBatchResult([]), makeBatchResult([])])
            .mockImplementation(async (params) =>
                params.length === 3
                    ? [makeBatchResult([pQueuedDouble.StoredRow]), makeBatchResult([]), makeBatchResult([pQueuedDouble.StoredRow])]
                    : [makeBatchResult([pQueuedDouble.StoredRow]), makeBatchResult([])]
            );
        const [firstOk, secondOk] = await Promise.all([govQueuedDouble.Save(), govQueuedDouble.Save()]);
        expect(firstOk).toBe(true);
        expect(secondOk).toBe(false);
        expect(govQueuedDouble.IsSaved).toBe(true);

        // 8. M2: Empty entity catalog fails closed in HasAuthoritativeMeetingISAChild
        const pEmpty = new EntityServerTestProvider();
        vi.spyOn(pEmpty, 'Entities', 'get').mockReturnValue([]);
        expect(await HasAuthoritativeMeetingISAChild(pEmpty, MEETING_ID.toLowerCase(), SYSTEM_USER)).toEqual({
            Checked: false,
            HasISAChild: true,
        });

        // 9. H9-04: Custom update procedure (spUpdateGenerated = false or undefined) and ReplayOnly = true
        // enforce full-row baseline drift and refuse stale risk bands!
        for (const spGen of [false, undefined] as Array<boolean | undefined>) {
            const pCustomSproc = new EntityServerTestProvider({ storedRow: rowTrueHighRisk });
            const govMeta = pCustomSproc.EntityByName(MEETING_GOVERNANCE_ENTITY_NAME);
            govMeta.spUpdateGenerated = spGen as boolean;
            const govCustom = await makeRealGovernance(pCustomSproc, { isSaved: true, quorumMet: true, riskBand: 'Low' });
            govCustom.QuorumMet = null;
            vi.spyOn(rv, 'RunViews').mockResolvedValueOnce([
                makeBatchResult([rowTrueHighRisk]),
                makeBatchResult([]),
                makeBatchResult([rowTrueHighRisk]),
            ]);
            expect(await govCustom.Save()).toBe(false);
            expect(pCustomSproc.StoredRow?.PredictedQuorumRiskBand).toBe('High');
            expect(pCustomSproc.ProviderSaveCalls).toHaveLength(0);
        }

        const pReplay = new EntityServerTestProvider({ storedRow: rowTrueHighRisk });
        const govReplay = await makeRealGovernance(pReplay, { isSaved: true, quorumMet: true, riskBand: 'Low' });
        govReplay.QuorumMet = null;
        vi.spyOn(rv, 'RunViews').mockResolvedValueOnce([
            makeBatchResult([rowTrueHighRisk]),
            makeBatchResult([]),
            makeBatchResult([rowTrueHighRisk]),
        ]);
        const replayOpts = new EntitySaveOptions();
        replayOpts.ReplayOnly = true;
        expect(await govReplay.Save(replayOpts)).toBe(false);
        expect(pReplay.ProviderSaveCalls).toHaveLength(0);

        // 10. H9-02: Normal QuorumMet null -> true with ConcurrencyCheck='enforce' supplies compatible
        // ConcurrencyBaseline so REAL DetectFieldConcurrencyConflicts reports ZERO false conflicts!
        const rowNull = makeStoredGovernance({ QuorumMet: null });
        const pNullToTrue = new EntityServerTestProvider({ storedRow: rowNull });
        const govNullToTrue = await makeRealGovernance(pNullToTrue, { isSaved: true, quorumMet: null });
        govNullToTrue.QuorumMet = true;
        vi.spyOn(rv, 'RunViews')
            .mockResolvedValueOnce([makeBatchResult([rowNull]), makeBatchResult([]), makeBatchResult([rowNull])])
            .mockResolvedValueOnce([makeBatchResult([{ ...rowNull, QuorumMet: true }]), makeBatchResult([])]);
        const enforceOpts = new EntitySaveOptions();
        enforceOpts.ConcurrencyCheck = 'enforce';
        expect(await govNullToTrue.Save(enforceOpts)).toBe(true);
        const passedBaseline = pNullToTrue.ProviderSaveCalls[0].options.ConcurrencyBaseline ?? {};
        const conflictCheck = DetectFieldConcurrencyConflicts(
            govNullToTrue.EntityInfo,
            passedBaseline,
            { QuorumMet: true },
            { ...rowNull }
        );
        expect(conflictCheck.ConflictingFields).toEqual([]);
        expect(pNullToTrue.StoredRow?.QuorumMet).toBe(true);

        // And if DB concurrently changed QuorumMet from null -> false before null -> true save, refused!
        const rowConcurrentFalse = makeStoredGovernance({ QuorumMet: false });
        const pNullToTrueConflict = new EntityServerTestProvider({ storedRow: rowConcurrentFalse });
        const govNullToTrueConflict = await makeRealGovernance(pNullToTrueConflict, { isSaved: true, quorumMet: null });
        govNullToTrueConflict.QuorumMet = true;
        vi.spyOn(rv, 'RunViews').mockResolvedValueOnce([
            makeBatchResult([rowConcurrentFalse]),
            makeBatchResult([]),
            makeBatchResult([rowConcurrentFalse]),
        ]);
        expect(await govNullToTrueConflict.Save(enforceOpts)).toBe(false);
        expect(govNullToTrueConflict.LatestResult?.Message).toContain('modified concurrently');

        // H10-01: Direct server false -> true when DB is null, and true -> false when DB is null, are BOTH refused!
        const govFalseToTrueVsNull = await makeRealGovernance(pNullToTrue, { isSaved: true, quorumMet: false });
        govFalseToTrueVsNull.QuorumMet = true;
        vi.spyOn(rv, 'RunViews').mockResolvedValueOnce([
            makeBatchResult([rowNull]),
            makeBatchResult([]),
            makeBatchResult([rowNull]),
        ]);
        expect(await govFalseToTrueVsNull.Save(enforceOpts)).toBe(false);
        expect(govFalseToTrueVsNull.LatestResult?.Message).toContain('modified concurrently (QuorumMet)');

        const govTrueToFalseVsNull = await makeRealGovernance(pNullToTrue, { isSaved: true, quorumMet: true });
        govTrueToFalseVsNull.QuorumMet = false;
        vi.spyOn(rv, 'RunViews').mockResolvedValueOnce([
            makeBatchResult([rowNull]),
            makeBatchResult([]),
            makeBatchResult([rowNull]),
        ]);
        expect(await govTrueToFalseVsNull.Save(enforceOpts)).toBe(false);
        expect(govTrueToFalseVsNull.LatestResult?.Message).toContain('modified concurrently (QuorumMet)');
    });
});
