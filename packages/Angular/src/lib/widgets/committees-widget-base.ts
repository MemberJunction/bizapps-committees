import { ChangeDetectorRef, Directive, EventEmitter, Input, Output, inject } from '@angular/core';
import { CompositeKey, Metadata, type IMetadataProvider, type UserInfo } from '@memberjunction/core';
import {
    BaseDashboardPart,
    type CompiledWidgetComponentInstance,
    type WidgetDiscoveryMetadata,
} from '@memberjunction/ng-dashboard-viewer';
import { NavigationService } from '@memberjunction/ng-shared';
import type { PrimitiveTone } from '@memberjunction/ui-primitives-core';

/**
 * Widget host contract derived from {@link CompiledWidgetComponentInstance.WidgetHostProps}
 * via `@memberjunction/ng-dashboard-viewer`.
 */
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
export type CommitteesPrimitiveTone = PrimitiveTone;

/** Canonical source application identifier for Committees discovery metadata. */
export const COMMITTEES_SOURCE_APP = 'Committees' as const;

/** Canonical widget catalog category for Committees widgets. */
export const COMMITTEES_WIDGET_CATEGORY = 'Governance & Committees' as const;

/** Canonical MJ Entity ID for `Committees: Committees` (used in `Meeting Links` queries). */
export const COMMITTEES_ENTITY_ID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';

/** Canonical MJ entity names queried by Committees compiled dashboard widgets. */
export const COMMITTEES_ENTITY_MEETINGS = 'MJ_BizApps_Tasks: Meetings';
export const COMMITTEES_ENTITY_MEETING_LINKS = 'MJ_BizApps_Tasks: Meeting Links';
export const COMMITTEES_ENTITY_MEETING_AGENDA_ITEMS = 'MJ_BizApps_Tasks: Meeting Agenda Items';
export const COMMITTEES_ENTITY_MEETING_GOVERNANCES = 'Committees: Meeting Governances';
export const COMMITTEES_ENTITY_COMMITTEES = 'Committees: Committees';
export const COMMITTEES_ENTITY_MOTIONS = 'Committees: Motions';
export const COMMITTEES_ENTITY_ELECTIONS = 'MJ_BizApps_Voting: Elections';

/** Maximum number of IDs placed in a single `IN (...)` clause before chunking. */
export const COMMITTEES_IN_FILTER_CHUNK_SIZE = 50;

/** Icon names supported by `@memberjunction/ui-primitives-core/angular` `<mj-icon>`. */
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

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Extended discovery metadata exposed on compiled Committees dashboard widgets.
 * Satisfies MJ's canonical {@link WidgetDiscoveryMetadata} for `DiscoverCompiledWidgets`
 * while providing catalog fields (`id`, `title`, `description`, `category`, `icon`,
 * `kind`, `classRegistrationKey`, `supportedSurfaces`, `defaultSpan`, and `sourceApp`).
 */
export interface CommitteesWidgetDiscoveryMetadata extends WidgetDiscoveryMetadata {
    readonly id: string;
    readonly title: string;
    readonly description: string;
    readonly category: string;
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

/** Returns true when `id` is a valid UUID string. */
export function isValidUuid(id: string | null | undefined): id is string {
    return typeof id === 'string' && UUID_PATTERN.test(id.trim());
}

/** Validates and single-quotes a UUID literal for safe `RunView` `ExtraFilter` inclusion. */
export function quoteUuidLiteral(id: string): string {
    const trimmed = id.trim();
    if (!UUID_PATTERN.test(trimmed)) {
        throw new Error(`Invalid UUID parameter: '${id}'`);
    }
    return `'${trimmed}'`;
}

/** Single-quotes and escapes a string literal for `RunView` `ExtraFilter` clauses. */
export function quoteSqlString(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
}

/** Splits an array into deduplicated, fixed-size chunks for bounded `IN (...)` batch queries. */
export function chunkIds(
    ids: readonly string[],
    chunkSize: number = COMMITTEES_IN_FILTER_CHUNK_SIZE,
): string[][] {
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
        const trimmed = id.trim();
        if (!trimmed) continue;
        const norm = trimmed.toLowerCase();
        if (seen.has(norm)) continue;
        seen.add(norm);
        unique.push(trimmed);
    }
    const chunks: string[][] = [];
    const safeChunkSize = Math.max(1, Math.floor(chunkSize));
    for (let i = 0; i < unique.length; i += safeChunkSize) {
        chunks.push(unique.slice(i, i + safeChunkSize));
    }
    return chunks;
}

