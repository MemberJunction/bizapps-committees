import {
    ChangeDetectorRef,
    Directive,
    EventEmitter,
    Input,
    Output,
    inject,
} from '@angular/core';
import {
    CompositeKey,
    LogError,
    RunView,
    type IMetadataProvider,
    type RunViewParams,
} from '@memberjunction/core';
import { UserInfoEngine } from '@memberjunction/core-entities';
import { EscapeSQLString, IsValidUUID, UUIDsEqual } from '@memberjunction/global';
import { ResolvePersonIDForUser, ResolvePersonIDsForUsers } from '@mj-biz-apps/common-entities';
import {
    BaseDashboardPart,
    type CompiledWidgetComponentInstance,
    type DashboardPanel,
    type WidgetDiscoveryMetadata,
} from '@memberjunction/ng-dashboard-viewer';
import { NavigationService } from '@memberjunction/ng-shared';
import type { PrimitiveTone } from '@memberjunction/ui-primitives-core/core';

/** Host contract types derived from `CompiledWidgetComponentInstance['WidgetHostProps']` with strict typing. */
export type CommitteesWidgetHostProps = NonNullable<CompiledWidgetComponentInstance['WidgetHostProps']>;
export type CommitteesWidgetSurface = CommitteesWidgetHostProps['surface'];
export type CommitteesWidgetSizeClass = CommitteesWidgetHostProps['sizeClass'];
export type CommitteesWidgetStandardSizeClass = Extract<
    CommitteesWidgetSizeClass,
    'sm' | 'md' | 'lg' | 'wide' | 'tall'
>;
export type CommitteesWidgetHostContext = CommitteesWidgetHostProps['hostContext'];
export type CommitteesWidgetJsonObject = Parameters<CommitteesWidgetHostProps['onSaveUserSettings']>[0];
export type CommitteesWidgetJsonValue = CommitteesWidgetJsonObject[string];
export type CommitteesWidgetSettingsSchema = NonNullable<CommitteesWidgetHostProps['settingsSchema']>;
export type CommitteesWidgetOpenRecordRequest = Parameters<CommitteesWidgetHostProps['onOpenRecord']>[0];
export type CommitteesWidgetInvokeActionRequest = Parameters<CommitteesWidgetHostProps['onInvokeAction']>[0];
export type CommitteesWidgetInvokeActionResult = Awaited<ReturnType<CommitteesWidgetHostProps['onInvokeAction']>>;
export type CommitteesWidgetNotifyRequest = Parameters<CommitteesWidgetHostProps['onNotify']>[0];

/** Canonical source application identifier for Committees pluggable widgets. */
export const COMMITTEES_SOURCE_APP = 'Committees' as const;

/** Canonical category label for Committees pluggable widgets. */
export const COMMITTEES_WIDGET_CATEGORY = 'Governance' as const;

/** Committees: Committees entity ID used to filter polymorphic `MJ_BizApps_Tasks: Meeting Links`. */
export const COMMITTEES_ENTITY_ID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';

/** Canonical MJ entity names queried by Committees widgets. */
export const ENTITY_COMMITTEES = 'Committees: Committees';
export const ENTITY_TERMS = 'Committees: Terms';
export const ENTITY_MEMBERSHIPS = 'Committees: Memberships';
export const ENTITY_ROLES = 'Committees: Roles';
export const ENTITY_MINUTES = 'Committees: Minutes';
export const ENTITY_MEETING_GOVERNANCES = 'Committees: Meeting Governances';
export const ENTITY_MOTIONS = 'Committees: Motions';
export const ENTITY_PEOPLE = 'MJ_BizApps_Common: People';
export const ENTITY_MEETINGS = 'MJ_BizApps_Tasks: Meetings';
export const ENTITY_MEETING_LINKS = 'MJ_BizApps_Tasks: Meeting Links';
export const ENTITY_MEETING_AGENDA_ITEMS = 'MJ_BizApps_Tasks: Meeting Agenda Items';
export const ENTITY_TASKS = 'MJ_BizApps_Tasks: Tasks';
export const ENTITY_TASK_LINKS = 'MJ_BizApps_Tasks: Task Links';
export const ENTITY_VOTING_ELECTIONS = 'MJ_BizApps_Voting: Elections';

