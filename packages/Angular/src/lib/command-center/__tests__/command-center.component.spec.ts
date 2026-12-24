import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ChangeDetectorRef, Injector, runInInjectionContext } from '@angular/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MJGlobal } from '@memberjunction/global';
import { BaseResourceComponent, NavigationService } from '@memberjunction/ng-shared';
import {
    ComputeBadgeProps,
    ComputeCardProps,
    ComputeRowProps,
    ComputeStatTileProps,
    ComputeSurfaceProps,
} from '@memberjunction/ui-primitives-core/core';
import type {
    AttentionItem,
    CommitteeHealthRow,
    GovernancePortfolio,
    UpcomingMeetingForecast,
} from '@mj-biz-apps/committees-core';
import {
    ACTION_ERROR_THRESHOLD,
    CommitteeHealthService,
    MINUTES_AGE_CALLOUT_DAYS,
} from '@mj-biz-apps/committees-core';
import { CommitteePermissionHelper } from '../../shared/committee-permission-helper';
import { CommandCenterComponent } from '../command-center.component';
import { CommandCenterStatsComponent } from '../command-center-stats.component';
import { HealthGridComponent } from '../health-grid.component';
import { WeekRailComponent } from '../week-rail.component';
import { AttentionRailComponent } from '../attention-rail.component';

const CC_DIR = resolve(__dirname, '..');

function readCCFile(name: string): string {
    return readFileSync(resolve(CC_DIR, name), 'utf8');
}

function makePortfolio(): GovernancePortfolio {
    const expiryDate = new Date('2026-12-15T00:00:00Z');
    const meetingDate = new Date('2026-12-03T15:00:00Z');
    const rows: CommitteeHealthRow[] = [
        {
            CommitteeID: '11111111-1111-4111-8111-111111111111',
            Name: 'Standards Board',
            TypeName: 'Standards',
            IsPublic: true,
            IsLocked: false,
            ChairName: 'Dr. Brie',
            Health: 'AtRisk',
            MemberCount: 9,
            Quorum: { Level: 'High', AverageAttendancePct: 45, MeetingsSampled: 4 },
            Term: { Kind: 'EndingSoon', EndDate: expiryDate, DaysRemaining: 16, HasStagedNextTerm: false },
            Minutes: { PendingCount: 2, OldestPendingDays: MINUTES_AGE_CALLOUT_DAYS + 5 },
            Actions: { OpenCount: 4, OverdueCount: ACTION_ERROR_THRESHOLD },
            NextMeetingAt: meetingDate,
        },
        {
            CommitteeID: '22222222-2222-4222-8222-222222222222',
            Name: 'Private Audit Panel',
            TypeName: 'Board',
            IsPublic: false,
            IsLocked: false,
            ChairName: null,
            Health: 'Healthy',
            MemberCount: 5,
            Quorum: { Level: 'Low', AverageAttendancePct: 92, MeetingsSampled: 5 },
            Term: { Kind: 'Current', EndDate: expiryDate, DaysRemaining: 120, HasStagedNextTerm: true },
            Minutes: { PendingCount: 0, OldestPendingDays: 0 },
            Actions: { OpenCount: 1, OverdueCount: 0 },
            NextMeetingAt: null,
        },
    ];

    const thisWeek: UpcomingMeetingForecast[] = [
        {
            MeetingID: '33333333-3333-4333-8333-333333333333',
            CommitteeID: rows[0].CommitteeID,
            Name: 'Standards Q4 Review',
            StartDateTime: meetingDate,
            EndDateTime: new Date('2026-12-03T16:30:00Z'),
            LocationType: 'Virtual',
            LocationText: null,
            VideoProviderName: 'Zoom',
            AgendaItemCount: 5,
            Quorum: { Level: 'Medium', ExpectedAttendees: 5, Required: 6 },
        },
    ];

    const attention: AttentionItem[] = [
        {
            CommitteeID: rows[0].CommitteeID,
            Name: 'Standards Board',
            Kind: 'TermLapse',
            Detail: 'Current term ends in 16 days with no successor term staged',
        },
        {
            CommitteeID: rows[0].CommitteeID,
            Name: 'Standards Board',
            Kind: 'OverdueAction',
            Detail: '3 overdue governance actions',
        },
    ];

    return {
        Summary: {
            TotalCommittees: 2,
            ActiveCommittees: 2,
            NewThisYear: 1,
            ServingMembers: 14,
            TotalSeats: 16,
            TermsExpiringSoon: 1,
            NearestExpiryDate: expiryDate,
            OverdueActions: 3,
            OldestOverdueDays: 19,
            NeedsAttentionCount: 1,
            MeetingsThisWeek: 1,
        },
        Rows: rows,
        ThisWeek: thisWeek,
        Attention: attention,
    };
}

