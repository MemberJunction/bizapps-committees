import '@angular/compiler';
import { ChangeDetectorRef, Injector, runInInjectionContext, ɵresolveComponentResources } from '@angular/core';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    EntityInfo,
    EntityUserPermissionInfo,
    type IMetadataProvider,
    type RunViewParams,
    type RunViewResult,
    type UserInfo,
} from '@memberjunction/core';
import { MJGlobal } from '@memberjunction/global';
import { BaseDashboardPart, DiscoverCompiledWidgets } from '@memberjunction/ng-dashboard-viewer';
import {
    MJBadgeComponent,
    MJCardBodyDirective,
    MJCardComponent,
    MJCardFooterDirective,
    MJCardHeaderDirective,
    MJIconComponent,
    MJMetricComponent,
    MJRowComponent,
    MJRowContentDirective,
    MJRowLeadingDirective,
    MJRowTrailingDirective,
    MJStatTileComponent,
    MJSurfaceComponent,
} from '@memberjunction/ui-primitives-core/angular';

const H = vi.hoisted(() => ({
    runViews: vi.fn(),
    logError: vi.fn(),
}));

vi.mock('@memberjunction/core', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@memberjunction/core')>();
    return {
        ...actual,
        RunView: {
            FromMetadataProvider: () => ({
                RunView: async (params: RunViewParams, contextUser?: unknown) =>
                    (await H.runViews([params], contextUser))[0],
                RunViews: H.runViews,
            }),
        },
        LogError: H.logError,
    };
});

vi.mock('@mj-biz-apps/common-ng', () => ({
    AddressEditorComponent: class AddressEditorComponentStub {},
    ContactMethodListComponent: class ContactMethodListComponentStub {},
    RelationshipListComponent: class RelationshipListComponentStub {},
}));
vi.mock('@mj-biz-apps/tasks-ng', () => ({
    BizAppsTasksModule: class BizAppsTasksModuleStub {},
    LoadBizAppsTasksClient: (): void => {},
}));
vi.mock('@mj-biz-apps/voting-ng', () => ({
    VotingExplorerBallotComponent: class VotingExplorerBallotComponentStub {},
    LoadBizAppsVotingClient: (): void => {},
}));
vi.mock('@mj-biz-apps/collaboration-ng', () => ({
    CollabSpaceWorkWorkspaceComponent: class CollabSpaceWorkWorkspaceComponentStub {},
}));
vi.mock('@mj-biz-apps/collaboration-ng-widgets', async () => {
    const actual = await vi
        .importActual<typeof import('@mj-biz-apps/collaboration-ng-widgets')>(
            '@mj-biz-apps/collaboration-ng-widgets',
        )
        .catch(() => null);
    if (actual) return actual;
    return {
        BaseSpaceTab: class BaseSpaceTabStub {},
        BaseSpaceOverviewCard: class BaseSpaceOverviewCardStub {},
        BaseSpaceTypeUIDriver: class BaseSpaceTypeUIDriverStub {},
        COLLAB_OPEN_ARTIFACT: Symbol('COLLAB_OPEN_ARTIFACT'),
        CollabSpaceMeetingsTabComponent: class {},
        CollabSpaceLibraryComponent: class {},
        SpaceMeetingsTabComponent: class {},
        SpaceLibraryComponent: class {},
        overlayDescriptors: <T>(defaults: readonly T[]) => defaults,
    };
});

