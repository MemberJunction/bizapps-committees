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
                RunView: (params: RunViewParams, contextUser?: UserInfo) =>
                    H.runViews([params], contextUser).then((results: RunViewResult<object>[]) => results[0]),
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
    BuildOpenMotionsSummary,
    COMMITTEES_OPEN_MOTIONS_SUPPORTED_SURFACES,
    COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
    COMMITTEES_OPEN_MOTIONS_WIDGET_METADATA,
    COMMITTEES_SOURCE_APP,
    CommitteesOpenMotionsWidgetComponent,
    ENTITY_MOTIONS,
    ENTITY_VOTING_ELECTIONS,
    LoadCommitteesWidgets,
    OPEN_MOTIONS_QUERY_FIELDS,
    type CommitteesWidgetHostProps,
} from '../index';

const HERE = dirname(fileURLToPath(import.meta.url));
const WIDGET_DIR = resolve(HERE, '..');

const USER_UUID = '11111111-1111-4111-8111-111111111111';
const COMMITTEE_UUID = '44444444-4444-4444-8444-444444444444';
const MOTION_UUID_1 = '77777777-7777-4777-8777-777777777777';
const MOTION_UUID_2 = '88888888-8888-4888-8888-888888888888';
const ELECTION_UUID = '99999999-9999-4999-8999-999999999999';

interface CompiledNgModuleDef {
    readonly declarations?: ReadonlyArray<object> | (() => ReadonlyArray<object>);
    readonly exports?: ReadonlyArray<object> | (() => ReadonlyArray<object>);
}

interface CompiledAngularComponentDef {
    readonly standalone?: boolean;
    readonly dependencies?: ReadonlyArray<object> | (() => ReadonlyArray<object>);
}

function unwrapTypeList(raw: ReadonlyArray<object> | (() => ReadonlyArray<object>) | undefined): ReadonlyArray<object> {
    if (!raw) return [];
    return typeof raw === 'function' ? raw() : raw;
}

