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
    BuildOpenMotionsFilter,
    BuildOpenMotionsSummary,
    COMMITTEES_MOTIONS_ENTITY,
    COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
    COMMITTEES_OPEN_MOTIONS_WIDGET_METADATA,
    COMMITTEES_SOURCE_APP,
    CommitteesOpenMotionsWidgetComponent,
    DEFAULT_OPEN_MOTIONS_MAX_ROWS,
    LoadCommitteesOpenMotionsWidget,
    LoadCommitteesWidgets,
    MAX_OPEN_MOTIONS_MAX_ROWS,
    MIN_OPEN_MOTIONS_MAX_ROWS,
    OPEN_MOTIONS_AGGREGATES,
    OPEN_MOTIONS_AGGREGATE_BALLOTS_ALIAS,
    OPEN_MOTIONS_AGGREGATE_MAX_ROWS,
    OPEN_MOTIONS_AGGREGATE_PENDING_ALIAS,
    OPEN_MOTIONS_AGGREGATE_TABLED_ALIAS,
    OPEN_MOTIONS_SUPPORTED_SURFACES,
    type CommitteesWidgetHostProps,
    type OpenMotionRow,
} from '../index';

const HERE = dirname(fileURLToPath(import.meta.url));
const WIDGETS_DIR = resolve(HERE, '..');

const requireFromHere = createRequire(import.meta.url);
const dashboardViewerEntry = requireFromHere.resolve('@memberjunction/ng-dashboard-viewer');
const { WIDGET_SURFACES } = createRequire(dashboardViewerEntry)(
    '@memberjunction/interactive-component-types',
) as { WIDGET_SURFACES: readonly string[] };

const MOTION_1 = '33333333-3333-4333-8333-333333333301';
const MOTION_2 = '33333333-3333-4333-8333-333333333302';
const MOTION_3 = '33333333-3333-4333-8333-333333333303';
const COMMITTEE_1 = '44444444-4444-4444-8444-444444444401';
const ELECTION_1 = '55555555-5555-4555-8555-555555555501';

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

function createStubProvider(canReadMotions = true): IMetadataProvider {
    const currentUser: UserInfo = {
        ID: 'user-2',
        Name: 'Committee Chair',
        Email: 'chair@cheese.org',
    } as Partial<UserInfo> as UserInfo;

    const motionsEntity: EntityInfo = {
        Name: COMMITTEES_MOTIONS_ENTITY,
        GetUserPermisions: () =>
            ({ CanRead: canReadMotions }) as Partial<EntityUserPermissionInfo> as EntityUserPermissionInfo,
    } as Partial<EntityInfo> as EntityInfo;

    const entities = [motionsEntity];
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
        surface: 'desktop-widget',
        placementId: 'placement-open-motions-1',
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
        imports: [CommitteesOpenMotionsWidgetComponent],
    });
    await TestBed.compileComponents();
    return TestBed.createComponent(CommitteesOpenMotionsWidgetComponent);
}

