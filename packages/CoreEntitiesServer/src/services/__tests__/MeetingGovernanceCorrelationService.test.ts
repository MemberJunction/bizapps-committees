import { describe, it, expect, vi, afterEach } from 'vitest';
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
    GetEntityObjectOptions,
    GetRecordDependenciesOptions,
    IEntityDataProvider,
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
    SaveSQLResult,
    ScoredCandidate,
    TransactionGroupBase,
    UserInfo,
    ValidationErrorInfo,
    ValidationErrorType,
} from '@memberjunction/core';
import { DetectFieldConcurrencyConflicts, UserCache } from '@memberjunction/generic-database-provider';
import {
    COMMITTEES_ENTITY_NAME,
    COMMITTEE_MEETING_TYPE_CODE,
    COMMITTEE_MEETING_TYPE_ID,
    COMMITTEE_MEETING_TYPE_NAME,
    MEETING_GOVERNANCE_ENTITY_NAME,
    type MeetingTypeExtensionMetadataRow,
    SanitizeCallerErrorMessage,
    StripDiagnosticSql,
    TASKS_MEETING_ATTENDEES_ENTITY_NAME,
    TASKS_MEETING_LINKS_ENTITY_NAME,
    TASKS_MEETING_TYPES_ENTITY_NAME,
    TASKS_MEETINGS_ENTITY_NAME,
} from '@mj-biz-apps/committees-core';
import {
    mjBizAppsTasksMeetingEntity,
    mjBizAppsTasksMeetingLinkEntity,
} from '@mj-biz-apps/tasks-entities';
import { MeetingGovernanceEntityServer } from '../../MeetingGovernanceEntityServer.js';
import { MeetingGovernanceCorrelationService } from '../MeetingGovernanceCorrelationService.js';
import {
    IsAuthorizedCorrelationGovernanceSave,
    IsInActiveMeetingCorrelation,
} from '../MeetingLockSupport.js';

const MEETING_ID = '1111aBcD-1111-4111-8111-1111eFaB1111';
const OTHER_MEETING_ID = '1111aBcD-1111-4111-8111-1111eFaB9999';
const COMMITTEE_ID_A = '2222aBcD-2222-4222-8222-2222cDeF2222';
const COMMITTEE_ID_B = '3333DeFa-3333-4333-8333-3333aBcD3333';
const GOVERNANCE_ID = '4444aBcD-4444-4444-8444-4444eFaB4444';
const LINK_ID = '5555aBcD-5555-4555-8555-5555cDeF5555';
const LINK_ID_2 = '5555aBcD-5555-4555-8555-5555cDeF5556';
const COMMITTEES_ENT_ID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';
const MEETINGS_ENT_ID = '6666aBcD-6666-4666-8666-6666eFaB6666';
const GOV_ENT_ID = '51239E59-38B2-4229-B664-7374F464CF69';
const TYPES_ENT_ID = '9999aBcD-9999-4999-8999-9999eFaB9999';
const LINKS_ENT_ID = 'BBBBaBcD-BBBB-4BBB-8BBB-BBBBeFaBBBBB';
const ISA_CHILD_ENT_ID = 'AAAAaBcD-AAAA-4AAA-8AAA-AAAAeFaBAAAA';
const ISA_CHILD_ENT_NAME = 'Custom: Board Review Meetings';
const ISA_CHILD_PK_NAME = 'MeetingID';
const OTHER_TYPE_ID = '7777aBcD-7777-4777-8777-7777cDeF7777';
const ORGANIZER_PERSON_ID = 'DDDDaBcD-DDDD-4DDD-8DDD-DDDDeFaBDDDD';
const OTHER_PERSON_ID = 'EEEEaBcD-EEEE-4EEE-8EEE-EEEEeFaBEEEE';
const CALLER_USER = new UserInfo(undefined, { ID: '8888aBcD-8888-4888-8888-8888eFaB8888', Name: 'Governance Chair' });
const SYSTEM_USER = new UserInfo(undefined, { ID: 'CCCCaBcD-CCCC-4CCC-8CCC-CCCCeFaBCCCC', Name: 'System' });

interface StoredMeetingRow {
    ID: string;
    TypeID: string | null;
    OrganizerPersonID: string | null;
}

interface StoredGovernanceRow {
    ID: string;
    MeetingID: string;
    CommitteeID: string;
    QuorumRequired: number | null;
    QuorumMet: boolean | null;
    HasExecutiveSession: boolean;
    PredictedQuorumRiskProbability?: number | null;
    PredictedQuorumRiskBand?: string | null;
    PredictedQuorumRiskScoredAt?: Date | null;
}

interface StoredLinkRow {
    ID: string;
    MeetingID: string;
    EntityID: string;
    RecordID: string | null;
    VisibleToCaller: boolean;
}

interface StoredAttendeeRow {
    ID: string;
    MeetingID: string;
    PersonID: string | null;
    Role: string;
}

interface StatefulDb {
    meetings: StoredMeetingRow[];
    committees: string[];
    governances: StoredGovernanceRow[];
    links: StoredLinkRow[];
    attendees: StoredAttendeeRow[];
    meetingTypes: MeetingTypeExtensionMetadataRow[];
    isaChildMeetingIDs: string[];
}

interface TransactionOverlay {
    governances: Map<string, StoredGovernanceRow>;
    links: Map<string, StoredLinkRow>;
    meetings: Map<string, StoredMeetingRow>;
}

class SharedLockBroker {
    private readonly chains = new Map<string, Promise<void>>();
    private readonly owners = new Map<string, object>();
    public MaxConcurrentPerResource = 0;
    private readonly activeCount = new Map<string, number>();

    public async acquire(resource: string, owner: object): Promise<() => void> {
        if (this.owners.get(resource) === owner) {
            return () => undefined;
        }
        const prev = this.chains.get(resource) ?? Promise.resolve();
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const tail = prev.then(() => gate, () => gate);
        this.chains.set(resource, tail);
        await prev;

        this.owners.set(resource, owner);
        const nextActive = (this.activeCount.get(resource) ?? 0) + 1;
        this.activeCount.set(resource, nextActive);
        if (nextActive > this.MaxConcurrentPerResource) {
            this.MaxConcurrentPerResource = nextActive;
        }

        return () => {
            if (this.owners.get(resource) === owner) {
                this.owners.delete(resource);
            }
            this.activeCount.set(resource, Math.max(0, (this.activeCount.get(resource) ?? 1) - 1));
            release();
            if (this.chains.get(resource) === tail) {
                this.chains.delete(resource);
            }
        };
    }
}

