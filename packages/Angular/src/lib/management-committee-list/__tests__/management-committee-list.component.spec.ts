import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ChangeDetectorRef, Injector, runInInjectionContext } from '@angular/core';
import { Subject, EMPTY } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MJGlobal } from '@memberjunction/global';
import { RunView } from '@memberjunction/core';
import { ResourceData } from '@memberjunction/core-entities';
import { BaseResourceComponent, NavigationService, QueryParamChangeEvent } from '@memberjunction/ng-shared';
import { ComputeBadgeProps, ComputeCardProps, ComputeStatTileProps, ComputeSurfaceProps } from '@memberjunction/ui-primitives-core/core';
import { ManagementCommitteeListComponent, RawCommitteeQueryRow } from '../management-committee-list.component';

const MCL_DIR = resolve(__dirname, '..');

function readMclFile(name: string): string {
    return readFileSync(resolve(MCL_DIR, name), 'utf8');
}

describe('ManagementCommitteeList UI Primitives Adoption', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it('preserves ManagementCommitteeListComponent registration, <mj-page-layout>, and lifecycle contracts', () => {
        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseResourceComponent,
            'ManagementCommitteeListComponent',
        );
        expect(reg).toBeDefined();

        const ts = readMclFile('management-committee-list.component.ts');
        const html = readMclFile('management-committee-list.component.html');

        expect(html).toContain('<mj-page-layout>');
        expect(html).toContain('</mj-page-layout>');
        expect(html).toContain('[ParentTabId]="getTabId() || null"');
        expect(ts).toContain('ChangeDetectionStrategy.OnPush');
        expect(ts).toContain('queueMicrotask(() => this.NotifyLoadStarted())');
        expect(ts).toContain('this.NotifyLoadComplete()');
    });

    it('composes <mj-stat-tile>, <mj-surface>, <mj-card>, and <mj-badge> with zero any/unknown/localStorage/$any', () => {
        const ts = readMclFile('management-committee-list.component.ts');
        const html = readMclFile('management-committee-list.component.html');
        const css = readMclFile('management-committee-list.component.css');

        expect(html).toContain('<mj-stat-tile');
        expect(html).toContain('<mj-surface');
        expect(html).toContain('mjSurfaceBody');
        expect(html).toContain('<mj-card');
        expect(html).toContain('mjCardHeader');
        expect(html).toContain('mjCardBody');
        expect(html).toContain('mjCardFooter');
        expect(html).toContain('<mj-badge');

        expect(ts).not.toMatch(/:\s*any\b|\bas\s+any\b|<any>/);
        expect(ts).not.toMatch(/\bas\s+unknown\s+as\b/);
        expect(ts).not.toMatch(/Record<string,\s*unknown>/);
        expect(ts).not.toMatch(/\.\s*(?:Get|Set)\s*\(/);
        expect(ts).not.toMatch(/\blocalStorage\b/);
        expect(html).not.toContain('$any(');

        const rawColorPattern = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\s*\(/g;
        expect(html.match(rawColorPattern) ?? []).toEqual([]);
        expect(css.match(rawColorPattern) ?? []).toEqual([]);
    });

    it('loads committees, aggregates active memberships, filters by status & search, and maps badge tones', async () => {
        const committees: RawCommitteeQueryRow[] = [
            {
                ID: 'c-1',
                Name: 'Standards Board',
                Description: 'Maintains technical specifications',
                Type: 'Standards',
                Status: 'Active',
                Parent: null,
                Organization: 'ICF',
            },
            {
                ID: 'c-2',
                Name: 'Legacy Task Force',
                Description: 'Sunsetted archive panel',
                Type: 'Ad Hoc',
                Status: 'Dissolved',
                Parent: 'c-1',
                Organization: 'ICF',
            },
            {
                ID: 'c-3',
                Name: 'Ethics Review',
                Description: 'Compliance oversight',
                Type: 'Standing',
                Status: 'Inactive',
                Parent: null,
                Organization: null,
            },
        ];

        vi.spyOn(RunView.prototype, 'RunViews').mockResolvedValue([
            { Success: true, Results: committees },
            { Success: true, Results: [{ ID: 't-1', ParentID: 'c-1' }, { ID: 't-2', ParentID: 'c-3' }] },
            { Success: true, Results: [{ TermID: 't-1' }, { TermID: 't-1' }, { TermID: 't-2' }] },
        ] as Awaited<ReturnType<RunView['RunViews']>>);

        const mockCdr = { markForCheck: vi.fn(), detectChanges: vi.fn() };
        const queryParamChanged$ = new Subject<QueryParamChangeEvent>();
        const mockNav = {
            OpenEntityRecord: vi.fn(),
            OpenNewEntityRecord: vi.fn(),
            QueryParamChanged$: queryParamChanged$.asObservable(),
            ObserveTabQueryParams: vi.fn().mockReturnValue(EMPTY),
            IsTabShowingResource: vi.fn().mockReturnValue(true),
            UpdateTabQueryParams: vi.fn(),
        };

        const injector = Injector.create({
            providers: [
                { provide: ChangeDetectorRef, useValue: mockCdr },
                { provide: NavigationService, useValue: mockNav },
            ],
        });

        const component = runInInjectionContext(injector, () => new ManagementCommitteeListComponent());
        component.Data = new ResourceData({
            Configuration: { tabId: 'tab-mcl-1', queryParams: { committeeId: 'c-1' } },
        });
        await component.ngOnInit();

        expect(component.WorkspaceCommitteeID).toBe('c-1');
        component.CloseWorkspace();
        expect(component.WorkspaceCommitteeID).toBeNull();
        expect(mockNav.UpdateTabQueryParams).toHaveBeenCalledWith(
            'tab-mcl-1',
            { committeeId: null },
            expect.any(Object),
        );

        // Popstate query-param delivery reopens the committee workspace via BaseResourceComponent
        queryParamChanged$.next({ TabId: 'tab-mcl-1', Params: { committeeId: 'c-2' } });
        expect(component.WorkspaceCommitteeID).toBe('c-2');
        component.CloseWorkspace();
        expect(component.WorkspaceCommitteeID).toBeNull();

        expect(component.IsLoading).toBe(false);
        expect(component.Committees).toHaveLength(3);
        expect(component.Committees[0].MemberCount).toBe(2);
        expect(component.Committees[1].ParentCommittee).toBe('c-1');
        expect(component.Committees[1].MemberCount).toBe(0);
        expect(component.Summary).toEqual({
            TotalCount: 3,
            ActiveCount: 1,
            InactiveOrDissolvedCount: 2,
            TotalMemberCount: 3,
        });

        // Default StatusFilter is 'Active'
        expect(component.FilteredCommittees.map(c => c.ID)).toEqual(['c-1']);

        component.OnStatusFilterChanged('All');
        expect(component.FilteredCommittees).toHaveLength(3);

        component.OnSearchChanged('compliance');
        expect(component.FilteredCommittees.map(c => c.ID)).toEqual(['c-3']);

        component.OnStatusFilterChanged('Dissolved');
        component.OnSearchChanged('');
        expect(component.FilteredCommittees.map(c => c.ID)).toEqual(['c-2']);

        expect(component.StatusTone('Active')).toBe('success');
        expect(component.StatusTone('Pending')).toBe('info');
        expect(component.StatusTone('Inactive')).toBe('neutral');
        expect(component.StatusTone('Dissolved')).toBe('error');

        // Verify primitives core props alignment
        expect(ComputeStatTileProps({ Label: 'Active committees', Value: component.Summary.ActiveCount }).Metric.FormattedValue).toBe('1');
        expect(ComputeSurfaceProps({ Level: 'sunken', Padding: 'sm', Radius: 'lg' }).IsSunken).toBe(true);
        expect(ComputeCardProps({ Interactive: true, Selected: false }).AriaRole).toBe('button');
        expect(ComputeBadgeProps({ Tone: component.StatusTone('Active'), Dot: true, Pill: true }).HasDot).toBe(true);

        // Navigation & inline expand interactions
        component.OnCreateCommittee();
        expect(mockNav.OpenNewEntityRecord).toHaveBeenCalledWith('Committees: Committees');
        component.OnEditCommittee('c-1');
        expect(mockNav.OpenEntityRecord).toHaveBeenCalledTimes(1);

        expect(component.ExpandedCommitteeID).toBeNull();
        const markForCheckCallsBefore = mockCdr.markForCheck.mock.calls.length;
        component.OnToggleExpand('c-1');
        expect(component.ExpandedCommitteeID).toBe('c-1');
        expect(mockNav.OpenEntityRecord).toHaveBeenCalledTimes(1);
        expect(mockCdr.markForCheck.mock.calls.length).toBeGreaterThan(markForCheckCallsBefore);

        component.OnToggleExpand('c-2');
        expect(component.ExpandedCommitteeID).toBe('c-2');

        component.OnToggleExpand('c-2');
        expect(component.ExpandedCommitteeID).toBeNull();
    });
});
