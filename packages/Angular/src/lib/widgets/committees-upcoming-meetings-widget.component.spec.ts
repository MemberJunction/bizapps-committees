// @vitest-environment jsdom
import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reflectComponentType } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import type {
    EntityInfo,
    EntityUserPermissionInfo,
    IMetadataProvider,
    IRunViewProvider,
    RunViewParams,
    RunViewResult,
    UserInfo,
} from '@memberjunction/core';
import { MJGlobal } from '@memberjunction/global';
import { BaseDashboardPart, DiscoverCompiledWidgets } from '@memberjunction/ng-dashboard-viewer';
import { NavigationService } from '@memberjunction/ng-shared';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
    BuildUpcomingMeetingsFilter,
    BuildUpcomingMeetingsSummary,
    COMMITTEES_MEETING_GOVERNANCES_ENTITY,
    COMMITTEES_MEETINGS_ENTITY,
    COMMITTEES_SOURCE_APP,
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA,
    CommitteesUpcomingMeetingsWidgetComponent,
    LoadCommitteesUpcomingMeetingsWidget,
    LoadCommitteesWidgets,
    ResolveUpcomingMeetingsMaxRows,
    UPCOMING_MEETINGS_SUPPORTED_SURFACES,
    type CommitteesWidgetHostProps,
    type MeetingGovernanceCommitteeRow,
    type UpcomingMeetingRow,
} from './index';

const WIDGETS_DIR = dirname(fileURLToPath(import.meta.url));
const PUBLIC_API_PATH = resolve(WIDGETS_DIR, '../../public-api.ts');

const MEETING_1 = '11111111-1111-4111-8111-111111111101';
const MEETING_2 = '11111111-1111-4111-8111-111111111102';
const MEETING_3 = '11111111-1111-4111-8111-111111111103';
const MEETING_4 = '11111111-1111-4111-8111-111111111104';

const COMMITTEE_AUDIT = '22222222-2222-4222-8222-222222222201';
const COMMITTEE_FINANCE = '22222222-2222-4222-8222-222222222202';
const COMMITTEE_STANDARDS = '22222222-2222-4222-8222-222222222203';

type StubRow =
    | UpcomingMeetingRow
    | MeetingGovernanceCommitteeRow
    | Record<string, string | number | boolean | null>;

interface StubProviderOptions {
    canReadMeetings?: boolean;
    canReadGovernances?: boolean;
    onRunView?: (params: RunViewParams) => RunViewResult<StubRow> | Promise<RunViewResult<StubRow>>;
    onRunViews?: (
        params: RunViewParams[],
    ) => RunViewResult<StubRow>[] | Promise<RunViewResult<StubRow>[]>;
}

function makeOkResult<T>(rows: T[]): RunViewResult<T> {
    return {
        Success: true,
        Results: rows,
        UserViewRunID: '',
        RowCount: rows.length,
        TotalRowCount: rows.length,
        ExecutionTime: 1,
        ErrorMessage: '',
    };
}

function makeErrorResult<T>(message: string): RunViewResult<T> {
    return {
        Success: false,
        Results: [],
        UserViewRunID: '',
        RowCount: 0,
        TotalRowCount: 0,
        ExecutionTime: 1,
        ErrorMessage: message,
    };
}

function createStubProvider(options: StubProviderOptions = {}) {
    const runViewSpy = vi.fn(
        async (params: RunViewParams): Promise<RunViewResult<StubRow>> => {
            if (options.onRunView) {
                return options.onRunView(params);
            }
            return makeOkResult<StubRow>([]);
        },
    );
    const runViewsSpy = vi.fn(
        async (paramsList: RunViewParams[]): Promise<RunViewResult<StubRow>[]> => {
            if (options.onRunViews) {
                return options.onRunViews(paramsList);
            }
            return paramsList.map(() => makeOkResult<StubRow>([]));
        },
    );

    const currentUser = {
        ID: 'user-1',
        Name: 'Committee Member',
        Email: 'member@cheese.org',
    } as Partial<UserInfo> as UserInfo;
    const makeEntityInfo = (name: string, canRead: boolean): EntityInfo => {
        const entityPartial: Partial<EntityInfo> = {
            Name: name,
            GetUserPermisions: () =>
                ({ CanRead: canRead }) as Partial<EntityUserPermissionInfo> as EntityUserPermissionInfo,
        };
        return entityPartial as EntityInfo;
    };

    const entities: EntityInfo[] = [
        makeEntityInfo(COMMITTEES_MEETINGS_ENTITY, options.canReadMeetings ?? true),
        makeEntityInfo(COMMITTEES_MEETING_GOVERNANCES_ENTITY, options.canReadGovernances ?? true),
    ];

    const providerStub: Partial<IMetadataProvider> & Partial<IRunViewProvider> = {
        CurrentUser: currentUser,
        Entities: entities,
        EntityByName: (name: string) => entities.find((e) => e.Name === name),
        RunView: runViewSpy as IRunViewProvider['RunView'],
        RunViews: runViewsSpy as IRunViewProvider['RunViews'],
    };
    const provider = providerStub as IMetadataProvider;

    return { provider, runViewSpy, runViewsSpy };
}