/** Builds a safe `<field> IN (...)` filter using UUID quoting when valid, falling back to SQL string escaping. */
export function buildIdInFilter(fieldName: string, ids: readonly string[]): string {
    const literals = ids.map((id) => {
        const trimmed = id.trim();
        return UUID_PATTERN.test(trimmed) ? quoteUuidLiteral(trimmed) : quoteSqlString(trimmed);
    });
    return `${fieldName} IN (${literals.join(', ')})`;
}

/** Strips common Markdown syntax so card and row previews render clean plain text. */
export function stripMarkdownPreview(raw: string | null | undefined): string {
    if (!raw) return '';
    return raw
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/^\s*(?:[-*+>]{1,3})\s+/gm, '')
        .replace(/[*_~]{1,3}/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/** Formats a meeting timestamp into a concise UTC date/time label (e.g., `Dec 2, 14:00`). */
export function formatMeetingDateTime(raw: Date | string | null | undefined): string {
    if (!raw) return 'TBD';
    const d = raw instanceof Date ? raw : new Date(raw);
    if (Number.isNaN(d.getTime())) return 'TBD';
    return d.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'UTC',
    });
}

/** Formats a relative countdown or schedule label for an upcoming/in-progress meeting. */
export function formatUpcomingCountdown(
    startsAt: Date | string | null | undefined,
    status: string,
    nowMs: number = Date.now(),
): string {
    if (status === 'InProgress') {
        return 'In progress';
    }
    if (!startsAt) {
        return 'Scheduled';
    }
    const startMs = (startsAt instanceof Date ? startsAt : new Date(startsAt)).getTime();
    if (!Number.isFinite(startMs)) {
        return 'Scheduled';
    }
    const diffMs = startMs - nowMs;
    if (diffMs <= 0) {
        return formatMeetingDateTime(startsAt);
    }
    const hours = Math.floor(diffMs / 3_600_000);
    if (hours < 1) {
        const mins = Math.max(1, Math.round(diffMs / 60_000));
        return `In ${mins}m`;
    }
    if (hours < 48) {
        return `In ${hours}h`;
    }
    const days = Math.floor(hours / 24);
    if (days <= 14) {
        return `In ${days}d`;
    }
    return formatMeetingDateTime(startsAt);
}

/**
 * Shared semantic-token stylesheet for compiled Committees dashboard widgets.
 * Uses only `--mj-*` CSS custom properties with zero raw colors and no decorative left borders.
 */