export const DEFAULT_WIDGET_MAX_ITEMS = 6;
export const MAX_WIDGET_ITEMS_CAP = 25;
export const MAX_SCOPED_FETCH_ROWS = 100;
export const IN_CLAUSE_CHUNK_SIZE = 400;

/** Built-in vector icon names supported by `@memberjunction/ui-primitives-core/angular` `<mj-icon>`. */
export type CommitteesPrimitiveIconName =
    | 'circle'
    | 'check'
    | 'info'
    | 'alert-triangle'
    | 'arrow-up'
    | 'arrow-down'
    | 'minus'
    | 'chart-line'
    | 'activity'
    | 'user';

export type CommitteesPrimitiveTone = PrimitiveTone;

/**
 * Extended discovery metadata exposed on compiled Committees `BaseDashboardPart` widgets.
 * Satisfies both MJ Core {@link WidgetDiscoveryMetadata} and the Wave S6 catalog contract.
 */
export interface CommitteesWidgetDiscoveryMetadata extends WidgetDiscoveryMetadata {
    readonly id: string;
    readonly title: string;
    readonly description: string;
    readonly category: typeof COMMITTEES_WIDGET_CATEGORY;
    readonly icon: string;
    readonly kind: 'compiled-angular';
    readonly classRegistrationKey: string;
    readonly supportedSurfaces: readonly CommitteesWidgetSurface[];
    readonly defaultSizeClass: CommitteesWidgetStandardSizeClass;
    readonly defaultSpan: {
        readonly colSpan: number;
        readonly rowSpan: number;
    };
    readonly sourceApp: typeof COMMITTEES_SOURCE_APP;
}

export type CommitteeWidgetScopeFailureReason =
    | 'missing-user'
    | 'absent-scope'
    | 'invalid-committee-id'
    | 'invalid-user-scope'
    | 'invalid-organization-id';

export type CommitteeWidgetScope =
    | {
          readonly Valid: true;
          readonly Kind: 'committee';
          readonly CommitteeId: string;
          readonly CurrentUserId: string;
      }
    | {
          readonly Valid: true;
          readonly Kind: 'user';
          readonly UserId: string;
          readonly CurrentUserId: string;
      }
    | {
          readonly Valid: true;
          readonly Kind: 'organization';
          readonly OrganizationId: string;
          readonly CurrentUserId: string;
      }
    | {
          readonly Valid: false;
          readonly Reason: CommitteeWidgetScopeFailureReason;
      };

export interface CommitteeScopeResolution {
    readonly CommitteeIds: readonly string[];
    readonly CommitteeNamesById: ReadonlyMap<string, string>;
    readonly Failed: boolean;
    readonly ErrorMessage: string | null;
    /** Resolved Person ID when `scope.Kind === 'user'` succeeded. */
    readonly ResolvedPersonId?: string | null;
}

interface RawCommitteeLookupRow {
    readonly ID: string;
    readonly Name: string;
}

interface RawMembershipTermRow {
    readonly TermID: string;
}

interface RawTermParentRow {
    readonly ID: string;
    readonly ParentID: string | null;
}

/** Validates a UUID string using MJ's canonical `IsValidUUID` helper. */
export function IsNonEmptyValidUuid(value: string | null | undefined): value is string {
    return typeof value === 'string' && IsValidUUID(value.trim());
}

/** Quotes a validated UUID string safely for SQL `ExtraFilter` predicates. */
export function QuoteValidatedUuid(id: string): string {
    const trimmed = id.trim();
    if (!IsValidUUID(trimmed)) {
        throw new Error(`Invalid UUID scope identifier: '${id}'`);
    }
    return `'${EscapeSQLString(trimmed)}'`;
}

/** Splits an ID array into bounded chunks for `IN (...)` predicates. */
export function ChunkUuidList(ids: readonly string[], chunkSize: number = IN_CLAUSE_CHUNK_SIZE): string[][] {
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
        if (!IsNonEmptyValidUuid(id)) continue;
        const trimmed = id.trim();
        const lower = trimmed.toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        unique.push(trimmed);
    }
    const chunks: string[][] = [];
    for (let i = 0; i < unique.length; i += chunkSize) {
        chunks.push(unique.slice(i, i + chunkSize));
    }
    return chunks;
}

/** Builds a chunked `field IN (...)` filter array for RLS-safe two-step reads. */
export function BuildUuidInFilters(fieldName: string, ids: readonly string[]): string[] {
    return ChunkUuidList(ids).map(
        (chunk) => `${fieldName} IN (${chunk.map((id) => QuoteValidatedUuid(id)).join(', ')})`,
    );
}