import { CommitteesModule } from '../../module';
import {
    BuildCommandCenterStatsSummary,
    BuildCommitteeActionItemsSummary,
    BuildCommitteeHealthSummary,
    BuildMyCommitteesOverviewSummary,
    COMMITTEES_ACTION_ITEMS_SUPPORTED_SURFACES,
    COMMITTEES_ACTION_ITEMS_WIDGET_CLASS,
    COMMITTEES_ACTION_ITEMS_WIDGET_METADATA,
    COMMITTEES_COMMAND_CENTER_STATS_SUPPORTED_SURFACES,
    COMMITTEES_COMMAND_CENTER_STATS_WIDGET_CLASS,
    COMMITTEES_COMMAND_CENTER_STATS_WIDGET_METADATA,
    COMMITTEES_HEALTH_SUMMARY_SUPPORTED_SURFACES,
    COMMITTEES_HEALTH_SUMMARY_WIDGET_CLASS,
    COMMITTEES_HEALTH_SUMMARY_WIDGET_METADATA,
    COMMITTEES_MY_OVERVIEW_SUPPORTED_SURFACES,
    COMMITTEES_MY_OVERVIEW_WIDGET_CLASS,
    COMMITTEES_MY_OVERVIEW_WIDGET_METADATA,
    COMMITTEES_SOURCE_APP,
    CommitteesActionItemsWidgetComponent,
    CommitteesCommandCenterStatsWidgetComponent,
    CommitteesHealthSummaryWidgetComponent,
    CommitteesMyOverviewWidgetComponent,
    ENTITY_COMMITTEES,
    ENTITY_MEETING_GOVERNANCES,
    ENTITY_MEETING_LINKS,
    ENTITY_MEMBERSHIPS,
    ENTITY_MINUTES,
    ENTITY_PEOPLE,
    ENTITY_ROLES,
    ENTITY_TASKS,
    ENTITY_TASK_LINKS,
    ENTITY_TERMS,
    LoadCommitteesWidgets,
    type CommitteesWidgetHostProps,
} from '../index';

const HERE = dirname(fileURLToPath(import.meta.url));
const WIDGET_DIR = resolve(HERE, '..');
const METADATA_COMPONENTS_PATH = resolve(
    WIDGET_DIR,
    '../../../../../metadata/components/.committees-components.json',
);

const USER_UUID = '11111111-1111-4111-8111-111111111111';
const PERSON_UUID = '22222222-2222-4222-8222-222222222222';
const COMMITTEE_A = '44444444-4444-4444-8444-444444444444';
const COMMITTEE_B = '55555555-5555-4555-8555-555555555555';
const TERM_A = '66666666-6666-4666-8666-666666666666';
const TERM_B = '77777777-7777-4777-8777-777777777777';
const MEETING_A = '88888888-8888-4888-8888-888888888888';
const TASK_A = '99999999-9999-4999-8999-999999999999';
const TASK_B = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MINUTE_A = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const MEM_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ROLE_CHAIR = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ROLE_MEMBER = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

interface CompiledNgModuleDef {
    readonly declarations?: ReadonlyArray<object> | (() => ReadonlyArray<object>);
    readonly exports?: ReadonlyArray<object> | (() => ReadonlyArray<object>);
}

interface CompiledAngularComponentDef {
    readonly standalone?: boolean;
    readonly dependencies?: ReadonlyArray<object> | (() => ReadonlyArray<object>);
}

interface ComponentMetadataRecord {
    readonly fields: {
        readonly ApplicationID: string;
        readonly Name: string;
        readonly Namespace: string;
        readonly Type: string;
        readonly Status: string;
        readonly ApprovalStatus: string;
        readonly ExecutionMode: string;
        readonly DriverClass: string;
        readonly Icon: string;
        readonly Category: string;
        readonly SupportedSurfaces: string;
        readonly Specification: {
            readonly name: string;
            readonly driverClass: string;
            readonly supportedSurfaces: readonly string[];
        };
    };
    readonly primaryKey: {
        readonly ID: string;
    };
}

function unwrapTypeList(raw: ReadonlyArray<object> | (() => ReadonlyArray<object>) | undefined): ReadonlyArray<object> {
    if (!raw) return [];
    return typeof raw === 'function' ? raw() : raw;
}

function createProvider(options?: {
    readonly omitCurrentUser?: boolean;
    readonly deniedEntities?: ReadonlySet<string>;
}): IMetadataProvider {
    const currentUser = options?.omitCurrentUser
        ? undefined
        : ({ ID: USER_UUID, Name: 'Governance Lead' } as UserInfo);
    const denied = options?.deniedEntities ?? new Set<string>();
    const stub: Pick<IMetadataProvider, 'CurrentUser' | 'EntityByName'> = {
        CurrentUser: currentUser as UserInfo,
        EntityByName: (name: string) => {
            const entity = new EntityInfo({ Name: name });
            entity.GetUserPermisions = (user: UserInfo): EntityUserPermissionInfo => {
                const perm = new EntityUserPermissionInfo();
                perm.ID = name;
                perm.Entity = entity;
                perm.User = user;
                perm.CanCreate = false;
                perm.CanRead = !denied.has(name);
                perm.CanUpdate = false;
                perm.CanDelete = false;
                return perm;
            };
            return entity;
        },
    };
    return stub as IMetadataProvider;
}

