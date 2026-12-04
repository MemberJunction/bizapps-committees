import { Component, ChangeDetectionStrategy, Input } from '@angular/core';
import { PortfolioSummary } from '@mj-biz-apps/committees-core';
import { FormatShortDate, StatusBadgeTone } from './status-badge';

/** Strongly-typed descriptor for a Command Center KPI `<mj-stat-tile>`. */
export interface CommandCenterKpiTile {
    Key: 'committees' | 'members' | 'terms' | 'actions';
    Label: string;
    Value: number;
    FormattedDelta: string;
    Trend: 'up' | 'down' | 'flat';
    IconName: string;
    IconTone: StatusBadgeTone;
    BadgeText: string | null;
    BadgeTone: StatusBadgeTone | null;
}

/**
 * Command Center stat tiles: committees, serving members,
 * terms expiring within 90 days, and overdue actions.
 * Pure presentation — all numbers come from PortfolioSummary.
 */
@Component({
    standalone: false,
    selector: 'command-center-stats',
    templateUrl: './command-center-stats.component.html',
    styleUrls: ['../shared/design-system.css', './command-center-shared.css', './command-center-stats.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class CommandCenterStatsComponent {
    @Input({ required: true }) Summary!: PortfolioSummary;

    get KpiTiles(): CommandCenterKpiTile[] {
        const s = this.Summary;
        return [
            {
                Key: 'committees',
                Label: 'Committees',
                Value: s.TotalCommittees,
                FormattedDelta: `+${s.NewThisYear} this year`,
                Trend: s.NewThisYear > 0 ? 'up' : 'flat',
                IconName: 'activity',
                IconTone: 'info',
                BadgeText: s.ActiveCommittees > 0 ? `${s.ActiveCommittees} active` : null,
                BadgeTone: s.ActiveCommittees > 0 ? 'info' : null,
            },
            {
                Key: 'members',
                Label: 'Serving members',
                Value: s.ServingMembers,
                FormattedDelta: `across ${s.TotalSeats} seats`,
                Trend: 'flat',
                IconName: 'user',
                IconTone: 'neutral',
                BadgeText: null,
                BadgeTone: null,
            },
            {
                Key: 'terms',
                Label: 'Terms expiring <= 90 days',
                Value: s.TermsExpiringSoon,
                FormattedDelta: s.NearestExpiryDate
                    ? `renewal season — ${FormatShortDate(s.NearestExpiryDate)}`
                    : 'no terms expiring soon',
                Trend: 'flat',
                IconName: s.TermsExpiringSoon > 0 ? 'alert-triangle' : 'circle',
                IconTone: s.TermsExpiringSoon > 0 ? 'warning' : 'neutral',
                BadgeText: s.TermsExpiringSoon > 0 ? 'Renewal season' : null,
                BadgeTone: s.TermsExpiringSoon > 0 ? 'warning' : null,
            },
            {
                Key: 'actions',
                Label: 'Overdue actions',
                Value: s.OverdueActions,
                FormattedDelta: s.OverdueActions > 0
                    ? `oldest: ${s.OldestOverdueDays} days`
                    : 'all current',
                Trend: s.OverdueActions > 0 ? 'down' : 'flat',
                IconName: s.OverdueActions > 0 ? 'alert-triangle' : 'check',
                IconTone: s.OverdueActions > 0 ? 'error' : 'success',
                BadgeText: s.OverdueActions > 0 ? 'Action needed' : 'Current',
                BadgeTone: s.OverdueActions > 0 ? 'error' : 'success',
            },
        ];
    }
}