function makeEntityInfo(
    id: string,
    name: string,
    options?: {
        fields?: Array<string | { name: string; type: string; pk?: boolean }>;
        childEntities?: EntityInfo[];
    }
): EntityInfo {
    const info = new EntityInfo();
    info.ID = id;
    info.Name = name;
    info.AllowCreateAPI = true;
    info.AllowUpdateAPI = true;
    info.AllowDeleteAPI = true;
    info.IncludeInAPI = true;
    info.spUpdateGenerated = true;
    for (const def of options?.fields ?? []) {
        const fieldName = typeof def === 'string' ? def : def.name;
        const fieldType = typeof def === 'string' ? 'nvarchar' : def.type;
        const isPk = typeof def === 'string' ? fieldName === 'ID' : (def.pk ?? fieldName === 'ID');
        info.Fields.push(
            new EntityFieldInfo({
                Name: fieldName,
                DisplayName: fieldName,
                Type: fieldType,
                AllowsNull: !isPk && fieldName !== 'MeetingID' && fieldName !== 'CommitteeID',
                IsPrimaryKey: isPk,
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

function makeEntityResult(
    message: string,
    options?: {
        completeMessage?: string;
        error?: Record<string, unknown>;
        errors?: Array<ValidationErrorInfo | Record<string, unknown>>;
    }
): BaseEntityResult {
    const result = new BaseEntityResult();
    result.Success = false;
    result.Message = message;
    if (options?.error) result.Error = options.error;
    if (options?.errors) result.Errors = options.errors as ValidationErrorInfo[];
    if (options?.completeMessage !== undefined) {
        vi.spyOn(result, 'CompleteMessage', 'get').mockReturnValue(options.completeMessage);
    }
    return result;
}

function defaultEntities(options?: { includeExtensionEntityField?: boolean; includeISAChild?: boolean; omitMeetingsEntity?: boolean }): EntityInfo[] {
    const isaChild = makeEntityInfo(ISA_CHILD_ENT_ID, ISA_CHILD_ENT_NAME, {
        fields: [{ name: ISA_CHILD_PK_NAME, type: 'uniqueidentifier', pk: true }],
    });
    const list: EntityInfo[] = [
        makeEntityInfo(COMMITTEES_ENT_ID, COMMITTEES_ENTITY_NAME, { fields: ['ID'] }),
        makeEntityInfo(GOV_ENT_ID, MEETING_GOVERNANCE_ENTITY_NAME, {
            fields: [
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
            ],
        }),
        makeEntityInfo(TYPES_ENT_ID, TASKS_MEETING_TYPES_ENTITY_NAME, {
            fields: (options?.includeExtensionEntityField ?? true)
                ? ['ID', 'Code', 'Name', 'IsActive', 'ExtensionEntity']
                : ['ID', 'Code', 'Name', 'IsActive'],
        }),
        makeEntityInfo(LINKS_ENT_ID, TASKS_MEETING_LINKS_ENTITY_NAME, {
            fields: ['ID', 'MeetingID', 'EntityID', 'RecordID'],
        }),
    ];
    if (!options?.omitMeetingsEntity) {
        list.push(
            makeEntityInfo(MEETINGS_ENT_ID, TASKS_MEETINGS_ENTITY_NAME, {
                fields: [
                    { name: 'ID', type: 'uniqueidentifier' },
                    { name: 'TypeID', type: 'uniqueidentifier' },
                    { name: 'OrganizerPersonID', type: 'uniqueidentifier' },
                ],
                childEntities: options?.includeISAChild ? [isaChild] : [],
            })
        );
    }
    if (options?.includeISAChild) {
        list.push(isaChild);
    }
    return list;
}

function makeDefaultDb(overrides?: Partial<StatefulDb>): StatefulDb {
    return {
        meetings: [{ ID: MEETING_ID.toLowerCase(), TypeID: null, OrganizerPersonID: ORGANIZER_PERSON_ID.toLowerCase() }],
        committees: [COMMITTEE_ID_A.toLowerCase(), COMMITTEE_ID_B.toLowerCase()],
        governances: [],
        links: [],
        attendees: [{ ID: 'aaaa0000-0000-4000-8000-000000000001', MeetingID: MEETING_ID.toLowerCase(), PersonID: ORGANIZER_PERSON_ID.toLowerCase(), Role: 'Organizer' }],
        meetingTypes: [
            {
                ID: COMMITTEE_MEETING_TYPE_ID.toLowerCase(),
                Code: COMMITTEE_MEETING_TYPE_CODE,
                Name: COMMITTEE_MEETING_TYPE_NAME,
                IsActive: true,
                ExtensionEntity: null,
            },
        ],
        isaChildMeetingIDs: [],
        ...overrides,
    };
}

interface SqlNumberRow { Result: number }
interface SqlStringRow { Result: string | null }

interface ProviderHooks {
    platform?: DatabasePlatform;
    entities?: EntityInfo[];
    db?: StatefulDb;
    lockBroker?: SharedLockBroker;
    sqlServerLockResult?: number;
    postgresInitialLockTimeout?: string;
    postgresLockThrows?: Error;
    createIndependentThrows?: Error;
    beginThrows?: Error;
    onCommit?: (provider: StatefulTestDatabaseProvider) => void;
    onGovernanceLoad?: (id: string) => void;
    onGovernanceSave?: (gov: MeetingGovernanceEntityServer, options: EntitySaveOptions | undefined, db: StatefulDb) => Promise<boolean> | boolean;
    onLinkLoad?: (link: mjBizAppsTasksMeetingLinkEntity, id: string, db: StatefulDb) => void;
    onLinkSave?: (link: mjBizAppsTasksMeetingLinkEntity, options: EntitySaveOptions | undefined, db: StatefulDb) => Promise<boolean> | boolean;
    onMeetingSave?: (meeting: mjBizAppsTasksMeetingEntity, options: EntitySaveOptions | undefined, db: StatefulDb) => Promise<boolean> | boolean;
    omitMeetingTypeIdInPreload?: boolean;
    dropMeetingTypeIdOnSave?: boolean;
    failAttendeeQuery?: boolean;
    failOnSystemLinkQueryNumber?: number;
    returnNullForEntity?: string;
}

interface SharedProviderMetrics {
    ExecutedSQL: string[];
    RecordedGovSaveOptions: Array<EntitySaveOptions | undefined>;
    RecordedLinkSaveOptions: Array<EntitySaveOptions | undefined>;
    RecordedMeetingSaveOptions: Array<EntitySaveOptions | undefined>;
    IndependentInstancesCreated: number;
    IndependentInstancesReleased: number;
    BeginCalls: number;
    CommitCalls: number;
    RollbackCalls: number;
    PreloadCalls: number;
    SystemLinkQueryCount: number;
}

function makeMetrics(): SharedProviderMetrics {
    return {
        ExecutedSQL: [],
        RecordedGovSaveOptions: [],
        RecordedLinkSaveOptions: [],
        RecordedMeetingSaveOptions: [],
        IndependentInstancesCreated: 0,
        IndependentInstancesReleased: 0,
        BeginCalls: 0,
        CommitCalls: 0,
        RollbackCalls: 0,
        PreloadCalls: 0,
        SystemLinkQueryCount: 0,
    };
}

/**
 * Stateful transactional `DatabaseProviderBase` double exercising REAL `BaseEntity.Save()`
 * (via `provider.Save`) and REAL `MeetingGovernanceEntityServer` subclass logic, per-instance
 * overlays, user-sensitive `RunView` / `Load`, and post-commit hooks (M-08, L-02).
 */
class StatefulTestDatabaseProvider extends DatabaseProviderBase implements IEntityDataProvider {
    public readonly DB: StatefulDb;
    public readonly Metrics: SharedProviderMetrics;

    private readonly platform: DatabasePlatform;
    private readonly entities: EntityInfo[];
    private readonly hooks: ProviderHooks;
    private txDepth = 0;
    private overlay: TransactionOverlay | null = null;
    private activeLockReleases: Array<() => void> = [];

    constructor(hooks: ProviderHooks = {}, metrics?: SharedProviderMetrics) {
        super();
        this.hooks = hooks;
        this.platform = hooks.platform ?? 'sqlserver';
        this.entities = hooks.entities ?? defaultEntities();
        this.DB = hooks.db ?? makeDefaultDb();
        this.Metrics = metrics ?? makeMetrics();
    }

    public override get PlatformKey(): DatabasePlatform { return this.platform; }
    public override get Entities(): EntityInfo[] { return this.entities; }
    public override get CurrentUser(): UserInfo { return CALLER_USER; }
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

    public override async CreateIndependentInstance(): Promise<DatabaseProviderBase> {
        if (this.hooks.createIndependentThrows) throw this.hooks.createIndependentThrows;
        this.Metrics.IndependentInstancesCreated++;
        return new StatefulTestDatabaseProvider({ ...this.hooks, db: this.DB, entities: this.entities }, this.Metrics);
    }

    public override async ReleaseIndependentInstance(): Promise<void> {
        this.Metrics.IndependentInstancesReleased++;
        this.releaseAllLocks();
    }

    public openUnrelatedTransaction<T>(fn: () => Promise<T>): Promise<T> {
        this.txDepth++;
        return (async () => {
            try { return await fn(); }
            finally { this.txDepth = Math.max(0, this.txDepth - 1); }
        })();
    }

    public override EntityByName(name: string): EntityInfo {
        const found = this.entities.find((e) => e.Name.toLowerCase() === name.toLowerCase());
        if (!found) throw new Error(`Entity '${name}' not found`);
        return found;
    }

    public override async BeginTransaction(): Promise<void> {
        this.Metrics.BeginCalls++;
        if (this.hooks.beginThrows) throw this.hooks.beginThrows;
        if (this.txDepth === 0) {
            this.overlay = { governances: new Map(), links: new Map(), meetings: new Map() };
        }
        this.txDepth++;
    }

    public override async CommitTransaction(): Promise<void> {
        this.Metrics.CommitCalls++;
        this.txDepth = Math.max(0, this.txDepth - 1);
        if (this.txDepth === 0 && this.overlay) {
            for (const row of this.overlay.governances.values()) {
                const idx = this.DB.governances.findIndex((g) => g.ID.toLowerCase() === row.ID.toLowerCase());
                if (idx >= 0) this.DB.governances[idx] = { ...row };
                else this.DB.governances.push({ ...row });
            }
            for (const row of this.overlay.links.values()) {
                const idx = this.DB.links.findIndex((l) => l.ID.toLowerCase() === row.ID.toLowerCase());
                if (idx >= 0) this.DB.links[idx] = { ...row };
                else this.DB.links.push({ ...row });
            }
            for (const row of this.overlay.meetings.values()) {
                const idx = this.DB.meetings.findIndex((m) => m.ID.toLowerCase() === row.ID.toLowerCase());
                if (idx >= 0) this.DB.meetings[idx] = { ...row };
                else this.DB.meetings.push({ ...row });
            }
            this.overlay = null;
            this.releaseAllLocks();
            // Simulate MJ Core awaiting post-commit callbacks inside CommitTransaction() (M-01)!
            this.hooks.onCommit?.(this);
        }
    }

    public override async RollbackTransaction(): Promise<void> {
        this.Metrics.RollbackCalls++;
        this.txDepth = Math.max(0, this.txDepth - 1);
        if (this.txDepth === 0) {
            this.overlay = null;
            this.releaseAllLocks();
        }
    }

    private releaseAllLocks(): void {
        while (this.activeLockReleases.length > 0) this.activeLockReleases.pop()?.();
    }

    private effectiveGovernances(): StoredGovernanceRow[] {
        const merged = new Map<string, StoredGovernanceRow>(this.DB.governances.map((g) => [g.ID.toLowerCase(), { ...g }]));
        if (this.overlay) for (const [k, v] of this.overlay.governances) merged.set(k, { ...v });
        return [...merged.values()];
    }

    private effectiveLinks(): StoredLinkRow[] {
        const merged = new Map<string, StoredLinkRow>(this.DB.links.map((l) => [l.ID.toLowerCase(), { ...l }]));
        if (this.overlay) for (const [k, v] of this.overlay.links) merged.set(k, { ...v });
        return [...merged.values()];
    }

    private effectiveMeetings(): StoredMeetingRow[] {
        const merged = new Map<string, StoredMeetingRow>(this.DB.meetings.map((m) => [m.ID.toLowerCase(), { ...m }]));
        if (this.overlay) for (const [k, v] of this.overlay.meetings) merged.set(k, { ...v });
        return [...merged.values()];
    }

    public override async ExecuteSQL<T = Record<string, unknown>>(
        sql?: string,
        _parameters?: unknown[],
        _options?: ExecuteSQLOptions,
        _contextUser?: UserInfo
    ): Promise<Array<T>> {
        const text = sql ?? '';
        this.Metrics.ExecutedSQL.push(text);
        if (text.includes('sp_getapplock')) {
            const m = /@Resource\s*=\s*N'([^']+)'/.exec(text);
            if (this.hooks.lockBroker && m) {
                this.activeLockReleases.push(await this.hooks.lockBroker.acquire(m[1], this));
            }
            return [{ Result: this.hooks.sqlServerLockResult ?? 0 } as T];
        }
        if (text.includes("current_setting('lock_timeout'")) {
            return [{ Result: this.hooks.postgresInitialLockTimeout ?? '0' } as T];
        }
        if (text.includes('pg_advisory_xact_lock')) {
            if (this.hooks.postgresLockThrows) throw this.hooks.postgresLockThrows;
            const m = /hashtextextended\('([^']+)'/.exec(text);
            if (this.hooks.lockBroker && m) {
                this.activeLockReleases.push(await this.hooks.lockBroker.acquire(m[1], this));
            }
            return [{ Result: 0 } as T];
        }
        return [{ Result: 'ok' } as T];
    }

    public override async Save(entity: BaseEntity, _user: UserInfo, options: EntitySaveOptions): Promise<Record<string, unknown>> {
        if (entity instanceof MeetingGovernanceEntityServer) {
            this.Metrics.RecordedGovSaveOptions.push(options);
            if (this.hooks.onGovernanceSave) {
                const ok = await this.hooks.onGovernanceSave(entity, options, this.DB);
                if (!ok) {
                    throw new Error('Governance provider save rejected');
                }
            }
            const existing = this.effectiveGovernances().find((g) => g.ID.toLowerCase() === (entity.ID || GOVERNANCE_ID).toLowerCase());
            let row: StoredGovernanceRow;
            if (entity.IsSaved && !options.IgnoreDirtyState && existing) {
                // Realistic MJ delta-update: only fields with field.Dirty === true are persisted!
                row = { ...existing };
                if (entity.GetFieldByName('QuorumRequired')?.Dirty) row.QuorumRequired = entity.QuorumRequired ?? null;
                if (entity.GetFieldByName('QuorumMet')?.Dirty) row.QuorumMet = entity.QuorumMet ?? null;
                if (entity.GetFieldByName('HasExecutiveSession')?.Dirty) row.HasExecutiveSession = entity.HasExecutiveSession ?? false;
            } else {
                row = {
                    ID: (entity.ID || GOVERNANCE_ID).toLowerCase(),
                    MeetingID: entity.MeetingID,
                    CommitteeID: entity.CommitteeID,
                    QuorumRequired: entity.QuorumRequired ?? null,
                    QuorumMet: entity.QuorumMet ?? null,
                    HasExecutiveSession: entity.HasExecutiveSession ?? false,
                };
            }
            if (this.overlay) this.overlay.governances.set(row.ID, row);
            return { ...row };
        }
        return {};
    }

    public override GetEntityObject<T extends BaseEntity>(entityName: string, contextUser?: UserInfo): Promise<T>;
    public override GetEntityObject<T extends BaseEntity>(entityName: string, options: GetEntityObjectOptions, contextUser?: UserInfo): Promise<T>;
    public override GetEntityObject<T extends BaseEntity>(entityName: string, loadKey: CompositeKey, contextUser?: UserInfo): Promise<T>;
    public override async GetEntityObject<T extends BaseEntity>(
        entityName: string,
        _second?: UserInfo | GetEntityObjectOptions | CompositeKey,
        _third?: UserInfo
    ): Promise<T> {
        let entity: BaseEntity | null = null;
        if (this.hooks.returnNullForEntity === entityName) entity = null;
        else if (entityName === MEETING_GOVERNANCE_ENTITY_NAME) entity = this.buildGovernanceEntity();
        else if (entityName === TASKS_MEETING_LINKS_ENTITY_NAME) entity = this.buildLinkEntity();
        else if (entityName === TASKS_MEETINGS_ENTITY_NAME) entity = this.buildMeetingEntity();
        else throw new Error(`Unexpected entity '${entityName}'`);
        return entity as T;
    }

    private buildGovernanceEntity(): MeetingGovernanceEntityServer {
        const info = this.EntityByName(MEETING_GOVERNANCE_ENTITY_NAME);
        const entity = new MeetingGovernanceEntityServer(info);
        entity.ContextCurrentUser = CALLER_USER;
        vi.spyOn(entity, 'ProviderToUse', 'get').mockReturnValue(this);
        vi.spyOn(entity, 'CheckPermissions').mockReturnValue(true);

        const origNewRecord = entity.NewRecord.bind(entity);
        vi.spyOn(entity, 'NewRecord').mockImplementation(() => {
            const ok = origNewRecord();
            entity.ID = GOVERNANCE_ID.toLowerCase();
            return ok;
        });
        vi.spyOn(entity, 'Load').mockImplementation(async (id: string) => {
            this.hooks.onGovernanceLoad?.(id);
            const found = this.effectiveGovernances().find((g) => g.ID.toLowerCase() === id.toLowerCase());
            if (!found) return false;
            await entity.LoadFromData({ ...found });
            return true;
        });
        return entity;
    }

    private buildLinkEntity(): mjBizAppsTasksMeetingLinkEntity {
        const info = this.EntityByName(TASKS_MEETING_LINKS_ENTITY_NAME);
        const entity = new mjBizAppsTasksMeetingLinkEntity(info);
        vi.spyOn(entity, 'NewRecord').mockImplementation(() => {
            entity.ID = LINK_ID.toLowerCase();
            return true;
        });
        vi.spyOn(entity, 'Load').mockImplementation(async (id: string) => {
            // Respect VisibleToCaller on caller-scoped loads (L-02)!
            const found = this.effectiveLinks().find((l) => l.ID.toLowerCase() === id.toLowerCase() && l.VisibleToCaller);
            if (!found) {
                this.hooks.onLinkLoad?.(entity, id, this.DB);
                return false;
            }
            entity.ID = found.ID;
            entity.MeetingID = found.MeetingID;
            entity.EntityID = found.EntityID;
            entity.RecordID = found.RecordID ?? '';
            this.hooks.onLinkLoad?.(entity, id, this.DB);
            return true;
        });
        vi.spyOn(entity, 'Save').mockImplementation(async (options?: EntitySaveOptions) => {
            this.Metrics.RecordedLinkSaveOptions.push(options);
            if (this.hooks.onLinkSave) {
                const ok = await this.hooks.onLinkSave(entity, options, this.DB);
                if (!ok) return false;
            }
            const row: StoredLinkRow = {
                ID: (entity.ID || LINK_ID).toLowerCase(),
                MeetingID: entity.MeetingID ?? '',
                EntityID: entity.EntityID,
                RecordID: entity.RecordID,
                VisibleToCaller: true,
            };
            if (this.overlay) this.overlay.links.set(row.ID, row);
            return true;
        });
        return entity;
    }

    private buildMeetingEntity(): mjBizAppsTasksMeetingEntity {
        const info = this.EntityByName(TASKS_MEETINGS_ENTITY_NAME);
        const entity = new mjBizAppsTasksMeetingEntity(info);
        vi.spyOn(entity, 'Load').mockImplementation(async (id: string) => {
            const found = this.effectiveMeetings().find((m) => m.ID.toLowerCase() === id.toLowerCase());
            if (!found) return false;
            entity.ID = found.ID;
            entity.TypeID = found.TypeID;
            entity.OrganizerPersonID = found.OrganizerPersonID ?? '';
            return true;
        });
        vi.spyOn(entity, 'Save').mockImplementation(async (options?: EntitySaveOptions) => {
            this.Metrics.RecordedMeetingSaveOptions.push(options);
            if (this.hooks.onMeetingSave) {
                const ok = await this.hooks.onMeetingSave(entity, options, this.DB);
                if (!ok) return false;
            }
            const existing = this.effectiveMeetings().find((m) => m.ID.toLowerCase() === entity.ID.toLowerCase());
            if (existing && this.overlay && !this.hooks.dropMeetingTypeIdOnSave) {
                this.overlay.meetings.set(existing.ID.toLowerCase(), { ...existing, TypeID: entity.TypeID });
            }
            return true;
        });
        return entity;
    }

    public executeRunView<T>(params: RunViewParams, contextUser?: UserInfo): RunViewResult<T> {
        const isSystem = contextUser === SYSTEM_USER;
        const filterText = typeof params.ExtraFilter === 'string' ? params.ExtraFilter : '';

        if (params.EntityName === TASKS_MEETINGS_ENTITY_NAME) {
            this.Metrics.PreloadCalls++;
            const idMatch = /ID\s*=\s*'([^']+)'/i.exec(filterText);
            const targetId = idMatch ? idMatch[1].toLowerCase() : null;
            const rows = this.effectiveMeetings()
                .filter((m) => !targetId || m.ID.toLowerCase() === targetId)
                .map((m) => (this.hooks.omitMeetingTypeIdInPreload && !isSystem ? { ID: m.ID } : { ID: m.ID, TypeID: m.TypeID }));
            return this.okView<T>(rows);
        }
        if (params.EntityName === COMMITTEES_ENTITY_NAME) {
            const idMatch = /ID\s*=\s*'([^']+)'/i.exec(filterText);
            const id = idMatch ? idMatch[1].toLowerCase() : '';
            return this.okView<T>(this.DB.committees.includes(id) ? [{ ID: id }] : []);
        }
        if (params.EntityName === TASKS_MEETING_TYPES_ENTITY_NAME) {
            return this.okView<T>(this.DB.meetingTypes.map((t) => ({ ...t })));
        }
        if (params.EntityName === MEETING_GOVERNANCE_ENTITY_NAME) {
            const mtgMatch = /MeetingID\s*=\s*'([^']+)'/i.exec(filterText);
            const idMatch = /\bID\s*=\s*'([^']+)'/i.exec(filterText);
            const rows = this.effectiveGovernances()
                .filter((g) => (!mtgMatch || g.MeetingID.toLowerCase() === mtgMatch[1].toLowerCase()) && (!idMatch || g.ID.toLowerCase() === idMatch[1].toLowerCase()))
                .map((g) => ({ ...g }));
            return this.okView<T>(rows);
        }
        if (params.EntityName === TASKS_MEETING_LINKS_ENTITY_NAME) {
            if (isSystem) {
                this.Metrics.SystemLinkQueryCount++;
                if (this.hooks.failOnSystemLinkQueryNumber === this.Metrics.SystemLinkQueryCount) {
                    return this.errView<T>('Pre-commit link query failed\nQuery: SELECT Secret FROM dbo.Links');
                }
            }
            const mtgMatch = /MeetingID\s*=\s*'([^']+)'/i.exec(filterText);
            const entMatch = /EntityID\s*=\s*'([^']+)'/i.exec(filterText);
            const filtered = this.effectiveLinks().filter(
                (l) =>
                    (isSystem || l.VisibleToCaller) &&
                    (!mtgMatch || l.MeetingID.toLowerCase() === mtgMatch[1].toLowerCase()) &&
                    (!entMatch || l.EntityID.toLowerCase() === entMatch[1].toLowerCase())
            );
            const maxRows = params.MaxRows ?? filtered.length;
            const sliced = filtered.slice(0, maxRows).map((l) => ({ ID: l.ID, RecordID: l.RecordID }));
            return {
                Success: true, Results: sliced as T[], UserViewRunID: '', RowCount: sliced.length, TotalRowCount: filtered.length, ExecutionTime: 1, ErrorMessage: '',
            };
        }
        if (params.EntityName === TASKS_MEETING_ATTENDEES_ENTITY_NAME) {
            if (this.hooks.failAttendeeQuery) return this.errView<T>('Attendee verification query failed');
            const mtgMatch = /MeetingID\s*=\s*'([^']+)'/i.exec(filterText);
            const rows = this.DB.attendees
                .filter((a) => a.Role === 'Organizer' && (!mtgMatch || a.MeetingID.toLowerCase() === mtgMatch[1].toLowerCase()))
                .map((a) => ({ ID: a.ID, PersonID: a.PersonID }));
            return this.okView<T>(rows);
        }
        if (params.EntityName === ISA_CHILD_ENT_NAME) {
            // User-sensitive RLS mock: ONLY SystemUser sees the hidden IS-A child row (L-02)!
            if (!isSystem) return this.okView<T>([]);
            const pkRegex = new RegExp(`${ISA_CHILD_PK_NAME}\\s*=\\s*'([^']+)'`, 'i');
            const match = pkRegex.exec(filterText);
            const id = match ? match[1].toLowerCase() : '';
            return this.okView<T>(this.DB.isaChildMeetingIDs.includes(id) ? [{ [ISA_CHILD_PK_NAME]: id }] : []);
        }
        return this.okView<T>([]);
    }

    private okView<T>(rows: object[]): RunViewResult<T> {
        return { Success: true, Results: rows as T[], UserViewRunID: '', RowCount: rows.length, TotalRowCount: rows.length, ExecutionTime: 1, ErrorMessage: '' };
    }
    private errView<T>(errorMessage: string): RunViewResult<T> {
        return { Success: false, Results: [], UserViewRunID: '', RowCount: 0, TotalRowCount: 0, ExecutionTime: 1, ErrorMessage: errorMessage };
    }

    protected override async GetCurrentUser(): Promise<UserInfo> { return CALLER_USER; }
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
    protected override async InternalRunView<T = Record<string, unknown>>(params: RunViewParams, contextUser?: UserInfo): Promise<RunViewResult<T>> { return this.executeRunView<T>(params, contextUser); }
    protected override async InternalRunViews<T = Record<string, unknown>>(params: RunViewParams[], contextUser?: UserInfo): Promise<RunViewResult<T>[]> { return params.map((p) => this.executeRunView<T>(p, contextUser)); }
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