function createHostProps(overrides?: Partial<CommitteesWidgetHostProps>): CommitteesWidgetHostProps {
    return {
        componentRole: 'widget',
        surface: 'home',
        placementId: 'placement-test',
        sizeClass: 'md',
        hostContext: { userId: USER_UUID },
        userSettings: {},
        onOpenRecord: vi.fn(),
        onInvokeAction: vi.fn(async () => ({ success: true })),
        onNotify: vi.fn(),
        onSaveUserSettings: vi.fn(),
        ...overrides,
    };
}

function createWidgetInstance<T>(factory: (cdr: ChangeDetectorRef) => T): T {
    const injector = Injector.create({
        providers: [
            {
                provide: ChangeDetectorRef,
                useValue: {
                    detectChanges: vi.fn(),
                    markForCheck: vi.fn(),
                    detach: vi.fn(),
                    reattach: vi.fn(),
                    checkNoChanges: vi.fn(),
                },
            },
        ],
    });
    return runInInjectionContext(injector, () => factory(injector.get(ChangeDetectorRef)));
}

function okResult(results: readonly object[]): RunViewResult<object> {
    const partial: Pick<RunViewResult<object>, 'Success' | 'Results' | 'RowCount' | 'TotalRowCount' | 'ExecutionTime' | 'ErrorMessage'> = {
        Success: true,
        Results: [...results],
        RowCount: results.length,
        TotalRowCount: results.length,
        ExecutionTime: 1,
        ErrorMessage: '',
    };
    return partial as RunViewResult<object>;
}

