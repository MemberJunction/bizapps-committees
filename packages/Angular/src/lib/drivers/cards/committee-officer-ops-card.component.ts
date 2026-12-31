import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    Input,
    type OnChanges,
    type OnInit,
    type SimpleChanges,
    inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RegisterClassEx } from '@memberjunction/global';
import { BaseSpaceOverviewCard } from '@mj-biz-apps/collaboration-ng-widgets';
import {
    CommitteeSpaceDataService,
    type CommitteeSpaceBundle,
} from '../../services/committee-space-data.service';

/**
 * Officer/Staff-only (`side: 'Team'`) Overview Card surfacing Officer Quorum Risk,
 * Term Renewal Pipeline, and Executive Session Prep. Strictly hidden when `canSeeTeamSide === false`.
 */
@RegisterClassEx(BaseSpaceOverviewCard, {
    key: 'committee:officer-ops',
    metadata: {
        spaceTypes: ['committee', 'committee-term'],
        side: 'Team',
        placement: 'rail',
        sortKey: 15,
        contributionKey: 'committee-officer-ops',
        title: 'Officer Operations (Team Only)',
    },
})
@Component({
    selector: 'committees-officer-ops-card',
    standalone: true,
    imports: [CommonModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (Bundle?.canSeeTeamSide) {
            <section class="cc-team-card" aria-label="Officer Operations and Quorum Risk">
                <header class="cc-team-head">
                    <span class="cc-team-lock">
                        <i class="fa-solid fa-shield-halved" aria-hidden="true"></i>
                        TEAM BAND · OFFICER &amp; STAFF ONLY
                    </span>
                    <span class="cc-risk-pill" [attr.data-risk]="Bundle?.quorumForecast?.Level || 'None'">
                        Quorum Risk: {{ Bundle?.quorumForecast?.Level || 'None' }}
                    </span>
                </header>

                <div class="cc-team-metrics">
                    <div class="cc-team-row">
                        <span class="cc-team-label">Quorum Threshold</span>
                        <strong class="cc-team-val">
                            {{ Bundle?.quorumForecast?.Required ?? 0 }} of {{ Bundle?.quorumForecast?.VotingMemberCount ?? 0 }} voting seats
                        </strong>
                    </div>

                    <div class="cc-team-row">
                        <span class="cc-team-label">Renewal Pipeline</span>
                        <strong class="cc-team-val">
                            {{ openingsCount }} opening(s) · {{ atRiskSeatsCount }} at risk · {{ awaitingCount }} awaiting
                        </strong>
                    </div>

                    <div class="cc-team-row">
                        <span class="cc-team-label">Executive Sessions</span>
                        <strong class="cc-team-val">
                            {{ Bundle?.executiveSessionCount ?? 0 }} scheduled session(s)
                        </strong>
                    </div>
                </div>
            </section>
        }
    `,
    styles: [`
        :host {
            display: block;
        }
        .cc-team-card {
            border-radius: 14px;
            border: 1px dashed color-mix(in srgb, var(--mj-status-warning) 55%, var(--mj-border-default));
            background: color-mix(in srgb, var(--mj-status-warning-bg) 20%, var(--mj-bg-surface-card));
            padding: 16px 18px;
            display: flex;
            flex-direction: column;
            gap: 12px;
        }
        .cc-team-head {
            display: flex;
            flex-wrap: wrap;
            justify-content: space-between;
            align-items: center;
            gap: 8px;
        }
        .cc-team-lock {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            font-size: 10.5px;
            font-weight: 750;
            letter-spacing: 0.05em;
            color: var(--mj-status-warning-text);
        }
        .cc-risk-pill {
            padding: 2px 9px;
            border-radius: 999px;
            font-size: 11px;
            font-weight: 700;
            background: var(--mj-status-success-bg);
            color: var(--mj-status-success-text);
        }
        .cc-risk-pill[data-risk='High'] {
            background: var(--mj-status-error-bg);
            color: var(--mj-status-error-text);
        }
        .cc-risk-pill[data-risk='Medium'] {
            background: var(--mj-status-warning-bg);
            color: var(--mj-status-warning-text);
        }
        .cc-team-metrics {
            display: flex;
            flex-direction: column;
            gap: 8px;
        }
        .cc-team-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 12px;
            font-size: 12.5px;
            padding: 6px 10px;
            border-radius: 8px;
            background: var(--mj-bg-surface);
            border: 1px solid var(--mj-border-subtle);
        }
        .cc-team-label {
            color: var(--mj-text-secondary);
            font-weight: 600;
        }
        .cc-team-val {
            color: var(--mj-text-primary);
            font-weight: 700;
            text-align: right;
        }
    `],
})
export class CommitteeOfficerOpsCardComponent extends BaseSpaceOverviewCard implements OnInit, OnChanges {
    private readonly dataService = inject(CommitteeSpaceDataService);
    private readonly cdr = inject(ChangeDetectorRef);

    @Input() public Bundle: CommitteeSpaceBundle | null = null;
    @Input() public ManagedByParent = false;

    public ngOnInit(): void {
        if (!this.ManagedByParent) {
            void this.ensureLoaded();
        }
    }

    public ngOnChanges(changes: SimpleChanges): void {
        if ('SpaceId' in changes && !this.ManagedByParent) {
            void this.ensureLoaded();
        }
    }

    public get openingsCount(): number {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return (this.Bundle?.renewalPipeline ?? []).filter((s) => s.Status === 'Opening').length;
    }

    public get atRiskSeatsCount(): number {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return (this.Bundle?.renewalPipeline ?? []).filter((s) => s.Status === 'AtRisk').length;
    }

    public get awaitingCount(): number {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return (this.Bundle?.renewalPipeline ?? []).filter((s) => s.Status === 'AwaitingAnswer').length;
    }

    private async ensureLoaded(): Promise<void> {
        if (!this.SpaceId) return;
        this.Bundle = await this.dataService.LoadSpaceBundle(this.SpaceId, 'committee');
        this.cdr.markForCheck();
    }
}