function createHostProps(overrides: Partial<CommitteesWidgetHostProps> = {}): CommitteesWidgetHostProps {
    return {
        componentRole: 'widget',
        surface: 'dashboard',
        placementId: 'committees-upcoming-meetings-1',
        sizeClass: 'md',
        hostContext: {
            applicationName: 'MJExplorer',
            isCompact: false,
        },
        userSettings: {},
        onOpenRecord: vi.fn(),
        onInvokeAction: vi.fn().mockResolvedValue({ success: true }),
        onNotify: vi.fn(),
        onSaveUserSettings: vi.fn(),
        ...overrides,
    };
}

function daysFromNowIso(days: number, now: Date = new Date()): string {
    return new Date(now.getTime() + days * 86_400_000).toISOString();
}

let angularTestEnvInitialized = false;

describe('CommitteesUpcomingMeetingsWidgetComponent', () => {
    beforeAll(() => {
        if (!angularTestEnvInitialized) {
            try {
                TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
            } catch {
                // Already initialized
            }
            angularTestEnvInitialized = true;
        }
    });

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    it('S1-AC-1: registers BaseDashboardPart CommitteesUpcomingMeetingsWidget and exports from public-api.ts', () => {
        LoadCommitteesUpcomingMeetingsWidget();
        LoadCommitteesWidgets();

        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseDashboardPart,
            COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
        );
        expect(reg).toBeDefined();
        expect(reg?.SubClass).toBe(CommitteesUpcomingMeetingsWidgetComponent);

        const discovered = DiscoverCompiledWidgets(BaseDashboardPart);
        const match = discovered.find(
            (w) => w.CompiledWidgetClassName === COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
        );
        expect(match).toBeDefined();
        expect(match?.Kind).toBe('compiled-angular');

        const publicApiSource = readFileSync(PUBLIC_API_PATH, 'utf8');
        expect(publicApiSource).toContain("export * from './lib/widgets/index'");
    });

    it('S1-AC-2: exposes exact WidgetDiscoveryMetadata (icon, kind, surfaces, sourceApp)', () => {
        const meta = CommitteesUpcomingMeetingsWidgetComponent.WidgetDiscoveryMetadata;
        expect(meta).toEqual(COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA);
        expect(meta.Icon).toBe('fa-solid fa-calendar-days');
        expect(meta.icon).toBe('fa-solid fa-calendar-days');
        expect(meta.Kind).toBe('compiled-angular');
        expect(meta.kind).toBe('compiled-angular');
        expect(meta.SupportedSurfaces).toEqual(['home', 'dashboard', 'mobile', 'tray']);
        expect(meta.supportedSurfaces).toEqual(['home', 'dashboard', 'mobile', 'tray']);
        expect(meta.surfaces).toEqual(UPCOMING_MEETINGS_SUPPORTED_SURFACES);
        expect(meta.sourceApp).toBe(COMMITTEES_SOURCE_APP);
        expect(meta.sourceApp).toBe('Committees');
        expect(meta.CompiledWidgetClassName).toBe('CommitteesUpcomingMeetingsWidget');
        expect(meta.classRegistrationKey).toBe('CommitteesUpcomingMeetingsWidget');
    });

    it('computes 30-day counts, ascending order, and committee links across multiple committees, statuses, and dates', () => {
        const ref = new Date('2026-11-01T12:00:00.000Z');
        const meetings: UpcomingMeetingRow[] = [
            {
                ID: MEETING_3,
                Name: 'Q4 Standards Review',
                StartsAt: daysFromNowIso(45, ref),
                EndsAt: daysFromNowIso(45.1, ref),
                Status: 'Scheduled',
                LocationType: 'Virtual',
                Location: null,
                VideoJoinURL: 'https://meet.example.com/std',
            },
            {
                ID: MEETING_2,
                Name: 'Audit Executive Session',
                StartsAt: daysFromNowIso(2, ref),
                EndsAt: daysFromNowIso(2.1, ref),
                Status: 'InProgress',
                LocationType: 'Hybrid',
                Location: 'Boardroom A',
                VideoJoinURL: null,
            },
            {
                ID: MEETING_1,
                Name: 'Finance Quarterly Budget',
                StartsAt: daysFromNowIso(12, ref),
                EndsAt: daysFromNowIso(12.1, ref),
                Status: 'Postponed',
                LocationType: 'InPerson',
                Location: 'Room 204',
                VideoJoinURL: null,
            },
            {
                ID: MEETING_4,
                Name: 'Cancelled Draft Meeting',
                StartsAt: daysFromNowIso(4, ref),
                EndsAt: daysFromNowIso(4.1, ref),
                Status: 'Cancelled',
                LocationType: 'Virtual',
                Location: null,
                VideoJoinURL: null,
            },
            {
                ID: '11111111-1111-4111-8111-111111111105',
                Name: 'Past Committee Meeting',
                StartsAt: daysFromNowIso(-3, ref),
                EndsAt: daysFromNowIso(-2.9, ref),
                Status: 'Scheduled',
                LocationType: 'Virtual',
                Location: null,
                VideoJoinURL: null,
            },
        ];

        const governances: MeetingGovernanceCommitteeRow[] = [
            { MeetingID: MEETING_1, CommitteeID: COMMITTEE_FINANCE, Committee: 'Finance & Endowment' },
            { MeetingID: MEETING_2, CommitteeID: COMMITTEE_AUDIT, Committee: 'Audit & Risk' },
            { MeetingID: MEETING_3, CommitteeID: COMMITTEE_STANDARDS, Committee: 'Raw-Milk Standards' },
        ];

        const summary = BuildUpcomingMeetingsSummary({
            meetings,
            governances,
            maxRows: 6,
            referenceDate: ref,
            hasLoadedOnce: true,
        });

        expect(summary.Next30DaysCount).toBe(2);
        expect(summary.TotalLoadedCount).toBe(3);
        expect(summary.VisibleMeetings.map((m) => m.ID)).toEqual([MEETING_2, MEETING_1, MEETING_3]);
        expect(summary.VisibleMeetings[0]?.CommitteeName).toBe('Audit & Risk');
        expect(summary.VisibleMeetings[0]?.StatusBadgeLabel).toBe('Live');
        expect(summary.VisibleMeetings[1]?.CommitteeName).toBe('Finance & Endowment');
        expect(summary.VisibleMeetings[1]?.StatusBadgeLabel).toBe('Postponed');
        expect(summary.VisibleMeetings[2]?.CommitteeName).toBe('Raw-Milk Standards');
        expect(summary.VisibleMeetings[2]?.IsWithin30Days).toBe(false);
    });

    it('derives MaxRows from widget sizeClass and Panel span configuration', () => {
        expect(ResolveUpcomingMeetingsMaxRows({ sizeClass: 'sm' })).toBe(4);
        expect(ResolveUpcomingMeetingsMaxRows({ sizeClass: 'md' })).toBe(6);
        expect(ResolveUpcomingMeetingsMaxRows({ sizeClass: 'lg' })).toBe(10);
        expect(ResolveUpcomingMeetingsMaxRows({ sizeClass: 'wide' })).toBe(10);
        expect(ResolveUpcomingMeetingsMaxRows({ rowSpan: 1 })).toBe(4);
        expect(ResolveUpcomingMeetingsMaxRows({ rowSpan: 3 })).toBe(10);
        expect(ResolveUpcomingMeetingsMaxRows({ sizeClass: 'sm', explicitMaxItems: 25 })).toBe(20);
        expect(ResolveUpcomingMeetingsMaxRows({ sizeClass: 'lg', explicitMaxItems: 0 })).toBe(1);

        const filter = BuildUpcomingMeetingsFilter(new Date('2026-11-29T00:00:00.000Z'));
        expect(filter).toContain("StartsAt >= '2026-11-29T00:00:00.000Z'");
        expect(filter).toContain("Status NOT IN ('Cancelled', 'Completed')");
    });

    it('S1-AC-3: executes at most 2 RunView simple round trips, renders primitives-only DOM under bare frameless mj-surface, and handles click navigation', async () => {
        const ref = new Date();
        const meetings: UpcomingMeetingRow[] = [
            {
                ID: MEETING_1,
                Name: 'Audit & Risk Quarterly Review',
                StartsAt: daysFromNowIso(2, ref),
                EndsAt: daysFromNowIso(2.1, ref),
                Status: 'Scheduled',
                LocationType: 'Virtual',
                Location: null,
                VideoJoinURL: 'https://meet.example.com/audit',
            },
            {
                ID: MEETING_2,
                Name: 'Finance Committee Budget Hearing',
                StartsAt: daysFromNowIso(9, ref),
                EndsAt: daysFromNowIso(9.1, ref),
                Status: 'InProgress',
                LocationType: 'InPerson',
                Location: 'Geneva Hall',
                VideoJoinURL: null,
            },
        ];
        const governances: MeetingGovernanceCommitteeRow[] = [
            { MeetingID: MEETING_1, CommitteeID: COMMITTEE_AUDIT, Committee: 'Audit & Risk' },
            { MeetingID: MEETING_2, CommitteeID: COMMITTEE_FINANCE, Committee: 'Finance Committee' },
        ];

        const { provider, runViewSpy, runViewsSpy } = createStubProvider({
            onRunView: (params) => {
                if (params.EntityName === COMMITTEES_MEETINGS_ENTITY) {
                    return makeOkResult(meetings);
                }
                return makeOkResult([]);
            },
            onRunViews: (paramsList) =>
                paramsList.map((params) => {
                    if (params.EntityName === COMMITTEES_MEETING_GOVERNANCES_ENTITY) {
                        return makeOkResult(governances);
                    }
                    return makeOkResult([]);
                }),
        });

        const mirror = reflectComponentType(CommitteesUpcomingMeetingsWidgetComponent);
        expect(mirror?.isStandalone).toBe(true);
        expect(mirror?.selector).toBe('committees-upcoming-meetings-widget');

        await TestBed.configureTestingModule({
            imports: [CommitteesUpcomingMeetingsWidgetComponent],
            providers: [{ provide: NavigationService, useValue: { OpenEntityRecord: vi.fn() } }],
        }).compileComponents();

        const fixture = TestBed.createComponent(CommitteesUpcomingMeetingsWidgetComponent);
        const component = fixture.componentInstance;
        const onOpenRecord = vi.fn();
        component.Provider = provider;
        component.WidgetHostProps = createHostProps({
            surface: 'home',
            sizeClass: 'md',
            onOpenRecord,
        });

        fixture.detectChanges();
        await new Promise((resolveFn) => setTimeout(resolveFn, 20));
        fixture.detectChanges();

        expect(runViewSpy).toHaveBeenCalledTimes(1);
        const meetingsCall = runViewSpy.mock.calls[0]?.[0] as RunViewParams;
        expect(meetingsCall.EntityName).toBe(COMMITTEES_MEETINGS_ENTITY);
        expect(meetingsCall.ResultType).toBe('simple');
        expect(meetingsCall.OrderBy).toBe('StartsAt ASC');
        expect(meetingsCall.MaxRows).toBe(6);

        expect(runViewsSpy).toHaveBeenCalledTimes(1);
        const govCall = (runViewsSpy.mock.calls[0]?.[0] as RunViewParams[])[0];
        expect(govCall?.EntityName).toBe(COMMITTEES_MEETING_GOVERNANCES_ENTITY);
        expect(govCall?.ResultType).toBe('simple');
        expect(govCall?.ExtraFilter).toContain(`MeetingID IN ('${MEETING_1}','${MEETING_2}')`);

        const hostEl = fixture.nativeElement as HTMLElement;
        const surfaceEl = hostEl.querySelector('mj-surface');
        expect(surfaceEl).not.toBeNull();
        expect(hostEl.firstElementChild?.tagName.toLowerCase()).toBe('mj-surface');
        expect(surfaceEl?.classList.contains('mj-surface-bare')).toBe(true);
        expect(surfaceEl?.classList.contains('mj-surface-frameless')).toBe(true);
        expect(surfaceEl?.getAttribute('Padding')).toBe('none');

        expect(hostEl.querySelectorAll('mj-stat-tile').length).toBe(1);
        expect(hostEl.querySelectorAll('mj-card').length).toBe(1);
        const rows = hostEl.querySelectorAll('mj-row[data-meeting-id]');
        expect(rows.length).toBe(2);
        expect(hostEl.textContent).toContain('Audit & Risk Quarterly Review');
        expect(hostEl.textContent).toContain('Audit & Risk');
        expect(hostEl.textContent).toContain('Finance Committee');

        // Verify all custom elements rendered under mj-surface belong solely to ui-primitives-core
        const customTags = Array.from(surfaceEl?.querySelectorAll('*') ?? [])
            .map((el) => el.tagName.toLowerCase())
            .filter((tag) => tag.includes('-'));
        const allowedPrimitiveTags = new Set([
            'mj-surface',
            'mj-stat-tile',
            'mj-metric',
            'mj-card',
            'mj-row',
            'mj-icon',
            'mj-badge',
        ]);
        for (const tag of customTags) {
            expect(allowedPrimitiveTags.has(tag), `Unexpected non-primitive element <${tag}>`).toBe(true);
        }
        expect(surfaceEl?.querySelectorAll('button').length).toBe(0);

        // Clicking a row emits open-record intent
        (rows[0] as HTMLElement).click();
        expect(onOpenRecord).toHaveBeenCalledTimes(1);
        expect(onOpenRecord).toHaveBeenCalledWith({
            entityName: COMMITTEES_MEETINGS_ENTITY,
            primaryKey: [{ fieldName: 'ID', value: MEETING_1 }],
            openMode: 'default',
        });

        // Mobile surface switches into compact mode cleanly
        component.surface = 'mobile';
        component.sizeClass = 'sm';
        fixture.detectChanges();
        expect(surfaceEl?.classList.contains('cumw-compact')).toBe(true);
        expect(surfaceEl?.getAttribute('data-surface')).toBe('mobile');
    });

    it('handles empty-state boundary with only 1 RunView round trip, error state, and CanRead=false guard', async () => {
        await TestBed.configureTestingModule({
            imports: [CommitteesUpcomingMeetingsWidgetComponent],
            providers: [{ provide: NavigationService, useValue: { OpenEntityRecord: vi.fn() } }],
        }).compileComponents();

        const fixture = TestBed.createComponent(CommitteesUpcomingMeetingsWidgetComponent);
        const component = fixture.componentInstance;

        // 1. Empty state: round trip 1 returns [], round trip 2 is never called
        const emptyStub = createStubProvider({
            onRunView: () => makeOkResult([]),
        });
        component.Provider = emptyStub.provider;
        component.WidgetHostProps = createHostProps({ surface: 'tray', sizeClass: 'sm' });
        await component.loadContent();
        fixture.detectChanges();

        expect(emptyStub.runViewSpy).toHaveBeenCalledTimes(1);
        expect(emptyStub.runViewsSpy).not.toHaveBeenCalled();
        expect(component.Summary.Next30DaysCount).toBe(0);
        expect(component.Summary.VisibleMeetings).toEqual([]);
        const hostEl = fixture.nativeElement as HTMLElement;
        expect(hostEl.textContent).toContain('No upcoming committee meetings scheduled.');

        // 2. Error state: RunView returns Success: false
        const errorStub = createStubProvider({
            onRunView: () => makeErrorResult('Database connection timeout'),
        });
        component.Provider = errorStub.provider;
        await component.loadContent();
        fixture.detectChanges();
        expect(component.ErrorMessage).toBe('Database connection timeout');
        expect(component.IsLoading).toBe(false);
        expect(hostEl.textContent).toContain('Database connection timeout');
        expect(hostEl.textContent).toContain('Retry');

        // 3. CanRead = false: skips RunView completely
        const deniedStub = createStubProvider({ canReadMeetings: false });
        component.Provider = deniedStub.provider;
        await component.loadContent();
        fixture.detectChanges();
        expect(deniedStub.runViewSpy).not.toHaveBeenCalled();
        expect(deniedStub.runViewsSpy).not.toHaveBeenCalled();
        expect(component.ErrorMessage).toBeNull();
    });
});