describe('Additional Committees dashboard widgets', () => {
    beforeEach(() => {
        LoadCommitteesWidgets();
        H.runViews.mockReset();
        H.logError.mockReset();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('registers all 4 new widgets under BaseDashboardPart, keeps them standalone, and matches MJ: Components metadata', () => {
        const modDef = (CommitteesModule as { readonly ɵmod?: CompiledNgModuleDef }).ɵmod;
        const declarations = unwrapTypeList(modDef?.declarations);
        const exportsList = unwrapTypeList(modDef?.exports);
        const discovered = DiscoverCompiledWidgets(BaseDashboardPart);
        const metadataRecords = JSON.parse(
            readFileSync(METADATA_COMPONENTS_PATH, 'utf8'),
        ) as ComponentMetadataRecord[];

        const expected = [
            {
                key: COMMITTEES_HEALTH_SUMMARY_WIDGET_CLASS,
                cls: CommitteesHealthSummaryWidgetComponent,
                meta: COMMITTEES_HEALTH_SUMMARY_WIDGET_METADATA,
                surfaces: COMMITTEES_HEALTH_SUMMARY_SUPPORTED_SURFACES,
                icon: 'fa-solid fa-heart-pulse',
            },
            {
                key: COMMITTEES_COMMAND_CENTER_STATS_WIDGET_CLASS,
                cls: CommitteesCommandCenterStatsWidgetComponent,
                meta: COMMITTEES_COMMAND_CENTER_STATS_WIDGET_METADATA,
                surfaces: COMMITTEES_COMMAND_CENTER_STATS_SUPPORTED_SURFACES,
                icon: 'fa-solid fa-chart-simple',
            },
            {
                key: COMMITTEES_ACTION_ITEMS_WIDGET_CLASS,
                cls: CommitteesActionItemsWidgetComponent,
                meta: COMMITTEES_ACTION_ITEMS_WIDGET_METADATA,
                surfaces: COMMITTEES_ACTION_ITEMS_SUPPORTED_SURFACES,
                icon: 'fa-solid fa-list-check',
            },
            {
                key: COMMITTEES_MY_OVERVIEW_WIDGET_CLASS,
                cls: CommitteesMyOverviewWidgetComponent,
                meta: COMMITTEES_MY_OVERVIEW_WIDGET_METADATA,
                surfaces: COMMITTEES_MY_OVERVIEW_SUPPORTED_SURFACES,
                icon: 'fa-solid fa-users',
            },
        ];

        for (const item of expected) {
            const reg = MJGlobal.Instance.ClassFactory.GetRegistration(BaseDashboardPart, item.key);
            expect(reg?.SubClass).toBe(item.cls);
            expect(declarations).not.toContain(item.cls);
            expect(exportsList).not.toContain(item.cls);
            expect(discovered.some((w) => w.CompiledWidgetClassName === item.key)).toBe(true);
            expect(item.meta.sourceApp).toBe(COMMITTEES_SOURCE_APP);
            expect(item.meta.icon).toBe(item.icon);
            expect(item.meta.supportedSurfaces).toEqual(item.surfaces);

            const mdRecord = metadataRecords.find((r) => r.fields.Name === item.key);
            expect(mdRecord).toBeDefined();
            expect(mdRecord?.fields.ApplicationID).toBe('@lookup:MJ: Applications.Name=Committees');
            expect(mdRecord?.fields.Type).toBe('Widget');
            expect(mdRecord?.fields.Status).toBe('Published');
            expect(mdRecord?.fields.ApprovalStatus).toBe('Approved');
            expect(mdRecord?.fields.ExecutionMode).toBe('Compiled');
            expect(mdRecord?.fields.DriverClass).toBe(item.key);
            expect(mdRecord?.fields.Icon).toBe(item.icon);
            expect(mdRecord?.fields.SupportedSurfaces).toBe(item.surfaces.join(','));
            expect(mdRecord?.fields.Specification.driverClass).toBe(item.key);
            expect(mdRecord?.fields.Specification.supportedSurfaces).toEqual(item.surfaces);
            expect(mdRecord?.primaryKey.ID).toMatch(/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/);
        }

        // All 6 metadata IDs are unique
        const ids = metadataRecords.map((r) => r.primaryKey.ID);
        expect(new Set(ids).size).toBe(6);
    });

    it('uses standalone ui-primitives-core components and token-only CSS across all 4 new widgets', async () => {
        await ɵresolveComponentResources(async (url: string) => {
            const widgetPath = resolve(WIDGET_DIR, url);
            return existsSync(widgetPath) ? readFileSync(widgetPath, 'utf8') : '';
        });

        const widgets = [
            { cls: CommitteesHealthSummaryWidgetComponent, base: 'committees-health-summary-widget.component' },
            { cls: CommitteesCommandCenterStatsWidgetComponent, base: 'committees-command-center-stats-widget.component' },
            { cls: CommitteesActionItemsWidgetComponent, base: 'committees-action-items-widget.component' },
            { cls: CommitteesMyOverviewWidgetComponent, base: 'committees-my-overview-widget.component' },
        ];

        for (const { cls, base } of widgets) {
            const cmpDef = (cls as { readonly ɵcmp?: CompiledAngularComponentDef }).ɵcmp;
            expect(cmpDef?.standalone).toBe(true);
            const deps = unwrapTypeList(cmpDef?.dependencies);
            for (const dep of [
                MJSurfaceComponent,
                MJCardComponent,
                MJCardHeaderDirective,
                MJCardBodyDirective,
                MJCardFooterDirective,
                MJStatTileComponent,
                MJMetricComponent,
                MJBadgeComponent,
                MJRowComponent,
                MJRowLeadingDirective,
                MJRowContentDirective,
                MJRowTrailingDirective,
                MJIconComponent,
            ]) {
                expect(deps).toContain(dep);
            }

            const html = readFileSync(resolve(WIDGET_DIR, `${base}.html`), 'utf8');
            const css = readFileSync(resolve(WIDGET_DIR, `${base}.css`), 'utf8');
            expect(html).toContain('<mj-surface');
            expect(html).toContain('Level="bare"');
            expect(html).toContain('[Frameless]="true"');
            expect(css).not.toMatch(/border-left\s*:|outline\s*:/i);
            expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\s*\(/i);
        }
    });

    describe('CommitteesHealthSummaryWidget', () => {
        it('BuildCommitteeHealthSummary sorts AtRisk -> Watch -> Healthy and computes signals', () => {
            const nowMs = Date.UTC(2026, 11, 18, 12, 0, 0);
            const summary = BuildCommitteeHealthSummary({
                committees: [
                    { ID: COMMITTEE_A, Name: 'Healthy Guild', Type: 'Board', Status: 'Active' },
                    { ID: COMMITTEE_B, Name: 'Risk Council', Type: 'Standing', Status: 'Active' },
                ],
                terms: [
                    { ID: TERM_A, ParentID: COMMITTEE_A, Status: 'Active', PlannedCloseAt: new Date(nowMs + 200 * 86_400_000) },
                    { ID: TERM_B, ParentID: COMMITTEE_B, Status: 'Active', PlannedCloseAt: new Date(nowMs + 30 * 86_400_000) },
                ],
                memberships: [{ ID: MEM_A, TermID: TERM_A, PersonID: PERSON_UUID }],
                governances: [{ MeetingID: MEETING_A, CommitteeID: COMMITTEE_B, PredictedQuorumRiskBand: 'High' }],
                meetingLinks: [{ MeetingID: MEETING_A, RecordID: COMMITTEE_B }],
                minutes: [{ ID: MINUTE_A, MeetingID: MEETING_A, ApprovalStatus: 'Draft', __mj_CreatedAt: new Date(nowMs - 40 * 86_400_000) }],
                taskLinks: [{ TaskID: TASK_A, RecordID: COMMITTEE_B }],
                tasks: [{ ID: TASK_A, Status: 'Open', DueAt: new Date(nowMs - 5 * 86_400_000) }],
                nowMs,
            });

            expect(summary.TotalCommittees).toBe(2);
            expect(summary.AtRiskCount).toBe(1);
            expect(summary.HealthyCount).toBe(1);
            expect(summary.PendingMinutesTotal).toBe(1);
            expect(summary.VisibleCommittees[0].CommitteeID).toBe(COMMITTEE_B);
            expect(summary.VisibleCommittees[0].Health).toBe('AtRisk');
            expect(summary.VisibleCommittees[0].SignalsLabel).toContain('Quorum risk');
            expect(summary.VisibleCommittees[0].SignalsLabel).toContain('Minutes draft 40d');
            expect(summary.VisibleCommittees[1].Health).toBe('Healthy');
        });

        it('fails closed without CurrentUser/scope and loads/opens records when scoped', async () => {
            const widget = createWidgetInstance((cdr) => new CommitteesHealthSummaryWidgetComponent(cdr));
            widget.Provider = createProvider({ omitCurrentUser: true });
            widget.WidgetHostProps = createHostProps({ userSettings: { committeeId: COMMITTEE_A } });
            await widget.loadContent();
            expect(H.runViews).not.toHaveBeenCalled();

            const onOpenRecord = vi.fn();
            widget.Provider = createProvider();
            widget.WidgetHostProps = createHostProps({ userSettings: { committeeId: COMMITTEE_A }, onOpenRecord });
            H.runViews
                .mockResolvedValueOnce([okResult([{ ID: COMMITTEE_A, Name: 'Standards Board' }])])
                .mockResolvedValueOnce([
                    okResult([{ ID: COMMITTEE_A, Name: '**Standards Board**', Type: 'Board', Status: 'Active' }]),
                    okResult([{ ID: TERM_A, ParentID: COMMITTEE_A, Status: 'Active', PlannedCloseAt: '2028-01-01T00:00:00Z' }]),
                    okResult([]),
                    okResult([]),
                    okResult([]),
                ])
                .mockResolvedValueOnce([okResult([{ ID: MEM_A, TermID: TERM_A, PersonID: PERSON_UUID, Role: 'Chair' }])]);

            await widget.loadContent();
            expect(widget.ErrorMessage).toBeNull();
            expect(widget.Summary.VisibleCommittees[0].Name).toBe('Standards Board');
            const stage1 = H.runViews.mock.calls[1][0] as RunViewParams[];
            expect(stage1.map((q) => q.EntityName)).toEqual([
                ENTITY_COMMITTEES,
                ENTITY_TERMS,
                ENTITY_MEETING_GOVERNANCES,
                ENTITY_MEETING_LINKS,
                ENTITY_TASK_LINKS,
            ]);

            widget.OnOpenCommittee(widget.Summary.VisibleCommittees[0]);
            expect(onOpenRecord).toHaveBeenCalledWith({
                entityName: ENTITY_COMMITTEES,
                primaryKey: [{ fieldName: 'ID', value: COMMITTEE_A }],
                openMode: 'default',
            });
        });
    });

    describe('CommitteesCommandCenterStatsWidget', () => {
        it('BuildCommandCenterStatsSummary computes KPIs, expiring spotlight, overdue days, and pending minutes', () => {
            const nowMs = Date.UTC(2026, 11, 18, 12, 0, 0);
            const summary = BuildCommandCenterStatsSummary({
                committees: [
                    { ID: COMMITTEE_A, Name: 'Audit', Status: 'Active', __mj_CreatedAt: '2026-03-01T00:00:00Z' },
                    { ID: COMMITTEE_B, Name: 'Legacy', Status: 'Inactive', __mj_CreatedAt: '2024-01-01T00:00:00Z' },
                ],
                terms: [
                    { ID: TERM_A, ParentID: COMMITTEE_A, Status: 'Active', PlannedCloseAt: new Date(nowMs + 20 * 86_400_000) },
                ],
                memberships: [{ ID: MEM_A, TermID: TERM_A, PersonID: PERSON_UUID }],
                taskLinks: [{ TaskID: TASK_A, RecordID: COMMITTEE_A }],
                tasks: [{ ID: TASK_A, Status: 'Open', DueAt: new Date(nowMs - 10 * 86_400_000) }],
                meetingLinks: [{ MeetingID: MEETING_A, RecordID: COMMITTEE_A }],
                minutes: [{ ID: MINUTE_A, MeetingID: MEETING_A, ApprovalStatus: 'PendingApproval' }],
                nowMs,
            });

            expect(summary.TotalCommittees).toBe(2);
            expect(summary.ActiveCommittees).toBe(1);
            expect(summary.NewThisYear).toBe(1);
            expect(summary.ServingMembers).toBe(1);
            expect(summary.TotalSeats).toBe(1);
            expect(summary.TermsExpiringSoon).toBe(1);
            expect(summary.OverdueActions).toBe(1);
            expect(summary.OldestOverdueDays).toBe(10);
            expect(summary.PendingMinutes).toBe(1);
            expect(summary.ExpiringCommittees[0].CommitteeID).toBe(COMMITTEE_A);
            expect(summary.ExpiringCommittees[0].Tone).toBe('error');
        });

        it('logs errors via LogError when committee query fails', async () => {
            const widget = createWidgetInstance((cdr) => new CommitteesCommandCenterStatsWidgetComponent(cdr));
            widget.Provider = createProvider();
            widget.WidgetHostProps = createHostProps({ userSettings: { committeeId: COMMITTEE_A } });
            H.runViews
                .mockResolvedValueOnce([okResult([{ ID: COMMITTEE_A, Name: 'Audit' }])])
                .mockResolvedValueOnce([{ Success: false, Results: [], ErrorMessage: 'Portfolio query failed' }]);

            await widget.loadContent();
            expect(widget.ErrorMessage).toBe('Portfolio query failed');
            expect(H.logError).toHaveBeenCalledWith(
                'CommitteesCommandCenterStatsWidget.loadContent',
                undefined,
                'Portfolio query failed',
            );
        });
    });

    describe('CommitteesActionItemsWidget', () => {
        it('BuildCommitteeActionItemsSummary ranks overdue tasks ahead of pending minutes and normal tasks', () => {
            const nowMs = Date.UTC(2026, 11, 18, 12, 0, 0);
            const summary = BuildCommitteeActionItemsSummary({
                tasks: [
                    { ID: TASK_A, Name: 'Publish **agenda**', Status: 'Open', Priority: 'Low', DueAt: new Date(nowMs + 20 * 86_400_000) },
                    { ID: TASK_B, Name: 'File charter', Status: 'InProgress', Priority: 'High', DueAt: new Date(nowMs - 3 * 86_400_000) },
                ],
                taskLinks: [
                    { TaskID: TASK_A, RecordID: COMMITTEE_A },
                    { TaskID: TASK_B, RecordID: COMMITTEE_A },
                ],
                minutes: [
                    { ID: MINUTE_A, MeetingID: MEETING_A, Meeting: 'Q4 Review', ApprovalStatus: 'PendingApproval', __mj_CreatedAt: new Date(nowMs - 4 * 86_400_000) },
                ],
                meetingLinks: [{ MeetingID: MEETING_A, RecordID: COMMITTEE_A }],
                committeeNamesById: new Map([[COMMITTEE_A.toLowerCase(), 'Governance']]),
                nowMs,
            });

            expect(summary.TotalCount).toBe(3);
            expect(summary.OverdueTaskCount).toBe(1);
            expect(summary.OpenTaskCount).toBe(2);
            expect(summary.PendingMinutesCount).toBe(1);
            expect(summary.VisibleItems[0].RecordID).toBe(TASK_B);
            expect(summary.VisibleItems[0].StatusLabel).toBe('Overdue');
            expect(summary.VisibleItems[1].Kind).toBe('minutes');
            expect(summary.VisibleItems[2].Title).toBe('Publish agenda');
        });

        it('loads scoped tasks and minutes and emits onOpenRecord for both entity types', async () => {
            const onOpenRecord = vi.fn();
            const widget = createWidgetInstance((cdr) => new CommitteesActionItemsWidgetComponent(cdr));
            widget.Provider = createProvider();
            widget.WidgetHostProps = createHostProps({ userSettings: { committeeId: COMMITTEE_A }, onOpenRecord });

            H.runViews
                .mockResolvedValueOnce([okResult([{ ID: COMMITTEE_A, Name: 'Governance' }])])
                .mockResolvedValueOnce([
                    okResult([{ TaskID: TASK_A, RecordID: COMMITTEE_A }]),
                    okResult([{ MeetingID: MEETING_A, RecordID: COMMITTEE_A }]),
                ])
                .mockResolvedValueOnce([
                    okResult([{ ID: TASK_A, Name: 'Review bylaws', Status: 'Open', Priority: 'High', DueAt: '2020-01-01T00:00:00Z' }]),
                    okResult([{ ID: MINUTE_A, MeetingID: MEETING_A, Meeting: 'Board Meeting', ApprovalStatus: 'PendingApproval', __mj_CreatedAt: '2026-12-01T00:00:00Z' }]),
                ]);

            await widget.loadContent();
            expect(widget.Summary.TotalCount).toBe(2);
            expect(widget.Summary.OverdueTaskCount).toBe(1);

            const stage2 = H.runViews.mock.calls[2][0] as RunViewParams[];
            expect(stage2.map((q) => q.EntityName)).toEqual([ENTITY_TASKS, ENTITY_MINUTES]);

            widget.OnOpenItem(widget.Summary.VisibleItems[0]);
            expect(onOpenRecord).toHaveBeenCalledWith({
                entityName: ENTITY_TASKS,
                primaryKey: [{ fieldName: 'ID', value: TASK_A }],
                openMode: 'default',
            });
            widget.OnOpenItem(widget.Summary.VisibleItems[1]);
            expect(onOpenRecord).toHaveBeenCalledWith({
                entityName: ENTITY_MINUTES,
                primaryKey: [{ fieldName: 'ID', value: MINUTE_A }],
                openMode: 'default',
            });
        });
    });

    describe('CommitteesMyOverviewWidget', () => {
        it('BuildMyCommitteesOverviewSummary computes voting/officer counts and flags renewal due', () => {
            const nowMs = Date.UTC(2026, 11, 18, 12, 0, 0);
            const summary = BuildMyCommitteesOverviewSummary({
                memberships: [
                    { ID: MEM_A, TermID: TERM_A, PersonID: PERSON_UUID, RoleID: ROLE_CHAIR, Role: 'Chair', Status: 'Active', RenewalIntent: null },
                    { ID: '12121212-1212-4121-8121-121212121212', TermID: TERM_B, PersonID: PERSON_UUID, RoleID: ROLE_MEMBER, Role: 'Member', Status: 'Active', RenewalIntent: 'Yes' },
                ],
                terms: [
                    { ID: TERM_A, ParentID: COMMITTEE_A, Status: 'Active', PlannedCloseAt: new Date(nowMs + 20 * 86_400_000) },
                    { ID: TERM_B, ParentID: COMMITTEE_B, Status: 'Active', PlannedCloseAt: new Date(nowMs + 180 * 86_400_000) },
                ],
                roles: [
                    { ID: ROLE_CHAIR, Name: 'Chair', IsVotingRole: true, IsOfficer: true },
                    { ID: ROLE_MEMBER, Name: 'Member', IsVotingRole: true, IsOfficer: false },
                ],
                committeeNamesById: new Map([
                    [COMMITTEE_A.toLowerCase(), 'Executive Board'],
                    [COMMITTEE_B.toLowerCase(), 'Finance'],
                ]),
                nowMs,
            });

            expect(summary.TotalSeats).toBe(2);
            expect(summary.VotingSeatCount).toBe(2);
            expect(summary.OfficerSeatCount).toBe(1);
            expect(summary.RenewalNeededCount).toBe(1);
            expect(summary.VisibleSeats[0].CommitteeID).toBe(COMMITTEE_A);
            expect(summary.VisibleSeats[0].StatusLabel).toBe('Renewal Due');
            expect(summary.VisibleSeats[1].StatusLabel).toBe('Voting');
        });

        it('loads user-scoped active seats via People -> Memberships and emits onOpenRecord', async () => {
            const onOpenRecord = vi.fn();
            const widget = createWidgetInstance((cdr) => new CommitteesMyOverviewWidgetComponent(cdr));
            widget.Provider = createProvider();
            widget.WidgetHostProps = createHostProps({ hostContext: { userId: USER_UUID }, onOpenRecord });

            H.runViews
                .mockResolvedValueOnce([okResult([{ ID: PERSON_UUID }])])
                .mockResolvedValueOnce([okResult([{ TermID: TERM_A }])])
                .mockResolvedValueOnce([okResult([{ ID: TERM_A, ParentID: COMMITTEE_A }])])
                .mockResolvedValueOnce([okResult([{ ID: COMMITTEE_A, Name: 'Executive Board' }])])
                .mockResolvedValueOnce([
                    okResult([{ ID: TERM_A, ParentID: COMMITTEE_A, Status: 'Active', PlannedCloseAt: '2028-06-30T00:00:00Z' }]),
                    okResult([{ ID: ROLE_CHAIR, Name: 'Chair', IsVotingRole: true, IsOfficer: true }]),
                ])
                .mockResolvedValueOnce([
                    okResult([{ ID: MEM_A, TermID: TERM_A, PersonID: PERSON_UUID, RoleID: ROLE_CHAIR, Role: 'Chair', Status: 'Active', RenewalIntent: null }]),
                ]);

            await widget.loadContent();
            expect(widget.ErrorMessage).toBeNull();
            expect(widget.Summary.TotalSeats).toBe(1);
            expect(widget.Summary.OfficerSeatCount).toBe(1);

            const stage1 = H.runViews.mock.calls[4][0] as RunViewParams[];
            expect(stage1.map((q) => q.EntityName)).toEqual([ENTITY_TERMS, ENTITY_ROLES]);
            const stage2 = H.runViews.mock.calls[5][0] as RunViewParams[];
            expect(stage2[0].EntityName).toBe(ENTITY_MEMBERSHIPS);

            widget.OnOpenCommittee(widget.Summary.VisibleSeats[0]);
            expect(onOpenRecord).toHaveBeenCalledWith({
                entityName: ENTITY_COMMITTEES,
                primaryKey: [{ fieldName: 'ID', value: COMMITTEE_A }],
                openMode: 'default',
            });
        });
    });
});
