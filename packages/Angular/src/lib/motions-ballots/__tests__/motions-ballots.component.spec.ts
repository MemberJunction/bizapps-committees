import '@angular/compiler';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ChangeDetectorRef, Injector, runInInjectionContext } from '@angular/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MJGlobal } from '@memberjunction/global';
import { RunView } from '@memberjunction/core';
import { BaseResourceComponent, NavigationService } from '@memberjunction/ng-shared';
import {
    ComputeBadgeProps,
    ComputeCardProps,
    ComputeMetricProps,
    ComputeRowProps,
    ComputeStatTileProps,
    ComputeSurfaceProps,
} from '@memberjunction/ui-primitives-core/core';
import { MotionService } from '@mj-biz-apps/committees-core';
import { CommitteesLookupEngine } from '@mj-biz-apps/committees-core/lookup';
import { CommitteePermissionHelper } from '../../shared/committee-permission-helper';
import { MotionsBallotsComponent } from '../motions-ballots.component';

const MB_DIR = resolve(__dirname, '..');

function readMbFile(name: string): string {
    return readFileSync(resolve(MB_DIR, name), 'utf8');
}

describe('MotionsBallots UI Primitives Adoption', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it('preserves MotionsBallotsComponent registration, <mj-page-layout>, and lifecycle contracts', () => {
        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(BaseResourceComponent, 'MotionsBallotsComponent');
        expect(reg).toBeDefined();

        const ts = readMbFile('motions-ballots.component.ts');
        const html = readMbFile('motions-ballots.component.html');

        expect(html).toContain('<mj-page-layout>');
        expect(html).toContain('</mj-page-layout>');
        expect(ts).toContain('ChangeDetectionStrategy.OnPush');
        expect(ts).toContain('queueMicrotask(() => this.NotifyLoadStarted())');
        expect(ts).toContain('this.NotifyLoadComplete()');
    });

    it('composes <mj-stat-tile>, <mj-metric>, <mj-card>, <mj-surface>, <mj-badge>, and <mj-row> cleanly', () => {
        const ts = readMbFile('motions-ballots.component.ts');
        const html = readMbFile('motions-ballots.component.html');
        const css = readMbFile('motions-ballots.component.css');

        expect(html).toContain('<mj-stat-tile');
        expect(html).toContain('<mj-metric');
        expect(html).toContain('<mj-card');
        expect(html).toContain('mjCardHeader');
        expect(html).toContain('mjCardBody');
        expect(html).toContain('mjCardFooter');
        expect(html).toContain('<mj-surface');
        expect(html).toContain('mjSurfaceHeader');
        expect(html).toContain('mjSurfaceBody');
        expect(html).toContain('mjSurfaceFooter');
        expect(html).toContain('<mj-badge');
        expect(html).toContain('<mj-row');
        expect(html).toContain('mjRowContent');
        expect(html).toContain('mjRowTrailing');

        expect(ts).not.toMatch(/:\s*any\b|\bas\s+any\b|<any>/);
        expect(ts).not.toMatch(/\bas\s+unknown\s+as\b/);
        expect(ts).not.toMatch(/\.\s*(?:Get|Set)\s*\(/);
        expect(ts).not.toMatch(/\blocalStorage\b/);

        const rawColorPattern = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\s*\(/g;
        expect(html.match(rawColorPattern) ?? []).toEqual([]);
        expect(css.match(rawColorPattern) ?? []).toEqual([]);
    });

    it('assembles open/closed ballots, KPI summary tiles, participation metrics, and badge tones from RunViews', async () => {
        vi.spyOn(CommitteesLookupEngine.Instance, 'Config').mockResolvedValue(true);
        vi.spyOn(CommitteesLookupEngine.Instance, 'Roles', 'get').mockReturnValue([
            { ID: 'role-voting', IsVotingRole: true },
            { ID: 'role-observer', IsVotingRole: false },
        ] as ReturnType<typeof CommitteesLookupEngine.Instance.Roles['slice']>);

        vi.spyOn(CommitteePermissionHelper, 'GetCurrentPersonID').mockResolvedValue('person-2');

        const now = new Date();
        const futureClose = new Date(now.getTime() + 3 * 86_400_000).toISOString();

        vi.spyOn(MotionService.prototype, 'GetRegister').mockResolvedValue({
            Rows: [
                {
                    MotionID: 'm-1',
                    Name: 'Approve Cheddar Standard v2',
                    Description: 'Adopt updated aging tolerances',
                    CommitteeID: 'c-1',
                    CommitteeName: 'Standards Board',
                    MeetingTitle: null,
                    MeetingDate: now,
                    MovedByName: 'Alice',
                    SecondedByName: 'Bob',
                    Result: 'Pending',
                    IsBallotMotion: true,
                    Tally: { Yes: 1, No: 0, Abstain: 0, Cast: 1, Outstanding: 1 },
                },
                {
                    MotionID: 'm-2',
                    Name: 'Ratify Q3 Minutes',
                    Description: null,
                    CommitteeID: 'c-1',
                    CommitteeName: 'Standards Board',
                    MeetingTitle: 'Q4 Kickoff',
                    MeetingDate: now,
                    MovedByName: 'Alice',
                    SecondedByName: null,
                    Result: 'Passed',
                    IsBallotMotion: false,
                    Tally: { Yes: 5, No: 0, Abstain: 1, Cast: 6, Outstanding: 0 },
                },
            ],
            MembershipsByID: new Map(),
            ElectionsByID: new Map(),
        });

        const runViewsSpy = vi.spyOn(RunView.prototype, 'RunViews')
            .mockResolvedValueOnce([
                {
                    Success: true,
                    Results: [
                        { ID: 'm-1', CommitteeID: 'c-1', Committee: 'Standards Board', Name: 'Approve Cheddar Standard v2', Description: 'Adopt updated aging tolerances', VotingElectionID: 'el-open' },
                        { ID: 'm-2', CommitteeID: 'c-1', Committee: 'Standards Board', Name: 'Ratify Q3 Minutes', Description: null, VotingElectionID: 'el-closed' },
                    ],
                },
                {
                    Success: true,
                    Results: [{ ID: 'term-1', ParentID: 'c-1', Status: 'Active' }],
                },
                {
                    Success: true,
                    Results: [
                        { ID: 'mem-1', PersonID: 'person-1', Person: 'Alice', Role: 'Chair', RoleID: 'role-voting', TermID: 'term-1', Status: 'Active' },
                        { ID: 'mem-2', PersonID: 'person-2', Person: 'Bob', Role: 'Member', RoleID: 'role-voting', TermID: 'term-1', Status: 'Active' },
                        { ID: 'mem-3', PersonID: 'person-3', Person: 'Carol', Role: 'Observer', RoleID: 'role-observer', TermID: 'term-1', Status: 'Active' },
                    ],
                },
            ] as Awaited<ReturnType<RunView['RunViews']>>)
            .mockResolvedValueOnce([
                {
                    Success: true,
                    Results: [
                        { ID: 'el-open', Name: 'Cheddar v2 Ballot', Status: 'Open', SecrecyMode: 'Secret', OpensAt: now.toISOString(), ClosesAt: futureClose, __mj_CreatedAt: now.toISOString() },
                        { ID: 'el-closed', Name: 'Q3 Minutes Ballot', Status: 'Closed', SecrecyMode: 'Open', OpensAt: now.toISOString(), ClosesAt: now.toISOString(), __mj_CreatedAt: now.toISOString() },
                    ],
                },
                {
                    Success: true,
                    Results: [
                        { ElectionID: 'el-open', PersonID: 'person-1', HasVoted: true },
                        { ElectionID: 'el-open', PersonID: 'person-2', HasVoted: false },
                    ],
                },
            ] as Awaited<ReturnType<RunView['RunViews']>>);

        const mockCdr = { markForCheck: vi.fn(), detectChanges: vi.fn() };
        const injector = Injector.create({
            providers: [
                { provide: ChangeDetectorRef, useValue: mockCdr },
                { provide: NavigationService, useValue: {} },
            ],
        });

        const component = runInInjectionContext(injector, () => new MotionsBallotsComponent());
        await component.ngOnInit();

        expect(runViewsSpy).toHaveBeenCalledTimes(2);
        expect(component.IsLoading).toBe(false);
        expect(component.OpenBallots).toHaveLength(1);
        expect(component.ClosedBallotCount).toBe(1);
        expect(component.DecidedThisQuarter).toBe(1);

        const ballot = component.OpenBallots[0];
        expect(ballot.VotingMemberCount).toBe(2);
        expect(ballot.Tally.Cast).toBe(1);
        expect(ballot.Forecast.RequiredYes).toBe(2);
        expect(ballot.Sealed).toBe(true);
        expect(ballot.MyElectionID).toBe('el-open');
        expect(component.ParticipationPercent(ballot)).toBe(50);

        const tiles = component.BallotSummaryTiles;
        expect(tiles.map(t => t.Value)).toEqual([1, 1, 1, 2]);
        expect(tiles[0].BadgeTone).toBe('info');

        // Voter badges
        expect(component.VoterStatusBadge(ballot.Voters[0])).toEqual({ Tone: 'success', Label: 'Voted', Icon: 'check' });
        expect(component.VoterStatusBadge(ballot.Voters[1])).toEqual({ Tone: 'warning', Label: 'Not yet voted', Icon: null });
        expect(component.VoterStatusBadge(ballot.Voters[2])).toEqual({ Tone: 'neutral', Label: 'Observer', Icon: null });

        // Result tones & edge cases
        expect(component.ResultTone('Passed')).toBe('success');
        expect(component.ResultTone('Failed')).toBe('error');
        expect(component.ResultTone('Pending')).toBe('warning');
        expect(component.ResultTone('Withdrawn')).toBe('neutral');
        expect(component.TallyLabel(null)).toBe('—');
        expect(component.ParticipationPercent({ ...ballot, VotingMemberCount: 0 })).toBe(0);

        // Search & remind & extend validation
        component.SearchText = 'cheddar';
        expect(component.FilteredRows).toHaveLength(1);
        component.SearchText = '';
        component.OnRemind(ballot);
        expect(component.RemindResults.get('el-open')).toContain('1 voting member(s) pending');

        component.ConfirmExtend(ballot, '2020-01-01T00:00');
        expect(component.ErrorMessage).toContain('future date/time');

        // Primitives core alignment
        expect(ComputeStatTileProps({ Label: tiles[0].Label, Value: tiles[0].Value }).Metric.FormattedValue).toBe('1');
        expect(ComputeMetricProps({ Label: 'Ballot participation', Value: '1 / 2', Unit: '50%', Size: 'sm', Density: 'xs' }).IsCompact).toBe(true);
        expect(ComputeCardProps({ Level: 'elevated', Elevation: 'sm' }).SafeLevel).toBe('elevated');
        expect(ComputeSurfaceProps({ Level: 'elevated', Elevation: 'sm', Radius: 'lg' }).SafeRadius).toBe('lg');
        expect(ComputeRowProps({ Density: 'sm', Disabled: true }).IsDisabled).toBe(true);
        expect(ComputeBadgeProps({ Tone: component.ResultTone('Passed'), Pill: true }).SafeTone).toBe('success');
    });
});
