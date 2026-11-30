// @vitest-environment jsdom
/**
 * Unit and DOM tests for CommitteesOpenMotionsWidgetComponent:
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
    COMMITTEES_ENTITY_ELECTIONS,
    COMMITTEES_ENTITY_MOTIONS,
    COMMITTEES_SOURCE_APP,
    stripMarkdownPreview,
    type CommitteesWidgetHostProps,
} from '../committees-widget-base';
import {
    COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
    COMMITTEES_OPEN_MOTIONS_WIDGET_METADATA,
    CommitteesOpenMotionsWidgetComponent,
    ComputeOpenMotionsSummary,
    LoadCommitteesOpenMotionsWidget,
    type OpenMotionElectionRow,
    type OpenMotionRow,
} from '../committees-open-motions-widget.component';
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
const WIDGET_PATH = resolve(WIDGETS_DIR, 'committees-open-motions-widget.component.ts');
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
        : ({ ID: 'user-chair-1', Name: 'Committee Chair', Email: 'chair@cheese.org' } as UserInfo);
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
        surface: 'desktop-widget',
        placementId: 'pl-open-motions-1',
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

describe('CommitteesOpenMotionsWidgetComponent', () => {
    it('AC-1: resolves via ClassFactory under BaseDashboardPart after LoadCommitteesWidgets()', () => {
        LoadCommitteesWidgets();
        LoadCommitteesOpenMotionsWidget();

        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseDashboardPart,
            COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
        );
        expect(reg).toBeDefined();
        expect(reg?.SubClass).toBe(CommitteesOpenMotionsWidgetComponent);

        const discovered = DiscoverCompiledWidgets(BaseDashboardPart);
        const found = discovered.find(
            (w) => w.CompiledWidgetClassName === COMMITTEES_OPEN_MOTIONS_WIDGET_CLASS,
        );
        expect(found).toBeDefined();
        expect(found?.Kind).toBe('compiled-angular');
    });

    it('AC-2: declares exact WidgetDiscoveryMetadata with WIDGET_SURFACES members and no mobile surface', async () => {
        const meta = CommitteesOpenMotionsWidgetComponent.WidgetDiscoveryMetadata;
        expect(meta).toEqual(COMMITTEES_OPEN_MOTIONS_WIDGET_METADATA);
        expect(meta.id).toBe('CommitteesOpenMotionsWidget');
        expect(meta.title).toBe('Committees Open Motions');
        expect(meta.description.length).toBeGreaterThan(10);
        expect(meta.category).toBe('Governance & Committees');
        expect(meta.icon).toBe('fa-solid fa-gavel');
        expect(meta.Icon).toBe('fa-solid fa-gavel');
        expect(meta.kind).toBe('compiled-angular');
        expect(meta.Kind).toBe('compiled-angular');
        expect(meta.classRegistrationKey).toBe('CommitteesOpenMotionsWidget');
        expect(meta.CompiledWidgetClassName).toBe('CommitteesOpenMotionsWidget');
        expect(meta.supportedSurfaces).toEqual(['home', 'dashboard', 'desktop-widget']);
        expect(meta.SupportedSurfaces).toEqual(['home', 'dashboard', 'desktop-widget']);
        expect(meta.defaultSpan).toEqual({ colSpan: 6, rowSpan: 2 });
        expect(meta.sourceApp).toBe(COMMITTEES_SOURCE_APP);

        const allowedSurfaces = await loadAllowedWidgetSurfaces();
        for (const surface of meta.supportedSurfaces) {
            expect(allowedSurfaces).toContain(surface);
        }
        expect(meta.supportedSurfaces as readonly string[]).not.toContain('mobile');
    });

    it('computes open ballot urgency ordering, Markdown stripping, and between-meeting counts', () => {
        const motions: OpenMotionRow[] = [
            {
                ID: 'm-1',
                Name: '### Approve Aged Cheddar Charter',
                Description: 'Draft **resolution**',
                CommitteeID: 'c-1',
                Committee: 'Cheese Standards Board',
                MeetingID: 'mtg-1',
                Meeting: 'Winter Plenary',
                Result: 'Pending',
                ResultSummary: null,
                YesCount: 0,
                NoCount: 0,
                AbstainCount: 0,
                VotingElectionID: null,
                VotingElection: null,
                Sequence: 1,
                __mj_CreatedAt: '2026-11-28T10:00:00Z',
            },
            {
                ID: 'm-2',
                Name: 'Adopt Revised Conflict Policy',
                Description: 'Between-meeting e-ballot',
                CommitteeID: 'c-2',
                Committee: 'Governance Committee',
                MeetingID: null,
                Meeting: null,
                Result: 'Pending',
                ResultSummary: null,
                YesCount: 4,
                NoCount: 1,
                AbstainCount: 0,
                VotingElectionID: 'el-open-1',
                VotingElection: 'Conflict Policy Ballot',
                Sequence: 2,
                __mj_CreatedAt: '2026-11-25T10:00:00Z',
            },
            {
                ID: 'm-3',
                Name: 'Already Decided Motion',
                Description: null,
                CommitteeID: 'c-1',
                Committee: 'Cheese Standards Board',
                MeetingID: 'mtg-1',
                Meeting: 'Winter Plenary',
                Result: 'Passed',
                ResultSummary: 'Passed 5-0-0',
                YesCount: 5,
                NoCount: 0,
                AbstainCount: 0,
                VotingElectionID: null,
                VotingElection: null,
                Sequence: 3,
                __mj_CreatedAt: '2026-11-29T10:00:00Z',
            },
        ];

        const elections: OpenMotionElectionRow[] = [
            {
                ID: 'el-open-1',
                Name: 'Conflict Policy Ballot',
                Status: 'Open',
                SecrecyMode: 'Secret',
                ClosesAt: '2026-12-03T00:00:00Z',
            },
        ];

        const summary = ComputeOpenMotionsSummary({ motions, elections });

        expect(summary.TotalCount).toBe(2);
        expect(summary.LiveBallotCount).toBe(1);
        expect(summary.BetweenMeetingsCount).toBe(1);
        expect(summary.DistinctCommitteeCount).toBe(2);
        expect(summary.TotalVotesRecorded).toBe(5);
        expect(summary.VisibleMotions[0]?.ID).toBe('m-2');
        expect(summary.VisibleMotions[0]?.SummaryPreview).toBe('Between-meeting e-ballot');
        expect(summary.VisibleMotions[0]?.BadgeLabel).toBe('Ballot Open');
        expect(summary.VisibleMotions[0]?.BadgeTone).toBe('success');
        expect(summary.VisibleMotions[0]?.ContextLabel).toBe('Between meetings');
        expect(summary.VisibleMotions[1]?.Name).toBe('Approve Aged Cheddar Charter');
        expect(summary.VisibleMotions[1]?.SummaryPreview).toBe('Draft resolution');
        expect(summary.VisibleMotions[1]?.BadgeLabel).toBe('Pending');
        expect(summary.VisibleMotions[1]?.BadgeTone).toBe('warning');
    });

    it('stripMarkdownPreview preserves word boundaries on underscores/emphasis while keeping in-word hyphens', () => {
        expect(stripMarkdownPreview('committee_bylaws_update')).toBe('committee bylaws update');
        expect(stripMarkdownPreview('budget_summary_2026')).toBe('budget summary 2026');
        expect(stripMarkdownPreview('Between-meeting e-ballot')).toBe('Between-meeting e-ballot');
        expect(stripMarkdownPreview('- **Urgent** _policy_ ~~draft~~')).toBe('Urgent policy draft');
    });

    it('AC-3: renders mj-surface root and ui-primitives-core components with populated metrics, badges, and open-record click', async () => {
        const provider = makeMockProvider();
        const mockRv = new RunView(null);

        const runViewSpy = vi.spyOn(mockRv, 'RunView').mockResolvedValue(
            makeResult<OpenMotionRow>([
                {
                    ID: 'motion-1111-1111-4111-8111-111111111111',
                    Name: 'Ratify Raw Milk Export Protocol',
                    Description: 'Requires supermajority e-ballot',
                    CommitteeID: 'comm-2222-2222-4222-8222-222222222222',
                    Committee: 'International Dairy Council',
                    MeetingID: null,
                    Meeting: null,
                    Result: 'Pending',
                    ResultSummary: null,
                    YesCount: 6,
                    NoCount: 1,
                    AbstainCount: 1,
                    VotingElectionID: '33333333-3333-4333-8333-333333333333',
                    VotingElection: 'Export Protocol Ballot',
                    Sequence: 1,
                    __mj_CreatedAt: '2026-11-29T12:00:00Z',
                },
            ]),
        );

        const runViewsSpy = vi.spyOn(mockRv, 'RunViews').mockImplementation(
            async (queries: RunViewParams[]) => {
                return queries.map((q) => {
                    if (q.EntityName === COMMITTEES_ENTITY_ELECTIONS) {
                        return makeResult<OpenMotionElectionRow>([
                            {
                                ID: '33333333-3333-4333-8333-333333333333',
                                Name: 'Export Protocol Ballot',
                                Status: 'Open',
                                SecrecyMode: 'Secret',
                                ClosesAt: '2026-12-10T00:00:00Z',
                            },
                        ]);
                    }
                    return makeResult([]);
                });
            },
        );
        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(mockRv);

        const fixture = TestBed.createComponent(CommitteesOpenMotionsWidgetComponent);
        const component = fixture.componentInstance;
        const hostProps = makeHostProps({ surface: 'home' });
        component.Provider = provider;
        component.WidgetHostProps = hostProps;

        fixture.detectChanges();
        for (let i = 0; i < 50 && (!component.Summary.HasLoadedOnce || component.IsLoading); i++) {
            await new Promise((r) => setTimeout(r, 10));
        }
        await fixture.whenStable();
        fixture.detectChanges();

        expect(runViewSpy).toHaveBeenCalledTimes(1);
        expect(runViewSpy.mock.calls[0]?.[0]?.EntityName).toBe(COMMITTEES_ENTITY_MOTIONS);
        expect(runViewSpy.mock.calls[0]?.[0]?.ResultType).toBe('simple');
        expect(runViewSpy.mock.calls[0]?.[0]?.OrderBy).toBe('__mj_CreatedAt DESC, Sequence ASC');
        expect(runViewSpy.mock.calls[0]?.[0]?.MaxRows).toBeGreaterThan(0);

        expect(runViewsSpy).toHaveBeenCalledTimes(1);
        expect(runViewsSpy.mock.calls[0]?.[0]?.[0]?.EntityName).toBe(COMMITTEES_ENTITY_ELECTIONS);
        expect(runViewsSpy.mock.calls[0]?.[0]?.[0]?.ExtraFilter).toContain('ID IN');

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

        expect(host.textContent).toContain('Ratify Raw Milk Export Protocol');
        expect(host.textContent).toContain('International Dairy Council');
        expect(host.textContent).toContain('Ballot Open');

        const rowEl = host.querySelector('mj-row') as HTMLElement;
        rowEl.click();
        expect(hostProps.onOpenRecord).toHaveBeenCalledWith({
            entityName: COMMITTEES_ENTITY_MOTIONS,
            primaryKey: [{ fieldName: 'ID', value: 'motion-1111-1111-4111-8111-111111111111' }],
            openMode: 'default',
        });

        // Destroy fixture before testing setter transitions so no unawaited loadContent() races with afterEach().
        fixture.destroy();
        component.WidgetHostProps = makeHostProps({ surface: 'desktop-widget' });
        expect(component.IsCompactSurface).toBe(true);
        component.WidgetHostProps = makeHostProps({ surface: 'dashboard' });
        expect(component.IsCompactSurface).toBe(false);
    });

    it('AC-4: fails closed with zero RunView calls and renders empty state when CurrentUser is missing', async () => {
        const provider = makeMockProvider({ omitUser: true });
        const mockRv = new RunView(null);
        const runViewSpy = vi.spyOn(mockRv, 'RunView');
        const runViewsSpy = vi.spyOn(mockRv, 'RunViews');
        const fromProviderSpy = vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(mockRv);

        const fixture = TestBed.createComponent(CommitteesOpenMotionsWidgetComponent);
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
        expect(host.textContent).toContain('No open committee motions right now.');
    });

    it('AC-4: logs via LogError naming the operation and degrades to empty state when RunView rejects', async () => {
        const provider = makeMockProvider();
        const mockRv = new RunView(null);
        const boom = new Error('Simulated motions query error');
        vi.spyOn(mockRv, 'RunView').mockRejectedValue(boom);
        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(mockRv);

        const fixture = TestBed.createComponent(CommitteesOpenMotionsWidgetComponent);
        fixture.componentInstance.Provider = provider;
        fixture.componentInstance.WidgetHostProps = makeHostProps();

        await fixture.componentInstance.loadContent();
        fixture.detectChanges();

        expect(LogError).toHaveBeenCalledWith(
            'CommitteesOpenMotionsWidget: load motions',
            null,
            boom,
        );
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('[data-testid="empty-state"]')).not.toBeNull();
        expect(host.querySelectorAll('mj-row').length).toBe(0);
        expect(fixture.componentInstance.Summary.TotalCount).toBe(0);
    });

    it('AC-4: logs via LogError and renders empty state when RunView returns Success=false', async () => {
        const provider = makeMockProvider();
        const mockRv = new RunView(null);
        vi.spyOn(mockRv, 'RunView').mockResolvedValue(
            makeResult<OpenMotionRow>([], false, 'Motions query unauthorized'),
        );
        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(mockRv);

        const fixture = TestBed.createComponent(CommitteesOpenMotionsWidgetComponent);
        fixture.componentInstance.Provider = provider;
        fixture.componentInstance.WidgetHostProps = makeHostProps();

        await fixture.componentInstance.loadContent();
        fixture.detectChanges();

        expect(LogError).toHaveBeenCalledTimes(1);
        expect(vi.mocked(LogError).mock.calls[0]?.[0]).toBe('CommitteesOpenMotionsWidget: load motions');
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('[data-testid="empty-state"]')).not.toBeNull();
        expect(host.querySelectorAll('mj-row').length).toBe(0);
    });

    it('scopes Motions RunView ExtraFilter by quoted CommitteeID before MaxRows when committeeId or CommitteeID is set', async () => {
        const targetCommitteeId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
        const provider = makeMockProvider();
        const mockRv = new RunView(null);

        const runViewSpy = vi.spyOn(mockRv, 'RunView').mockResolvedValue(makeResult<OpenMotionRow>([]));
        const runViewsSpy = vi.spyOn(mockRv, 'RunViews');
        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(mockRv);

        const fixture = TestBed.createComponent(CommitteesOpenMotionsWidgetComponent);
        const component = fixture.componentInstance;
        component.Provider = provider;
        component.WidgetHostProps = makeHostProps({
            surface: 'dashboard',
            userSettings: { committeeId: targetCommitteeId, maxItems: 3 },
        });

        await component.loadContent();
        fixture.detectChanges();

        expect(runViewSpy).toHaveBeenCalledTimes(1);
        const query = runViewSpy.mock.calls[0]?.[0];
        expect(query?.EntityName).toBe(COMMITTEES_ENTITY_MOTIONS);
        expect(query?.ExtraFilter).toBe(`Result = 'Pending' AND CommitteeID = '${targetCommitteeId}'`);
        expect(query?.MaxRows).toBe(9);
        expect(runViewsSpy).not.toHaveBeenCalled();

        fixture.destroy();
    });

    it('AC-4: logs via LogError and renders empty state when RunViews secondary lookup rejects', async () => {
        const provider = makeMockProvider();
        const mockRv = new RunView(null);
        const secondaryError = new Error('Simulated elections RunViews failure');
        vi.spyOn(mockRv, 'RunView').mockResolvedValue(
            makeResult<OpenMotionRow>([
                {
                    ID: 'motion-9999-9999-4999-8999-999999999999',
                    Name: 'Emergency Quorum Rule Amendment',
                    Description: null,
                    CommitteeID: 'comm-9999-9999-4999-8999-999999999999',
                    Committee: 'Executive Committee',
                    MeetingID: null,
                    Meeting: null,
                    Result: 'Pending',
                    ResultSummary: null,
                    YesCount: 0,
                    NoCount: 0,
                    AbstainCount: 0,
                    VotingElectionID: '44444444-4444-4444-8444-444444444444',
                    VotingElection: 'Amendment Ballot',
                    Sequence: 1,
                    __mj_CreatedAt: '2026-11-30T00:00:00Z',
                },
            ]),
        );
        vi.spyOn(mockRv, 'RunViews').mockRejectedValue(secondaryError);
        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(mockRv);

        const fixture = TestBed.createComponent(CommitteesOpenMotionsWidgetComponent);
        fixture.componentInstance.Provider = provider;
        fixture.componentInstance.WidgetHostProps = makeHostProps();

        await fixture.componentInstance.loadContent();
        fixture.detectChanges();

        expect(LogError).toHaveBeenCalledWith(
            'CommitteesOpenMotionsWidget: load motions',
            null,
            secondaryError,
        );
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('[data-testid="empty-state"]')).not.toBeNull();
        expect(host.querySelectorAll('mj-row').length).toBe(0);
    });

    it('AC-5 & AC-6: enforces strict TypeScript/token hygiene, NgModule exclusion, and public-api export', () => {
        const src = readFileSync(WIDGET_PATH, 'utf8');
        expect(src.match(RAW_COLOR_PATTERN)).toBeNull();
        expect(src).not.toContain('localStorage');
        expect(src).not.toMatch(/:\s*any\b|\bas\s+any\b|<any>/);
        expect(src).not.toMatch(/\bas\s+unknown\s+as\b/);
        expect(src).not.toMatch(/\.\s*(?:Get|Set)\s*\(/);

        const moduleSrc = readFileSync(MODULE_PATH, 'utf8');
        expect(moduleSrc).toContain('LoadCommitteesWidgets()');
        expect(moduleSrc).not.toMatch(/declarations:\s*\[[^\]]*CommitteesOpenMotionsWidgetComponent/);
        expect(moduleSrc).not.toMatch(/exports:\s*\[[^\]]*CommitteesOpenMotionsWidgetComponent/);

        const publicApiSrc = readFileSync(PUBLIC_API_PATH, 'utf8');
        expect(publicApiSrc).toContain('./lib/widgets/index');

        const readmeSrc = readFileSync(README_PATH, 'utf8');
        const expectedSurfacesLiteral = `[${CommitteesOpenMotionsWidgetComponent.WidgetDiscoveryMetadata.supportedSurfaces
            .map((s) => `'${s}'`)
            .join(', ')}]`;
        expect(readmeSrc).toContain(CommitteesOpenMotionsWidgetComponent.WidgetDiscoveryMetadata.classRegistrationKey);
        expect(readmeSrc).toContain(expectedSurfacesLiteral);
    });
});