describe('CommitteesOpenMotionsWidgetComponent', () => {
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
        LoadCommitteesOpenMotionsWidget();

        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseDashboardPart,
            COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
        );
        expect(reg).toBeDefined();
        expect(reg?.SubClass).toBe(CommitteesOpenMotionsWidgetComponent);

        const discovered = DiscoverCompiledWidgets(BaseDashboardPart);
        const match = discovered.find(
            (entry) => entry.CompiledWidgetClassName === COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
        );
        expect(match).toBeDefined();
        expect(match?.Kind).toBe('compiled-angular');
        expect(match?.Icon).toBe('fa-solid fa-gavel');
        expect(match?.Title).toBe('Open Motions');
        expect(match?.SupportedSurfaces).toEqual(['home', 'dashboard', 'desktop-widget']);

        const meta = CommitteesOpenMotionsWidgetComponent.WidgetDiscoveryMetadata;
        expect(meta).toEqual(COMMITTEES_OPEN_MOTIONS_WIDGET_METADATA);
        expect(meta.kind).toBe('compiled-angular');
        expect(meta.Kind).toBe('compiled-angular');
        expect(meta.sourceApp).toBe(COMMITTEES_SOURCE_APP);
        expect(meta.sourceApp).toBe('Committees');
        expect(meta.icon).toBe('fa-solid fa-gavel');
        expect(meta.classRegistrationKey).toBe(COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS);
    });

    it('declares supportedSurfaces as a strict subset of WIDGET_SURFACES with no mobile entry (S1-AC-2)', () => {
        const meta = CommitteesOpenMotionsWidgetComponent.WidgetDiscoveryMetadata;
        expect(OPEN_MOTIONS_SUPPORTED_SURFACES).toEqual(['home', 'dashboard', 'desktop-widget']);
        expect(meta.SupportedSurfaces).toEqual(['home', 'dashboard', 'desktop-widget']);
        expect(meta.supportedSurfaces).toEqual(['home', 'dashboard', 'desktop-widget']);
        expect(meta.SupportedSurfaces).not.toContain('mobile');
        expect(meta.supportedSurfaces).not.toContain('mobile');

        for (const surface of meta.SupportedSurfaces) {
            expect(WIDGET_SURFACES).toContain(surface);
        }
        for (const surface of meta.supportedSurfaces) {
            expect(WIDGET_SURFACES).toContain(surface);
        }
    });

    it('issues one RunView simple query for open motions and renders stat tile and status badges (S1-AC-3)', async () => {
        const rows: OpenMotionRow[] = [
            {
                ID: MOTION_1,
                Name: 'Adopt Raw-Milk Aging Tolerance v3',
                CommitteeID: COMMITTEE_1,
                Committee: 'Standards Committee',
                MeetingID: null,
                Meeting: null,
                VotingElectionID: ELECTION_1,
                Result: 'Pending',
                YesCount: 4,
                NoCount: 1,
                AbstainCount: 0,
                __mj_CreatedAt: '2026-11-28T10:00:00.000Z',
            },
            {
                ID: MOTION_2,
                Name: 'Defer Q1 Audit Reserve Allocation',
                CommitteeID: COMMITTEE_1,
                Committee: 'Finance Committee',
                MeetingID: '66666666-6666-4666-8666-666666666601',
                Meeting: 'November Stated Meeting',
                VotingElectionID: null,
                Result: 'Tabled',
                YesCount: null,
                NoCount: null,
                AbstainCount: null,
                __mj_CreatedAt: '2026-11-26T10:00:00.000Z',
            },
        ];

        const runViewSpy = vi
            .spyOn(RunView.prototype, 'RunView')
            .mockImplementation(async (params: RunViewParams): Promise<RunViewResult<OpenMotionRow>> => {
                expect(params.EntityName).toBe(COMMITTEES_MOTIONS_ENTITY);
                expect(params.ResultType).toBe('simple');
                expect(params.OrderBy).toBe('__mj_CreatedAt DESC');
                expect(params.MaxRows).toBe(OPEN_MOTIONS_AGGREGATE_MAX_ROWS);
                expect(params.ExtraFilter).toBe("Result IN ('Pending', 'Tabled')");
                expect(params.Aggregates).toEqual(OPEN_MOTIONS_AGGREGATES);
                return makeOkResult(rows);
            });

        const hostProps = createHostProps({ surface: 'dashboard' });
        const fixture = await createCompiledWidgetFixture();
        const component = fixture.componentInstance;
        component.Provider = createStubProvider(true);
        component.WidgetHostProps = hostProps;
        fixture.detectChanges();

        await vi.waitFor(() => expect(component.IsLoading).toBe(false));
        fixture.detectChanges();

        expect(runViewSpy).toHaveBeenCalledTimes(1);
        expect(component.ErrorMessage).toBeNull();
        expect(component.Summary.TotalOpenCount).toBe(2);
        expect(component.Summary.PendingCount).toBe(1);
        expect(component.Summary.TabledCount).toBe(1);
        expect(component.Summary.ActiveBallotCount).toBe(1);
        expect(component.Summary.StatusBadges).toHaveLength(2);

        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelector('mj-surface')).not.toBeNull();
        expect(el.querySelector('mj-stat-tile')).not.toBeNull();
        expect(el.querySelector('mj-metric')).not.toBeNull();
        expect(el.querySelectorAll('mj-card').length).toBeGreaterThanOrEqual(2);
        expect(el.querySelectorAll('mj-row').length).toBe(2);
        expect(el.querySelectorAll('mj-badge').length).toBeGreaterThanOrEqual(5);
        expect(el.querySelectorAll('mj-icon').length).toBeGreaterThanOrEqual(3);
        expect(el.textContent).toContain('Adopt Raw-Milk Aging Tolerance v3');
        expect(el.textContent).toContain('Defer Q1 Audit Reserve Allocation');
        expect(el.textContent).toContain('1 Pending');
        expect(el.textContent).toContain('1 Tabled');
        expect(el.textContent).toContain('Pending · Ballot');
        expect(el.textContent).toContain('Tabled');

        // Row activation forwards to WidgetHostProps.onOpenRecord
        component.OnOpenMotion(component.Summary.VisibleMotions[0]);
        expect(hostProps.onOpenRecord).toHaveBeenCalledWith({
            entityName: COMMITTEES_MOTIONS_ENTITY,
            primaryKey: [{ fieldName: 'ID', value: MOTION_1 }],
            openMode: 'default',
        });
    });

    it('renders the empty state cleanly when zero open motions exist (S1-AC-3)', async () => {
        const runViewSpy = vi
            .spyOn(RunView.prototype, 'RunView')
            .mockResolvedValue(makeOkResult<OpenMotionRow>([]));

        const fixture = await createCompiledWidgetFixture();
        fixture.componentInstance.Provider = createStubProvider(true);
        fixture.detectChanges();

        await vi.waitFor(() => expect(fixture.componentInstance.IsLoading).toBe(false));
        fixture.detectChanges();

        expect(runViewSpy).toHaveBeenCalledTimes(1);
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelector('[data-state="empty"]')).not.toBeNull();
        expect(el.textContent).toContain('No open motions awaiting action.');
    });

    it('renders the error state cleanly when RunView fails or throws (S1-AC-3)', async () => {
        const runViewSpy = vi
            .spyOn(RunView.prototype, 'RunView')
            .mockResolvedValue(makeErrorResult<OpenMotionRow>('Permission query error'));

        const fixture = await createCompiledWidgetFixture();
        fixture.componentInstance.Provider = createStubProvider(true);
        fixture.detectChanges();

        await vi.waitFor(() => expect(fixture.componentInstance.IsLoading).toBe(false));
        fixture.detectChanges();

        expect(runViewSpy).toHaveBeenCalledTimes(1);
        expect(fixture.componentInstance.ErrorMessage).toBe('Permission query error');
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelector('[role="alert"]')).not.toBeNull();
        expect(el.textContent).toContain('Permission query error');
        expect(el.textContent).toContain('Retry');

        runViewSpy.mockRejectedValueOnce(new Error('Service unreachable'));
        await fixture.componentInstance.loadContent();
        fixture.detectChanges();
        expect(fixture.componentInstance.ErrorMessage).toBe('Service unreachable');
        expect(el.textContent).toContain('Service unreachable');
    });

    it('filters decided motions, clamps MaxRows boundaries, and forwards userSettings.maxRows', async () => {
        expect(BuildOpenMotionsFilter()).toBe("Result IN ('Pending', 'Tabled')");

        const mixedRows: OpenMotionRow[] = [
            {
                ID: MOTION_1,
                Name: 'Pending Motion',
                CommitteeID: COMMITTEE_1,
                MeetingID: null,
                VotingElectionID: null,
                Result: 'Pending',
                YesCount: 0,
                NoCount: 0,
                AbstainCount: 0,
            },
            {
                ID: MOTION_2,
                Name: 'Tabled Motion',
                CommitteeID: COMMITTEE_1,
                MeetingID: null,
                VotingElectionID: null,
                Result: 'Tabled',
                YesCount: null,
                NoCount: null,
                AbstainCount: null,
            },
            {
                ID: MOTION_3,
                Name: 'Passed Motion',
                CommitteeID: COMMITTEE_1,
                MeetingID: null,
                VotingElectionID: null,
                Result: 'Passed',
                YesCount: 8,
                NoCount: 0,
                AbstainCount: 0,
            },
        ];

        const summary = BuildOpenMotionsSummary({
            motions: mixedRows,
            maxRows: 1,
        });
        expect(summary.TotalOpenCount).toBe(2);
        expect(summary.VisibleMotions).toHaveLength(1);
        expect(summary.MaxRowsApplied).toBe(MIN_OPEN_MOTIONS_MAX_ROWS);

        const clampedHigh = BuildOpenMotionsSummary({
            motions: mixedRows,
            maxRows: 250,
        });
        expect(clampedHigh.MaxRowsApplied).toBe(MAX_OPEN_MOTIONS_MAX_ROWS);

        const manyOpenRows: OpenMotionRow[] = Array.from({ length: 9 }, (_, idx) => ({
            ID: `33333333-3333-4333-8333-33333333331${idx}`,
            Name: `Motion ${idx + 1}`,
            CommitteeID: COMMITTEE_1,
            MeetingID: null,
            VotingElectionID: idx < 2 ? ELECTION_1 : null,
            Result: idx < 6 ? 'Pending' : 'Tabled',
            YesCount: 0,
            NoCount: 0,
            AbstainCount: 0,
        }));
        const runViewSpy = vi
            .spyOn(RunView.prototype, 'RunView')
            .mockResolvedValue({
                ...makeOkResult<OpenMotionRow>(manyOpenRows),
                TotalRowCount: 15,
            });

        const fixture = await createCompiledWidgetFixture();
        fixture.componentInstance.Provider = createStubProvider(true);
        fixture.componentInstance.WidgetHostProps = createHostProps({
            surface: 'desktop-widget',
            userSettings: { maxRows: 4 },
        });
        fixture.detectChanges();

        await vi.waitFor(() => expect(fixture.componentInstance.IsLoading).toBe(false));
        fixture.detectChanges();
        expect(runViewSpy).toHaveBeenCalledTimes(1);
        expect(runViewSpy.mock.calls[0][0].MaxRows).toBe(OPEN_MOTIONS_AGGREGATE_MAX_ROWS);
        expect(fixture.componentInstance.Summary.MaxRowsApplied).toBe(4);
        expect(fixture.componentInstance.Summary.VisibleMotions).toHaveLength(4);
        expect(fixture.componentInstance.Summary.TotalOpenCount).toBe(15);
        expect(fixture.componentInstance.Summary.PendingCount).toBe(6);
        expect(fixture.componentInstance.Summary.TabledCount).toBe(3);
        expect(fixture.componentInstance.Summary.ActiveBallotCount).toBe(2);
        expect(fixture.componentInstance.IsCompactSurface).toBe(true);
        const el = fixture.nativeElement as HTMLElement;
        expect(el.querySelectorAll('mj-row')).toHaveLength(4);
        expect(el.textContent).toContain('6 Pending');
        expect(el.textContent).toContain('3 Tabled');
        expect(el.textContent).toContain('15');
    });

    it('uses server AggregateResults so StatusBadges and ActiveBallotCount stay consistent with TotalOpenCount above the batch cap', async () => {
        const nullAggSummary = BuildOpenMotionsSummary({
            motions: [],
            aggregateResults: [
                {
                    expression: OPEN_MOTIONS_AGGREGATES[0].expression,
                    alias: OPEN_MOTIONS_AGGREGATE_PENDING_ALIAS,
                    value: null,
                },
                {
                    expression: OPEN_MOTIONS_AGGREGATES[1].expression,
                    alias: OPEN_MOTIONS_AGGREGATE_TABLED_ALIAS,
                    value: null,
                    error: 'aggregate skipped',
                },
            ],
        });
        expect(nullAggSummary.TotalOpenCount).toBe(0);
        expect(nullAggSummary.PendingCount).toBe(0);
        expect(nullAggSummary.TabledCount).toBe(0);
        expect(nullAggSummary.StatusBadges).toEqual([]);

        const sampleBatch: OpenMotionRow[] = Array.from({ length: 6 }, (_, idx) => ({
            ID: `33333333-3333-4333-8333-33333333332${idx}`,
            Name: `Batch Motion ${idx + 1}`,
            CommitteeID: COMMITTEE_1,
            MeetingID: null,
            VotingElectionID: idx === 0 ? ELECTION_1 : null,
            Result: idx < 4 ? 'Pending' : 'Tabled',
            YesCount: 0,
            NoCount: 0,
            AbstainCount: 0,
        }));

        const runViewSpy = vi.spyOn(RunView.prototype, 'RunView').mockResolvedValue({
            ...makeOkResult<OpenMotionRow>(sampleBatch),
            TotalRowCount: 620,
            AggregateResults: [
                {
                    expression: OPEN_MOTIONS_AGGREGATES[0].expression,
                    alias: OPEN_MOTIONS_AGGREGATE_PENDING_ALIAS,
                    value: '420',
                },
                {
                    expression: OPEN_MOTIONS_AGGREGATES[1].expression,
                    alias: OPEN_MOTIONS_AGGREGATE_TABLED_ALIAS,
                    value: 200,
                },
                {
                    expression: OPEN_MOTIONS_AGGREGATES[2].expression,
                    alias: OPEN_MOTIONS_AGGREGATE_BALLOTS_ALIAS,
                    value: 18,
                },
            ],
        });

        const fixture = await createCompiledWidgetFixture();
        fixture.componentInstance.Provider = createStubProvider(true);
        fixture.componentInstance.WidgetHostProps = createHostProps({
            surface: 'dashboard',
            userSettings: { maxRows: 2 },
        });
        fixture.detectChanges();

        await vi.waitFor(() => expect(fixture.componentInstance.IsLoading).toBe(false));
        fixture.detectChanges();

        expect(runViewSpy).toHaveBeenCalledTimes(1);
        expect(fixture.componentInstance.Summary.TotalOpenCount).toBe(620);
        expect(fixture.componentInstance.Summary.PendingCount).toBe(420);
        expect(fixture.componentInstance.Summary.TabledCount).toBe(200);
        expect(fixture.componentInstance.Summary.ActiveBallotCount).toBe(18);
        expect(fixture.componentInstance.Summary.VisibleMotions).toHaveLength(2);
        expect(fixture.componentInstance.Summary.StatusBadges).toEqual([
            { Status: 'Pending', Label: '420 Pending', Count: 420, Tone: 'warning' },
            { Status: 'Tabled', Label: '200 Tabled', Count: 200, Tone: 'neutral' },
        ]);

        const el = fixture.nativeElement as HTMLElement;
        expect(el.textContent).toContain('620');
        expect(el.textContent).toContain('420 Pending');
        expect(el.textContent).toContain('200 Tabled');
        expect(el.textContent).toContain('18 e-ballots');
    });

    it('skips querying when caller lacks CanRead permission', async () => {
        const runViewSpy = vi.spyOn(RunView.prototype, 'RunView');

        const fixture = await createCompiledWidgetFixture();
        fixture.componentInstance.Provider = createStubProvider(false);
        fixture.detectChanges();

        await vi.waitFor(() => expect(fixture.componentInstance.IsLoading).toBe(false));
        expect(runViewSpy).not.toHaveBeenCalled();
        expect(fixture.componentInstance.Summary.VisibleMotions).toEqual([]);
    });

    it('enforces --mj-* tokens only, zero any/unknown/.Get()/.Set(), and zero colored left borders', () => {
        const files = [
            'committees-open-motions-widget.component.ts',
            'committees-open-motions-widget.component.html',
            'committees-open-motions-widget.component.css',
            'index.ts',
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
