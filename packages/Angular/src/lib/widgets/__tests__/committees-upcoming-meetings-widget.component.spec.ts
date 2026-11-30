// @vitest-environment jsdom
import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ɵresolveComponentResources as resolveComponentResources } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import {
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
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    BuildUpcomingMeetingsFilter,
    BuildUpcomingMeetingsSummary,
    COMMITTEES_MEETINGS_ENTITY,
    COMMITTEES_SOURCE_APP,
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
    COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA,
    CommitteesUpcomingMeetingsWidgetComponent,
    DEFAULT_UPCOMING_MEETINGS_MAX_ROWS,
    LoadCommitteesUpcomingMeetingsWidget,
    LoadCommitteesWidgets,
    MAX_UPCOMING_MEETINGS_MAX_ROWS,
    MIN_UPCOMING_MEETINGS_MAX_ROWS,
    UPCOMING_MEETINGS_AGGREGATE_MAX_ROWS,
    UPCOMING_MEETINGS_SUPPORTED_SURFACES,
    type CommitteesWidgetHostProps,
    type UpcomingMeetingRow,
} from '../index';

const HERE = dirname(fileURLToPath(import.meta.url));
const WIDGETS_DIR = resolve(HERE, '..');

const requireFromHere = createRequire(import.meta.url);
const dashboardViewerEntry = requireFromHere.resolve('@memberjunction/ng-dashboard-viewer');
const { WIDGET_SURFACES } = createRequire(dashboardViewerEntry)(
    '@memberjunction/interactive-component-types',
) as { WIDGET_SURFACES: readonly string[] };

const MEETING_1 = '11111111-1111-4111-8111-111111111101';
const MEETING_2 = '11111111-1111-4111-8111-111111111102';
const MEETING_3 = '11111111-1111-4111-8111-111111111103';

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

function createStubProvider(canReadMeetings = true): IMetadataProvider {
    const currentUser: UserInfo = {
        ID: 'user-1',
        Name: 'Committee Member',
        Email: 'member@cheese.org',
    } as Partial<UserInfo> as UserInfo;

    const meetingsEntity: EntityInfo = {
        Name: COMMITTEES_MEETINGS_ENTITY,
        GetUserPermisions: () =>
            ({ CanRead: canReadMeetings }) as Partial<EntityUserPermissionInfo> as EntityUserPermissionInfo,
    } as Partial<EntityInfo> as EntityInfo;

    const entities = [meetingsEntity];
    const provider: Pick<IMetadataProvider, 'CurrentUser' | 'Entities' | 'EntityByName'> = {
        CurrentUser: currentUser,
        Entities: entities,
        EntityByName: (name: string) => entities.find((entry) => entry.Name === name),
    };
    return provider as Partial<IMetadataProvider> as IMetadataProvider;
}

function createHostProps(
    overrides: Partial<CommitteesWidgetHostProps> = {},
): CommitteesWidgetHostProps {
    return {
        componentRole: 'widget',
        surface: 'dashboard',
        placementId: 'placement-upcoming-meetings-1',
        sizeClass: 'md',
        hostContext: { applicationName: 'Committees', isCompact: false },
        userSettings: {},
        onOpenRecord: vi.fn(),
        onInvokeAction: vi.fn(async () => ({ success: true })),
        onNotify: vi.fn(),
        onSaveUserSettings: vi.fn(async () => {}),
        ...overrides,
    };
}