describe('CommandCenter UI Primitives Adoption', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it('preserves CommandCenterComponent BaseResourceComponent registration, <mj-page-layout>, and lifecycle contracts', () => {
        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(BaseResourceComponent, 'CommandCenterComponent');
        expect(reg).toBeDefined();

        const ts = readCCFile('command-center.component.ts');
        const html = readCCFile('command-center.component.html');

        expect(html).toContain('<mj-page-layout>');
        expect(html).toContain('</mj-page-layout>');
        expect(ts).toContain('ChangeDetectionStrategy.OnPush');
        expect(ts).toContain('queueMicrotask(() => this.NotifyLoadStarted())');
        expect(ts).toContain('this.NotifyLoadComplete()');
    });

    it('composes @memberjunction/ui-primitives-core/angular primitives across Command Center templates', () => {
        const mainHtml = readCCFile('command-center.component.html');
        const statsHtml = readCCFile('command-center-stats.component.html');
        const gridHtml = readCCFile('health-grid.component.html');
        const weekHtml = readCCFile('week-rail.component.html');
        const attnHtml = readCCFile('attention-rail.component.html');

        expect(mainHtml).toContain('<mj-card');
        expect(mainHtml).toContain('mjCardBody');
        expect(mainHtml).toContain('<mj-badge');
        expect(statsHtml).toContain('<mj-stat-tile');
        expect(gridHtml).toContain('<mj-surface');
        expect(gridHtml).toContain('mjSurfaceHeader');
        expect(gridHtml).toContain('mjSurfaceBody');
        expect(gridHtml).toContain('mjSurfaceFooter');
        expect(gridHtml).toContain('<mj-badge');
        expect(weekHtml).toContain('<mj-card');
        expect(weekHtml).toContain('<mj-row');
        expect(weekHtml).toContain('mjRowLeading');
        expect(weekHtml).toContain('mjRowContent');
        expect(weekHtml).toContain('<mj-badge');
        expect(attnHtml).toContain('<mj-card');
        expect(attnHtml).toContain('<mj-row');
        expect(attnHtml).toContain('mjRowLeading');
        expect(attnHtml).toContain('mjRowContent');
        expect(attnHtml).toContain('mjRowTrailing');
        expect(attnHtml).toContain('<mj-badge');
    });

    it('enforces zero any, zero lazy unknown casts, zero .Get()/.Set(), zero localStorage, and zero raw color literals', () => {
        const tsFiles = [
            'command-center.component.ts',
            'command-center-stats.component.ts',
            'health-grid.component.ts',
            'week-rail.component.ts',
            'attention-rail.component.ts',
            'status-badge.ts',
        ];
        const styleAndHtmlFiles = [
            'command-center.component.html',
            'command-center.component.css',
            'command-center-stats.component.html',
            'command-center-stats.component.css',
            'health-grid.component.html',
            'health-grid.component.css',
            'week-rail.component.html',
            'week-rail.component.css',
            'attention-rail.component.html',
            'attention-rail.component.css',
            'command-center-shared.css',
        ];

        for (const file of tsFiles) {
            const content = readCCFile(file);
            expect(content, `any in ${file}`).not.toMatch(/:\s*any\b|\bas\s+any\b|<any>/);
            expect(content, `unknown cast in ${file}`).not.toMatch(/\bas\s+unknown\s+as\b/);
            expect(content, `.Get()/.Set() in ${file}`).not.toMatch(/\.\s*(?:Get|Set)\s*\(/);
            expect(content, `localStorage in ${file}`).not.toMatch(/\blocalStorage\b/);
        }

        const rawColorPattern = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\s*\(/g;
        for (const file of styleAndHtmlFiles) {
            const content = readCCFile(file);
            expect(content.match(rawColorPattern) ?? [], `raw color in ${file}`).toEqual([]);
        }
    });

    it('computes strongly-typed KPI stat tiles and verifies ComputeStatTileProps contract', () => {
        const portfolio = makePortfolio();
        const stats = new CommandCenterStatsComponent();
        stats.Summary = portfolio.Summary;

        const tiles = stats.KpiTiles;
        expect(tiles).toHaveLength(4);
        expect(tiles.map(t => t.Key)).toEqual(['committees', 'members', 'terms', 'actions']);
        expect(tiles[0].Trend).toBe('up');
        expect(tiles[0].BadgeText).toBe('2 active');
        expect(tiles[2].BadgeTone).toBe('warning');
        expect(tiles[2].FormattedDelta).toContain('Dec 15');
        expect(tiles[3].Trend).toBe('down');
        expect(tiles[3].BadgeTone).toBe('error');
        expect(tiles[3].FormattedDelta).toBe('oldest: 19 days');

        for (const tile of tiles) {
            const computed = ComputeStatTileProps({
                Label: tile.Label,
                Value: tile.Value,
                FormattedDelta: tile.FormattedDelta,
                Trend: tile.Trend,
                IconName: tile.IconName,
                IconTone: tile.IconTone,
                BadgeText: tile.BadgeText,
                BadgeTone: tile.BadgeTone,
            });
            expect(computed.Metric.SafeLabel).toBe(tile.Label);
            expect(computed.Metric.FormattedValue).toBe(String(tile.Value));
        }

        // Zero-overdue edge case
        stats.Summary = {
            ...portfolio.Summary,
            NewThisYear: 0,
            TermsExpiringSoon: 0,
            NearestExpiryDate: null,
            OverdueActions: 0,
        };
        const clearTiles = stats.KpiTiles;
        expect(clearTiles[0].Trend).toBe('flat');
        expect(clearTiles[2].BadgeText).toBeNull();
        expect(clearTiles[2].FormattedDelta).toBe('no terms expiring soon');
        expect(clearTiles[3].Trend).toBe('flat');
        expect(clearTiles[3].BadgeTone).toBe('success');
        expect(clearTiles[3].BadgeText).toBe('Current');
    });

    it('maps HealthGrid, WeekRail, and AttentionRail badges/rows through UI primitives prop contracts', () => {
        const portfolio = makePortfolio();
        const grid = new HealthGridComponent();
        grid.Rows = portfolio.Rows;
        grid.TotalCount = 2;

        expect(grid.QuorumBadge(portfolio.Rows[0])).toEqual({ Tone: 'error', Label: 'High' });
        expect(grid.TermBadge(portfolio.Rows[0])).toEqual({ Tone: 'warning', Label: 'Dec 15 · 16d' });
        expect(grid.MinutesBadge(portfolio.Rows[0])).toEqual({ Tone: 'warning', Label: `Draft ${MINUTES_AGE_CALLOUT_DAYS + 5}d` });
        expect(grid.ActionsBadge(portfolio.Rows[0])).toEqual({ Tone: 'error', Label: '4 open ⚠' });
        expect(grid.TermBadge(portfolio.Rows[1])).toEqual({ Tone: 'success', Label: 'Staged ✓' });

        const badge = ComputeBadgeProps({ Tone: grid.QuorumBadge(portfolio.Rows[0]).Tone, Variant: 'subtle', Size: 'xs', Pill: true });
        expect(badge.SafeTone).toBe('error');
        expect(badge.IsPill).toBe(true);

        const week = new WeekRailComponent();
        const forecast = week.ForecastBadge(portfolio.ThisWeek[0]);
        expect(forecast.Tone).toBe('warning');
        expect(forecast.Label).toContain('Quorum at risk 5/6');

        const attn = new AttentionRailComponent();
        expect(attn.IconTone('TermLapse')).toBe('err');
        expect(attn.IconTone('OverdueAction')).toBe('warn');

        const surface = ComputeSurfaceProps({ Level: 'elevated', Elevation: 'sm', Padding: 'none', Radius: 'lg' });
        expect(surface.SafeLevel).toBe('elevated');
        const card = ComputeCardProps({ Level: 'elevated', Elevation: 'sm', Padding: 'none', Gap: 'none' });
        expect(card.SafeElevation).toBe('sm');
        const row = ComputeRowProps({ Density: 'md', Interactive: true });
        expect(row.AriaRole).toBe('button');
    });

    it('loads GovernancePortfolio, enforces private lock state, filters search, and handles denied staff access', async () => {
        const portfolio = makePortfolio();
        vi.spyOn(CommitteeHealthService.prototype, 'GetPortfolio').mockResolvedValue(portfolio);
        vi.spyOn(CommitteePermissionHelper, 'CanAccessCommandCenter').mockResolvedValue(true);
        vi.spyOn(CommitteePermissionHelper, 'IsStaffUser').mockResolvedValue(false);
        vi.spyOn(CommitteePermissionHelper, 'GetMemberCommitteeIDs').mockResolvedValue(new Set([portfolio.Rows[0].CommitteeID]));

        const mockCdr = { markForCheck: vi.fn(), detectChanges: vi.fn() };
        const mockNav = {
            OpenEntityRecord: vi.fn(),
            OpenNewEntityRecord: vi.fn(),
            SwitchToApp: vi.fn().mockResolvedValue(true),
            OpenNavItemByName: vi.fn().mockResolvedValue('tab-1'),
        };

        const injector = Injector.create({
            providers: [
                { provide: ChangeDetectorRef, useValue: mockCdr },
                { provide: NavigationService, useValue: mockNav },
            ],
        });

        const component = runInInjectionContext(injector, () => new CommandCenterComponent());
        await component.ngOnInit();

        expect(component.AccessDenied).toBe(false);
        expect(component.IsLoading).toBe(false);
        expect(component.FilteredRows).toHaveLength(2);
        // Second row is private and user is neither staff nor member -> locked
        expect(component.FilteredRows[1].IsLocked).toBe(true);

        // Clicking locked row does not navigate; clicking unlocked row navigates
        component.OnRowSelected(component.FilteredRows[1]);
        expect(mockNav.OpenEntityRecord).not.toHaveBeenCalled();
        component.OnRowSelected(component.FilteredRows[0]);
        expect(mockNav.OpenEntityRecord).toHaveBeenCalledTimes(1);

        // Search filter matches ChairName
        const searchEvent = new Event('input');
        Object.defineProperty(searchEvent, 'target', { value: { value: 'brie' } });
        component.OnSearchInput(searchEvent);
        expect(component.FilteredRows).toHaveLength(1);
        expect(component.FilteredRows[0].Name).toBe('Standards Board');

        // Tab navigation routes through NavigationService (never @angular/router)
        component.NavigateToTab('Committees');
        expect(mockNav.SwitchToApp).toHaveBeenCalledWith(
            'B5D2C7A4-3E61-4E8B-9F2A-6C815D9E4A02',
            'Committees',
        );

        // Access denied short-circuit redirects to My Committees
        vi.spyOn(CommitteePermissionHelper, 'CanAccessCommandCenter').mockResolvedValue(false);
        const deniedComponent = runInInjectionContext(injector, () => new CommandCenterComponent());
        await deniedComponent.ngOnInit();
        expect(deniedComponent.AccessDenied).toBe(true);
        expect(mockNav.SwitchToApp).toHaveBeenCalledWith(
            'B5D2C7A4-3E61-4E8B-9F2A-6C815D9E4A01',
            'My Committees',
        );

        // When SwitchToApp rejects, redirectToMemberHome falls back cleanly to OpenNavItemByName without throwing
        mockNav.SwitchToApp.mockRejectedValueOnce(new Error('app switcher unavailable'));
        const fallbackComponent = runInInjectionContext(injector, () => new CommandCenterComponent());
        await expect(fallbackComponent.ngOnInit()).resolves.toBeUndefined();
        expect(fallbackComponent.AccessDenied).toBe(true);
        expect(mockNav.OpenNavItemByName).toHaveBeenCalledWith(
            'My Committees',
            undefined,
            'B5D2C7A4-3E61-4E8B-9F2A-6C815D9E4A01',
        );
    });
});