/** Clamps a numeric setting into an integer within `[min, max]`. */
export function ClampBoundedInteger(
    value: CommitteesWidgetJsonValue | undefined,
    fallback: number,
    min: number,
    max: number,
): number {
    if (typeof value === 'number' && Number.isInteger(value)) {
        return Math.max(min, Math.min(max, value));
    }
    return Math.max(min, Math.min(max, Math.floor(fallback)));
}

/** Strips Markdown syntax so widget rows and subtitles never leak raw formatting tokens. */
export function StripWidgetMarkdown(raw: string | null | undefined, maxLength: number = 140): string {
    if (!raw) return '';
    const cleaned = raw
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/`([^`]*)`/g, '$1')
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/^\s{0,3}#{1,6}\s+/gm, '')
        .replace(/^\s*[*+]\s+/gm, '')
        .replace(/(\*\*|__|\*|_|~~)/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (cleaned.length <= maxLength) return cleaned;
    return `${cleaned.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

/**
 * Checks entity read permission on `provider` via `EntityByName(...).GetUserPermisions(CurrentUser)`.
 * Fails closed when `provider`, `CurrentUser`, entity metadata, or `GetUserPermisions` is missing.
 */
export function CanReadWidgetEntity(provider: IMetadataProvider | null | undefined, entityName: string): boolean {
    if (!provider || typeof provider.EntityByName !== 'function') return false;
    const user = provider.CurrentUser;
    if (!user) return false;
    const entity = provider.EntityByName(entityName);
    if (!entity || typeof entity.GetUserPermisions !== 'function') return false;
    return entity.GetUserPermisions(user)?.CanRead === true;
}

function readDefinedObjectProp(
    source: CommitteesWidgetJsonObject | Readonly<CommitteesWidgetJsonObject> | null | undefined,
    key: string,
): { readonly present: boolean; readonly value: CommitteesWidgetJsonValue | undefined } {
    if (!source || typeof source !== 'object' || Array.isArray(source)) {
        return { present: false, value: undefined };
    }
    if (!Object.prototype.hasOwnProperty.call(source, key)) {
        return { present: false, value: undefined };
    }
    const val = source[key];
    if (val === undefined || val === null) {
        return { present: false, value: undefined };
    }
    return { present: true, value: val };
}

function readPanelPropsObject(panel: DashboardPanel | null): CommitteesWidgetJsonObject | null {
    const rawProps = panel?.config?.['props'];
    if (rawProps && typeof rawProps === 'object' && !Array.isArray(rawProps)) {
        return rawProps as CommitteesWidgetJsonObject;
    }
    return null;
}

/**
 * Resolves and validates widget identity and data scope fail-closed BEFORE issuing a `RunView` call.
 * Rejects missing/non-UUID `CurrentUser`, absent scope, blank scope, or non-UUID scope.
 */
export function ResolveCommitteeWidgetScope(params: {
    readonly provider: IMetadataProvider | null | undefined;
    readonly userSettings: Readonly<CommitteesWidgetJsonObject>;
    readonly panel: DashboardPanel | null;
    readonly hostContext: CommitteesWidgetHostContext;
    readonly inputCommitteeId: string | null | undefined;
}): CommitteeWidgetScope {
    const currentUser = params.provider?.CurrentUser;
    const currentUserId = typeof currentUser?.ID === 'string' ? currentUser.ID.trim() : '';
    if (!params.provider || !currentUser || !IsNonEmptyValidUuid(currentUserId)) {
        return { Valid: false, Reason: 'missing-user' };
    }

    const panelProps = readPanelPropsObject(params.panel);
    const metaRecord =
        params.hostContext.metadata && typeof params.hostContext.metadata === 'object' && !Array.isArray(params.hostContext.metadata)
            ? params.hostContext.metadata
            : null;

    const settingCommittee = readDefinedObjectProp(params.userSettings, 'committeeId');
    const panelCommittee = readDefinedObjectProp(panelProps, 'committeeId');
    const metaCommittee = readDefinedObjectProp(metaRecord, 'committeeId');
    const inputCommitteeProvided = params.inputCommitteeId !== undefined && params.inputCommitteeId !== null;

    if (settingCommittee.present || panelCommittee.present || metaCommittee.present || inputCommitteeProvided) {
        const candidate = settingCommittee.present
            ? settingCommittee.value
            : panelCommittee.present
              ? panelCommittee.value
              : metaCommittee.present
                ? metaCommittee.value
                : params.inputCommitteeId;
        if (typeof candidate !== 'string' || !IsNonEmptyValidUuid(candidate)) {
            return { Valid: false, Reason: 'invalid-committee-id' };
        }
        return {
            Valid: true,
            Kind: 'committee',
            CommitteeId: candidate.trim(),
            CurrentUserId: currentUserId,
        };
    }

    const hasOrgId = params.hostContext.organizationId !== undefined && params.hostContext.organizationId !== null;
    if (hasOrgId && !IsNonEmptyValidUuid(params.hostContext.organizationId)) {
        return { Valid: false, Reason: 'invalid-organization-id' };
    }

    const hasUserId = params.hostContext.userId !== undefined && params.hostContext.userId !== null;
    if (hasUserId) {
        if (!IsNonEmptyValidUuid(params.hostContext.userId)) {
            return { Valid: false, Reason: 'invalid-user-scope' };
        }
        return {
            Valid: true,
            Kind: 'user',
            UserId: params.hostContext.userId.trim(),
            CurrentUserId: currentUserId,
        };
    }

    if (hasOrgId && IsNonEmptyValidUuid(params.hostContext.organizationId)) {
        return {
            Valid: true,
            Kind: 'organization',
            OrganizationId: params.hostContext.organizationId.trim(),
            CurrentUserId: currentUserId,
        };
    }

    return { Valid: false, Reason: 'absent-scope' };
}

/**
 * Resolves accessible committee IDs and names for a validated {@link CommitteeWidgetScope}
 * via RLS-safe batched `RunViews` (`ResultType: 'simple'`). Logs errors via `LogError`.
 */
export async function ResolveScopedCommittees(
    operationName: string,
    provider: IMetadataProvider,
    rv: RunView,
    scope: Extract<CommitteeWidgetScope, { readonly Valid: true }>,
): Promise<CommitteeScopeResolution> {
    if (!CanReadWidgetEntity(provider, ENTITY_COMMITTEES)) {
        return {
            CommitteeIds: [],
            CommitteeNamesById: new Map(),
            Failed: false,
            ErrorMessage: null,
        };
    }

    if (scope.Kind === 'committee') {
        const res = await rv.RunViews(
            [
                {
                    EntityName: ENTITY_COMMITTEES,
                    ExtraFilter: `ID = ${QuoteValidatedUuid(scope.CommitteeId)}`,
                    Fields: ['ID', 'Name'],
                    MaxRows: 1,
                    ResultType: 'simple',
                },
            ],
            provider.CurrentUser,
        );
        const first = res[0];
        if (!first?.Success) {
            const msg = first?.ErrorMessage || 'Failed to resolve committee scope.';
            LogError(operationName, undefined, msg);
            return { CommitteeIds: [], CommitteeNamesById: new Map(), Failed: true, ErrorMessage: msg };
        }
        const rows = (first.Results ?? []) as RawCommitteeLookupRow[];
        return buildCommitteeResolution(rows);
    }

    if (scope.Kind === 'organization') {
        const res = await rv.RunViews(
            [
                {
                    EntityName: ENTITY_COMMITTEES,
                    ExtraFilter: `OrganizationID = ${QuoteValidatedUuid(scope.OrganizationId)}`,
                    Fields: ['ID', 'Name'],
                    OrderBy: 'Name ASC',
                    MaxRows: MAX_SCOPED_FETCH_ROWS,
                    ResultType: 'simple',
                },
            ],
            provider.CurrentUser,
        );
        const first = res[0];
        if (!first?.Success) {
            const msg = first?.ErrorMessage || 'Failed to resolve organization committees.';
            LogError(operationName, undefined, msg);
            return { CommitteeIds: [], CommitteeNamesById: new Map(), Failed: true, ErrorMessage: msg };
        }
        const rows = (first.Results ?? []) as RawCommitteeLookupRow[];
        return buildCommitteeResolution(rows);
    }

    // User-scoped resolution: User -> Person (the user's People link, else LinkedUserID) -> Active Memberships -> Terms -> Committees
    if (!CanReadWidgetEntity(provider, ENTITY_PEOPLE) || !CanReadWidgetEntity(provider, ENTITY_MEMBERSHIPS)) {
        return { CommitteeIds: [], CommitteeNamesById: new Map(), Failed: false, ErrorMessage: null };
    }

    let personId: string | null = null;
    try {
        if (provider.CurrentUser && UUIDsEqual(provider.CurrentUser.ID, scope.UserId)) {
            personId = await ResolvePersonIDForUser(provider.CurrentUser, provider, provider.CurrentUser);
        } else {
            const resolved = await ResolvePersonIDsForUsers([scope.UserId], provider, provider.CurrentUser);
            personId = resolved.get(scope.UserId.toLowerCase()) ?? null;
        }
    } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to resolve member person record.';
        LogError(operationName, undefined, msg);
        return { CommitteeIds: [], CommitteeNamesById: new Map(), Failed: true, ErrorMessage: msg };
    }
    if (!IsNonEmptyValidUuid(personId)) {
        return { CommitteeIds: [], CommitteeNamesById: new Map(), Failed: false, ErrorMessage: null };
    }

    const memResults = await rv.RunViews(
        [
            {
                EntityName: ENTITY_MEMBERSHIPS,
                ExtraFilter: `PersonID = ${QuoteValidatedUuid(personId)} AND Status = 'Active'`,
                Fields: ['TermID'],
                MaxRows: MAX_SCOPED_FETCH_ROWS,
                ResultType: 'simple',
            },
        ],
        provider.CurrentUser,
    );
    const memRes = memResults[0];
    if (!memRes?.Success) {
        const msg = memRes?.ErrorMessage || 'Failed to load committee memberships.';
        LogError(operationName, undefined, msg);
        return { CommitteeIds: [], CommitteeNamesById: new Map(), Failed: true, ErrorMessage: msg };
    }
    const memRows = (memRes.Results ?? []) as RawMembershipTermRow[];
    const termFilters = BuildUuidInFilters(
        'ID',
        memRows.map((m) => m.TermID),
    );
    if (termFilters.length === 0 || !CanReadWidgetEntity(provider, ENTITY_TERMS)) {
        return { CommitteeIds: [], CommitteeNamesById: new Map(), Failed: false, ErrorMessage: null };
    }

    const termResults = await rv.RunViews(
        termFilters.map(
            (filter): RunViewParams => ({
                EntityName: ENTITY_TERMS,
                ExtraFilter: filter,
                Fields: ['ID', 'ParentID'],
                MaxRows: MAX_SCOPED_FETCH_ROWS,
                ResultType: 'simple',
            }),
        ),
        provider.CurrentUser,
    );
    const termRows: RawTermParentRow[] = [];
    for (const tr of termResults) {
        if (!tr?.Success) {
            const msg = tr?.ErrorMessage || 'Failed to resolve committee terms.';
            LogError(operationName, undefined, msg);
            return { CommitteeIds: [], CommitteeNamesById: new Map(), Failed: true, ErrorMessage: msg };
        }
        termRows.push(...((tr.Results ?? []) as RawTermParentRow[]));
    }

    const committeeFilters = BuildUuidInFilters(
        'ID',
        termRows.map((t) => t.ParentID ?? ''),
    );
    if (committeeFilters.length === 0) {
        return { CommitteeIds: [], CommitteeNamesById: new Map(), Failed: false, ErrorMessage: null };
    }

    const commResults = await rv.RunViews(
        committeeFilters.map(
            (filter): RunViewParams => ({
                EntityName: ENTITY_COMMITTEES,
                ExtraFilter: filter,
                Fields: ['ID', 'Name'],
                OrderBy: 'Name ASC',
                MaxRows: MAX_SCOPED_FETCH_ROWS,
                ResultType: 'simple',
            }),
        ),
        provider.CurrentUser,
    );
    const commRows: RawCommitteeLookupRow[] = [];
    for (const cr of commResults) {
        if (!cr?.Success) {
            const msg = cr?.ErrorMessage || 'Failed to load scoped committees.';
            LogError(operationName, undefined, msg);
            return { CommitteeIds: [], CommitteeNamesById: new Map(), Failed: true, ErrorMessage: msg };
        }
        commRows.push(...((cr.Results ?? []) as RawCommitteeLookupRow[]));
    }
    return { ...buildCommitteeResolution(commRows), ResolvedPersonId: personId };
}