let testBedInitialized = false;
async function ensureTestBed(): Promise<void> {
    if (!testBedInitialized) {
        try {
            TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
        } catch {
            // Test environment already initialized in this worker
        }
        testBedInitialized = true;
    }
    await resolveComponentResources(async (url: string) =>
        readFileSync(resolve(WIDGETS_DIR, url.replace(/^\.\//, '')), 'utf8'),
    );
}

async function createCompiledWidgetFixture() {
    TestBed.configureTestingModule({
        imports: [CommitteesUpcomingMeetingsWidgetComponent],
    });
    await TestBed.compileComponents();
    return TestBed.createComponent(CommitteesUpcomingMeetingsWidgetComponent);
}

describe('CommitteesUpcomingMeetingsWidgetComponent', () => {
    beforeAll(async () => {
        await ensureTestBed();
    });

    beforeEach(() => {
        vi.restoreAllMocks();
    });

    afterEach(() => {
        TestBed.resetTestingModule();
    });

    it('registers under BaseDashboardPart in ClassFactory and exposes canonical WidgetDiscoveryMetadata (S1-AC-1)', () => {
        LoadCommitteesWidgets();
        LoadCommitteesUpcomingMeetingsWidget();

        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseDashboardPart,
            COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
        );
        expect(reg).toBeDefined();
        expect(reg?.SubClass).toBe(CommitteesUpcomingMeetingsWidgetComponent);

        const discovered = DiscoverCompiledWidgets(BaseDashboardPart);
        const match = discovered.find(
            (entry) => entry.CompiledWidgetClassName === COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS,
        );
        expect(match).toBeDefined();
        expect(match?.Kind).toBe('compiled-angular');
        expect(match?.Icon).toBe('fa-solid fa-calendar-days');
        expect(match?.Title).toBe('Upcoming Meetings');
        expect(match?.SupportedSurfaces).toEqual(['home', 'dashboard', 'tray', 'companion']);

        const meta = CommitteesUpcomingMeetingsWidgetComponent.WidgetDiscoveryMetadata;
        expect(meta).toEqual(COMMITTEES_UPCOMING_MEETINGS_WIDGET_METADATA);
        expect(meta.kind).toBe('compiled-angular');
        expect(meta.Kind).toBe('compiled-angular');
        expect(meta.sourceApp).toBe(COMMITTEES_SOURCE_APP);
        expect(meta.sourceApp).toBe('Committees');
        expect(meta.icon).toBe('fa-solid fa-calendar-days');
        expect(meta.classRegistrationKey).toBe(COMMITTEES_UPCOMING_MEETINGS_WIDGET_CLASS);
    });

    it('declares supportedSurfaces as a strict subset of WIDGET_SURFACES with no mobile entry (S1-AC-2)', () => {
        const meta = CommitteesUpcomingMeetingsWidgetComponent.WidgetDiscoveryMetadata;
        expect(UPCOMING_MEETINGS_SUPPORTED_SURFACES).toEqual(['home', 'dashboard', 'tray', 'companion']);
        expect(meta.SupportedSurfaces).toEqual(['home', 'dashboard', 'tray', 'companion']);
        expect(meta.supportedSurfaces).toEqual(['home', 'dashboard', 'tray', 'companion']);
        expect(meta.SupportedSurfaces).not.toContain('mobile');
        expect(meta.supportedSurfaces).not.toContain('mobile');

        for (const surface of meta.SupportedSurfaces) {
            expect(WIDGET_SURFACES).toContain(surface);
        }
        for (const surface of meta.supportedSurfaces) {
            expect(WIDGET_SURFACES).toContain(surface);
        }
    });

    it('issues one RunView simple query sorted ascending with MaxRows and renders primitives in data state (S1-AC-3)', async () => {
        const now = Date.now();
        const rows: UpcomingMeetingRow[] = [
            {
                ID: MEETING_1,
                Name: 'Standards Board Q4 Review',
                StartsAt: new Date(now + 2 * 86_400_000).toISOString(),
                EndsAt: new Date(now + 2 * 86_400_000 + 3_600_000).toISOString(),
                TimeZone: 'America/Chicago',
                Status: 'Scheduled',
                LocationType: 'Virtual',
                Location: null,
                VideoJoinURL: 'https://meet.example.org/standards',
                Type: 'Regular',
            },
            {
                ID: MEETING_2,
                Name: 'Audit & Finance Session',
                StartsAt: new Date(now + 10 * 86_400_000).toISOString(),
                EndsAt: null,
                TimeZone: 'America/Chicago',
                Status: 'InProgress',
                LocationType: 'InPerson',
                Location: 'Room 4B',
                VideoJoinURL: null,
                Type: 'Special',
            },
        ];

        const runViewSpy = vi
            .spyOn(RunView.prototype, 'RunView')
            .mockImplementation(async (params: RunViewParams): Promise<RunViewResult<UpcomingMeetingRow>> => {
                expect(params.EntityName).toBe(COMMITTEES_MEETINGS_ENTITY);
                expect(params.ResultType).toBe('simple');
                expect(params.OrderBy).toBe('StartsAt ASC');
                expect(params.MaxRows).toBe(UPCOMING_MEETINGS_AGGREGATE_MAX_ROWS);
                expect(params.ExtraFilter).toContain('StartsAt >=');
                expect(params.ExtraFilter).toContain("Status NOT IN ('Cancelled', 'Completed')");
                return makeOkResult(rows);
            });

        const hostProps = createHostProps();
        const fixture = await createCompiledWidgetFixture();
        const component = fixture.componentInstance;
        component.Provider = createStubProvider(true);
        component.WidgetHostProps = hostProps;
        fixture.detectChanges();

        await vi.waitFor(() => expect(component.IsLoading).toBe(false));
        fixture.detectChanges();

        expect(runViewSpy).toHaveBeenCalledTimes(1);
        expect(component.ErrorMessage).toBeNull();
        expect(component.Summary.UpcomingCount).toBe(2);
        expect(component.Summary.Next30DaysCount).toBe(2);
        expect(component.Summary.Next7DaysCount).toBe(1);
        expect(component.Summary.VisibleMeetings).toHaveLength(2);

        const el = fixture.nativeElement as HTMLElement;
        const surface = el.querySelector('mj-surface');
        expect(surface).not.toBeNull();
        expect(el.querySelector('mj-stat-tile')).not.toBeNull();
        expect(el.querySelector('[aria-label="Upcoming committee meetings count: 2"]')).not.toBeNull();
        expect(el.querySelector('mj-metric')).not.toBeNull();
        expect(el.querySelectorAll('mj-card').length).toBeGreaterThanOrEqual(2);
        expect(el.querySelectorAll('mj-row').length).toBe(2);
        expect(el.querySelectorAll('mj-badge').length).toBeGreaterThanOrEqual(3);
        expect(el.querySelectorAll('mj-icon').length).toBeGreaterThanOrEqual(3);
        expect(el.textContent).toContain('Standards Board Q4 Review');
        expect(el.textContent).toContain('Audit & Finance Session');
        expect(el.textContent).toContain('Live');
        expect(el.textContent).toContain('Scheduled');

        // Row activation forwards to WidgetHostProps.onOpenRecord
        component.OnOpenMeeting(component.Summary.VisibleMeetings[0]);
        expect(hostProps.onOpenRecord).toHaveBeenCalledWith({
            entityName: COMMITTEES_MEETINGS_ENTITY,
            primaryKey: [{ fieldName: 'ID', value: MEETING_1 }],
            openMode: 'default',
        });
    });

    it('renders the empty state cleanly when zero upcoming meetings are returned (S1-AC-3)', async () => {
        const runViewSpy = vi
            .spyOn(RunView.prototype, 'RunView')
            .mockResolvedValue(makeOkResult<UpcomingMeetingRow>([]));

        const fixture = await createCompiledWidgetFixture();
        fixture.componentInstance.Provider = createStubProvider(true);
        fixture.detectChanges();

        await vi.waitFor(() => expect(fixture.componentInstance.IsLoading).toBe(false));
        fixture.detectChanges();

        expect(runViewSpy).toHaveBeenCalledTimes(1);
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelector('[data-state="empty"]')).not.toBeNull();
        expect(el.textContent).toContain('No upcoming committee meetings scheduled.');
    });

    it('renders the error state cleanly when RunView returns Success=false or throws (S1-AC-3)', async () => {
        const runViewSpy = vi
            .spyOn(RunView.prototype, 'RunView')
            .mockResolvedValue(makeErrorResult<UpcomingMeetingRow>('Database timeout'));

        const fixture = await createCompiledWidgetFixture();
        fixture.componentInstance.Provider = createStubProvider(true);
        fixture.detectChanges();

        await vi.waitFor(() => expect(fixture.componentInstance.IsLoading).toBe(false));
        fixture.detectChanges();

        expect(runViewSpy).toHaveBeenCalledTimes(1);
        expect(fixture.componentInstance.ErrorMessage).toBe('Database timeout');
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelector('[role="alert"]')).not.toBeNull();
        expect(el.textContent).toContain('Database timeout');
        expect(el.textContent).toContain('Retry');

        // Verify thrown error path as well
        runViewSpy.mockRejectedValueOnce(new Error('Network offline'));
        await fixture.componentInstance.loadContent();
        fixture.detectChanges();
        expect(fixture.componentInstance.ErrorMessage).toBe('Network offline');
        expect(el.textContent).toContain('Network offline');
    });

    it('respects MaxRows boundary clamping via userSettings and BuildUpcomingMeetingsSummary', async () => {
        const now = new Date('2026-11-30T12:00:00.000Z');
        const filter = BuildUpcomingMeetingsFilter(now);
        expect(filter).toBe("StartsAt >= '2026-11-30T12:00:00.000Z' AND Status NOT IN ('Cancelled', 'Completed')");

        const candidateRows: UpcomingMeetingRow[] = [
            {
                ID: MEETING_3,
                Name: 'Later Meeting',
                StartsAt: '2026-12-20T15:00:00.000Z',
                EndsAt: null,
                Status: 'Scheduled',
                LocationType: 'Virtual',
                Location: null,
                VideoJoinURL: null,
            },
            {
                ID: MEETING_1,
                Name: 'Sooner Meeting',
                StartsAt: '2026-12-02T15:00:00.000Z',
                EndsAt: null,
                Status: 'Scheduled',
                LocationType: 'Hybrid',
                Location: null,
                VideoJoinURL: null,
            },
            {
                ID: MEETING_2,
                Name: 'Cancelled Meeting',
                StartsAt: '2026-12-01T15:00:00.000Z',
                EndsAt: null,
                Status: 'Cancelled',
                LocationType: 'Virtual',
                Location: null,
                VideoJoinURL: null,
            },
        ];

        const summary = BuildUpcomingMeetingsSummary({
            meetings: candidateRows,
            maxRows: 1,
            referenceDate: now,
        });
        expect(summary.UpcomingCount).toBe(2);
        expect(summary.VisibleMeetings).toHaveLength(1);
        expect(summary.VisibleMeetings[0].ID).toBe(MEETING_1);
        expect(summary.MaxRowsApplied).toBe(MIN_UPCOMING_MEETINGS_MAX_ROWS);

        const clampedHigh = BuildUpcomingMeetingsSummary({
            meetings: candidateRows,
            maxRows: 999,
            referenceDate: now,
        });
        expect(clampedHigh.MaxRowsApplied).toBe(MAX_UPCOMING_MEETINGS_MAX_ROWS);

        // Verify userSettings.maxRows caps visible rows while aggregate counts reflect all matching meetings
        const liveNowMs = Date.now();
        const totalRows: UpcomingMeetingRow[] = Array.from({ length: 8 }, (_, idx) => ({
            ID: `11111111-1111-4111-8111-11111111111${idx}`,
            Name: `Meeting ${idx + 1}`,
            StartsAt: new Date(
                liveNowMs + (idx < 4 ? idx + 1 : idx < 6 ? 14 + idx : 40 + idx) * 86_400_000,
            ).toISOString(),
            EndsAt: null,
            Status: 'Scheduled',
            LocationType: 'Virtual',
            Location: null,
            VideoJoinURL: null,
        }));
        const runViewSpy = vi
            .spyOn(RunView.prototype, 'RunView')
            .mockResolvedValue({
                ...makeOkResult<UpcomingMeetingRow>(totalRows),
                TotalRowCount: 12,
            });

        const fixture = await createCompiledWidgetFixture();
        fixture.componentInstance.Provider = createStubProvider(true);
        fixture.componentInstance.WidgetHostProps = createHostProps({
            surface: 'tray',
            userSettings: { maxRows: 3 },
        });
        fixture.detectChanges();

        await vi.waitFor(() => expect(fixture.componentInstance.IsLoading).toBe(false));
        fixture.detectChanges();
        expect(runViewSpy).toHaveBeenCalledTimes(1);
        expect(runViewSpy.mock.calls[0][0].MaxRows).toBe(UPCOMING_MEETINGS_AGGREGATE_MAX_ROWS);
        expect(fixture.componentInstance.Summary.MaxRowsApplied).toBe(3);
        expect(fixture.componentInstance.Summary.VisibleMeetings).toHaveLength(3);
        expect(fixture.componentInstance.Summary.Next7DaysCount).toBe(4);
        expect(fixture.componentInstance.Summary.Next30DaysCount).toBe(6);
        expect(fixture.componentInstance.Summary.UpcomingCount).toBe(12);
        expect(fixture.componentInstance.IsCompactSurface).toBe(true);
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelectorAll('mj-row')).toHaveLength(3);
        expect(el.textContent).toContain('12');
        expect(el.querySelector('[aria-label="Upcoming committee meetings count: 12"]')).not.toBeNull();
    });

    it('skips querying when caller lacks CanRead permission', async () => {
        const runViewSpy = vi.spyOn(RunView.prototype, 'RunView');

        const fixture = await createCompiledWidgetFixture();
        fixture.componentInstance.Provider = createStubProvider(false);
        fixture.detectChanges();

        await vi.waitFor(() => expect(fixture.componentInstance.IsLoading).toBe(false));
        expect(runViewSpy).not.toHaveBeenCalled();
        expect(fixture.componentInstance.Summary.VisibleMeetings).toEqual([]);
    });

    it('enforces --mj-* tokens only, zero any/unknown/.Get()/.Set(), and zero colored left borders', () => {
        const files = [
            'committees-upcoming-meetings-widget.component.ts',
            'committees-upcoming-meetings-widget.component.html',
            'committees-upcoming-meetings-widget.component.css',
            'widget-shared.ts',
        ];
        const rawColorRegex = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/i;
        for (const file of files) {
            const content = readFileSync(resolve(WIDGETS_DIR, file), 'utf8');
            expect(content, `${file} raw color`).not.toMatch(rawColorRegex);
            expect(content, `${file} border-left`).not.toMatch(/border-left|border-inline-start/i);
            expect(content, `${file} any`).not.toMatch(/\bany\b/);
            expect(content, `${file} unknown`).not.toMatch(/\bunknown\b/);
            expect(content, `${file} .Get(`).not.toMatch(/\.Get\s*\(/);
            expect(content, `${file} .Set(`).not.toMatch(/\.Set\s*\(/);
        }
    });
});
