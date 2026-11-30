// @vitest-environment jsdom
/**
 * Unit and DOM tests for CommitteesUpcomingMeetingsWidgetComponent:
 * ClassFactory registration, WidgetDiscoveryMetadata, WIDGET_SURFACES compliance,
 * batched RunView/RunViews loading, MJ UI primitives DOM verification,
 * fail-closed CurrentUser guard, LogError on RunView rejection, and NgModule exclusion.
 */
import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TestBed, getTestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import {
    LogError,
    RunView,
    type EntityInfo,
    type EntityUserPermissionInfo,
    type IMetadataProvider,
    type RunViewParams,
    type RunViewResult,
    type UserInfo,
} from '@memberjunction/core';
import { MJGlobal } from '@memberjunction/global';
import { BaseDashboardPart, DiscoverCompiledWidgets } from '@memberjunction/ng-dashboard-viewer';
import {
    COMMITTEES_ENTITY_ID,
    COMMITTEES_ENTITY_MEETINGS,
    COMMITTEES_ENTITY_MEETING_GOVERNANCES,
    COMMITTEES_SOURCE_APP,
    type CommitteesWidgetHostProps,
} from '../committees-widget-base';
import {
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA,
    CommitteesUpcomingMeetingsWidgetComponent,
    ComputeUpcomingMeetingsSummary,
    LoadCommitteesUpcomingMeetingsWidget,
    type UpcomingMeetingAgendaRow,
    type UpcomingMeetingGovernanceRow,
    type UpcomingMeetingLinkRow,
    type UpcomingMeetingRow,
} from '../committees-upcoming-meetings-widget.component';
import { LoadCommitteesWidgets } from '../index';

vi.mock('@memberjunction/core', async () => {
    const actual = await vi.importActual<typeof import('@memberjunction/core')>('@memberjunction/core');
    return {
        ...actual,
        LogError: vi.fn(actual.LogError),
    };
});

const require = createRequire(import.meta.url);

interface InteractiveComponentTypesModule {
    readonly WIDGET_SURFACES: readonly string[];
}

async function loadAllowedWidgetSurfaces(): Promise<readonly string[]> {
    const dashboardViewerEntry = require.resolve('@memberjunction/ng-dashboard-viewer');
    const dashboardViewerRequire = createRequire(dashboardViewerEntry);
    const interactiveTypesEntry = dashboardViewerRequire.resolve('@memberjunction/interactive-component-types');
    const mod = (await import(
        /* @vite-ignore */ pathToFileURL(interactiveTypesEntry).href
    )) as InteractiveComponentTypesModule;
    return mod.WIDGET_SURFACES;
}

const here = dirname(fileURLToPath(import.meta.url));
const WIDGETS_DIR = resolve(here, '..');
const BASE_PATH = resolve(WIDGETS_DIR, 'committees-widget-base.ts');
const WIDGET_PATH = resolve(WIDGETS_DIR, 'committees-upcoming-meetings-widget.component.ts');
const MODULE_PATH = resolve(WIDGETS_DIR, '../module.ts');
const PUBLIC_API_PATH = resolve(WIDGETS_DIR, '../../public-api.ts');
const README_PATH = resolve(WIDGETS_DIR, '../../../README.md');
const RAW_COLOR_PATTERN = new RegExp('#[0-9a-fA-F]{3,8}\\b|\\b(?:rg' + 'ba?|hs' + 'la?)\\(', 'g');

function makeResult<T>(results: T[], success = true, errorMessage = ''): RunViewResult<T> {
    return {
        Success: success,
        Results: results,
        RowCount: results.length,
        TotalRowCount: results.length,
        ExecutionTime: 1,
        ErrorMessage: errorMessage,
    };
}

function makeMockEntityInfo(name: string, canRead: boolean): EntityInfo {
    const perms: Partial<EntityUserPermissionInfo> = {
        CanRead: canRead,
        CanCreate: false,
        CanUpdate: false,
        CanDelete: false,
    };
    const info: Partial<EntityInfo> = {
        Name: name,
        GetUserPermisions: () => perms as EntityUserPermissionInfo,
    };
    return info as EntityInfo;
}