function buildCommitteeResolution(rows: readonly RawCommitteeLookupRow[]): CommitteeScopeResolution {
    const namesById = new Map<string, string>();
    const committeeIds: string[] = [];
    for (const row of rows) {
        if (!IsNonEmptyValidUuid(row.ID)) continue;
        const cleanId = row.ID.trim();
        const lower = cleanId.toLowerCase();
        if (namesById.has(lower)) continue;
        namesById.set(lower, StripWidgetMarkdown(row.Name, 80) || 'Committee');
        committeeIds.push(cleanId);
    }
    return {
        CommitteeIds: committeeIds,
        CommitteeNamesById: namesById,
        Failed: false,
        ErrorMessage: null,
    };
}

/**
 * Shared abstract base class for standalone compiled Committees `BaseDashboardPart` widgets.
 * Implements `CompiledWidgetComponentInstance` and `WidgetHostProps`, routes upward record-open
 * intents, and reads governed `UserInfoEngine` settings exclusively.
 */
@Directive()
export abstract class BaseCommitteesWidgetComponent
    extends BaseDashboardPart
    implements CompiledWidgetComponentInstance, CommitteesWidgetHostProps
{
    @Input()
    public set WidgetHostProps(value: CommitteesWidgetHostProps | null) {
        this._widgetHostProps = value;
        if (this.initialized) {
            void this.loadContent();
        }
    }
    public get WidgetHostProps(): CommitteesWidgetHostProps | null {
        return this._widgetHostProps;
    }
    private _widgetHostProps: CommitteesWidgetHostProps | null = null;

    @Input() public UserStateScope: string | null = null;
    @Input() public CommitteeId: string | null | undefined = undefined;
    @Input() public MaxItems: number = DEFAULT_WIDGET_MAX_ITEMS;
    @Output() public UserSettingsChanged: EventEmitter<CommitteesWidgetJsonObject> = new EventEmitter<CommitteesWidgetJsonObject>();

    public readonly componentRole = 'widget' as const;

    public get surface(): CommitteesWidgetSurface {
        return this._widgetHostProps?.surface ?? 'dashboard';
    }

    public get placementId(): string {
        return this._widgetHostProps?.placementId ?? this.Panel?.id ?? this.widgetClassKey;
    }

    public get sizeClass(): CommitteesWidgetSizeClass {
        return this._widgetHostProps?.sizeClass ?? 'md';
    }

    public get hostContext(): CommitteesWidgetHostContext {
        return this._widgetHostProps?.hostContext ?? {};
    }

    public get userSettings(): Readonly<CommitteesWidgetJsonObject> {
        if (this._widgetHostProps?.userSettings) {
            return this._widgetHostProps.userSettings;
        }
        return this.readUserInfoEngineSettings();
    }

    public get settingsSchema(): CommitteesWidgetSettingsSchema | undefined {
        return this._widgetHostProps?.settingsSchema ?? this.defaultSettingsSchema;
    }

    public readonly onOpenRecord: CommitteesWidgetHostProps['onOpenRecord'] = (
        request: CommitteesWidgetOpenRecordRequest,
    ) => {
        if (this._widgetHostProps?.onOpenRecord) {
            return this._widgetHostProps.onOpenRecord(request);
        }
        const pk = request.primaryKey;
        let rawPk: string | number | undefined;
        if (Array.isArray(pk)) {
            rawPk = pk[0]?.value;
        } else if (pk && typeof pk === 'object') {
            const pkRecord = pk as Readonly<Record<string, string | number>>;
            rawPk = pkRecord['ID'];
        }
        if (rawPk != null) {
            const recordId = String(rawPk);
            if (this.Panel && this.NavigationRequested.observers.length > 0) {
                this.RequestOpenEntityRecord(request.entityName, recordId, 'view');
                return;
            }
            if (this.navigationService) {
                this.navigationService.OpenEntityRecord(request.entityName, CompositeKey.FromID(recordId));
            }
        }
    };

    public readonly onInvokeAction: CommitteesWidgetHostProps['onInvokeAction'] = async (
        request: CommitteesWidgetInvokeActionRequest,
    ): Promise<CommitteesWidgetInvokeActionResult> => {
        if (this._widgetHostProps?.onInvokeAction) {
            return this._widgetHostProps.onInvokeAction(request);
        }
        return {
            success: false,
            resultCode: 'NO_HOST',
            message: 'No widget host action handler available.',
        };
    };

    public readonly onNotify: CommitteesWidgetHostProps['onNotify'] = (request: CommitteesWidgetNotifyRequest) => {
        this._widgetHostProps?.onNotify?.(request);
    };

    public readonly onSaveUserSettings: CommitteesWidgetHostProps['onSaveUserSettings'] = async (
        settings: CommitteesWidgetJsonObject,
    ) => {
        this.UserSettingsChanged.emit(settings);
        if (this._widgetHostProps?.onSaveUserSettings) {
            await this._widgetHostProps.onSaveUserSettings(settings);
            return;
        }
        if (this.UserStateScope) {
            try {
                UserInfoEngine.Instance.SetSettingDebounced(this.UserStateScope, JSON.stringify(settings));
            } catch (err) {
                LogError(
                    `${this.widgetClassKey}.onSaveUserSettings`,
                    undefined,
                    err instanceof Error ? err.message : String(err),
                );
            }
        }
    };

    public get IsCompactSurface(): boolean {
        return (
            this.surface === 'tray' ||
            this.surface === 'companion' ||
            this.surface === 'desktop-widget' ||
            this.sizeClass === 'sm' ||
            this.hostContext.isCompact === true
        );
    }

    public get EffectiveMaxItems(): number {
        const fromSettings = this.userSettings['maxItems'];
        if (typeof fromSettings === 'number' && Number.isInteger(fromSettings)) {
            return ClampBoundedInteger(fromSettings, DEFAULT_WIDGET_MAX_ITEMS, 1, MAX_WIDGET_ITEMS_CAP);
        }
        const panelProps = readPanelPropsObject(this.Panel);
        const fromPanel = panelProps?.['maxItems'];
        if (typeof fromPanel === 'number' && Number.isInteger(fromPanel)) {
            return ClampBoundedInteger(fromPanel, DEFAULT_WIDGET_MAX_ITEMS, 1, MAX_WIDGET_ITEMS_CAP);
        }
        return ClampBoundedInteger(this.MaxItems, DEFAULT_WIDGET_MAX_ITEMS, 1, MAX_WIDGET_ITEMS_CAP);
    }

    protected initialized = false;
    protected activeRequestId = 0;
    protected readonly navigationService = inject(NavigationService, { optional: true });

    protected abstract get widgetClassKey(): string;
    protected abstract get defaultSettingsSchema(): CommitteesWidgetSettingsSchema;

    constructor(cdr: ChangeDetectorRef) {
        super(cdr);
    }

    protected override initialize(): void {
        this.initialized = true;
        this.IsLoading = true;
        queueMicrotask(() => {
            void this.loadContent();
        });
    }

    protected resolveCurrentScope(): CommitteeWidgetScope {
        return ResolveCommitteeWidgetScope({
            provider: this.ProviderToUse,
            userSettings: this.userSettings,
            panel: this.Panel,
            hostContext: this.hostContext,
            inputCommitteeId: this.CommitteeId,
        });
    }

    protected readSettingInt(key: string, fallback: number, min: number, max: number): number {
        const fromSettings = this.userSettings[key];
        if (typeof fromSettings === 'number' && Number.isInteger(fromSettings)) {
            return ClampBoundedInteger(fromSettings, fallback, min, max);
        }
        const panelProps = readPanelPropsObject(this.Panel);
        const fromPanel = panelProps?.[key];
        if (typeof fromPanel === 'number' && Number.isInteger(fromPanel)) {
            return ClampBoundedInteger(fromPanel, fallback, min, max);
        }
        return ClampBoundedInteger(fallback, fallback, min, max);
    }

    private readUserInfoEngineSettings(): Readonly<CommitteesWidgetJsonObject> {
        const scopeKey = this.UserStateScope;
        if (!scopeKey) return {};
        try {
            const raw = UserInfoEngine.Instance.GetSetting(scopeKey);
            if (!raw) return {};
            const parsed = JSON.parse(raw) as
                | CommitteesWidgetJsonObject
                | CommitteesWidgetJsonObject[]
                | string
                | number
                | boolean
                | null;
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                return parsed;
            }
        } catch (err) {
            LogError(
                `readUserInfoEngineSettings: failed to parse persisted settings for UserStateScope key '${scopeKey}'`,
                undefined,
                err,
            );
            return {};
        }
        return {};
    }
}