class NetworkTestProvider extends ProviderBase {
    public override get Entities(): EntityInfo[] { return defaultEntities(); }
    public override get CurrentUser(): UserInfo { return CALLER_USER; }
    public override get ProviderType(): ProviderType { return ProviderType.Network; }
    public override get DatabaseConnection(): object { return {}; }
    public override get InstanceConnectionString(): string { return ''; }
    protected override get AllowRefresh(): boolean { return false; }
    protected override get Metadata(): IMetadataProvider { return this; }
    public override get LocalStorageProvider(): ILocalStorageProvider { throw new Error('Not used'); }
    public override EntityByName(name: string): EntityInfo {
        const found = this.Entities.find((e) => e.Name.toLowerCase() === name.toLowerCase());
        if (!found) throw new Error(`Entity '${name}' not found`);
        return found;
    }
    protected override async GetCurrentUser(): Promise<UserInfo> { return CALLER_USER; }
    protected override async InternalGetEntityRecordName(): Promise<string> { return ''; }
    protected override async InternalGetEntityRecordNames(): Promise<EntityRecordNameResult[]> { return []; }
    public override async GetRecordFavoriteStatus(): Promise<boolean> { return false; }
    public override async SetRecordFavoriteStatus(): Promise<void> {}
    protected override async InternalRunView<T>(): Promise<RunViewResult<T>> { return { Success: true, Results: [], UserViewRunID: '', RowCount: 0, TotalRowCount: 0, ExecutionTime: 1, ErrorMessage: '' }; }
    protected override async InternalRunViews<T>(params: RunViewParams[]): Promise<RunViewResult<T>[]> { return params.map(() => ({ Success: true, Results: [], UserViewRunID: '', RowCount: 0, TotalRowCount: 0, ExecutionTime: 1, ErrorMessage: '' })); }
    protected override async InternalRunQuery(): Promise<RunQueryResult> { throw new Error('Not used'); }
    protected override async InternalRunQueries(): Promise<RunQueryResult[]> { throw new Error('Not used'); }
    protected override async searchEntitiesSemanticPass(): Promise<ScoredCandidate[]> { return []; }
    protected override async InternalExecuteQueryFromSpec(): Promise<RunQueryResult> { throw new Error('Not used'); }
    public override async GetDatasetByName(): Promise<DatasetResultType> { return { DatasetID: '', DatasetName: '', Success: true, Status: 'OK', LatestUpdateDate: new Date(0), Results: [] }; }
    public override async GetDatasetStatusByName(): Promise<DatasetStatusResultType> { return { DatasetID: '', DatasetName: '', Success: true, Status: 'OK', LatestUpdateDate: new Date(0), EntityUpdateDates: [] }; }
    public override async GetRecordDependencies(): Promise<RecordDependency[]> { return []; }
    public override async GetRecordDuplicates(): Promise<PotentialDuplicateResponse> { throw new Error('Not used'); }
    public override async MergeRecords(): Promise<RecordMergeResult> { throw new Error('Not used'); }
    public override async CreateTransactionGroup(): Promise<TransactionGroupBase> { throw new Error('Not used'); }
}

