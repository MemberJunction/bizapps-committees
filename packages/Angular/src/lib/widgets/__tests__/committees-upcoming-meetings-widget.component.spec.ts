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
    BuildUpcomingMeetingsSummary,
    COMMITTEES_SOURCE_APP,
    COMMITTEES_UPCOMING_MEETINGS_SUPPORTED_SURFACES,
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA,
    CommitteesUpcomingMeetingsWidgetComponent,
    ENTITY_COMMITTEES,
    ENTITY_MEETINGS,
    ENTITY_MEETING_AGENDA_ITEMS,
    ENTITY_MEETING_GOVERNANCES,
    ENTITY_MEETING_LINKS,
    ENTITY_MEMBERSHIPS,
    ENTITY_PEOPLE,
    ENTITY_TERMS,
    LoadCommitteesWidgets,
    UPCOMING_MEETINGS_QUERY_FIELDS,
    type CommitteesWidgetHostProps,
} from '../index';

const HERE = dirname(fileURLToPath(import.meta.url));
const WIDGET_DIR = resolve(HERE, '..');

const USER_UUID = '11111111-1111-4111-8111-111111111111';
const PERSON_UUID = '22222222-2222-4222-8222-222222222222';
const TERM_UUID = '33333333-3333-4333-8333-333333333333';
const COMMITTEE_UUID = '44444444-4444-4444-8444-444444444444';
const MEETING_UUID_1 = '55555555-5555-4555-8555-555555555555';
const MEETING_UUID_2 = '66666666-6666-4666-8666-666666666666';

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
        : ({ ID: userId ?? '', Name: 'Committee Member' } as UserInfo);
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
        surface: 'dashboard',
        placementId: 'placement-upcoming-meetings',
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
    readonly widget: CommitteesUpcomingMeetingsWidgetComponent;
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
        () => new CommitteesUpcomingMeetingsWidgetComponent(injector.get(ChangeDetectorRef)),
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

