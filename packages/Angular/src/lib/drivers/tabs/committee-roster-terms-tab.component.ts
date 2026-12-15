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
import { FormsModule } from '@angular/forms';
import { Metadata } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import { BaseSpaceTab, type SpaceBand } from '@mj-biz-apps/collaboration-ng-widgets';
import { TermRenewalService } from '@mj-biz-apps/committees-core';
import {
    mjBizAppsCommitteesMembershipEntity,
    mjBizAppsCommitteesTermEntity,
} from '@mj-biz-apps/committees-entities';
import {
    CommitteeSpaceDataService,
    type CommitteeMembershipSummary,
    type CommitteeSpaceBundle,
    type CommitteeTermSummary,
} from '../../services/committee-space-data.service';

type RenewalIntentChoice = '' | 'Yes' | 'No' | 'Undecided';

/**
 * Tab 6 (`roster`): Terms, Memberships, Renewal Pipeline, and Collaboration `SyncSeats`
 * comparison panel (`Memberships` <-> `MJ_BizApps_Collaboration: Space Members`).
 */
@RegisterClass(BaseSpaceTab, 'committee:roster')
@Component({
    selector: 'committees-roster-terms-tab',
    standalone: true,
    imports: [CommonModule, FormsModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <section class="cc-rt-shell" aria-label="Committee Roster and Terms">
            @if (StatusMessage) {
                <div class="cc-banner cc-banner-info" role="status">
                    <i class="fa-solid fa-circle-check" aria-hidden="true"></i>
                    <span>{{ StatusMessage }}</span>
                </div>
            }
            @if (ErrorMessage) {
                <div class="cc-banner cc-banner-error" role="alert">
                    <i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>
                    <span>{{ ErrorMessage }}</span>
                </div>
            }

            @if (loading && !Bundle) {
                <div class="cc-loading" role="status">
                    <i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>
                    <span>Loading committee roster and terms...</span>
                </div>
            } @else if (Bundle) {
                <div class="cc-rt-top">
                    <section class="cc-card" aria-label="Committee Terms">
                        <header class="cc-card-head">
                            <div>
                                <h3>Governance Terms</h3>
                                <p>Active and staged service periods</p>
                            </div>
                            <div class="cc-head-actions">
                                <span class="cc-pill cc-pill-info">{{ FormatTermHygiene(Bundle.termHygiene.Kind) }}</span>
                                @if (CanManage) {
                                    <button
                                        type="button"
                                        class="cc-btn cc-btn-primary"
                                        [disabled]="StagingTerm"
                                        (click)="StageNextTerm()"
                                    >
                                        <i class="fa-solid fa-calendar-plus" aria-hidden="true"></i>
                                        <span>{{ StagingTerm ? 'Staging...' : 'Stage Next Term' }}</span>
                                    </button>
                                }
                            </div>
                        </header>

                        <div class="cc-term-strip">
                            @for (t of Bundle.terms; track t.ID) {
                                <button
                                    type="button"
                                    class="cc-term-chip"
                                    [class.active]="SelectedTermId === t.ID"
                                    (click)="SelectTerm(t)"
                                >
                                    <strong>{{ t.Name }}</strong>
                                    <span>{{ t.Status }} · {{ formatDateRange(t) }}</span>
                                </button>
                            }
                            @if (Bundle.terms.length === 0) {
                                <p class="cc-muted">No terms configured for this committee yet.</p>
                            }
                        </div>
                    </section>
                </div>

                <div class="cc-rt-grid">
                    <section class="cc-card" aria-label="Term Roster and Renewal Intent">
                        <header class="cc-card-head">
                            <div>
                                <h3>Term Roster</h3>
                                <p>{{ TermMemberships.length }} member seat(s) in selected term</p>
                            </div>
                        </header>

                        @if (TermMemberships.length === 0) {
                            <p class="cc-muted">No memberships assigned for the selected term.</p>
                        } @else {
                            <div class="cc-table-wrap">
                                <table class="cc-table">
                                    <thead>
                                        <tr>
                                            <th>Person</th>
                                            <th>Role</th>
                                            <th>Status</th>
                                            <th>Renewal Intent</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        @for (m of TermMemberships; track m.ID) {
                                            <tr>
                                                <td>
                                                    <strong>{{ m.Person }}</strong>
                                                    @if (m.IsOfficer) {
                                                        <span class="cc-tag">Officer</span>
                                                    }
                                                </td>
                                                <td>{{ m.Role }}</td>
                                                <td>
                                                    <span class="cc-pill">{{ m.Status }}</span>
                                                </td>
                                                <td>
                                                    @if (CanManage) {
                                                        <select
                                                            class="cc-select"
                                                            [ngModel]="m.RenewalIntent ?? ''"
                                                            (ngModelChange)="SaveRenewalIntent(m, $event)"
                                                            [disabled]="SavingMembershipId === m.ID"
                                                        >
                                                            <option value="">Undecided</option>
                                                            <option value="Yes">Renew</option>
                                                            <option value="No">Step Down</option>
                                                            <option value="Undecided">Needs Follow-Up</option>
                                                        </select>
                                                    } @else {
                                                        <span>{{ m.RenewalIntent || 'Not set' }}</span>
                                                    }
                                                </td>
                                            </tr>
                                        }
                                    </tbody>
                                </table>
                            </div>
                        }
                    </section>

                    <section class="cc-card" aria-label="Space Seat Sync Preview">
                        <header class="cc-card-head">
                            <div>
                                <h3>Collaboration Seat Sync</h3>
                                <p>Derived from active committee role flags (IsOfficer, linked MJ user)</p>
                            </div>
                            <span class="cc-pill">
                                {{ syncedSeatCount }}/{{ Bundle.syncSeatsPreview.length }} synced
                            </span>
                        </header>

                        @if (Bundle.syncSeatsPreview.length === 0) {
                            <p class="cc-muted">No active term seats to reconcile.</p>
                        } @else {
                            <ul class="cc-sync-list">
                                @for (row of Bundle.syncSeatsPreview; track row.PersonID) {
                                    <li class="cc-sync-row">
                                        <div>
                                            <strong>{{ row.PersonName }}</strong>
                                            <span>{{ row.CommitteeRole }} -> {{ row.ExpectedSpaceRole }} ({{ row.ExpectedBand }})</span>
                                        </div>
                                        <span class="cc-pill" [class]="syncStatusClass(row.SyncStatus)">
                                            {{ row.SyncStatus }}
                                        </span>
                                    </li>
                                }
                            </ul>
                        }
                    </section>
                </div>
            }
        </section>
    `,
    styles: [`
        :host {
            display: block;
            color: var(--mj-text-primary);
            font-family: var(--mj-font-family, Inter, sans-serif);
        }

        .cc-rt-shell {
            display: flex;
            flex-direction: column;
            gap: 14px;
            padding: 16px 20px;
        }

        .cc-rt-grid {
            display: grid;
            grid-template-columns: minmax(0, 1.4fr) minmax(280px, 1fr);
            gap: 14px;
            align-items: start;
        }

        .cc-card {
            background: var(--mj-bg-surface);
            border: 1px solid var(--mj-border-default);
            border-radius: 12px;
            padding: 14px 16px;
        }

        .cc-card-head {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 12px;
            margin-bottom: 12px;
        }

        .cc-card-head h3 {
            margin: 0;
            font-size: 15px;
            font-weight: 700;
            color: var(--mj-text-primary);
        }

        .cc-card-head p {
            margin: 2px 0 0;
            font-size: 12.5px;
            color: var(--mj-text-muted);
        }

        .cc-head-actions {
            display: flex;
            align-items: center;
            gap: 8px;
        }

        .cc-term-strip {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
        }

        .cc-term-chip {
            border: 1px solid var(--mj-border-default);
            background: var(--mj-bg-surface-sunken);
            color: var(--mj-text-primary);
            border-radius: 10px;
            padding: 8px 12px;
            display: flex;
            flex-direction: column;
            align-items: flex-start;
            gap: 2px;
            cursor: pointer;
            font-size: 12.5px;
        }

        .cc-term-chip.active {
            border-color: var(--mj-brand-primary);
            background: color-mix(in srgb, var(--mj-brand-primary) 10%, var(--mj-bg-surface));
        }

        .cc-term-chip span {
            font-size: 11.5px;
            color: var(--mj-text-muted);
        }

        .cc-table-wrap {
            overflow-x: auto;
        }

        .cc-table {
            width: 100%;
            border-collapse: collapse;
            font-size: 13px;
        }

        .cc-table th,
        .cc-table td {
            text-align: left;
            padding: 9px 8px;
            border-bottom: 1px solid var(--mj-border-subtle);
        }

        .cc-table th {
            font-size: 12px;
            color: var(--mj-text-muted);
            font-weight: 600;
        }

        .cc-tag {
            margin-left: 6px;
            font-size: 11px;
            font-weight: 600;
            padding: 2px 6px;
            border-radius: 999px;
            background: var(--mj-status-info-bg);
            color: var(--mj-status-info-text);
        }

        .cc-select {
            border: 1px solid var(--mj-border-default);
            border-radius: 6px;
            padding: 5px 8px;
            background: var(--mj-bg-surface);
            color: var(--mj-text-primary);
            font-size: 12.5px;
        }

        .cc-sync-list {
            list-style: none;
            margin: 0;
            padding: 0;
            display: flex;
            flex-direction: column;
            gap: 8px;
        }

        .cc-sync-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            padding: 8px 10px;
            border-radius: 8px;
            background: var(--mj-bg-surface-sunken);
        }

        .cc-sync-row strong {
            display: block;
            font-size: 13px;
        }

        .cc-sync-row span {
            font-size: 11.5px;
            color: var(--mj-text-muted);
        }

        .cc-btn {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            border-radius: 8px;
            padding: 7px 12px;
            font-size: 12.5px;
            font-weight: 600;
            border: 1px solid var(--mj-border-default);
            cursor: pointer;
        }

        .cc-btn-primary {
            background: var(--mj-brand-primary);
            color: var(--mj-text-inverse);
            border-color: var(--mj-brand-primary);
        }

        .cc-pill {
            display: inline-flex;
            align-items: center;
            border-radius: 999px;
            padding: 3px 9px;
            font-size: 11.5px;
            font-weight: 600;
            background: var(--mj-bg-surface-sunken);
            color: var(--mj-text-secondary);
        }

        .cc-pill-ok {
            background: var(--mj-status-success-bg);
            color: var(--mj-status-success-text);
        }

        .cc-pill-warn {
            background: var(--mj-status-warning-bg);
            color: var(--mj-status-warning-text);
        }

        .cc-pill-info {
            background: var(--mj-status-info-bg);
            color: var(--mj-status-info-text);
        }

        .cc-banner {
            display: flex;
            align-items: center;
            gap: 8px;
            border-radius: 8px;
            padding: 10px 12px;
            font-size: 13px;
        }

        .cc-banner-info {
            background: var(--mj-status-info-bg);
            color: var(--mj-status-info-text);
        }

        .cc-banner-error {
            background: var(--mj-status-error-bg);
            color: var(--mj-status-error-text);
        }

        .cc-muted {
            font-size: 12.5px;
            color: var(--mj-text-muted);
            margin: 0;
        }

        .cc-loading {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 24px 0;
            color: var(--mj-text-muted);
        }

        @media (max-width: 960px) {
            .cc-rt-grid {
                grid-template-columns: minmax(0, 1fr);
            }
        }
    `],
})
export class CommitteeRosterTermsTabComponent extends BaseSpaceTab implements OnInit, OnChanges {
    @Input() public override SpaceId = '';
    @Input() public override SpaceTypeCode = 'committee';
    @Input() public ViewerBand: SpaceBand = 'Shared';
    @Input() public CanSeeTeamSide = false;

    private readonly cdr = inject(ChangeDetectorRef);
    private readonly spaceData = inject(CommitteeSpaceDataService);
    private readonly renewalService = new TermRenewalService();

    public Bundle: CommitteeSpaceBundle | null = null;
    public loading = false;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public SelectedTermId = '';
    public SavingMembershipId: string | null = null;
    public StagingTerm = false;
    public StatusMessage = '';
    public ErrorMessage = '';

    public ngOnInit(): void {
        void this.load(false);
    }

    public ngOnChanges(changes: SimpleChanges): void {
        if ((changes['SpaceId'] || changes['SpaceTypeCode']) && !changes['SpaceId']?.firstChange) {
            void this.load(false);
        }
    }

    public get CanManage(): boolean {
        return Boolean(this.Bundle?.canManageGovernance || this.CanSeeTeamSide || this.ViewerBand === 'Team');
    }

    public get TermMemberships(): readonly CommitteeMembershipSummary[] {
        const targetTermId = this.SelectedTermId || this.Bundle?.activeTerm?.ID || '';
        return (this.Bundle?.memberships ?? []).filter(
            (m) => !targetTermId || m.TermID.toLowerCase() === targetTermId.toLowerCase()
        );
    }

    public get syncedSeatCount(): number {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return (this.Bundle?.syncSeatsPreview ?? []).filter((r) => r.SyncStatus === 'Synced').length;
    }

    public SelectTerm(term: CommitteeTermSummary): void {
        this.SelectedTermId = term.ID;
        this.cdr.markForCheck();
    }

    public formatDateRange(term: CommitteeTermSummary): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const start = term.StartedAt ? new Date(term.StartedAt).toLocaleDateString() : 'TBD';
        const end = term.ClosedAt ?? term.PlannedCloseAt;
        return `${start} – ${end ? new Date(end).toLocaleDateString() : 'Open'}`;
    }

    public syncStatusClass(status: string): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (status === 'Synced') return 'cc-pill cc-pill-ok';
        if (status === 'NeedsSync') return 'cc-pill cc-pill-warn';
        return 'cc-pill';
    }

    public async SaveRenewalIntent(member: CommitteeMembershipSummary, intent: RenewalIntentChoice): Promise<void> {
        this.SavingMembershipId = member.ID;
        this.ErrorMessage = '';
        this.StatusMessage = '';
        this.cdr.markForCheck();

        try {
            const md = new Metadata();
            const entity = await md.GetEntityObject<mjBizAppsCommitteesMembershipEntity>('Committees: Memberships');
            if (!(await entity.Load(member.ID))) {
                this.ErrorMessage = 'Membership record could not be loaded.';
                return;
            }
            entity.RenewalIntent = intent === '' ? null : intent;
            const ok = await entity.Save();
            if (!ok) {
                this.ErrorMessage = entity.LatestResult?.Message ?? 'Failed to save renewal intent.';
                return;
            }
            this.StatusMessage = `Updated renewal intent for ${member.Person}.`;
            await this.load(true);
        } catch (err) {
            this.ErrorMessage = err instanceof Error ? err.message : 'Failed to save renewal intent.';
        } finally {
            this.SavingMembershipId = null;
            this.cdr.markForCheck();
        }
    }

    public FormatTermHygiene(kind: string): string {
        switch (kind) {
            case 'EndingSoon':
                return 'Ending Soon';
            case 'NoActiveTerm':
                return 'No Active Term';
            case 'NotStarted':
                return 'Not Started';
            default:
                return kind;
        }
    }

    public async StageNextTerm(): Promise<void> {
        if (!this.Bundle || this.StagingTerm) return;
        this.StagingTerm = true;
        this.ErrorMessage = '';
        this.StatusMessage = '';
        this.cdr.markForCheck();

        try {
            const ctx = await this.renewalService.GetRenewalContext(this.Bundle.resolvedCommitteeId);
            const md = new Metadata();
            const termEntity = await md.GetEntityObject<mjBizAppsCommitteesTermEntity>('Committees: Terms');
            termEntity.NewRecord();
            termEntity.ParentID = this.Bundle.resolvedCommitteeId;
            termEntity.Name = ctx.Suggestion.Name;
            termEntity.StartedAt = ctx.Suggestion.StartDate;
            termEntity.PlannedCloseAt = ctx.Suggestion.EndDate;
            termEntity.Status = ctx.Suggestion.StartDate <= new Date() ? 'Active' : 'Upcoming';
            const saved = await termEntity.Save();
            if (!saved) {
                this.ErrorMessage = termEntity.LatestResult?.Message ?? 'Failed to create staged term.';
            } else {
                this.StatusMessage = `Staged next term "${ctx.Suggestion.Name}".`;
                this.SelectedTermId = termEntity.ID;
                await this.load(true);
            }
        } catch (err) {
            this.ErrorMessage = err instanceof Error ? err.message : 'Failed to stage next term.';
        } finally {
            this.StagingTerm = false;
            this.cdr.markForCheck();
        }
    }

    private async load(forceRefresh: boolean): Promise<void> {
        if (!this.SpaceId) return;
        this.loading = true;
        this.cdr.markForCheck();
        try {
            const spaceType: 'committee' | 'committee-term' =
                this.SpaceTypeCode === 'committee-term' ? 'committee-term' : 'committee';
            this.Bundle = await this.spaceData.LoadSpaceBundle(this.SpaceId, spaceType, forceRefresh);
            if (!this.SelectedTermId && this.Bundle.activeTerm) {
                this.SelectedTermId = this.Bundle.activeTerm.ID;
            }
        } finally {
            this.loading = false;
            this.cdr.markForCheck();
        }
    }
}