function makeMockProvider(options: { omitUser?: boolean; canReadMap?: Record<string, boolean> } = {}): IMetadataProvider {
    const mockUser = options.omitUser
        ? undefined
        : ({ ID: 'user-1', Name: 'Committee Member', Email: 'member@cheese.org' } as UserInfo);
    const canReadMap = options.canReadMap;
    const provider: Partial<IMetadataProvider> = {
        CurrentUser: mockUser,
        Entities: canReadMap
            ? Object.entries(canReadMap).map(([name, canRead]) => makeMockEntityInfo(name, canRead))
            : [],
        EntityByName: (name: string) => {
            if (!canReadMap || !(name in canReadMap)) return undefined;
            return makeMockEntityInfo(name, canReadMap[name]);
        },
    };
    return provider as IMetadataProvider;
}

function makeHostProps(overrides: Partial<CommitteesWidgetHostProps> = {}): CommitteesWidgetHostProps {
    return {
        componentRole: 'widget',
        surface: 'home',
        placementId: 'pl-upcoming-meetings-1',
        sizeClass: 'md',
        hostContext: { applicationName: 'MJExplorer' },
        userSettings: {},
        onOpenRecord: vi.fn(),
        onInvokeAction: vi.fn(async () => ({ success: true })),
        onNotify: vi.fn(),
        onSaveUserSettings: vi.fn(),
        ...overrides,
    };
}

beforeAll(() => {
    try {
        getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
    } catch {
        // Test environment already initialized in the same worker
    }
});

afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
});