describe('CommitteesUpcomingMeetingsWidgetComponent', () => {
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
            COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
        );
        expect(reg?.SubClass).toBe(CommitteesUpcomingMeetingsWidgetComponent);

        const modDef = (CommitteesModule as { readonly ɵmod?: CompiledNgModuleDef }).ɵmod;
        const declarations = unwrapTypeList(modDef?.declarations);
        const exportsList = unwrapTypeList(modDef?.exports);
        expect(declarations).not.toContain(CommitteesUpcomingMeetingsWidgetComponent);
        expect(exportsList).not.toContain(CommitteesUpcomingMeetingsWidgetComponent);

        const meta = CommitteesUpcomingMeetingsWidgetComponent.WidgetDiscoveryMetadata;
        expect(meta).toBe(COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA);
        expect(meta.id).toBe('CommitteesUpcomingMeetingsWidget');
        expect(meta.WidgetId).toBe('CommitteesUpcomingMeetingsWidget');
        expect(meta.Name).toBe('CommitteesUpcomingMeetingsWidget');
        expect(meta.classRegistrationKey).toBe('CommitteesUpcomingMeetingsWidget');
        expect(meta.CompiledWidgetClassName).toBe('CommitteesUpcomingMeetingsWidget');
        expect(meta.icon).toBe('fa-solid fa-calendar-days');
        expect(meta.Icon).toBe('fa-solid fa-calendar-days');
        expect(meta.kind).toBe('compiled-angular');
        expect(meta.Kind).toBe('compiled-angular');
        expect(meta.supportedSurfaces).toEqual(['home', 'dashboard', 'tray', 'companion']);
        expect(meta.SupportedSurfaces).toEqual(COMMITTEES_UPCOMING_MEETINGS_SUPPORTED_SURFACES);
        expect(meta.defaultSpan).toEqual({ colSpan: 6, rowSpan: 2 });
        expect(meta.DefaultColSpan).toBe(6);
        expect(meta.DefaultRowSpan).toBe(2);
        expect(meta.sourceApp).toBe(COMMITTEES_SOURCE_APP);

        const discovered = DiscoverCompiledWidgets(BaseDashboardPart);
        expect(discovered.some((w) => w.CompiledWidgetClassName === 'CommitteesUpcomingMeetingsWidget')).toBe(true);
    });

    it('AC-3: issues zero RunView calls and shows empty state when CurrentUser is missing or scope is absent, blank, or non-UUID', async () => {
        const { widget } = createWidget();

        // 1. Missing CurrentUser
        widget.Provider = createProvider({ omitCurrentUser: true });
        widget.WidgetHostProps = createHostProps({ userSettings: { committeeId: COMMITTEE_UUID } });
        await widget.loadContent();
        expect(H.runViews).not.toHaveBeenCalled();
        expect(widget.Summary.VisibleMeetings).toEqual([]);
        expect(widget.Summary.TotalUpcomingCount).toBe(0);
        expect(widget.HasResolvedScope).toBe(false);

        // 2. Non-UUID CurrentUser.ID
        widget.Provider = createProvider({ userId: 'not-a-uuid' });
        await widget.loadContent();
        expect(H.runViews).not.toHaveBeenCalled();
        expect(widget.Summary.VisibleMeetings).toEqual([]);

        // 3. Scope absent (no committeeId, no hostContext.userId, no organizationId)
        widget.Provider = createProvider();
        widget.CommitteeId = undefined;
        widget.WidgetHostProps = createHostProps({ hostContext: {}, userSettings: {} });
        await widget.loadContent();
        expect(H.runViews).not.toHaveBeenCalled();
        expect(widget.Summary.VisibleMeetings).toEqual([]);
        expect(widget.HasResolvedScope).toBe(false);

        // 4. Scope blank
        widget.WidgetHostProps = createHostProps({ userSettings: { committeeId: '   ' } });
        await widget.loadContent();
        expect(H.runViews).not.toHaveBeenCalled();
        expect(widget.Summary.VisibleMeetings).toEqual([]);

        // 5. Scope non-UUID via CommitteeId input and hostContext.userId
        widget.WidgetHostProps = createHostProps({ hostContext: {}, userSettings: {} });
        widget.CommitteeId = 'invalid-committee-id';
        await widget.loadContent();
        expect(H.runViews).not.toHaveBeenCalled();

        widget.CommitteeId = undefined;
        widget.WidgetHostProps = createHostProps({ hostContext: { userId: 'user-1' } });
        await widget.loadContent();
        expect(H.runViews).not.toHaveBeenCalled();
        expect(widget.Summary.VisibleMeetings).toEqual([]);
    });

    it('AC-3: renders empty state when scope is unresolved (committee missing or user has no memberships)', async () => {
        const { widget } = createWidget();
        widget.Provider = createProvider();

        // Unresolved explicit committeeId -> 1 RunViews call, 0 Meetings queries
        widget.WidgetHostProps = createHostProps({ userSettings: { committeeId: COMMITTEE_UUID } });
        H.runViews.mockResolvedValueOnce([okResult([])]);
        await widget.loadContent();
        expect(H.runViews).toHaveBeenCalledTimes(1);
        expect(widget.HasResolvedScope).toBe(false);
        expect(widget.Summary.VisibleMeetings).toEqual([]);

        // Unresolved user scope (no linked Person) -> stops after People check
        H.runViews.mockReset();
        widget.WidgetHostProps = createHostProps({ hostContext: { userId: USER_UUID }, userSettings: {} });
        H.runViews.mockResolvedValueOnce([okResult([])]);
        await widget.loadContent();
        expect(H.runViews).toHaveBeenCalledTimes(1);
        expect(widget.HasResolvedScope).toBe(false);
        expect(widget.Summary.VisibleMeetings).toEqual([]);
    });

    it('AC-3: calls LogError and surfaces error state when RunViews fails or throws', async () => {
        const { widget } = createWidget();
        widget.Provider = createProvider();
        widget.WidgetHostProps = createHostProps({ userSettings: { committeeId: COMMITTEE_UUID } });

        H.runViews.mockResolvedValueOnce([
            {
                Success: false,
                Results: [],
                ErrorMessage: 'Committees query denied',
            },
        ]);
        await widget.loadContent();
        expect(H.logError).toHaveBeenCalledWith(
            'CommitteesUpcomingMeetingsWidget.loadContent',
            undefined,
            'Committees query denied',
        );
        expect(widget.ErrorMessage).toBe('Committees query denied');
        expect(widget.Summary.VisibleMeetings).toEqual([]);

        H.logError.mockReset();
        H.runViews.mockRejectedValueOnce(new Error('GraphQL transport offline'));
        await widget.loadContent();
        expect(H.logError).toHaveBeenCalledTimes(1);
        expect(H.logError.mock.calls[0]?.[0]).toBe('CommitteesUpcomingMeetingsWidget.loadContent');
        expect(H.logError.mock.calls[0]?.[2]).toBeInstanceOf(Error);
        expect(widget.ErrorMessage).toBe('GraphQL transport offline');
        expect(widget.Summary.VisibleMeetings).toEqual([]);
    });

    it('loads scoped upcoming meetings via batched simple RunViews, computes KPIs, strips markdown, and emits onOpenRecord', async () => {
        const { widget } = createWidget();
        const onOpenRecord = vi.fn();
        widget.Provider = createProvider();
        widget.WidgetHostProps = createHostProps({
            surface: 'tray',
            hostContext: { userId: USER_UUID, isCompact: true },
            onOpenRecord,
        });

        const future1 = new Date(Date.now() + 2 * 86_400_000).toISOString();
        const future2 = new Date(Date.now() + 14 * 86_400_000).toISOString();

        H.runViews
            .mockResolvedValueOnce([okResult([{ ID: PERSON_UUID }])]) // People
            .mockResolvedValueOnce([okResult([{ TermID: TERM_UUID }])]) // Memberships
            .mockResolvedValueOnce([okResult([{ ID: TERM_UUID, ParentID: COMMITTEE_UUID }])]) // Terms
            .mockResolvedValueOnce([okResult([{ ID: COMMITTEE_UUID, Name: 'Standards Board' }])]) // Committees
            .mockResolvedValueOnce([
                okResult([{ MeetingID: MEETING_UUID_1, RecordID: COMMITTEE_UUID }]), // Meeting Links
                okResult([
                    {
                        MeetingID: MEETING_UUID_2,
                        CommitteeID: COMMITTEE_UUID,
                        PredictedQuorumRiskBand: 'High',
                        HasExecutiveSession: true,
                    },
                ]), // Meeting Governances
            ])
            .mockResolvedValueOnce([
                okResult([
                    {
                        ID: MEETING_UUID_1,
                        Name: '**Q4 Standards** Review',
                        StartsAt: future1,
                        EndsAt: null,
                        TimeZone: 'UTC',
                        LocationType: 'Virtual',
                        Location: null,
                        VideoJoinURL: 'https://example.test/join',
                        Status: 'Scheduled',
                    },
                    {
                        ID: MEETING_UUID_2,
                        Name: '### Executive Session',
                        StartsAt: future2,
                        EndsAt: null,
                        TimeZone: 'UTC',
                        LocationType: 'InPerson',
                        Location: 'Boardroom A',
                        VideoJoinURL: null,
                        Status: 'Scheduled',
                    },
                ]),
                okResult([
                    { ID: 'a-1', MeetingID: MEETING_UUID_1 },
                    { ID: 'a-2', MeetingID: MEETING_UUID_1 },
                ]),
            ]);

        await widget.loadContent();

        expect(widget.ErrorMessage).toBeNull();
        expect(widget.HasResolvedScope).toBe(true);
        expect(widget.IsCompactSurface).toBe(true);
        expect(widget.Summary.TotalUpcomingCount).toBe(2);
        expect(widget.Summary.ThisWeekCount).toBe(1);
        expect(widget.Summary.QuorumWatchCount).toBe(1);
        expect(widget.Summary.VisibleMeetings[0].Name).toBe('Q4 Standards Review');
        expect(widget.Summary.VisibleMeetings[0].AgendaItemCount).toBe(2);
        expect(widget.Summary.VisibleMeetings[1].Name).toBe('Executive Session');
        expect(widget.Summary.VisibleMeetings[1].StatusLabel).toBe('Quorum Watch');

        const meetingCall = H.runViews.mock.calls[5][0] as RunViewParams[];
        expect(meetingCall[0].EntityName).toBe(ENTITY_MEETINGS);
        expect(meetingCall[0].ResultType).toBe('simple');
        expect(meetingCall[0].MaxRows).toBe(100);
        expect(meetingCall[0].Fields).toEqual([...UPCOMING_MEETINGS_QUERY_FIELDS]);
        expect(meetingCall[1].EntityName).toBe(ENTITY_MEETING_AGENDA_ITEMS);

        widget.OnOpenMeeting(widget.Summary.VisibleMeetings[0]);
        expect(onOpenRecord).toHaveBeenCalledWith({
            entityName: ENTITY_MEETINGS,
            primaryKey: [{ fieldName: 'ID', value: MEETING_UUID_1 }],
            openMode: 'default',
        });
    });

    it('BuildUpcomingMeetingsSummary handles horizon filtering, status exclusions, and maxItems cap deterministically', () => {
        const nowMs = Date.UTC(2026, 10, 30, 12, 0, 0);
        const summary = BuildUpcomingMeetingsSummary({
            meetings: [
                {
                    ID: MEETING_UUID_1,
                    Name: 'Active Now',
                    StartsAt: new Date(nowMs - 30 * 60_000).toISOString(),
                    EndsAt: new Date(nowMs + 30 * 60_000).toISOString(),
                    Status: 'InProgress',
                },
                {
                    ID: MEETING_UUID_2,
                    Name: 'Cancelled Meeting',
                    StartsAt: new Date(nowMs + 86_400_000).toISOString(),
                    Status: 'Cancelled',
                },
            ],
            governances: [
                {
                    MeetingID: MEETING_UUID_1,
                    CommitteeID: COMMITTEE_UUID,
                    PredictedQuorumRiskBand: 'Low',
                },
            ],
            committeeNamesById: new Map([[COMMITTEE_UUID.toLowerCase(), 'Audit Committee']]),
            nowMs,
            horizonDays: 30,
            maxItems: 5,
        });

        expect(summary.TotalUpcomingCount).toBe(1);
        expect(summary.VisibleMeetings[0].StatusLabel).toBe('In Progress');
        expect(summary.VisibleMeetings[0].CommitteeName).toBe('Audit Committee');
    });

    it('AC-4: uses standalone ui-primitives-core components only and token-only CSS without decorative borders or outlines', async () => {
        await ɵresolveComponentResources(async (url: string) => {
            const widgetPath = resolve(WIDGET_DIR, url);
            return existsSync(widgetPath) ? readFileSync(widgetPath, 'utf8') : '';
        });
        const cmpDef = (
            CommitteesUpcomingMeetingsWidgetComponent as { readonly ɵcmp?: CompiledAngularComponentDef }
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

        const html = readFileSync(resolve(WIDGET_DIR, 'committees-upcoming-meetings-widget.component.html'), 'utf8');
        const css = readFileSync(resolve(WIDGET_DIR, 'committees-upcoming-meetings-widget.component.css'), 'utf8');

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

        // Touch entity constants so all imports are cleanly verified
        expect(ENTITY_COMMITTEES).toBe('Committees: Committees');
        expect(ENTITY_PEOPLE).toBe('MJ_BizApps_Common: People');
        expect(ENTITY_MEMBERSHIPS).toBe('Committees: Memberships');
        expect(ENTITY_TERMS).toBe('Committees: Terms');
        expect(ENTITY_MEETING_LINKS).toBe('MJ_BizApps_Tasks: Meeting Links');
        expect(ENTITY_MEETING_GOVERNANCES).toBe('Committees: Meeting Governances');
    });
});