function wireRunView(): void {
    vi.spyOn(UserCache.Instance, 'GetSystemUser').mockReturnValue(SYSTEM_USER);
    vi.spyOn(RunView, 'FromMetadataProvider').mockImplementation((md) => {
        const provider = md instanceof StatefulTestDatabaseProvider ? md : null;
        const rv = new RunView();
        vi.spyOn(rv, 'RunView').mockImplementation(async <T>(p: RunViewParams, user?: UserInfo) => {
            if (!provider) throw new Error('Expected StatefulTestDatabaseProvider');
            return provider.executeRunView<T>(p, user);
        });
        vi.spyOn(rv, 'RunViews').mockImplementation(async <T>(ps: RunViewParams[], user?: UserInfo) => {
            if (!provider) throw new Error('Expected StatefulTestDatabaseProvider');
            return ps.map((p) => provider.executeRunView<T>(p, user));
        });
        return rv;
    });
}

describe('MeetingGovernanceCorrelationService (real BaseEntity + isolated transactions)', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('allocates & releases an independent provider, revokes scope token BEFORE CommitTransaction post-commit callbacks, and runs real MeetingGovernanceEntityServer (H-01, M-01)', async () => {
        wireRunView();
        let activeDuringCommit: boolean | null = null;
        let txReuseDuringCommit: boolean | null = null;
        const provider = new StatefulTestDatabaseProvider({
            sqlServerLockResult: 1,
            onCommit: (iso) => {
                // M-01: Token MUST already be revoked before CommitTransaction runs post-commit callbacks!
                activeDuringCommit = IsInActiveMeetingCorrelation(provider);
                txReuseDuringCommit = IsAuthorizedCorrelationGovernanceSave(iso, MEETING_ID, COMMITTEE_ID_A, CALLER_USER.ID);
            },
        });
        const service = new MeetingGovernanceCorrelationService();

        const result = await service.EnsureMeetingGovernance(
            {
                MeetingID: MEETING_ID,
                CommitteeID: COMMITTEE_ID_A,
                QuorumRequired: 5,
                QuorumMet: true,
                EnsureCommitteeLink: true,
                EnsureCommitteeMeetingType: true,
            },
            CALLER_USER,
            provider
        );

        expect(result.Success).toBe(true);
        expect(result.AtomicTransaction).toBe(true);
        expect(result.GovernanceCreated).toBe(true);
        expect(result.MeetingLinkCreated).toBe(true);
        expect(result.MeetingTypeAssigned).toBe(true);
        expect(activeDuringCommit).toBe(false);
        expect(txReuseDuringCommit).toBe(false);
        expect(provider.Metrics.IndependentInstancesCreated).toBe(1);
        expect(provider.Metrics.IndependentInstancesReleased).toBe(1);
        expect(provider.DB.governances).toHaveLength(1);
        expect(provider.DB.links).toHaveLength(1);
        expect(provider.DB.links[0].RecordID).toBe(COMMITTEE_ID_A.toLowerCase());
        expect(provider.DB.meetings[0].TypeID).toBe(COMMITTEE_MEETING_TYPE_ID.toLowerCase());
    });

    it('persists nullable QuorumMet transitions (null -> false and false -> null) through REAL BaseEntity.Save() via IgnoreDirtyState (H-06, H-07)', async () => {
        wireRunView();
        const db = makeDefaultDb({
            governances: [
                {
                    ID: GOVERNANCE_ID.toLowerCase(),
                    MeetingID: MEETING_ID.toLowerCase(),
                    CommitteeID: COMMITTEE_ID_A.toLowerCase(),
                    QuorumRequired: 5,
                    QuorumMet: null,
                    HasExecutiveSession: false,
                },
            ],
            links: [
                {
                    ID: LINK_ID.toLowerCase(),
                    MeetingID: MEETING_ID.toLowerCase(),
                    EntityID: COMMITTEES_ENT_ID.toLowerCase(),
                    RecordID: COMMITTEE_ID_A.toLowerCase(),
                    VisibleToCaller: true,
                },
            ],
        });
        const provider = new StatefulTestDatabaseProvider({ db });
        const service = new MeetingGovernanceCorrelationService();

        const resFalse = await service.EnsureMeetingGovernance(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, QuorumMet: false },
            CALLER_USER,
            provider
        );
        expect(resFalse.Success).toBe(true);
        expect(resFalse.GovernanceUpdated).toBe(true);
        expect(provider.Metrics.RecordedGovSaveOptions[0]?.IgnoreDirtyState).toBe(true);
        expect(provider.DB.governances[0].QuorumMet).toBe(false);

        const resNull = await service.EnsureMeetingGovernance(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, QuorumMet: null },
            CALLER_USER,
            provider
        );
        expect(resNull.Success).toBe(true);
        expect(resNull.GovernanceUpdated).toBe(true);
        expect(provider.Metrics.RecordedGovSaveOptions[1]?.IgnoreDirtyState).toBe(true);
        expect(provider.DB.governances[0].QuorumMet).toBeNull();

        // H1: Mixed-field update (QuorumRequired: 5 -> 8 AND QuorumMet: null -> false) MUST also set IgnoreDirtyState: true!
        const resMixed = await service.EnsureMeetingGovernance(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, QuorumRequired: 8, QuorumMet: false },
            CALLER_USER,
            provider
        );
        expect(resMixed.Success).toBe(true);
        expect(resMixed.GovernanceUpdated).toBe(true);
        expect(provider.Metrics.RecordedGovSaveOptions[2]?.IgnoreDirtyState).toBe(true);
        expect(provider.DB.governances[0].QuorumRequired).toBe(8);
        expect(provider.DB.governances[0].QuorumMet).toBe(false);

        // H9-02: Reset QuorumMet to null, then update QuorumMet: null -> true with ConcurrencyCheck='enforce'
        // supplies compatible ConcurrencyBaseline so REAL DetectFieldConcurrencyConflicts reports ZERO conflicts!
        expect((await service.EnsureMeetingGovernance({ MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, QuorumMet: null }, CALLER_USER, provider)).Success).toBe(true);
        const resNullToTrue = await service.EnsureMeetingGovernance(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, QuorumMet: true },
            CALLER_USER,
            provider
        );
        expect(resNullToTrue.Success).toBe(true);
        const nullToTrueOpts = provider.Metrics.RecordedGovSaveOptions[4];
        expect(nullToTrueOpts?.ConcurrencyCheck).toBe('enforce');
        expect(nullToTrueOpts?.ConcurrencyBaseline?.['QuorumMet']).toBe(false);
        const realCheck = DetectFieldConcurrencyConflicts(
            provider.EntityByName(MEETING_GOVERNANCE_ENTITY_NAME),
            nullToTrueOpts?.ConcurrencyBaseline ?? {},
            { QuorumMet: true },
            { QuorumMet: null }
        );
        expect(realCheck.ConflictingFields).toEqual([]);
        expect(provider.DB.governances[0].QuorumMet).toBe(true);

        // H9-03 / L10-01: Client ExpectedBaseline carrying QuorumMet=null is REFUSED with exact conflicting field when DB changed to true!
        const staleBaselineRes = await service.EnsureMeetingGovernance(
            {
                MeetingID: MEETING_ID,
                CommitteeID: COMMITTEE_ID_A,
                QuorumRequired: 10,
                QuorumMet: false,
                ExpectedGovernanceID: GOVERNANCE_ID.toLowerCase(),
                ExpectedBaseline: { QuorumMet: null, QuorumRequired: 8 },
            },
            CALLER_USER,
            provider
        );
        expect(staleBaselineRes.Success).toBe(false);
        expect(staleBaselineRes.ErrorMessage).toContain('modified concurrently (QuorumMet)');
        expect(provider.DB.governances[0].QuorumMet).toBe(true);
        expect(provider.DB.governances[0].QuorumRequired).toBe(8);

        // H10-02: ExpectedGovernanceID refuses a replaced governance row AND refuses a deleted governance row (never recreates!)
        const replacedIdRes = await service.EnsureMeetingGovernance(
            {
                MeetingID: MEETING_ID,
                CommitteeID: COMMITTEE_ID_A,
                QuorumMet: false,
                ExpectedGovernanceID: '4444abcd-4444-4444-8444-4444efab9999',
                ExpectedBaseline: { QuorumMet: true },
            },
            CALLER_USER,
            provider
        );
        expect(replacedIdRes.Success).toBe(false);
        expect(replacedIdRes.ErrorMessage).toContain('replaced concurrently');

        const pDeleted = new StatefulTestDatabaseProvider({ db: makeDefaultDb({ governances: [] }) });
        const deletedRes = await service.EnsureMeetingGovernance(
            {
                MeetingID: MEETING_ID,
                CommitteeID: COMMITTEE_ID_A,
                QuorumMet: false,
                ExpectedGovernanceID: GOVERNANCE_ID.toLowerCase(),
                ExpectedBaseline: { QuorumMet: null },
            },
            CALLER_USER,
            pDeleted
        );
        expect(deletedRes.Success).toBe(false);
        expect(deletedRes.ErrorMessage).toContain('no longer exists');
        expect(pDeleted.DB.governances).toHaveLength(0);
    });

    it('pins canonical link ID pre-commit (catching replacement links), catches thrown privileged loads without UUID leaks, and applies duplicate-link policy consistently (H-05, M-04, M-07)', async () => {
        wireRunView();
        const service = new MeetingGovernanceCorrelationService();

        // 1. H-05: Existing canonical link replaced by a DIFFERENT link ID before commit -> aborted & rolled back!
        const pReplaced = new StatefulTestDatabaseProvider({
            db: makeDefaultDb({
                links: [{ ID: LINK_ID.toLowerCase(), MeetingID: MEETING_ID.toLowerCase(), EntityID: COMMITTEES_ENT_ID.toLowerCase(), RecordID: COMMITTEE_ID_A.toLowerCase(), VisibleToCaller: true }],
            }),
            onGovernanceSave: (_gov, _opts, db) => {
                // Simulate external Tasks writer deleting LINK_ID and inserting LINK_ID_2 for the same committee!
                db.links = [{ ID: LINK_ID_2.toLowerCase(), MeetingID: MEETING_ID.toLowerCase(), EntityID: COMMITTEES_ENT_ID.toLowerCase(), RecordID: COMMITTEE_ID_A.toLowerCase(), VisibleToCaller: true }];
                return true;
            },
        });
        const replacedRes = await service.EnsureMeetingGovernance(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, EnsureCommitteeLink: true },
            CALLER_USER,
            pReplaced
        );
        expect(replacedRes.Success).toBe(false);
        expect(replacedRes.ErrorMessage).toContain('replaced concurrently');
        expect(pReplaced.Metrics.RollbackCalls).toBe(1);

        // 2. M-04: Thrown gov.Load(existingId) containing SystemUser-discovered GOVERNANCE_ID -> fixed public message, ZERO UUID leak!
        const pLoadThrows = new StatefulTestDatabaseProvider({
            db: makeDefaultDb({
                governances: [{ ID: GOVERNANCE_ID.toLowerCase(), MeetingID: MEETING_ID.toLowerCase(), CommitteeID: COMMITTEE_ID_A.toLowerCase(), QuorumRequired: 3, QuorumMet: null, HasExecutiveSession: false }],
            }),
            onGovernanceLoad: (id) => {
                throw new Error(`RLS load failed for hidden governance ${id}`);
            },
        });
        const loadThrowRes = await service.EnsureMeetingGovernance(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A },
            CALLER_USER,
            pLoadThrows
        );
        expect(loadThrowRes.Success).toBe(false);
        expect(loadThrowRes.ErrorMessage!.toLowerCase()).not.toContain(GOVERNANCE_ID.toLowerCase());

        // 3. M-07: Ambiguous duplicate links rejected EVEN WHEN EnsureCommitteeLink: false!
        const pDupNoLink = new StatefulTestDatabaseProvider({
            db: makeDefaultDb({
                links: [
                    { ID: LINK_ID.toLowerCase(), MeetingID: MEETING_ID.toLowerCase(), EntityID: COMMITTEES_ENT_ID.toLowerCase(), RecordID: COMMITTEE_ID_A.toLowerCase(), VisibleToCaller: true },
                    { ID: LINK_ID_2.toLowerCase(), MeetingID: MEETING_ID.toLowerCase(), EntityID: COMMITTEES_ENT_ID.toLowerCase(), RecordID: `ID|${COMMITTEE_ID_A}`, VisibleToCaller: true },
                ],
            }),
        });
        const dupNoLinkRes = await service.EnsureMeetingGovernance(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, EnsureCommitteeLink: false },
            CALLER_USER,
            pDupNoLink
        );
        expect(dupNoLinkRes.Success).toBe(false);
        expect(dupNoLinkRes.ErrorMessage).toContain('duplicate committee links');

        // 4. L-02: Targeted pre-commit link query failure (SystemLinkQueryCount === 4: 1=preload, 2=entity pre-write, 3=entity postcheck, 4=correlation pre-commit)
        const pPreCommitFail = new StatefulTestDatabaseProvider({ failOnSystemLinkQueryNumber: 4 });
        const preCommitFailRes = await service.EnsureMeetingGovernance(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A },
            CALLER_USER,
            pPreCommitFail
        );
        expect(preCommitFailRes.Success).toBe(false);
        expect(preCommitFailRes.ErrorMessage).not.toContain('SELECT Secret');
        expect(pPreCommitFail.Metrics.RollbackCalls).toBe(1);
    });

    it('detects RLS-hidden IS-A child via SystemUser using child PK metadata and fails CLOSED when Meetings metadata is missing (M-03, L-02)', async () => {
        wireRunView();
        const service = new MeetingGovernanceCorrelationService();

        // 1. User-sensitive IS-A child exists ONLY for SystemUser (using custom PK MeetingID) -> preserves Meeting.TypeID untouched
        const pIsaHidden = new StatefulTestDatabaseProvider({
            entities: defaultEntities({ includeISAChild: true }),
            db: makeDefaultDb({ isaChildMeetingIDs: [MEETING_ID.toLowerCase()] }),
        });
        const isaRes = await service.EnsureMeetingGovernance(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, EnsureCommitteeMeetingType: true },
            CALLER_USER,
            pIsaHidden
        );
        expect(isaRes.Success).toBe(true);
        expect(isaRes.MeetingTypeAssigned).toBe(false);
        expect(pIsaHidden.DB.meetings[0].TypeID).toBeNull();

        // 2. M-03 / M2: Throwing/unavailable IS-A metadata, unpopulated catalog, and missing child PK all FAIL CLOSED!
        const throwingEntities = defaultEntities({ includeISAChild: false });
        const meetingsMeta = throwingEntities.find((e) => e.Name === TASKS_MEETINGS_ENTITY_NAME)!;
        vi.spyOn(meetingsMeta, 'ChildEntities', 'get').mockImplementation(() => {
            throw new Error('ChildEntities metadata unavailable');
        });
        const pMissingMeta = new StatefulTestDatabaseProvider({ entities: throwingEntities });
        const missingMetaRes = await service.EnsureMeetingGovernance(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, EnsureCommitteeMeetingType: true },
            CALLER_USER,
            pMissingMeta
        );
        expect(missingMetaRes.Success).toBe(false);
        expect(missingMetaRes.ErrorMessage).toContain('Could not verify IS-A subtype state');
        expect(pMissingMeta.DB.meetings[0].TypeID).toBeNull();

        // Child entity without FirstPrimaryKey fails closed (M2)
        const noPkChild = makeEntityInfo(ISA_CHILD_ENT_ID, ISA_CHILD_ENT_NAME, { fields: [] });
        const noPkEntities = defaultEntities({ includeISAChild: false });
        const noPkMeetings = noPkEntities.find((e) => e.Name === TASKS_MEETINGS_ENTITY_NAME)!;
        vi.spyOn(noPkMeetings, 'ChildEntities', 'get').mockReturnValue([noPkChild]);
        const pNoPkChild = new StatefulTestDatabaseProvider({ entities: noPkEntities });
        const noPkRes = await service.EnsureMeetingGovernance(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, EnsureCommitteeMeetingType: true },
            CALLER_USER,
            pNoPkChild
        );
        expect(noPkRes.Success).toBe(false);
        expect(noPkRes.ErrorMessage).toContain('Could not verify IS-A subtype state');

        // M3: Omitted Meeting.TypeID in preload fails closed; silently unpersisted Meeting.TypeID caught pre-commit!
        const pOmitType = new StatefulTestDatabaseProvider({ omitMeetingTypeIdInPreload: true });
        const omitTypeRes = await service.EnsureMeetingGovernance(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, EnsureCommitteeMeetingType: true },
            CALLER_USER,
            pOmitType
        );
        expect(omitTypeRes.Success).toBe(false);
        expect(omitTypeRes.ErrorMessage).toContain('TypeID projection was omitted');

        const pDropType = new StatefulTestDatabaseProvider({ dropMeetingTypeIdOnSave: true });
        const dropTypeRes = await service.EnsureMeetingGovernance(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, EnsureCommitteeMeetingType: true },
            CALLER_USER,
            pDropType
        );
        expect(dropTypeRes.Success).toBe(false);
        expect(dropTypeRes.ErrorMessage).toContain('pre-commit Meeting.TypeID postcondition failed');
        expect(pDropType.Metrics.RollbackCalls).toBe(1);
    });

    it('handles PostgreSQL lock_timeout (5s), 55P03, negative sp_getapplock codes, ambient/reentrant refusals, and multi-provider serialization', async () => {
        wireRunView();
        const service = new MeetingGovernanceCorrelationService();

        const pgProvider = new StatefulTestDatabaseProvider({
            platform: 'postgresql',
            postgresInitialLockTimeout: '5s',
            onMeetingSave: (meeting) => {
                vi.spyOn(meeting, 'LatestResult', 'get').mockReturnValue(makeEntityResult('Optimistic concurrency conflict'));
                return false;
            },
        });
        const rolledBack = await service.EnsureMeetingGovernance(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, EnsureCommitteeLink: true, EnsureCommitteeMeetingType: true },
            CALLER_USER,
            pgProvider
        );
        expect(rolledBack.Success).toBe(false);
        expect(pgProvider.Metrics.RollbackCalls).toBe(1);
        expect(pgProvider.DB.governances).toHaveLength(0);
        expect(pgProvider.Metrics.ExecutedSQL[0]).toContain("current_setting('lock_timeout', true)");
        expect(pgProvider.Metrics.ExecutedSQL[1]).toContain("set_config('lock_timeout', '14000ms', true)");
        expect(pgProvider.Metrics.ExecutedSQL[3]).toContain("set_config('lock_timeout', '5s', true)");

        // PostgreSQL 55P03 lock timeout & SQL Server negative sp_getapplock return code (L2)
        const pgTimeoutErr = Object.assign(new Error('canceling statement due to lock timeout'), { code: '55P03' });
        const pPgTimeout = new StatefulTestDatabaseProvider({
            platform: 'postgresql',
            postgresInitialLockTimeout: '2s',
            postgresLockThrows: pgTimeoutErr,
        });
        const pgTimeoutRes = await service.EnsureMeetingGovernance({ MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A }, CALLER_USER, pPgTimeout);
        expect(pgTimeoutRes.Success).toBe(false);
        expect(pgTimeoutRes.ErrorMessage).toContain('currently being modified by another operation');
        expect(pPgTimeout.Metrics.RollbackCalls).toBe(1);

        const pSqlLockNeg = new StatefulTestDatabaseProvider({ sqlServerLockResult: -1 });
        const sqlNegRes = await service.EnsureMeetingGovernance({ MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A }, CALLER_USER, pSqlLockNeg);
        expect(sqlNegRes.Success).toBe(false);
        expect(sqlNegRes.ErrorMessage).toContain('currently being modified by another operation');

        // Reentrant EnsureMeetingGovernance call inside onGovernanceSave refused cleanly (L2)
        const reentrantResults: Array<Awaited<ReturnType<MeetingGovernanceCorrelationService['EnsureMeetingGovernance']>>> = [];
        const pReentrant = new StatefulTestDatabaseProvider({
            onGovernanceSave: async () => {
                if (reentrantResults.length === 0) {
                    reentrantResults.push(
                        await service.EnsureMeetingGovernance({ MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A }, CALLER_USER, pReentrant)
                    );
                }
                return true;
            },
        });
        expect((await service.EnsureMeetingGovernance({ MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A }, CALLER_USER, pReentrant)).Success).toBe(true);
        expect(reentrantResults).toHaveLength(1);
        expect(reentrantResults[0].Success).toBe(false);
        expect(reentrantResults[0].AtomicTransaction).toBe(false);

        // Ambient transaction refused
        const ambientProvider = new StatefulTestDatabaseProvider();
        const ambientRes = await ambientProvider.openUnrelatedTransaction(() =>
            service.EnsureMeetingGovernance({ MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A }, CALLER_USER, ambientProvider)
        );
        expect(ambientRes.Success).toBe(false);
        expect(ambientRes.AtomicTransaction).toBe(false);

        // Two independent providers serialized via shared DB lock
        const sharedDb = makeDefaultDb();
        const lockBroker = new SharedLockBroker();
        const p1 = new StatefulTestDatabaseProvider({
            db: sharedDb,
            lockBroker,
            onGovernanceSave: async () => {
                await new Promise((r) => setTimeout(r, 20));
                return true;
            },
        });
        const p2 = new StatefulTestDatabaseProvider({ db: sharedDb, lockBroker });
        const [r1, r2] = await Promise.all([
            service.EnsureMeetingGovernance({ MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, QuorumRequired: 4 }, CALLER_USER, p1),
            service.EnsureMeetingGovernance({ MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, QuorumRequired: 6 }, CALLER_USER, p2),
        ]);
        expect(r1.Success).toBe(true);
        expect(r2.Success).toBe(true);
        expect(lockBroker.MaxConcurrentPerResource).toBe(1);
        expect(sharedDb.governances).toHaveLength(1);
    });

    it('normalizes composite & standalone uppercase links, rejects moved links, handles null/network providers, and classifies multi-channel errors with sanitized outputs (H-04, H-05, M-04, M-06)', async () => {
        wireRunView();
        const service = new MeetingGovernanceCorrelationService();

        // Standalone uppercase normalized
        const pUpper = new StatefulTestDatabaseProvider({
            db: makeDefaultDb({
                links: [{ ID: LINK_ID.toLowerCase(), MeetingID: MEETING_ID.toLowerCase(), EntityID: COMMITTEES_ENT_ID.toLowerCase(), RecordID: COMMITTEE_ID_A.toUpperCase(), VisibleToCaller: true }],
            }),
        });
        const upperRes = await service.EnsureMeetingGovernance({ MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, EnsureCommitteeLink: true }, CALLER_USER, pUpper);
        expect(upperRes.Success).toBe(true);
        expect(upperRes.MeetingLinkNormalized).toBe(true);
        expect(pUpper.DB.links[0].RecordID).toBe(COMMITTEE_ID_A.toLowerCase());

        // Moved link rejected before save
        const pMoved = new StatefulTestDatabaseProvider({
            db: makeDefaultDb({
                links: [{ ID: LINK_ID.toLowerCase(), MeetingID: MEETING_ID.toLowerCase(), EntityID: COMMITTEES_ENT_ID.toLowerCase(), RecordID: `ID|${COMMITTEE_ID_A}`, VisibleToCaller: true }],
            }),
            onLinkLoad: (link) => { link.MeetingID = OTHER_MEETING_ID.toLowerCase(); },
        });
        const movedRes = await service.EnsureMeetingGovernance({ MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, EnsureCommitteeLink: true }, CALLER_USER, pMoved);
        expect(movedRes.Success).toBe(false);
        expect(movedRes.ErrorMessage).toContain('identity changed');

        // Null entity & non-DatabaseProviderBase
        const pNull = new StatefulTestDatabaseProvider({ returnNullForEntity: MEETING_GOVERNANCE_ENTITY_NAME });
        expect((await service.EnsureMeetingGovernance({ MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A }, CALLER_USER, pNull)).Success).toBe(false);
        expect((await service.EnsureMeetingGovernance({ MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A }, CALLER_USER, new NetworkTestProvider())).Success).toBe(false);

        // M6: Thrown provider.Save() errors captured BEFORE BaseEntity.Save() collapses them:
        // 1. Generic message with code '23505' retries ONCE and succeeds!
        let attemptCount = 0;
        const pRetry23505 = new StatefulTestDatabaseProvider({
            onGovernanceSave: (_gov, _opts, db) => {
                attemptCount++;
                if (attemptCount === 1) {
                    db.governances.push({
                        ID: GOVERNANCE_ID.toLowerCase(),
                        MeetingID: MEETING_ID.toLowerCase(),
                        CommitteeID: COMMITTEE_ID_A.toLowerCase(),
                        QuorumRequired: 4,
                        QuorumMet: null,
                        HasExecutiveSession: false,
                    });
                    throw Object.assign(new Error('insert failed'), { code: '23505' });
                }
                return true;
            },
        });
        const retryRes = await service.EnsureMeetingGovernance(
            { MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, QuorumRequired: 4 },
            CALLER_USER,
            pRetry23505
        );
        expect(retryRes.Success).toBe(true);
        expect(pRetry23505.Metrics.BeginCalls).toBe(2);

        // 2. Unique-constraint message with nested code '42501' (explicit permission denial) MUST NOT retry!
        const pNestedReject = new StatefulTestDatabaseProvider({
            onGovernanceSave: () => {
                throw Object.assign(new Error('duplicate key value violates unique constraint'), {
                    code: '23505',
                    cause: { innerError: { code: '42501', message: 'insufficient privilege on table' } },
                });
            },
        });
        const nestedRes = await service.EnsureMeetingGovernance({ MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A }, CALLER_USER, pNestedReject);
        expect(nestedRes.Success).toBe(false);
        expect(pNestedReject.Metrics.BeginCalls).toBe(1);

        // Serialized JSON driver object stripped by SanitizeCallerErrorMessage (H-04)
        expect(SanitizeCallerErrorMessage('{"query":"SELECT * FROM secret","parameters":["tok"]}', 'safe fallback')).toBe('safe fallback');
        expect(StripDiagnosticSql('Save failed {"sql":"SELECT 1","parameters":[]}')).toBe('Save failed');

        // Organizer postcondition fails closed on missing OrganizerPersonID
        const pNoOrg = new StatefulTestDatabaseProvider({
            db: makeDefaultDb({ meetings: [{ ID: MEETING_ID.toLowerCase(), TypeID: null, OrganizerPersonID: null }] }),
        });
        expect((await service.EnsureMeetingGovernance({ MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, EnsureCommitteeMeetingType: true }, CALLER_USER, pNoOrg)).Success).toBe(false);

        // Mismatched organizer fails closed
        const pWrongOrg = new StatefulTestDatabaseProvider({
            db: makeDefaultDb({ attendees: [{ ID: 'aaaa0000-0000-4000-8000-000000000001', MeetingID: MEETING_ID.toLowerCase(), PersonID: OTHER_PERSON_ID.toLowerCase(), Role: 'Organizer' }] }),
        });
        expect((await service.EnsureMeetingGovernance({ MeetingID: MEETING_ID, CommitteeID: COMMITTEE_ID_A, EnsureCommitteeMeetingType: true }, CALLER_USER, pWrongOrg)).Success).toBe(false);
    });
});