describe('CommitteesUpcomingMeetingsWidgetComponent', () => {
    it('AC-1: resolves via ClassFactory under BaseDashboardPart after LoadCommitteesWidgets()', () => {
        LoadCommitteesWidgets();
        LoadCommitteesUpcomingMeetingsWidget();

        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseDashboardPart,
            COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
        );
        expect(reg).toBeDefined();
        expect(reg?.SubClass).toBe(CommitteesUpcomingMeetingsWidgetComponent);

        const discovered = DiscoverCompiledWidgets(BaseDashboardPart);
        const found = discovered.find(
            (w) => w.CompiledWidgetClassName === COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
        );
        expect(found).toBeDefined();
        expect(found?.Kind).toBe('compiled-angular');
    });

    it('AC-2: declares exact WidgetDiscoveryMetadata with WIDGET_SURFACES members and no mobile surface', async () => {
        const meta = CommitteesUpcomingMeetingsWidgetComponent.WidgetDiscoveryMetadata;
        expect(meta).toEqual(COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA);
        expect(meta.id).toBe('CommitteesUpcomingMeetingsWidget');
        expect(meta.title).toBe('Committees Upcoming Meetings');
        expect(meta.description.length).toBeGreaterThan(10);
        expect(meta.category).toBe('Governance & Committees');
        expect(meta.icon).toBe('fa-solid fa-calendar-days');
        expect(meta.Icon).toBe('fa-solid fa-calendar-days');
        expect(meta.kind).toBe('compiled-angular');
        expect(meta.Kind).toBe('compiled-angular');
        expect(meta.classRegistrationKey).toBe('CommitteesUpcomingMeetingsWidget');
        expect(meta.CompiledWidgetClassName).toBe('CommitteesUpcomingMeetingsWidget');
        expect(meta.supportedSurfaces).toEqual(['home', 'dashboard', 'tray', 'companion']);
        expect(meta.SupportedSurfaces).toEqual(['home', 'dashboard', 'tray', 'companion']);
        expect(meta.defaultSpan).toEqual({ colSpan: 6, rowSpan: 2 });
        expect(meta.sourceApp).toBe(COMMITTEES_SOURCE_APP);

        const allowedSurfaces = await loadAllowedWidgetSurfaces();
        for (const surface of meta.supportedSurfaces) {
            expect(allowedSurfaces).toContain(surface);
        }
        expect(meta.supportedSurfaces as readonly string[]).not.toContain('mobile');
    });

    it('computes sorting (InProgress first, then StartsAt ASC), quorum risk, and Markdown stripping', () => {
        const meetings: UpcomingMeetingRow[] = [
            {
                ID: '11111111-1111-4111-8111-111111111111',
                Name: '### **Q4 Standards Review**',
                Status: 'Scheduled',
                StartsAt: '2026-12-05T15:00:00Z',
                EndsAt: '2026-12-05T16:00:00Z',
                TimeZone: 'UTC',
                LocationType: 'Virtual',
                Location: null,
                VideoJoinURL: 'https://meet.example.org/q4',
            },
            {
                ID: '22222222-2222-4222-8222-222222222222',
                Name: 'Executive Committee Session',
                Status: 'InProgress',
                StartsAt: '2026-11-30T08:00:00Z',
                EndsAt: '2026-11-30T09:00:00Z',
                TimeZone: 'UTC',
                LocationType: 'Hybrid',
                Location: 'Boardroom A',
                VideoJoinURL: 'https://meet.example.org/exec',
            },
            {
                ID: '33333333-3333-4333-8333-333333333333',
                Name: 'Personal 1:1 Sync (not a committee meeting)',
                Status: 'Scheduled',
                StartsAt: '2026-12-01T10:00:00Z',
                EndsAt: null,
                TimeZone: 'UTC',
                LocationType: 'Virtual',
                Location: null,
                VideoJoinURL: null,
            },
        ];

        const governances: UpcomingMeetingGovernanceRow[] = [
            {
                ID: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                MeetingID: '11111111-1111-4111-8111-111111111111',
                CommitteeID: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
                Committee: 'Technical Standards Committee',
                QuorumRequired: 5,
                QuorumMet: null,
                HasExecutiveSession: false,
                PredictedQuorumRiskBand: 'High',
            },
            {
                ID: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                MeetingID: '22222222-2222-4222-8222-222222222222',
                CommitteeID: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
                Committee: 'Executive Committee',
                QuorumRequired: 4,
                QuorumMet: true,
                HasExecutiveSession: true,
                PredictedQuorumRiskBand: 'Low',
            },
        ];

        const agendaItems: UpcomingMeetingAgendaRow[] = [
            { ID: 'ag-1', MeetingID: '11111111-1111-4111-8111-111111111111' },
            { ID: 'ag-2', MeetingID: '11111111-1111-4111-8111-111111111111' },
            { ID: 'ag-3', MeetingID: '22222222-2222-4222-8222-222222222222' },
        ];

        const summary = ComputeUpcomingMeetingsSummary({
            meetings,
            governances,
            agendaItems,
            nowMs: Date.parse('2026-11-30T08:15:00Z'),
        });

        expect(summary.TotalCount).toBe(2);
        expect(summary.InProgressCount).toBe(1);
        expect(summary.ScheduledCount).toBe(1);
        expect(summary.AtRiskCount).toBe(1);
        expect(summary.TotalAgendaItems).toBe(3);
        expect(summary.VisibleMeetings.map((m) => m.Status)).toEqual(['InProgress', 'Scheduled']);
        expect(summary.VisibleMeetings[1]?.Name).toBe('Q4 Standards Review');
        expect(summary.VisibleMeetings[1]?.StatusLabel).toBe('Quorum High');
        expect(summary.VisibleMeetings[1]?.StatusTone).toBe('warning');
    });

    it('AC-3: renders mj-surface root and ui-primitives-core components with populated metrics, badges, and open-record click', async () => {
        const provider = makeMockProvider();
        const mockRv = new RunView(null);

        const runViewSpy = vi.spyOn(mockRv, 'RunView').mockResolvedValue(
            makeResult<UpcomingMeetingRow>([
                {
                    ID: '11111111-1111-4111-8111-111111111111',
                    Name: 'ICF Governance Quarterly',
                    Status: 'Scheduled',
                    StartsAt: '2026-12-04T14:00:00Z',
                    EndsAt: '2026-12-04T15:30:00Z',
                    TimeZone: 'UTC',
                    LocationType: 'Hybrid',
                    Location: 'Zurich Room 4',
                    VideoJoinURL: 'https://meet.example.org/icf',
                },
            ]),
        );

        const runViewsSpy = vi.spyOn(mockRv, 'RunViews').mockImplementation(
            async (queries: RunViewParams[]) => {
                return queries.map((q) => {
                    if (q.EntityName === COMMITTEES_ENTITY_MEETING_GOVERNANCES) {
                        return makeResult<UpcomingMeetingGovernanceRow>([
                            {
                                ID: 'gov-1111-1111-4111-8111-111111111111',
                                MeetingID: '11111111-1111-4111-8111-111111111111',
                                CommitteeID: 'comm-1111-1111-4111-8111-111111111111',
                                Committee: 'Cheese Standards Board',
                                QuorumRequired: 6,
                                QuorumMet: null,
                                HasExecutiveSession: false,
                                PredictedQuorumRiskBand: 'High',
                            },
                        ]);
                    }
                    if (q.EntityName === 'MJ_BizApps_Tasks: Meeting Links') {
                        return makeResult<UpcomingMeetingLinkRow>([
                            {
                                MeetingID: '11111111-1111-4111-8111-111111111111',
                                RecordID: 'comm-1111-1111-4111-8111-111111111111',
                            },
                        ]);
                    }
                    return makeResult<UpcomingMeetingAgendaRow>([
                        { ID: 'ag-1', MeetingID: '11111111-1111-4111-8111-111111111111' },
                        { ID: 'ag-2', MeetingID: '11111111-1111-4111-8111-111111111111' },
                    ]);
                });
            },
        );
        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(mockRv);

        const fixture = TestBed.createComponent(CommitteesUpcomingMeetingsWidgetComponent);
        const component = fixture.componentInstance;
        const hostProps = makeHostProps({ surface: 'dashboard' });
        component.Provider = provider;
        component.WidgetHostProps = hostProps;

        fixture.detectChanges();
        for (let i = 0; i < 50 && (!component.Summary.HasLoadedOnce || component.IsLoading); i++) {
            await new Promise((r) => setTimeout(r, 10));
        }
        await fixture.whenStable();
        fixture.detectChanges();

        expect(runViewSpy).toHaveBeenCalledTimes(1);
        expect(runViewSpy.mock.calls[0]?.[0]?.EntityName).toBe(COMMITTEES_ENTITY_MEETINGS);
        expect(runViewSpy.mock.calls[0]?.[0]?.ResultType).toBe('simple');
        expect(runViewSpy.mock.calls[0]?.[0]?.OrderBy).toBe('StartsAt ASC');
        expect(runViewSpy.mock.calls[0]?.[0]?.MaxRows).toBeGreaterThan(0);

        expect(runViewsSpy).toHaveBeenCalledTimes(1);
        const linkQuery = runViewsSpy.mock.calls[0]?.[0]?.find(
            (q) => q.EntityName === 'MJ_BizApps_Tasks: Meeting Links',
        );
        expect(linkQuery?.ExtraFilter).toContain(COMMITTEES_ENTITY_ID);
        expect(linkQuery?.ExtraFilter).toContain('MeetingID IN');

        const host = fixture.nativeElement as HTMLElement;
        expect(host.firstElementChild?.tagName.toLowerCase()).toBe('mj-surface');
        expect(host.querySelector('mj-surface')?.getAttribute('level')).toBe('bare');
        expect(host.querySelector('mj-card')).not.toBeNull();
        expect(host.querySelectorAll('mj-stat-tile').length).toBe(3);
        expect(host.querySelectorAll('mj-metric').length).toBeGreaterThanOrEqual(2);
        expect(host.querySelectorAll('mj-badge').length).toBeGreaterThanOrEqual(2);
        expect(host.querySelectorAll('mj-row').length).toBe(1);
        expect(host.querySelectorAll('mj-icon').length).toBeGreaterThanOrEqual(2);

        const allowedCustomTags = new Set([
            'mj-surface',
            'mj-card',
            'mj-stat-tile',
            'mj-metric',
            'mj-badge',
            'mj-row',
            'mj-icon',
        ]);
        const customElements = Array.from(host.querySelectorAll('*'))
            .map((el) => el.tagName.toLowerCase())
            .filter((tag) => tag.includes('-'));
        for (const tag of customElements) {
            expect(allowedCustomTags.has(tag), `Unexpected non-primitive custom tag <${tag}>`).toBe(true);
        }

        expect(host.textContent).toContain('ICF Governance Quarterly');
        expect(host.textContent).toContain('Cheese Standards Board');
        expect(host.textContent).toContain('Quorum High');

        const rowEl = host.querySelector('mj-row') as HTMLElement;
        rowEl.click();
        expect(hostProps.onOpenRecord).toHaveBeenCalledWith({
            entityName: COMMITTEES_ENTITY_MEETING_GOVERNANCES,
            primaryKey: [{ fieldName: 'ID', value: 'gov-1111-1111-4111-8111-111111111111' }],
            openMode: 'default',
        });

        // Destroy fixture before testing setter transitions so no unawaited loadContent() races with afterEach().
        fixture.destroy();
        component.WidgetHostProps = makeHostProps({ surface: 'tray' });
        expect(component.IsCompactSurface).toBe(true);
        component.WidgetHostProps = makeHostProps({ surface: 'companion' });
        expect(component.IsCompactSurface).toBe(true);
        component.WidgetHostProps = makeHostProps({ surface: 'home' });
        expect(component.IsCompactSurface).toBe(false);
    });

    it('CR-1: scopes Meetings RunView ExtraFilter by committee-linked meeting IDs before MaxRows when committeeId or CommitteeID is set', async () => {
        const targetCommitteeId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
        const scopedMeetingId = '44444444-4444-4444-8444-444444444444';
        const linkedOnlyMeetingId = '55555555-5555-4555-8555-555555555555';
        const provider = makeMockProvider();
        const mockRv = new RunView(null);

        const runViewsSpy = vi.spyOn(mockRv, 'RunViews').mockImplementation(
            async (queries: RunViewParams[]) => {
                return queries.map((q) => {
                    if (q.EntityName === COMMITTEES_ENTITY_MEETING_GOVERNANCES) {
                        return makeResult<UpcomingMeetingGovernanceRow>([
                            {
                                ID: 'gov-4444-4444-4444-8444-444444444444',
                                MeetingID: scopedMeetingId,
                                CommitteeID: targetCommitteeId,
                                Committee: 'Standards Review Board',
                                QuorumRequired: 5,
                                QuorumMet: true,
                                HasExecutiveSession: false,
                                PredictedQuorumRiskBand: 'Low',
                            },
                        ]);
                    }
                    if (q.EntityName === 'MJ_BizApps_Tasks: Meeting Links') {
                        return makeResult<UpcomingMeetingLinkRow>([
                            {
                                MeetingID: linkedOnlyMeetingId,
                                RecordID: targetCommitteeId,
                            },
                        ]);
                    }
                    if (q.EntityName === 'Committees: Committees') {
                        return makeResult([{ ID: targetCommitteeId, Name: 'Standards Review Board' }]);
                    }
                    return makeResult<UpcomingMeetingAgendaRow>([
                        { ID: 'ag-scoped-1', MeetingID: scopedMeetingId },
                    ]);
                });
            },
        );

        const runViewSpy = vi.spyOn(mockRv, 'RunView').mockResolvedValue(
            makeResult<UpcomingMeetingRow>([
                {
                    ID: scopedMeetingId,
                    Name: 'Standards Board Q1 Kickoff',
                    Status: 'Scheduled',
                    StartsAt: '2026-12-10T14:00:00Z',
                    EndsAt: '2026-12-10T15:00:00Z',
                    TimeZone: 'UTC',
                    LocationType: 'Virtual',
                    Location: 'Room 101',
                    VideoJoinURL: null,
                },
            ]),
        );
        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(mockRv);

        const fixture = TestBed.createComponent(CommitteesUpcomingMeetingsWidgetComponent);
        const component = fixture.componentInstance;
        component.Provider = provider;
        component.WidgetHostProps = makeHostProps({
            surface: 'dashboard',
            userSettings: { committeeId: targetCommitteeId, maxItems: 2 },
        });

        fixture.detectChanges();
        for (let i = 0; i < 50 && (!component.Summary.HasLoadedOnce || component.IsLoading); i++) {
            await new Promise((r) => setTimeout(r, 10));
        }
        await fixture.whenStable();
        fixture.detectChanges();

        // Step 1 pre-filters Meeting Governances and Meeting Links by targetCommitteeId
        const preFilterQueries = runViewsSpy.mock.calls[0]?.[0] ?? [];
        const govScopeQuery = preFilterQueries.find((q) => q.EntityName === COMMITTEES_ENTITY_MEETING_GOVERNANCES);
        const linkScopeQuery = preFilterQueries.find((q) => q.EntityName === 'MJ_BizApps_Tasks: Meeting Links');
        expect(govScopeQuery?.ExtraFilter).toBe(`CommitteeID = '${targetCommitteeId}'`);
        expect(linkScopeQuery?.ExtraFilter).toBe(
            `EntityID = '${COMMITTEES_ENTITY_ID}' AND RecordID = '${targetCommitteeId}'`,
        );

        // Step 2 queries Meetings with ID IN (...) in ExtraFilter BEFORE MaxRows
        expect(runViewSpy).toHaveBeenCalledTimes(1);
        const meetingsQuery = runViewSpy.mock.calls[0]?.[0];
        expect(meetingsQuery?.EntityName).toBe(COMMITTEES_ENTITY_MEETINGS);
        expect(meetingsQuery?.ExtraFilter).toContain("Status IN ('Scheduled', 'InProgress')");
        expect(meetingsQuery?.ExtraFilter).toContain('ID IN (');
        expect(meetingsQuery?.ExtraFilter).toContain(scopedMeetingId);
        expect(meetingsQuery?.ExtraFilter).toContain(linkedOnlyMeetingId);
        expect(meetingsQuery?.MaxRows).toBe(6);

        expect(component.Summary.TotalCount).toBe(1);
        expect(component.Summary.VisibleMeetings[0]?.ID).toBe(scopedMeetingId);
    });

    it('CR-1: honors @Input() CommitteeID and short-circuits before querying Meetings when no meetings are linked', async () => {
        const targetCommitteeId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
        const provider = makeMockProvider();
        const mockRv = new RunView(null);

        const runViewsSpy = vi.spyOn(mockRv, 'RunViews').mockResolvedValue([makeResult([]), makeResult([])]);
        const runViewSpy = vi.spyOn(mockRv, 'RunView');
        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(mockRv);

        const fixture = TestBed.createComponent(CommitteesUpcomingMeetingsWidgetComponent);
        const component = fixture.componentInstance;
        component.Provider = provider;
        component.CommitteeID = targetCommitteeId;

        fixture.detectChanges();
        for (let i = 0; i < 50 && (!component.Summary.HasLoadedOnce || component.IsLoading); i++) {
            await new Promise((r) => setTimeout(r, 10));
        }
        await fixture.whenStable();
        fixture.detectChanges();

        const preFilterQueries = runViewsSpy.mock.calls[0]?.[0] ?? [];
        const govScopeQuery = preFilterQueries.find((q) => q.EntityName === COMMITTEES_ENTITY_MEETING_GOVERNANCES);
        const linkScopeQuery = preFilterQueries.find((q) => q.EntityName === 'MJ_BizApps_Tasks: Meeting Links');
        expect(govScopeQuery?.ExtraFilter).toBe(`CommitteeID = '${targetCommitteeId}'`);
        expect(linkScopeQuery?.ExtraFilter).toBe(
            `EntityID = '${COMMITTEES_ENTITY_ID}' AND RecordID = '${targetCommitteeId}'`,
        );
        expect(runViewSpy).not.toHaveBeenCalled();
        expect(component.Summary.TotalCount).toBe(0);
    });

    it('AC-4: fails closed with zero RunView calls and renders empty state when CurrentUser is missing', async () => {
        const provider = makeMockProvider({ omitUser: true });
        const mockRv = new RunView(null);
        const runViewSpy = vi.spyOn(mockRv, 'RunView');
        const runViewsSpy = vi.spyOn(mockRv, 'RunViews');
        const fromProviderSpy = vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(mockRv);

        const fixture = TestBed.createComponent(CommitteesUpcomingMeetingsWidgetComponent);
        fixture.componentInstance.Provider = provider;
        fixture.componentInstance.WidgetHostProps = makeHostProps();

        await fixture.componentInstance.loadContent();
        fixture.detectChanges();

        expect(fromProviderSpy).not.toHaveBeenCalled();
        expect(runViewSpy).not.toHaveBeenCalled();
        expect(runViewsSpy).not.toHaveBeenCalled();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.firstElementChild?.tagName.toLowerCase()).toBe('mj-surface');
        expect(host.querySelector('[data-testid="empty-state"]')).not.toBeNull();
        expect(host.querySelectorAll('mj-row').length).toBe(0);
        expect(host.textContent).toContain('No upcoming committee meetings scheduled.');
    });

    it('AC-4: logs via LogError naming the operation and degrades to empty state when RunView rejects', async () => {
        const provider = makeMockProvider();
        const mockRv = new RunView(null);
        const boom = new Error('Simulated GraphQL failure');
        vi.spyOn(mockRv, 'RunView').mockRejectedValue(boom);
        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(mockRv);

        const fixture = TestBed.createComponent(CommitteesUpcomingMeetingsWidgetComponent);
        const component = fixture.componentInstance;
        component.Provider = provider;
        component.WidgetHostProps = makeHostProps();

        fixture.detectChanges();
        for (let i = 0; i < 50 && (!component.Summary.HasLoadedOnce || component.IsLoading); i++) {
            await new Promise((r) => setTimeout(r, 10));
        }
        await fixture.whenStable();
        fixture.detectChanges();

        expect(LogError).toHaveBeenCalledWith(
            'CommitteesUpcomingMeetingsWidget: load meetings',
            null,
            boom,
        );
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('[data-testid="empty-state"]')).not.toBeNull();
        expect(host.querySelectorAll('mj-row').length).toBe(0);
        expect(component.Summary.TotalCount).toBe(0);
    });

    it('AC-4: logs via LogError and renders empty state when RunView returns Success=false', async () => {
        const provider = makeMockProvider();
        const mockRv = new RunView(null);
        vi.spyOn(mockRv, 'RunView').mockResolvedValue(
            makeResult<UpcomingMeetingRow>([], false, 'Meeting access denied'),
        );
        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(mockRv);

        const fixture = TestBed.createComponent(CommitteesUpcomingMeetingsWidgetComponent);
        const component = fixture.componentInstance;
        component.Provider = provider;
        component.WidgetHostProps = makeHostProps();

        fixture.detectChanges();
        for (let i = 0; i < 50 && (!component.Summary.HasLoadedOnce || component.IsLoading); i++) {
            await new Promise((r) => setTimeout(r, 10));
        }
        await fixture.whenStable();
        fixture.detectChanges();

        expect(LogError).toHaveBeenCalledTimes(1);
        expect(vi.mocked(LogError).mock.calls[0]?.[0]).toBe('CommitteesUpcomingMeetingsWidget: load meetings');
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('[data-testid="empty-state"]')).not.toBeNull();
        expect(host.querySelectorAll('mj-row').length).toBe(0);
    });

    it('AC-5 & AC-6: enforces strict TypeScript/token hygiene, NgModule exclusion, and public-api export', () => {
        for (const filePath of [BASE_PATH, WIDGET_PATH]) {
            const src = readFileSync(filePath, 'utf8');
            expect(src.match(RAW_COLOR_PATTERN)).toBeNull();
            expect(src).not.toContain('localStorage');
            expect(src).not.toMatch(/:\s*any\b|\bas\s+any\b|<any>/);
            expect(src).not.toMatch(/\bas\s+unknown\s+as\b/);
            expect(src).not.toMatch(/\.\s*(?:Get|Set)\s*\(/);
        }

        const moduleSrc = readFileSync(MODULE_PATH, 'utf8');
        expect(moduleSrc).toContain('LoadCommitteesWidgets()');
        expect(moduleSrc).not.toMatch(/declarations:\s*\[[^\]]*CommitteesUpcomingMeetingsWidgetComponent/);
        expect(moduleSrc).not.toMatch(/exports:\s*\[[^\]]*CommitteesUpcomingMeetingsWidgetComponent/);

        const publicApiSrc = readFileSync(PUBLIC_API_PATH, 'utf8');
        expect(publicApiSrc).toContain('./lib/widgets/index');

        const readmeSrc = readFileSync(README_PATH, 'utf8');
        const expectedSurfacesLiteral = `[${CommitteesUpcomingMeetingsWidgetComponent.WidgetDiscoveryMetadata.supportedSurfaces
            .map((s) => `'${s}'`)
            .join(', ')}]`;
        expect(readmeSrc).toContain(CommitteesUpcomingMeetingsWidgetComponent.WidgetDiscoveryMetadata.classRegistrationKey);
        expect(readmeSrc).toContain(expectedSurfacesLiteral);
    });
});
