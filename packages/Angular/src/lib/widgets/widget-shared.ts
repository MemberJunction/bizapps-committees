import type { IMetadataProvider } from '@memberjunction/core';
import type {
    CompiledWidgetComponentInstance,
    DashboardPanel,
    WidgetDiscoveryMetadata,
} from '@memberjunction/ng-dashboard-viewer';

/** Canonical source application name declared on all Committees widget discovery metadata. */
export const COMMITTEES_SOURCE_APP = 'Committees' as const;

/** Canonical MJ entity names queried by Committees pluggable widgets. */
export const COMMITTEES_MEETINGS_ENTITY = 'MJ_BizApps_Tasks: Meetings';
export const COMMITTEES_MOTIONS_ENTITY = 'Committees: Motions';

/** Shared widget host contract derived directly from `CompiledWidgetComponentInstance`. */
export type CommitteesWidgetHostProps = NonNullable<
    CompiledWidgetComponentInstance['WidgetHostProps']
>;
export type CommitteesWidgetSurface = CommitteesWidgetHostProps['surface'];
export type CommitteesWidgetSizeClass = CommitteesWidgetHostProps['sizeClass'];
export type CommitteesWidgetStandardSizeClass = Extract<
    CommitteesWidgetSizeClass,
    'sm' | 'md' | 'lg' | 'wide' | 'tall'
>;
export type CommitteesWidgetHostContext = CommitteesWidgetHostProps['hostContext'];
export type CommitteesWidgetJsonObject = CommitteesWidgetHostProps['userSettings'];
export type CommitteesWidgetJsonValue = CommitteesWidgetJsonObject[string];
export type CommitteesWidgetSettingsSchema = NonNullable<WidgetDiscoveryMetadata['SettingsSchema']>;
export type CommitteesWidgetOpenRecordRequest = Parameters<
    CommitteesWidgetHostProps['onOpenRecord']
>[0];
export type CommitteesWidgetInvokeActionRequest = Parameters<
    CommitteesWidgetHostProps['onInvokeAction']
>[0];
export type CommitteesWidgetInvokeActionResult = Awaited<
    ReturnType<CommitteesWidgetHostProps['onInvokeAction']>
>;
export type CommitteesWidgetNotifyRequest = Parameters<CommitteesWidgetHostProps['onNotify']>[0];

/** Built-in SVG icon slugs supported by `<mj-icon>` in `@memberjunction/ui-primitives-core`. */
export type CommitteesPrimitiveIconName =
    | 'activity'
    | 'alert-triangle'
    | 'check'
    | 'circle'
    | 'info';

/**
 * Extended discovery metadata descriptor satisfying both `DiscoverCompiledWidgets`
 * (`WidgetDiscoveryMetadata` PascalCase fields) and the Committees catalog contract
 * (`kind: 'compiled-angular'`, `sourceApp: 'Committees'`, `supportedSurfaces`).
 */
export interface CommitteesWidgetDiscoveryMetadata extends WidgetDiscoveryMetadata {
    readonly id: string;
    readonly title: string;
    readonly description: string;
    readonly category: typeof COMMITTEES_SOURCE_APP;
    readonly icon: string;
    readonly kind: 'compiled-angular';
    readonly classRegistrationKey: string;
    readonly supportedSurfaces: readonly CommitteesWidgetSurface[];
    readonly sourceApp: typeof COMMITTEES_SOURCE_APP;
    readonly defaultSizeClass: CommitteesWidgetStandardSizeClass;
    readonly defaultSpan: {
        readonly colSpan: number;
        readonly rowSpan: number;
    };
}

/**
 * Checks whether the current user has `CanRead` permission for `entityName` on `provider`.
 */
export function CanReadEntity(provider: IMetadataProvider | null | undefined, entityName: string): boolean {
    if (!provider || typeof provider.EntityByName !== 'function') {
        return false;
    }
    const entityInfo = provider.EntityByName(entityName);
    if (!entityInfo) {
        return false;
    }
    if (provider.CurrentUser && typeof entityInfo.GetUserPermisions === 'function') {
        return entityInfo.GetUserPermisions(provider.CurrentUser)?.CanRead === true;
    }
    return true;
}