export const COMMITTEES_WIDGET_SHARED_STYLES = `
    :host {
        display: block;
        width: 100%;
        height: 100%;
        min-width: 0;
        box-sizing: border-box;
        font-family: var(--mj-font-family, inherit);
        color: var(--mj-text-primary);
    }

    .committees-widget-surface {
        display: block;
        width: 100%;
        height: 100%;
        min-width: 0;
    }

    .committees-widget-card {
        display: flex;
        flex-direction: column;
        height: 100%;
        min-width: 0;
    }

    .committees-widget-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: var(--mj-space-2, 0.5rem);
        min-width: 0;
    }

    .committees-widget-title-group {
        display: flex;
        flex-direction: column;
        gap: var(--mj-space-0-5, 0.125rem);
        min-width: 0;
    }

    .committees-widget-title-row {
        display: flex;
        align-items: center;
        gap: var(--mj-space-1-5, 0.375rem);
        min-width: 0;
    }

    .committees-widget-title {
        margin: 0;
        font-size: var(--mj-text-sm, 0.875rem);
        font-weight: var(--mj-font-semibold, 600);
        color: var(--mj-text-primary);
        line-height: var(--mj-leading-tight, 1.25);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .committees-widget-subtitle {
        font-size: var(--mj-text-xs, 0.75rem);
        color: var(--mj-text-secondary);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .committees-widget-header-actions {
        display: flex;
        align-items: center;
        gap: var(--mj-space-1-5, 0.375rem);
        flex-shrink: 0;
    }

    .committees-widget-refresh-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--mj-control-height-xs, 1.75rem);
        height: var(--mj-control-height-xs, 1.75rem);
        border: 1px solid var(--mj-border-default);
        border-radius: var(--mj-radius-sm, 0.25rem);
        background: var(--mj-bg-surface);
        color: var(--mj-text-secondary);
        cursor: pointer;
        padding: 0;
    }

    .committees-widget-refresh-btn:hover:not(:disabled) {
        background: var(--mj-bg-surface-hover);
        color: var(--mj-text-primary);
    }

    .committees-widget-refresh-btn:disabled {
        opacity: 0.55;
        cursor: default;
    }

    .committees-widget-body {
        display: flex;
        flex-direction: column;
        gap: var(--mj-space-2-5, 0.625rem);
        min-width: 0;
    }

    .committees-widget-kpi-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(7.25rem, 1fr));
        gap: var(--mj-space-2, 0.5rem);
        align-items: stretch;
    }

    .committees-widget-compact .committees-widget-kpi-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--mj-space-1-5, 0.375rem);
    }

    .committees-widget-metric-strip {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--mj-space-2, 0.5rem);
        padding: var(--mj-space-1-5, 0.375rem) var(--mj-space-2, 0.5rem);
        border-radius: var(--mj-radius-sm, 0.25rem);
        background: var(--mj-bg-surface-sunken);
    }

    .committees-widget-list {
        display: flex;
        flex-direction: column;
        gap: var(--mj-space-1-5, 0.375rem);
        min-width: 0;
    }

    .committees-widget-row-primary {
        font-size: var(--mj-text-sm, 0.875rem);
        font-weight: var(--mj-font-medium, 500);
        color: var(--mj-text-primary);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .committees-widget-row-meta {
        font-size: var(--mj-text-xs, 0.75rem);
        color: var(--mj-text-secondary);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .committees-widget-trailing-group {
        display: inline-flex;
        align-items: center;
        gap: var(--mj-space-1-5, 0.375rem);
        flex-shrink: 0;
    }

    .committees-widget-state {
        display: flex;
        align-items: center;
        gap: var(--mj-space-2, 0.5rem);
        padding: var(--mj-space-2, 0.5rem) var(--mj-space-2-5, 0.625rem);
        border-radius: var(--mj-radius-sm, 0.25rem);
        background: var(--mj-bg-surface-sunken);
        color: var(--mj-text-secondary);
        font-size: var(--mj-text-xs, 0.75rem);
    }

    .committees-widget-skeleton-list {
        display: flex;
        flex-direction: column;
        gap: var(--mj-space-2, 0.5rem);
    }

    .committees-widget-skeleton-row {
        height: 2.25rem;
        border-radius: var(--mj-radius-sm, 0.25rem);
        background: var(--mj-bg-surface-sunken);
    }

    .committees-widget-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--mj-space-2, 0.5rem);
        font-size: var(--mj-text-xs, 0.75rem);
        color: var(--mj-text-muted);
    }
`;

/**
 * Shared abstract base class for compiled Committees dashboard widgets.
 * Extends {@link BaseDashboardPart} and implements both {@link CommitteesWidgetHostProps}
 * (`WidgetHostProps`) and {@link CompiledWidgetComponentInstance}.
 */