function createProvider(options?: {
    readonly userId?: string | null;
    readonly omitCurrentUser?: boolean;
    readonly deniedEntities?: ReadonlySet<string>;
}): IMetadataProvider {
    const userId = options?.userId === undefined ? USER_UUID : options.userId;
    const currentUser = options?.omitCurrentUser
        ? undefined
        : ({ ID: userId ?? '', Name: 'Committee Chair' } as UserInfo);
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
        surface: 'desktop-widget',
        placementId: 'placement-open-motions',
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

function createWidget(): {
    readonly widget: CommitteesOpenMotionsWidgetComponent;
    readonly markForCheck: ReturnType<typeof vi.fn>;
} {
    const markForCheck = vi.fn();
    const injector = Injector.create({
        providers: [
            {
                provide: ChangeDetectorRef,
                useValue: {
                    detectChanges: vi.fn(),
                    markForCheck,
                    detach: vi.fn(),
                    reattach: vi.fn(),
                    checkNoChanges: vi.fn(),
                },
            },
        ],
    });
    const widget = runInInjectionContext(
        injector,
        () => new CommitteesOpenMotionsWidgetComponent(injector.get(ChangeDetectorRef)),
    );
    return { widget, markForCheck };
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

describe('CommitteesOpenMotionsWidgetComponent', () => {
    beforeEach(() => {
        LoadCommitteesWidgets();
        H.runViews.mockReset();
        H.logError.mockReset();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('AC-1 & AC-2: registers under BaseDashboardPart, stays out of NgModule declarations/exports, and matches exact metadata', () => {
        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseDashboardPart,
            COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
        );
        expect(reg?.SubClass).toBe(CommitteesOpenMotionsWidgetComponent);

        const modDef = (CommitteesModule as { readonly ɵmod?: CompiledNgModuleDef }).ɵmod;
        const declarations = unwrapTypeList(modDef?.declarations);
        const exportsList = unwrapTypeList(modDef?.exports);
        expect(declarations).not.toContain(CommitteesOpenMotionsWidgetComponent);
        expect(exportsList).not.toContain(CommitteesOpenMotionsWidgetComponent);

        const meta = CommitteesOpenMotionsWidgetComponent.WidgetDiscoveryMetadata;
        expect(meta).toBe(COMMITTEES_OPEN_MOTIONS_WIDGET_METADATA);
        expect(meta.id).toBe('CommitteesOpenMotionsWidget');
        expect(meta.WidgetId).toBe('CommitteesOpenMotionsWidget');
        expect(meta.Name).toBe('CommitteesOpenMotionsWidget');
        expect(meta.classRegistrationKey).toBe('CommitteesOpenMotionsWidget');
        expect(meta.CompiledWidgetClassName).toBe('CommitteesOpenMotionsWidget');
        expect(meta.icon).toBe('fa-solid fa-gavel');
        expect(meta.Icon).toBe('fa-solid fa-gavel');
        expect(meta.kind).toBe('compiled-angular');
        expect(meta.Kind).toBe('compiled-angular');
        expect(meta.supportedSurfaces).toEqual(['home', 'dashboard', 'desktop-widget']);
        expect(meta.SupportedSurfaces).toEqual(COMMITTEES_OPEN_MOTIONS_SUPPORTED_SURFACES);
        expect(meta.defaultSpan).toEqual({ colSpan: 6, rowSpan: 2 });
        expect(meta.DefaultColSpan).toBe(6);
        expect(meta.DefaultRowSpan).toBe(2);
        expect(meta.sourceApp).toBe(COMMITTEES_SOURCE_APP);

        const discovered = DiscoverCompiledWidgets(BaseDashboardPart);
        expect(discovered.some((w) => w.CompiledWidgetClassName === 'CommitteesOpenMotionsWidget')).toBe(true);
    });

    it('AC-3: issues zero RunView calls and shows empty state when CurrentUser is missing or scope is absent, blank, or non-UUID', async () => {
        const { widget } = createWidget();

        // 1. Missing CurrentUser
        widget.Provider = createProvider({ omitCurrentUser: true });
        widget.WidgetHostProps = createHostProps({ userSettings: { committeeId: COMMITTEE_UUID } });
        await widget.loadContent();
        expect(H.runViews).not.toHaveBeenCalled();
        expect(widget.Summary.VisibleMotions).toEqual([]);
        expect(widget.Summary.TotalOpenCount).toBe(0);
        expect(widget.HasResolvedScope).toBe(false);

        // 2. Scope absent
        widget.Provider = createProvider();
        widget.CommitteeId = undefined;
        widget.WidgetHostProps = createHostProps({ hostContext: {}, userSettings: {} });
        await widget.loadContent();
        expect(H.runViews).not.toHaveBeenCalled();
        expect(widget.Summary.VisibleMotions).toEqual([]);

        // 3. Scope blank
        widget.WidgetHostProps = createHostProps({ userSettings: { committeeId: '' } });
        await widget.loadContent();
        expect(H.runViews).not.toHaveBeenCalled();

        // 4. Scope non-UUID
        widget.WidgetHostProps = createHostProps({ hostContext: {}, userSettings: { committeeId: 'bad-uuid' } });
        await widget.loadContent();
        expect(H.runViews).not.toHaveBeenCalled();

        widget.WidgetHostProps = createHostProps({ hostContext: { organizationId: 'bad-org' }, userSettings: {} });
        await widget.loadContent();
        expect(H.runViews).not.toHaveBeenCalled();
        expect(widget.Summary.VisibleMotions).toEqual([]);
    });

    it('AC-3: renders empty state when scope is unresolved', async () => {
        const { widget } = createWidget();
        widget.Provider = createProvider();
        widget.WidgetHostProps = createHostProps({ userSettings: { committeeId: COMMITTEE_UUID } });

        H.runViews.mockResolvedValueOnce([okResult([])]);
        await widget.loadContent();

        expect(H.runViews).toHaveBeenCalledTimes(1);
        expect(widget.HasResolvedScope).toBe(false);
        expect(widget.Summary.VisibleMotions).toEqual([]);
    });

    it('AC-3: calls LogError and populates ErrorMessage on RunViews failure or exception', async () => {
        const { widget } = createWidget();
        widget.Provider = createProvider();
        widget.WidgetHostProps = createHostProps({ userSettings: { committeeId: COMMITTEE_UUID } });

        H.runViews
            .mockResolvedValueOnce([okResult([{ ID: COMMITTEE_UUID, Name: 'Standards Board' }])])
            .mockResolvedValueOnce([
                {
                    Success: false,
                    Results: [],
                    ErrorMessage: 'Motions view failed',
                },
            ]);
        await widget.loadContent();
        expect(H.logError).toHaveBeenCalledWith(
            'CommitteesOpenMotionsWidget.loadContent',
            undefined,
            'Motions view failed',
        );
        expect(widget.ErrorMessage).toBe('Motions view failed');

        H.logError.mockReset();
        H.runViews.mockRejectedValueOnce(new Error('Unexpected socket error'));
        await widget.loadContent();
        expect(H.logError).toHaveBeenCalledTimes(1);
        expect(H.logError.mock.calls[0]?.[0]).toBe('CommitteesOpenMotionsWidget.loadContent');
        expect(H.logError.mock.calls[0]?.[2]).toBeInstanceOf(Error);
        expect(widget.ErrorMessage).toBe('Unexpected socket error');
    });

    it('loads scoped pending motions and linked voting elections, computes tallies, strips markdown, and emits onOpenRecord', async () => {
        const { widget } = createWidget();
        const onOpenRecord = vi.fn();
        widget.Provider = createProvider();
        widget.WidgetHostProps = createHostProps({
            surface: 'desktop-widget',
            userSettings: { committeeId: COMMITTEE_UUID },
            onOpenRecord,
        });

        const closesSoonIso = new Date(Date.now() + 12 * 60 * 60_000).toISOString();

        H.runViews
            .mockResolvedValueOnce([okResult([{ ID: COMMITTEE_UUID, Name: 'Standards Board' }])])
            .mockResolvedValueOnce([
                okResult([
                    {
                        ID: MOTION_UUID_1,
                        CommitteeID: COMMITTEE_UUID,
                        Committee: 'Standards Board',
                        MeetingID: null,
                        Meeting: null,
                        Name: '**Adopt Cheddar Standard v2**',
                        Result: 'Pending',
                        YesCount: 5,
                        NoCount: 1,
                        AbstainCount: 1,
                        VotingElectionID: ELECTION_UUID,
                    },
                    {
                        ID: MOTION_UUID_2,
                        CommitteeID: COMMITTEE_UUID,
                        Committee: 'Standards Board',
                        MeetingID: '12121212-1212-4121-8121-121212121212',
                        Meeting: 'Q4 Session',
                        Name: '### Approve Budget Addendum',
                        Result: 'Pending',
                        YesCount: 0,
                        NoCount: 0,
                        AbstainCount: 0,
                        VotingElectionID: null,
                    },
                ]),
            ])
            .mockResolvedValueOnce([
                okResult([
                    {
                        ID: ELECTION_UUID,
                        Name: 'Adopt Cheddar Standard v2',
                        Status: 'Open',
                        SecrecyMode: 'Confidential',
                        ClosesAt: closesSoonIso,
                    },
                ]),
            ]);

        await widget.loadContent();

        expect(widget.ErrorMessage).toBeNull();
        expect(widget.HasResolvedScope).toBe(true);
        expect(widget.IsCompactSurface).toBe(true);
        expect(widget.Summary.TotalOpenCount).toBe(2);
        expect(widget.Summary.LiveBallotCount).toBe(1);
        expect(widget.Summary.FloorMotionCount).toBe(1);
        expect(widget.Summary.TotalVotesCast).toBe(7);

        expect(widget.Summary.VisibleMotions[0].Name).toBe('Adopt Cheddar Standard v2');
        expect(widget.Summary.VisibleMotions[0].StatusLabel).toBe('Closes Soon');
        expect(widget.Summary.VisibleMotions[0].TallyLabel).toBe('5Y · 1N · 1A');
        expect(widget.Summary.VisibleMotions[0].ContextLabel).toBe('Standards Board · Between-meeting e-ballot');

        expect(widget.Summary.VisibleMotions[1].Name).toBe('Approve Budget Addendum');
        expect(widget.Summary.VisibleMotions[1].StatusLabel).toBe('Pending');
        expect(widget.Summary.VisibleMotions[1].ContextLabel).toBe('Standards Board · Q4 Session');

        const motionsCall = H.runViews.mock.calls[1][0] as RunViewParams[];
        expect(motionsCall[0].EntityName).toBe(ENTITY_MOTIONS);
        expect(motionsCall[0].ResultType).toBe('simple');
        expect(motionsCall[0].MaxRows).toBe(100);
        expect(motionsCall[0].Fields).toEqual([...OPEN_MOTIONS_QUERY_FIELDS]);

        const electionsCall = H.runViews.mock.calls[2][0] as RunViewParams[];
        expect(electionsCall[0].EntityName).toBe(ENTITY_VOTING_ELECTIONS);
        expect(electionsCall[0].ResultType).toBe('simple');

        widget.OnOpenMotion(widget.Summary.VisibleMotions[0]);
        expect(onOpenRecord).toHaveBeenCalledWith({
            entityName: ENTITY_MOTIONS,
            primaryKey: [{ fieldName: 'ID', value: MOTION_UUID_1 }],
            openMode: 'default',
        });
    });

    it('BuildOpenMotionsSummary excludes non-Pending motions and prioritizes live ballots', () => {
        const nowMs = Date.UTC(2026, 10, 30, 12, 0, 0);
        const summary = BuildOpenMotionsSummary({
            motions: [
                {
                    ID: MOTION_UUID_1,
                    CommitteeID: COMMITTEE_UUID,
                    Name: 'Floor Motion',
                    Result: 'Pending',
                    YesCount: 0,
                    NoCount: 0,
                    AbstainCount: 0,
                },
                {
                    ID: MOTION_UUID_2,
                    CommitteeID: COMMITTEE_UUID,
                    Name: 'Live E-Ballot',
                    Result: 'Pending',
                    VotingElectionID: ELECTION_UUID,
                },
                {
                    ID: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                    CommitteeID: COMMITTEE_UUID,
                    Name: 'Decided Motion',
                    Result: 'Passed',
                },
            ],
            elections: [
                {
                    ID: ELECTION_UUID,
                    Name: 'Live E-Ballot',
                    Status: 'Open',
                    ClosesAt: new Date(nowMs + 5 * 86_400_000).toISOString(),
                },
            ],
            committeeNamesById: new Map([[COMMITTEE_UUID.toLowerCase(), 'Governance Board']]),
            nowMs,
        });

        expect(summary.TotalOpenCount).toBe(2);
        expect(summary.LiveBallotCount).toBe(1);
        expect(summary.VisibleMotions[0].MotionID).toBe(MOTION_UUID_2);
        expect(summary.VisibleMotions[0].StatusLabel).toBe('Live Ballot');
        expect(summary.VisibleMotions[0].TallyLabel).toBe('Ballot open');
    });

    it('AC-4: uses standalone ui-primitives-core components only and token-only CSS without decorative borders or outlines', async () => {
        await ɵresolveComponentResources(async (url: string) => {
            const widgetPath = resolve(WIDGET_DIR, url);
            return existsSync(widgetPath) ? readFileSync(widgetPath, 'utf8') : '';
        });
        const cmpDef = (
            CommitteesOpenMotionsWidgetComponent as { readonly ɵcmp?: CompiledAngularComponentDef }
        ).ɵcmp;
        expect(cmpDef?.standalone).toBe(true);
        const deps = unwrapTypeList(cmpDef?.dependencies);
        expect(deps).toContain(MJSurfaceComponent);
        expect(deps).toContain(MJCardComponent);
        expect(deps).toContain(MJCardHeaderDirective);
        expect(deps).toContain(MJCardBodyDirective);
        expect(deps).toContain(MJCardFooterDirective);
        expect(deps).toContain(MJStatTileComponent);
        expect(deps).toContain(MJMetricComponent);
        expect(deps).toContain(MJBadgeComponent);
        expect(deps).toContain(MJRowComponent);
        expect(deps).toContain(MJRowLeadingDirective);
        expect(deps).toContain(MJRowContentDirective);
        expect(deps).toContain(MJRowTrailingDirective);
        expect(deps).toContain(MJIconComponent);

        const html = readFileSync(resolve(WIDGET_DIR, 'committees-open-motions-widget.component.html'), 'utf8');
        const css = readFileSync(resolve(WIDGET_DIR, 'committees-open-motions-widget.component.css'), 'utf8');

        expect(html).toContain('<mj-surface');
        expect(html).toContain('Level="bare"');
        expect(html).toContain('[Frameless]="true"');
        expect(html).toContain('Padding="none"');
        expect(html).toContain('<mj-stat-tile');
        expect(html).toContain('<mj-metric');
        expect(html).toContain('<mj-badge');
        expect(html).toContain('<mj-row');
        expect(html).toContain('<mj-icon');
        expect(css).not.toMatch(/border-left\s*:|outline\s*:/i);
        expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\s*\(/i);
    });
});