/** Clamps a numeric setting within `[minRows, maxRows]`, falling back to `defaultRows`. */
export function ClampWidgetMaxRows(
    value: number | null | undefined,
    defaultRows: number,
    minRows: number,
    maxRows: number,
): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return defaultRows;
    }
    return Math.min(maxRows, Math.max(minRows, Math.floor(value)));
}

/** Reads an integer setting value from a JSON widget settings object when finite and >= 1. */
export function ReadPositiveIntegerSetting(
    value: CommitteesWidgetJsonValue | undefined,
): number | null {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 1) {
        return Math.floor(value);
    }
    return null;
}

/** Reads an optional numeric configuration prop from `Panel.config.props`. */
export function ReadPanelPropInteger(
    panel: DashboardPanel | null | undefined,
    key: string,
): number | null {
    const configProps = panel?.config?.['props'];
    if (!configProps || typeof configProps !== 'object' || Array.isArray(configProps)) {
        return null;
    }
    return ReadPositiveIntegerSetting((configProps as CommitteesWidgetJsonObject)[key]);
}

/**
 * Resolves the effective `MaxRows` query cap from explicit inputs, placement `userSettings`,
 * `Panel.config.props`, or widget size class.
 */
export function ResolveWidgetMaxRows(options: {
    readonly explicitMaxRows?: number | null;
    readonly userSettings?: Readonly<CommitteesWidgetJsonObject>;
    readonly panel?: DashboardPanel | null;
    readonly sizeClass?: CommitteesWidgetSizeClass | null;
    readonly settingKey?: string;
    readonly defaultRows: number;
    readonly minRows: number;
    readonly maxRows: number;
}): number {
    const settingKey = options.settingKey ?? 'maxRows';
    const userSetting = options.userSettings
        ? ReadPositiveIntegerSetting(options.userSettings[settingKey])
        : null;
    if (userSetting !== null) {
        return ClampWidgetMaxRows(userSetting, options.defaultRows, options.minRows, options.maxRows);
    }

    const panelProp = ReadPanelPropInteger(options.panel, settingKey);
    if (panelProp !== null) {
        return ClampWidgetMaxRows(panelProp, options.defaultRows, options.minRows, options.maxRows);
    }

    if (typeof options.explicitMaxRows === 'number' && Number.isFinite(options.explicitMaxRows)) {
        return ClampWidgetMaxRows(
            options.explicitMaxRows,
            options.defaultRows,
            options.minRows,
            options.maxRows,
        );
    }

    switch (options.sizeClass) {
        case 'sm':
            return ClampWidgetMaxRows(4, options.defaultRows, options.minRows, options.maxRows);
        case 'lg':
        case 'wide':
        case 'tall':
            return ClampWidgetMaxRows(10, options.defaultRows, options.minRows, options.maxRows);
        default:
            return options.defaultRows;
    }
}

/** Extracts a single primary-key `ID` value from a {@link CommitteesWidgetOpenRecordRequest}. */
export function ExtractRecordIDFromOpenRequest(
    request: CommitteesWidgetOpenRecordRequest,
): string | null {
    if (Array.isArray(request.primaryKey)) {
        const firstValue = request.primaryKey[0]?.value;
        return firstValue != null ? String(firstValue) : null;
    }
    const idValue = (request.primaryKey as Readonly<Record<string, string | number>>)['ID'];
    return idValue != null ? String(idValue) : null;
}

/** Returns true when the active host surface or size class requires compact layout density. */
export function IsCompactWidgetSurface(
    surface: CommitteesWidgetSurface,
    sizeClass: CommitteesWidgetSizeClass,
    hostContext: CommitteesWidgetHostContext,
): boolean {
    return (
        surface === 'tray' ||
        surface === 'companion' ||
        surface === 'desktop-widget' ||
        sizeClass === 'sm' ||
        hostContext.isCompact === true
    );
}