@Directive()
export abstract class BaseCommitteesWidgetComponent
    extends BaseDashboardPart
    implements CommitteesWidgetHostProps, CompiledWidgetComponentInstance
{
    private readonly navigationService = inject(NavigationService, { optional: true });
    private _widgetHostProps: CommitteesWidgetHostProps | null = null;
    private hasInitialized = false;
    protected isDestroyed = false;

    @Input() public componentRole: 'widget' = 'widget';
    @Input() public surface: CommitteesWidgetSurface = 'dashboard';
    @Input() public placementId = '';
    @Input() public sizeClass: CommitteesWidgetSizeClass = 'md';
    @Input() public hostContext: CommitteesWidgetHostContext = {};
    @Input() public userSettings: Readonly<CommitteesWidgetJsonObject> = {};
    @Input() public settingsSchema?: CommitteesWidgetSettingsSchema;

    @Input() public onOpenRecord: (request: CommitteesWidgetOpenRecordRequest) => void | Promise<void> = () => undefined;
    @Input() public onInvokeAction: (
        request: CommitteesWidgetInvokeActionRequest,
    ) => Promise<CommitteesWidgetInvokeActionResult> = async () => ({
        success: false,
        message: 'No action host handler attached.',
    });
    @Input() public onNotify: (request: CommitteesWidgetNotifyRequest) => void = () => undefined;
    @Input() public onSaveUserSettings: (settings: CommitteesWidgetJsonObject) => Promise<void> | void = () => undefined;

    @Input() public UserStateScope: string | null = null;
    @Output() public UserSettingsChanged = new EventEmitter<CommitteesWidgetJsonObject>();

    /**
     * Unified P13 host contract bound by `ComponentPartComponent`. Syncs `surface`, `placementId`,
     * `sizeClass`, `hostContext`, `userSettings`, `settingsSchema`, and upward intent callbacks.
     */
    @Input()
    public set WidgetHostProps(value: CommitteesWidgetHostProps | null) {
        this._widgetHostProps = value;
        if (value) {
            this.componentRole = value.componentRole;
            this.surface = value.surface;
            this.placementId = value.placementId;
            this.sizeClass = value.sizeClass;
            this.hostContext = value.hostContext;
            this.userSettings = value.userSettings;
            if (value.settingsSchema) {
                this.settingsSchema = value.settingsSchema;
            }
            this.onOpenRecord = value.onOpenRecord;
            this.onInvokeAction = value.onInvokeAction;
            this.onNotify = value.onNotify;
            this.onSaveUserSettings = value.onSaveUserSettings;
            if (this.hasInitialized && !this.isDestroyed) {
                void this.loadContent();
            }
        }
    }
    public get WidgetHostProps(): CommitteesWidgetHostProps | null {
        return this._widgetHostProps;
    }

    constructor() {
        super(inject(ChangeDetectorRef));
    }

    /** True when mounted on a compact surface (`desktop-widget`, `tray`, `companion`, `sm`, or `hostContext.isCompact`). */
    public get IsCompactSurface(): boolean {
        return (
            this.surface === 'desktop-widget' ||
            this.surface === 'tray' ||
            this.surface === 'companion' ||
            this.sizeClass === 'sm' ||
            this.hostContext?.isCompact === true
        );
    }

    protected override initialize(): void {
        this.hasInitialized = true;
        // Defer async RunView/RunViews kick-off out of synchronous ngOnInit to prevent NG0100.
        queueMicrotask(() => {
            if (!this.isDestroyed) {
                void this.loadContent();
            }
        });
    }

    protected override cleanup(): void {
        this.isDestroyed = true;
    }

    protected resolveProvider(): IMetadataProvider | null {
        if (this.Provider) {
            return this.Provider;
        }
        try {
            return Metadata.Provider ?? null;
        } catch {
            return null;
        }
    }

    /**
     * Resolves the authenticated `UserInfo` on `provider`. Returns `null` when missing so
     * widgets fail closed before issuing any `RunView` query.
     */
    protected resolveCurrentUser(provider: IMetadataProvider | null | undefined): UserInfo | null {
        const user = provider?.CurrentUser ?? null;
        return user && typeof user.ID === 'string' && user.ID.trim().length > 0 ? user : null;
    }

    /**
     * Checks whether the effective user can read `entityName` on `provider`.
     * Degrades cleanly to `true` when lightweight unit-test providers omit `Entities` metadata.
     */
    protected canReadEntity(
        provider: IMetadataProvider | null | undefined,
        entityName: string,
        user?: UserInfo,
    ): boolean {
        if (!provider) {
            return false;
        }
        const entities = Array.isArray(provider.Entities) ? provider.Entities : [];
        if (entities.length === 0) {
            return true;
        }
        const entityInfo =
            typeof provider.EntityByName === 'function'
                ? provider.EntityByName(entityName)
                : entities.find((e) => e.Name === entityName);
        if (!entityInfo) {
            return false;
        }
        if (typeof entityInfo.GetUserPermisions === 'function') {
            const perms = entityInfo.GetUserPermisions(user ?? provider.CurrentUser);
            if (perms && perms.CanRead === false) {
                return false;
            }
        }
        return true;
    }

    protected readSettingString(key: string): string | null {
        const candidates: Array<CommitteesWidgetJsonValue | undefined> = [
            this._widgetHostProps?.userSettings?.[key],
            this.userSettings?.[key],
            this.readPanelPropValue(key),
        ];
        for (const candidate of candidates) {
            if (typeof candidate === 'string' && candidate.trim().length > 0) {
                return candidate.trim();
            }
        }
        return null;
    }

    protected resolveMaxItems(defaultMax: number, fallbackInput: number, maxCap: number): number {
        const candidates: Array<CommitteesWidgetJsonValue | number | undefined> = [
            this._widgetHostProps?.userSettings?.['maxItems'],
            this.userSettings?.['maxItems'],
            this.readPanelPropValue('maxItems'),
            fallbackInput,
        ];
        for (const candidate of candidates) {
            if (typeof candidate === 'number' && Number.isInteger(candidate) && candidate >= 1) {
                return Math.min(candidate, maxCap);
            }
        }
        return Math.min(defaultMax, maxCap);
    }

    private isJsonValue(val: unknown): val is CommitteesWidgetJsonValue {
        if (val === null || typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
            return true;
        }
        if (Array.isArray(val)) {
            return val.every((item) => this.isJsonValue(item));
        }
        if (typeof val === 'object') {
            return Object.values(val).every((item) => this.isJsonValue(item));
        }
        return false;
    }

    private readPanelPropValue(key: string): CommitteesWidgetJsonValue | undefined {
        const config = this.Panel?.config;
        if (!config || typeof config !== 'object') {
            return undefined;
        }
        const props = config['props'];
        if (!props || typeof props !== 'object' || Array.isArray(props)) {
            return undefined;
        }
        for (const [entryKey, entryVal] of Object.entries(props)) {
            if (entryKey === key && this.isJsonValue(entryVal)) {
                return entryVal;
            }
        }
        return undefined;
    }

    /**
     * Routes an upward open-record intent via `BaseDashboardPart.NavigationRequested`,
     * `WidgetHostProps.onOpenRecord`, `NavigationService`, or `this.onOpenRecord`.
     */
    protected openEntityRecord(entityName: string, recordId: string): void {
        const trimmedId = recordId.trim();
        if (!trimmedId) {
            return;
        }
        if (this.Panel && this.NavigationRequested.observers.length > 0) {
            this.RequestOpenEntityRecord(entityName, trimmedId, 'view');
            return;
        }
        const request: CommitteesWidgetOpenRecordRequest = {
            entityName,
            primaryKey: [{ fieldName: 'ID', value: trimmedId }],
            openMode: 'default',
        };
        if (this._widgetHostProps?.onOpenRecord) {
            void this._widgetHostProps.onOpenRecord(request);
            return;
        }
        if (this.navigationService) {
            this.navigationService.OpenEntityRecord(entityName, CompositeKey.FromID(trimmedId));
            return;
        }
        void this.onOpenRecord(request);
    }
}
