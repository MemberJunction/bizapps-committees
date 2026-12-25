import {
    CUSTOM_ELEMENTS_SCHEMA,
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
import {
    MotionService,
} from '@mj-biz-apps/committees-core';
import { VotingEngineBase } from '@mj-biz-apps/voting-engine-base';
import {
    type VotingGetRollCallOutput,
    type VotingResultsAudience,
    type VotingResultsTiming,
    type VotingSecrecyMode,
    type VotingThresholdKind,
    VotingVerifyReceiptOperation,
} from '@mj-biz-apps/voting-entities';
import { VotingExplorerBallotComponent } from '@mj-biz-apps/voting-ng';
import { StripMarkdownToPlainText } from '../../minutes/minute-dual-read.model';
import {
    CommitteeSpaceDataService,
    type CommitteeMotionSummary,
    type CommitteeSpaceBundle,
} from '../../services/committee-space-data.service';

type MotionFilterKey = 'all' | 'open-ballots' | 'adopted' | 'failed';

/**
 * Tab 3 (`motions-ballots`): Integrated Committee Motions & E-Ballots workspace
 * backed by `MotionService`, `VotingEngineBase`, `<mj-voting-explorer-ballot>`,
 * and `VotingVerifyReceiptOperation`.
 */
@RegisterClass(BaseSpaceTab, 'committee:motions-ballots')
@Component({
    selector: 'committees-motions-ballots-tab',
    standalone: true,
    imports: [
        CommonModule,
        FormsModule,
        VotingExplorerBallotComponent,
    ],
    schemas: [CUSTOM_ELEMENTS_SCHEMA],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <section class="cc-mb-shell" aria-label="Committee Motions and Ballots">
            <header class="cc-mb-toolbar">
                <div class="cc-filter-row" role="tablist" aria-label="Filter motions">
                    <button
                        type="button"
                        class="cc-filter-btn"
                        [class.active]="Filter === 'all'"
                        (click)="SetFilter('all')"
                    >
                        All ({{ Bundle?.motions?.length ?? 0 }})
                    </button>
                    <button
                        type="button"
                        class="cc-filter-btn"
                        [class.active]="Filter === 'open-ballots'"
                        (click)="SetFilter('open-ballots')"
                    >
                        Open Ballots ({{ Bundle?.openElectionsCount ?? 0 }})
                    </button>
                    <button
                        type="button"
                        class="cc-filter-btn"
                        [class.active]="Filter === 'adopted'"
                        (click)="SetFilter('adopted')"
                    >
                        Adopted ({{ adoptedCount }})
                    </button>
                    <button
                        type="button"
                        class="cc-filter-btn"
                        [class.active]="Filter === 'failed'"
                        (click)="SetFilter('failed')"
                    >
                        Failed / Pending ({{ failedOrPendingCount }})
                    </button>
                </div>

                <div class="cc-toolbar-right">
                    <label class="cc-search-label" aria-label="Search motions">
                        <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                        <input
                            type="search"
                            class="cc-search-input"
                            [(ngModel)]="SearchText"
                            (ngModelChange)="cdr.markForCheck()"
                            placeholder="Filter motions..."
                        />
                    </label>
                    <button
                        type="button"
                        class="cc-btn cc-btn-secondary"
                        [disabled]="Loading"
                        (click)="Refresh()"
                    >
                        <i class="fa-solid fa-rotate" [class.fa-spin]="Loading" aria-hidden="true"></i>
                        <span>Refresh</span>
                    </button>
                </div>
            </header>

            @if (StatusMessage) {
                <div class="cc-banner cc-banner-info" role="status">
                    <i class="fa-solid fa-circle-info" aria-hidden="true"></i>
                    <span>{{ StatusMessage }}</span>
                </div>
            }
            @if (ErrorMessage) {
                <div class="cc-banner cc-banner-error" role="alert">
                    <i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>
                    <span>{{ ErrorMessage }}</span>
                </div>
            }

            @if (Loading && !Bundle) {
                <div class="cc-loading" role="status">
                    <i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>
                    <span>Loading committee motions and elections...</span>
                </div>
            } @else {
                <div class="cc-mb-layout" [class.has-side]="!!(ActiveBallotMotion || LaunchTargetMotion || RollCallMotion)">
                    <div class="cc-motion-list">
                        @if (FilteredMotions.length === 0) {
                            <div class="cc-empty-card">
                                <i class="fa-solid fa-gavel" aria-hidden="true"></i>
                                <p>No motions match the selected filter.</p>
                            </div>
                        } @else {
                            @for (m of FilteredMotions; track m.ID) {
                                <article class="cc-motion-card" [attr.data-motion-id]="m.ID">
                                    <div class="cc-motion-head">
                                        <div class="cc-motion-title-group">
                                            <h4>{{ m.Name }}</h4>
                                            <div class="cc-motion-meta">
                                                @if (RegisterRowFor(m.ID); as reg) {
                                                    <span>
                                                        <i class="fa-regular fa-calendar" aria-hidden="true"></i>
                                                        {{ reg.IsBallotMotion ? 'Between meetings (e-ballot)' : (reg.MeetingTitle || 'Committee Meeting') }}
                                                    </span>
                                                    @if (reg.MovedByName) {
                                                        <span>Moved: {{ reg.MovedByName }}</span>
                                                    }
                                                    @if (reg.SecondedByName) {
                                                        <span>Seconded: {{ reg.SecondedByName }}</span>
                                                    }
                                                }
                                            </div>
                                        </div>

                                        <div class="cc-badge-stack">
                                            <span class="cc-pill" [class]="resultPillClass(m.Result)">
                                                {{ m.Result }}
                                            </span>
                                            @if (m.Election) {
                                                <span class="cc-pill cc-pill-info">
                                                    {{ m.Election.SecrecyMode }} · {{ m.Election.Status }}
                                                </span>
                                            }
                                        </div>
                                    </div>

                                    @if (m.Description) {
                                        <p class="cc-motion-desc">{{ plainText(m.Description) }}</p>
                                    }

                                    @if (hasTally(m)) {
                                        <div class="cc-tally-row" aria-label="Motion tally">
                                            <span class="cc-tally-chip cc-tally-yes">Yes {{ m.YesCount ?? 0 }}</span>
                                            <span class="cc-tally-chip cc-tally-no">No {{ m.NoCount ?? 0 }}</span>
                                            <span class="cc-tally-chip cc-tally-abstain">Abstain {{ m.AbstainCount ?? 0 }}</span>
                                            @if (m.ResultSummary) {
                                                <span class="cc-tally-summary">{{ plainText(m.ResultSummary) }}</span>
                                            }
                                        </div>
                                    }

                                    <footer class="cc-motion-actions">
                                        @if (m.VotingElectionID && m.Election?.Status === 'Open') {
                                            <button
                                                type="button"
                                                class="cc-btn cc-btn-primary"
                                                (click)="OpenBallot(m)"
                                            >
                                                <i class="fa-solid fa-check-to-slot" aria-hidden="true"></i>
                                                <span>Cast Ballot</span>
                                            </button>
                                        }
                                        @if (m.VotingElectionID) {
                                            <button
                                                type="button"
                                                class="cc-btn cc-btn-secondary"
                                                (click)="ToggleRollCall(m)"
                                            >
                                                <i class="fa-solid fa-clipboard-list" aria-hidden="true"></i>
                                                <span>Roll Call</span>
                                            </button>
                                        }
                                        @if (CanManage && !m.VotingElectionID && (m.Result === 'Pending' || m.Result === 'Tabled')) {
                                            <button
                                                type="button"
                                                class="cc-btn cc-btn-primary"
                                                (click)="StartLaunchVote(m)"
                                            >
                                                <i class="fa-solid fa-rocket" aria-hidden="true"></i>
                                                <span>Launch Election</span>
                                            </button>
                                        }
                                        @if (CanManage && m.VotingElectionID) {
                                            <button
                                                type="button"
                                                class="cc-btn cc-btn-secondary"
                                                [disabled]="BusyMotionId === m.ID"
                                                (click)="SyncResults(m)"
                                            >
                                                <i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i>
                                                <span>{{ BusyMotionId === m.ID ? 'Syncing...' : 'Sync Tally' }}</span>
                                            </button>
                                        }
                                    </footer>
                                </article>
                            }
                        }
                    </div>

                    @if (ActiveBallotMotion) {
                        <aside class="cc-side-panel" aria-label="Embedded Voting Ballot">
                            <header class="cc-side-head">
                                <div>
                                    <h3>{{ ActiveBallotMotion.Name }}</h3>
                                    <p>{{ ActiveBallotMotion.Election?.SecrecyMode || 'Confidential' }} Electronic Ballot</p>
                                </div>
                                <button type="button" class="cc-icon-btn" aria-label="Close ballot" (click)="ActiveBallotMotion = null">
                                    <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                                </button>
                            </header>

                            @if (ActiveBallotMotion.VotingElectionID) {
                                @if (ActiveBallotMotion.Election?.DistributionSlug; as slug) {
                                    <mj-ballot
                                        [attr.slug]="slug"
                                        (ballot-cast)="OnCustomBallotCast($event)"
                                    ></mj-ballot>
                                } @else {
                                    <mj-voting-explorer-ballot
                                        [electionId]="ActiveBallotMotion.VotingElectionID"
                                        (BallotCast)="OnBallotCast($event)"
                                    />
                                }

                                <section class="cc-receipt-box" aria-label="Verify Ballot Receipt">
                                    <h4>Verify Ballot Receipt</h4>
                                    <div class="cc-receipt-row">
                                        <input
                                            type="text"
                                            class="cc-input"
                                            [(ngModel)]="ReceiptCodeInput"
                                            placeholder="Enter receipt code..."
                                        />
                                        <button
                                            type="button"
                                            class="cc-btn cc-btn-secondary"
                                            [disabled]="!ReceiptCodeInput.trim() || VerifyingReceipt"
                                            (click)="VerifyReceipt(ActiveBallotMotion.VotingElectionID!)"
                                        >
                                            Verify
                                        </button>
                                    </div>
                                    @if (ReceiptStatusText) {
                                        <p class="cc-receipt-status">{{ ReceiptStatusText }}</p>
                                    }
                                </section>
                            }
                        </aside>
                    } @else if (LaunchTargetMotion) {
                        <aside class="cc-side-panel" aria-label="Launch Motion Election">
                            <header class="cc-side-head">
                                <div>
                                    <h3>Launch Electronic Ballot</h3>
                                    <p>{{ LaunchTargetMotion.Name }}</p>
                                </div>
                                <button type="button" class="cc-icon-btn" aria-label="Close launch form" (click)="LaunchTargetMotion = null">
                                    <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                                </button>
                            </header>

                            <form class="cc-launch-form" (ngSubmit)="SubmitLaunchVote()">
                                <label class="cc-field">
                                    <span>Election Type</span>
                                    <select class="cc-input" [(ngModel)]="LaunchForm.ElectionTypeCode" name="electionTypeCode">
                                        <option value="motion">Committee Motion (motion)</option>
                                        <option value="board-election">Leadership / Board Election (board-election)</option>
                                    </select>
                                </label>
                                <label class="cc-field">
                                    <span>Secrecy Mode</span>
                                    <select class="cc-input" [(ngModel)]="LaunchForm.SecrecyMode" name="secrecyMode">
                                        <option value="Open">Open (Attributed Roll Call)</option>
                                        <option value="Confidential">Confidential (Audit-only identity)</option>
                                        <option value="Secret">Secret (Anonymous cast)</option>
                                    </select>
                                </label>
                                <label class="cc-field">
                                    <span>Approval Threshold</span>
                                    <select class="cc-input" [(ngModel)]="LaunchForm.Threshold" name="threshold">
                                        <option value="Majority">Simple Majority (&gt; 50%)</option>
                                        <option value="TwoThirds">Two-Thirds Supermajority (66.7%)</option>
                                        <option value="ThreeFifths">Three-Fifths (60%)</option>
                                        <option value="Unanimous">Unanimous</option>
                                    </select>
                                </label>
                                <label class="cc-field">
                                    <span>Results Timing</span>
                                    <select class="cc-input" [(ngModel)]="LaunchForm.ResultsTiming" name="resultsTiming">
                                        <option value="AfterClose">After Close</option>
                                        <option value="AfterVoting">After Casting Ballot</option>
                                        <option value="Live">Live / Running</option>
                                        <option value="AdministratorsOnly">Administrators Only</option>
                                    </select>
                                </label>
                                <label class="cc-field">
                                    <span>Results Audience</span>
                                    <select class="cc-input" [(ngModel)]="LaunchForm.ResultsAudience" name="resultsAudience">
                                        <option value="Voters">All Voters</option>
                                        <option value="HostMembers">Committee / Space Members</option>
                                        <option value="Administrators">Officers &amp; Admins Only</option>
                                        <option value="Public">Public</option>
                                    </select>
                                </label>
                                <label class="cc-field">
                                    <span>Closes At</span>
                                    <input
                                        type="datetime-local"
                                        class="cc-input"
                                        [(ngModel)]="LaunchForm.ClosesAtLocal"
                                        name="closesAt"
                                    />
                                </label>
                                <div class="cc-form-actions">
                                    <button type="button" class="cc-btn cc-btn-secondary" (click)="LaunchTargetMotion = null">Cancel</button>
                                    <button type="submit" class="cc-btn cc-btn-primary" [disabled]="LaunchingVote">
                                        {{ LaunchingVote ? 'Launching...' : 'Launch Election' }}
                                    </button>
                                </div>
                            </form>
                        </aside>
                    } @else if (RollCallMotion) {
                        <aside class="cc-side-panel" aria-label="Election Roll Call">
                            <header class="cc-side-head">
                                <div>
                                    <h3>Roll Call</h3>
                                    <p>{{ RollCallMotion.Name }}</p>
                                </div>
                                <button type="button" class="cc-icon-btn" aria-label="Close roll call" (click)="RollCallMotion = null">
                                    <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                                </button>
                            </header>

                            @if (LoadingRollCall) {
                                <p class="cc-muted">Loading roll call from Voting...</p>
                            } @else if (RollCallResult) {
                                @if (!RollCallResult.Success) {
                                    <p class="cc-muted">
                                        {{ RollCallResult.Message || 'Individual votes are withheld for this secrecy mode.' }}
                                    </p>
                                } @else if (RollCallEntries.length === 0) {
                                    <p class="cc-muted">No attributed roll call records returned yet.</p>
                                } @else {
                                    <ul class="cc-rollcall-list">
                                        @for (v of RollCallEntries; track $index) {
                                            <li class="cc-rollcall-row">
                                                <span>{{ v.VoterName }}</span>
                                                <strong>{{ v.ChoiceLabel }}</strong>
                                            </li>
                                        }
                                    </ul>
                                }
                            }
                        </aside>
                    }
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

        .cc-mb-shell {
            display: flex;
            flex-direction: column;
            gap: 14px;
            padding: 16px 20px;
        }

        .cc-mb-toolbar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            flex-wrap: wrap;
        }

        .cc-filter-row {
            display: flex;
            align-items: center;
            gap: 6px;
            flex-wrap: wrap;
        }

        .cc-filter-btn {
            border: 1px solid var(--mj-border-default);
            background: var(--mj-bg-surface);
            color: var(--mj-text-secondary);
            border-radius: 999px;
            padding: 6px 12px;
            font-size: 12.5px;
            font-weight: 600;
            cursor: pointer;
        }

        .cc-filter-btn.active {
            background: var(--mj-brand-primary);
            color: var(--mj-text-inverse);
            border-color: var(--mj-brand-primary);
        }

        .cc-toolbar-right {
            display: flex;
            align-items: center;
            gap: 8px;
        }

        .cc-search-label {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 0 10px;
            border: 1px solid var(--mj-border-default);
            border-radius: 8px;
            background: var(--mj-bg-surface);
            color: var(--mj-text-muted);
        }

        .cc-search-input {
            border: 0;
            background: transparent;
            color: var(--mj-text-primary);
            padding: 7px 0;
            font-size: 13px;
            outline: none;
            min-width: 180px;
        }

        .cc-mb-layout {
            display: grid;
            grid-template-columns: minmax(0, 1fr);
            gap: 16px;
            align-items: start;
        }

        .cc-mb-layout.has-side {
            grid-template-columns: minmax(0, 1.3fr) minmax(320px, 1fr);
        }

        .cc-motion-list {
            display: flex;
            flex-direction: column;
            gap: 12px;
        }

        .cc-motion-card,
        .cc-side-panel,
        .cc-empty-card {
            background: var(--mj-bg-surface);
            border: 1px solid var(--mj-border-default);
            border-radius: 12px;
            padding: 14px 16px;
        }

        .cc-empty-card {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 8px;
            padding: 36px 20px;
            color: var(--mj-text-muted);
        }

        .cc-motion-head,
        .cc-side-head {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 12px;
        }

        .cc-motion-title-group h4,
        .cc-side-head h3 {
            margin: 0;
            font-size: 15px;
            font-weight: 700;
            color: var(--mj-text-primary);
        }

        .cc-side-head p {
            margin: 2px 0 0;
            font-size: 12.5px;
            color: var(--mj-text-muted);
        }

        .cc-motion-meta {
            display: flex;
            flex-wrap: wrap;
            gap: 10px;
            margin-top: 4px;
            font-size: 12px;
            color: var(--mj-text-muted);
        }

        .cc-badge-stack {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
            justify-content: flex-end;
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

        .cc-pill-error {
            background: var(--mj-status-error-bg);
            color: var(--mj-status-error-text);
        }

        .cc-pill-info {
            background: var(--mj-status-info-bg);
            color: var(--mj-status-info-text);
        }

        .cc-motion-desc {
            margin: 10px 0 0;
            font-size: 13px;
            line-height: 1.5;
            color: var(--mj-text-secondary);
        }

        .cc-tally-row {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 8px;
            margin-top: 10px;
        }

        .cc-tally-chip {
            border-radius: 6px;
            padding: 3px 8px;
            font-size: 12px;
            font-weight: 600;
        }

        .cc-tally-yes {
            background: var(--mj-status-success-bg);
            color: var(--mj-status-success-text);
        }

        .cc-tally-no {
            background: var(--mj-status-error-bg);
            color: var(--mj-status-error-text);
        }

        .cc-tally-abstain {
            background: var(--mj-bg-surface-sunken);
            color: var(--mj-text-secondary);
        }

        .cc-tally-summary {
            font-size: 12px;
            color: var(--mj-text-muted);
        }

        .cc-motion-actions {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 8px;
            margin-top: 12px;
            padding-top: 10px;
            border-top: 1px solid var(--mj-border-subtle);
        }

        .cc-btn {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            border-radius: 8px;
            padding: 7px 12px;
            font-size: 12.5px;
            font-weight: 600;
            cursor: pointer;
            border: 1px solid var(--mj-border-default);
        }

        .cc-btn:disabled {
            opacity: 0.6;
            cursor: not-allowed;
        }

        .cc-btn-primary {
            background: var(--mj-brand-primary);
            color: var(--mj-text-inverse);
            border-color: var(--mj-brand-primary);
        }

        .cc-btn-secondary {
            background: var(--mj-bg-surface);
            color: var(--mj-text-primary);
        }

        .cc-icon-btn {
            border: 1px solid var(--mj-border-default);
            background: var(--mj-bg-surface);
            color: var(--mj-text-secondary);
            border-radius: 8px;
            width: 30px;
            height: 30px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
        }

        .cc-launch-form {
            display: flex;
            flex-direction: column;
            gap: 10px;
            margin-top: 12px;
        }

        .cc-field {
            display: flex;
            flex-direction: column;
            gap: 4px;
            font-size: 12.5px;
            color: var(--mj-text-secondary);
        }

        .cc-input {
            border: 1px solid var(--mj-border-default);
            border-radius: 8px;
            padding: 8px 10px;
            background: var(--mj-bg-surface);
            color: var(--mj-text-primary);
            font-size: 13px;
        }

        .cc-form-actions,
        .cc-receipt-row {
            display: flex;
            align-items: center;
            gap: 8px;
            margin-top: 6px;
        }

        .cc-receipt-box {
            margin-top: 14px;
            padding-top: 12px;
            border-top: 1px solid var(--mj-border-default);
        }

        .cc-receipt-box h4 {
            margin: 0 0 6px;
            font-size: 13px;
        }

        .cc-receipt-status,
        .cc-muted {
            font-size: 12.5px;
            color: var(--mj-text-muted);
            margin: 8px 0 0;
        }

        .cc-rollcall-list {
            list-style: none;
            margin: 12px 0 0;
            padding: 0;
            display: flex;
            flex-direction: column;
            gap: 8px;
        }

        .cc-rollcall-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 8px 10px;
            background: var(--mj-bg-surface-sunken);
            border-radius: 8px;
            font-size: 13px;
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

        .cc-loading {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 24px 0;
            color: var(--mj-text-muted);
        }

        @media (max-width: 960px) {
            .cc-mb-layout.has-side {
                grid-template-columns: minmax(0, 1fr);
            }
        }
    `],
})
export class CommitteeMotionsBallotsTabComponent extends BaseSpaceTab implements OnInit, OnChanges {
    @Input() public override SpaceId = '';
    @Input() public override SpaceTypeCode = 'committee';
    @Input() public ViewerBand: SpaceBand = 'Shared';
    @Input() public CanSeeTeamSide = false;

    public readonly cdr = inject(ChangeDetectorRef);  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    private readonly spaceData = inject(CommitteeSpaceDataService);
    private readonly motionService = new MotionService();

    public Bundle: CommitteeSpaceBundle | null = null;
    public Loading = false;
    public Filter: MotionFilterKey = 'all';
    public SearchText = '';
    public StatusMessage = '';
    public ErrorMessage = '';
    public BusyMotionId: string | null = null;

    public ActiveBallotMotion: CommitteeMotionSummary | null = null;
    public LaunchTargetMotion: CommitteeMotionSummary | null = null;
    public RollCallMotion: CommitteeMotionSummary | null = null;
    public RollCallResult: VotingGetRollCallOutput | null = null;
    public RollCallEntries: Array<{ VoterName: string; ChoiceLabel: string }> = [];
    public LoadingRollCall = false;
    public LaunchingVote = false;
    public ReceiptCodeInput = '';
    public ReceiptStatusText = '';
    public VerifyingReceipt = false;

    public LaunchForm: {
        ElectionTypeCode: 'motion' | 'board-election';
        SecrecyMode: VotingSecrecyMode;
        Threshold: VotingThresholdKind;
        ResultsTiming: VotingResultsTiming;
        ResultsAudience: VotingResultsAudience;
        ClosesAtLocal: string;
    } = {
        ElectionTypeCode: 'motion',
        SecrecyMode: 'Confidential',
        Threshold: 'Majority',
        ResultsTiming: 'AfterClose',
        ResultsAudience: 'HostMembers',
        ClosesAtLocal: '',
    };

    public AvailableElectionTypes: Array<{ Code: string; Name: string }> = [
        { Code: 'motion', Name: 'Committee Motion' },
        { Code: 'board_seat', Name: 'Leadership / Board Seat' },
    ];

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

    private isAdoptedResult(result: string | null | undefined): boolean {
        const normalized = (result ?? '').trim().toLowerCase();
        return normalized === 'passed' || normalized === 'adopted';
    }

    public get adoptedCount(): number {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return (this.Bundle?.motions ?? []).filter((m) => this.isAdoptedResult(m.Result)).length;
    }

    public get failedOrPendingCount(): number {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return (this.Bundle?.motions ?? []).filter((m) => !this.isAdoptedResult(m.Result)).length;
    }

    public get FilteredMotions(): readonly CommitteeMotionSummary[] {
        const motions = this.Bundle?.motions ?? [];
        const needle = this.SearchText.trim().toLowerCase();
        return [...motions]
            .filter((m) => {
                if (this.Filter === 'open-ballots' && m.Election?.Status !== 'Open') return false;
                if (this.Filter === 'adopted' && !this.isAdoptedResult(m.Result)) return false;
                if (this.Filter === 'failed' && this.isAdoptedResult(m.Result)) return false;
                if (needle) {
                    const hay = `${m.Name} ${m.Description ?? ''} ${m.Result}`.toLowerCase();
                    if (!hay.includes(needle)) return false;
                }
                return true;
            })
            .sort((a, b) => {
                const rank = (x: CommitteeMotionSummary): number => {
                    if (x.Election?.Status === 'Open') return 0;
                    if (x.Result === 'Pending') return 1;
                    if (this.isAdoptedResult(x.Result)) return 2;
                    return 3;
                };
                return rank(a) - rank(b);
            });
    }

    public SetFilter(key: MotionFilterKey): void {
        this.Filter = key;
        this.cdr.markForCheck();
    }

    public async Refresh(): Promise<void> {
        await this.load(true);
    }

    public RegisterRowFor(motionId: string) {
        return this.Bundle?.motionRegisterRows.find((r) => r.MotionID.toLowerCase() === motionId.toLowerCase()) ?? null;
    }

    public OpenBallot(motion: CommitteeMotionSummary): void {
        this.LaunchTargetMotion = null;
        this.RollCallMotion = null;
        this.ActiveBallotMotion = motion;
        this.ReceiptCodeInput = '';
        this.ReceiptStatusText = '';
        this.cdr.markForCheck();
    }

    public StartLaunchVote(motion: CommitteeMotionSummary): void {
        this.ActiveBallotMotion = null;
        this.RollCallMotion = null;
        this.LaunchTargetMotion = motion;
        const defaultClose = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        this.LaunchForm.ClosesAtLocal = defaultClose.toISOString().slice(0, 16);
        this.cdr.markForCheck();
    }

    public async SubmitLaunchVote(): Promise<void> {
        if (!this.LaunchTargetMotion || this.LaunchingVote) return;
        this.LaunchingVote = true;
        this.ErrorMessage = '';
        this.StatusMessage = '';
        this.cdr.markForCheck();

        try {
            const closesAt = this.LaunchForm.ClosesAtLocal
                ? new Date(this.LaunchForm.ClosesAtLocal).toISOString()
                : undefined;
            const res = await this.motionService.LaunchMotionVote(
                {
                    MotionID: this.LaunchTargetMotion.ID,
                    CommitteeID: this.Bundle?.resolvedCommitteeId,
                    TermID: this.Bundle?.activeTerm?.ID,
                    ElectionTypeCode: this.LaunchForm.ElectionTypeCode,
                    SecrecyMode: this.LaunchForm.SecrecyMode,
                    Threshold: this.LaunchForm.Threshold,
                    ResultsTiming: this.LaunchForm.ResultsTiming,
                    ResultsAudience: this.LaunchForm.ResultsAudience,
                    ClosesAt: closesAt,
                },
                undefined,
                Metadata.Provider
            );
            if (!res.Success) {
                this.ErrorMessage = res.ErrorMessage ?? 'Unable to launch motion election.';
            } else {
                this.StatusMessage = `Election launched for "${this.LaunchTargetMotion.Name}".`;
                this.LaunchTargetMotion = null;
                await this.load(true);
            }
        } catch (err) {
            this.ErrorMessage = err instanceof Error ? err.message : 'Unable to launch election.';
        } finally {
            this.LaunchingVote = false;
            this.cdr.markForCheck();
        }
    }

    public async SyncResults(motion: CommitteeMotionSummary): Promise<void> {
        this.BusyMotionId = motion.ID;
        this.ErrorMessage = '';
        this.StatusMessage = '';
        this.cdr.markForCheck();

        try {
            const res = await this.motionService.SyncMotionResultsFromVoting(
                motion.ID,
                undefined,
                Metadata.Provider,
                { syncWhileRunning: true }
            );
            if (!res.Success) {
                this.ErrorMessage = res.ErrorMessage ?? 'Failed to sync voting tally.';
            } else if (!res.Visible) {
                this.StatusMessage = res.ErrorMessage ?? 'Results are currently withheld under election visibility rules.';
            } else {
                this.StatusMessage = `Synced tally for "${motion.Name}" (${res.Result ?? 'Recorded'}).`;
                await this.load(true);
            }
        } catch (err) {
            this.ErrorMessage = err instanceof Error ? err.message : 'Failed to sync voting tally.';
        } finally {
            this.BusyMotionId = null;
            this.cdr.markForCheck();
        }
    }

    public async ToggleRollCall(motion: CommitteeMotionSummary): Promise<void> {
        this.ActiveBallotMotion = null;
        this.LaunchTargetMotion = null;
        this.RollCallMotion = motion;
        this.RollCallResult = null;
        this.RollCallEntries = [];
        this.LoadingRollCall = true;
        this.cdr.markForCheck();

        try {
            const rc = await this.motionService.GetMotionRollCall(motion.ID, undefined, Metadata.Provider);
            this.RollCallResult = rc;
            if (rc.Success && rc.Contests?.length) {
                const nameByPersonId = new Map(
                    (this.Bundle?.memberships ?? []).map(m => [m.PersonID.toLowerCase(), m.Person])
                );
                this.RollCallEntries = rc.Contests.flatMap(c =>
                    c.Entries.map(e => ({
                        VoterName: nameByPersonId.get(e.PersonID.toLowerCase()) ?? e.PersonID,
                        ChoiceLabel: e.Abstain
                            ? 'Abstain'
                            : (e.HasVoted ? `${e.Selections.length} selection(s)` : 'Not voted'),
                    }))
                );
            }
        } catch (err) {
            this.ErrorMessage = err instanceof Error ? err.message : 'Failed to load roll call.';
        } finally {
            this.LoadingRollCall = false;
            this.cdr.markForCheck();
        }
    }

    public OnBallotCast(receiptCode: string): void {
        this.ReceiptCodeInput = receiptCode;
        this.StatusMessage = `Ballot cast and recorded. Verification receipt: ${receiptCode}`;
        this.cdr.markForCheck();
    }

    public OnCustomBallotCast(event: Event): void {
        const detail = (event as CustomEvent<{ receiptCode?: string }>).detail;
        const receiptCode = detail?.receiptCode ?? '';
        this.OnBallotCast(receiptCode);
    }

    public async VerifyReceipt(electionId: string): Promise<void> {
        const code = this.ReceiptCodeInput.trim();
        if (!code || this.VerifyingReceipt) return;
        this.VerifyingReceipt = true;
        this.ReceiptStatusText = '';
        this.cdr.markForCheck();

        try {
            const result = await new VotingVerifyReceiptOperation().Execute(
                { ElectionID: electionId, ReceiptCode: code },
                { provider: Metadata.Provider }
            );
            if (!result.Success || !result.Output?.Success) {
                this.ReceiptStatusText = result.Output?.Message ?? result.ErrorMessage ?? 'Receipt verification failed.';
            } else if (result.Output.Found && result.Output.Counted) {
                this.ReceiptStatusText = 'Verified: Ballot receipt was found and counted in this election.';
            } else if (result.Output.Found) {
                this.ReceiptStatusText = 'Receipt was found and is queued for tally.';
            } else {
                this.ReceiptStatusText = 'Receipt code was not found in this election.';
            }
        } catch (err) {
            this.ReceiptStatusText = err instanceof Error ? err.message : 'Receipt verification failed.';
        } finally {
            this.VerifyingReceipt = false;
            this.cdr.markForCheck();
        }
    }

    public hasTally(motion: CommitteeMotionSummary): boolean {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return (motion.YesCount ?? 0) + (motion.NoCount ?? 0) + (motion.AbstainCount ?? 0) > 0 || Boolean(motion.ResultSummary);
    }

    public resultPillClass(result: string): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (result === 'Adopted') return 'cc-pill cc-pill-ok';
        if (result === 'Failed' || result === 'Withdrawn') return 'cc-pill cc-pill-error';
        if (result === 'Tabled') return 'cc-pill cc-pill-warn';
        return 'cc-pill';
    }

    public plainText(value: string | null | undefined): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return StripMarkdownToPlainText(value, 220);
    }

    private async load(forceRefresh: boolean): Promise<void> {
        if (!this.SpaceId) return;
        this.Loading = true;
        this.cdr.markForCheck();
        try {
            await VotingEngineBase.Instance.Config(false, undefined, Metadata.Provider);
            const activeTypes = VotingEngineBase.Instance.ActiveElectionTypes;
            if (activeTypes.length > 0) {
                this.AvailableElectionTypes = activeTypes.map((t) => ({ Code: t.Code, Name: t.Name }));
            }
            const spaceType: 'committee' | 'committee-term' =
                this.SpaceTypeCode === 'committee-term' ? 'committee-term' : 'committee';
            this.Bundle = await this.spaceData.LoadSpaceBundle(this.SpaceId, spaceType, forceRefresh);
        } catch (err) {
            this.ErrorMessage = err instanceof Error ? err.message : 'Failed to load motions and ballots.';
        } finally {
            this.Loading = false;
            this.cdr.markForCheck();
        }
    }
}
