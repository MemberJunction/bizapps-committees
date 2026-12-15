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
import { RegisterClass } from '@memberjunction/global';
import {
    BaseSpaceTab,
    COLLAB_OPEN_ARTIFACT,
    type SpaceArtifactOpenRequest,
    type SpaceBand,
} from '@mj-biz-apps/collaboration-ng-widgets';
import { StripMarkdownToPlainText } from '../../minutes/minute-dual-read.model';
import {
    CommitteeSpaceDataService,
    type CommitteeSpaceBundle,
} from '../../services/committee-space-data.service';
import { CommitteeCharterCardComponent } from '../cards/committee-charter-card.component';
import { CommitteeOfficerOpsCardComponent } from '../cards/committee-officer-ops-card.component';

/**
 * Tab 1 (`overview`): Bento committee governance overview mounted by Collaboration's
 * `CollabContributedTabHostDirective`. Renders Shared cards (`Charter`, `Active Term`,
 * `Next Meeting`, `Open Elections`, `Recent Approved Minutes`) and conditionally mounts
 * Team-band officer cards (`Quorum Risk`, `Renewal Pipeline`, `Executive Session Prep`).
 */
@RegisterClass(BaseSpaceTab, 'committee:overview')
@Component({
    selector: 'committees-overview-tab',
    standalone: true,
    imports: [
        CommonModule,
        CommitteeCharterCardComponent,
        CommitteeOfficerOpsCardComponent,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <section class="cc-ov-shell" aria-label="Committee Governance Overview">
            @if (loading && !Bundle) {
                <div class="cc-ov-loading" role="status">
                    <i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>
                    <span>Loading committee overview...</span>
                </div>
            } @else if (Bundle) {
                <committees-charter-card
                    [SpaceId]="SpaceId"
                    [Bundle]="Bundle"
                    [ManagedByParent]="true"
                    (OpenArtifactRequested)="onForwardArtifact($event)"
                />

                <div class="cc-ov-grid">
                    <div class="cc-ov-main">
                        <section class="cc-panel" aria-label="Open Elections and Pending Motions">
                            <header class="cc-panel-head">
                                <div class="cc-panel-title">
                                    <i class="fa-solid fa-gavel" aria-hidden="true"></i>
                                    <h3>Open Elections &amp; Motions</h3>
                                </div>
                                <span class="cc-count-pill">{{ Bundle.openElectionsCount }} open</span>
                            </header>
                            @if (openElectionMotions.length === 0) {
                                <p class="cc-empty">No open elections right now.</p>
                            } @else {
                                <ul class="cc-list">
                                    @for (m of openElectionMotions; track m.ID) {
                                        <li class="cc-list-row">
                                            <div class="cc-row-copy">
                                                <strong>{{ m.Name }}</strong>
                                                @if (m.Description) {
                                                    <span>{{ plainText(m.Description) }}</span>
                                                }
                                            </div>
                                            <span class="cc-pill cc-pill-info">
                                                {{ m.Election?.SecrecyMode || 'Confidential' }} · Open
                                            </span>
                                        </li>
                                    }
                                </ul>
                            }
                        </section>

                        <section class="cc-panel" aria-label="Recent Approved Minutes">
                            <header class="cc-panel-head">
                                <div class="cc-panel-title">
                                    <i class="fa-solid fa-file-signature" aria-hidden="true"></i>
                                    <h3>Recent Approved Minutes</h3>
                                </div>
                                <span class="cc-count-pill">{{ Bundle.approvedMinutes.length }} approved</span>
                            </header>
                            @if (Bundle.approvedMinutes.length === 0) {
                                <p class="cc-empty">No formally approved minutes recorded for this committee yet.</p>
                            } @else {
                                <ul class="cc-list">
                                    @for (min of Bundle.approvedMinutes; track min.MinuteID) {
                                        <li class="cc-list-row">
                                            <div class="cc-row-copy">
                                                <strong>
                                                    {{ min.Kind === 'mj-doc-pinned' || min.Kind === 'mj-doc-latest' ? min.Artifact.Name : 'Meeting Minutes' }}
                                                </strong>
                                                <span>
                                                    {{ min.Kind === 'mj-doc-pinned' ? 'Pinned v' + min.VersionNumber : (min.Kind === 'mj-doc-latest' ? 'Live MJ Doc' : 'Legacy Minutes') }}
                                                </span>
                                            </div>
                                            @if (min.MJArtifactID) {
                                                <button
                                                    type="button"
                                                    class="cc-btn"
                                                    (click)="onOpenMinute(min.MJArtifactID, min.Kind === 'mj-doc-pinned' ? min.VersionNumber : undefined)"
                                                >
                                                    <i class="fa-solid fa-eye" aria-hidden="true"></i>
                                                    View Doc
                                                </button>
                                            }
                                        </li>
                                    }
                                </ul>
                            }
                        </section>
                    </div>

                    <aside class="cc-ov-rail" aria-label="Committee Snapshot and Officer Operations">
                        @if (effectiveCanSeeTeamSide) {
                            <committees-officer-ops-card
                                [SpaceId]="SpaceId"
                                [Bundle]="Bundle"
                                [ManagedByParent]="true"
                            />
                        }

                        <section class="cc-panel" aria-label="Upcoming Meetings">
                            <header class="cc-panel-head">
                                <div class="cc-panel-title">
                                    <i class="fa-solid fa-calendar-days" aria-hidden="true"></i>
                                    <h3>Upcoming Meetings</h3>
                                </div>
                            </header>
                            @if (upcomingMeetings.length === 0) {
                                <p class="cc-empty">No upcoming meetings scheduled.</p>
                            } @else {
                                <ul class="cc-list">
                                    @for (mtg of upcomingMeetings; track mtg.ID) {
                                        <li class="cc-list-row">
                                            <div class="cc-row-copy">
                                                <strong>{{ mtg.Name }}</strong>
                                                <span>{{ mtg.StartsAt | date: 'medium' }}</span>
                                            </div>
                                            @if (mtg.MinuteMJArtifactID) {
                                                <button
                                                    type="button"
                                                    class="cc-btn"
                                                    (click)="onOpenMinute(mtg.MinuteMJArtifactID, mtg.MinuteApprovedVersionNumber ?? undefined)"
                                                >
                                                    Minutes
                                                </button>
                                            }
                                        </li>
                                    }
                                </ul>
                            }
                        </section>
                    </aside>
                </div>
            }
        </section>
    `,
    styles: [`
        :host {
            display: block;
            container-type: inline-size;
        }
        .cc-ov-shell {
            display: flex;
            flex-direction: column;
            gap: 18px;
            padding: 18px 20px 28px;
            max-width: 1440px;
            margin: 0 auto;
        }
        .cc-ov-loading {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            padding: 14px 18px;
            border-radius: 12px;
            border: 1px solid var(--mj-border-default);
            background: var(--mj-bg-surface-card);
            color: var(--mj-text-secondary);
            font-size: 13px;
        }
        .cc-ov-grid {
            display: grid;
            grid-template-columns: minmax(0, 7fr) minmax(300px, 5fr);
            gap: 18px;
            align-items: start;
        }
        .cc-ov-main,
        .cc-ov-rail {
            display: flex;
            flex-direction: column;
            gap: 16px;
            min-width: 0;
        }
        .cc-panel {
            background: var(--mj-bg-surface-card);
            border: 1px solid var(--mj-border-default);
            border-radius: 14px;
            padding: 16px 18px;
            display: flex;
            flex-direction: column;
            gap: 12px;
        }
        .cc-panel-head {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 10px;
        }
        .cc-panel-title {
            display: flex;
            align-items: center;
            gap: 8px;
            color: var(--mj-text-primary);
        }
        .cc-panel-title i {
            color: var(--mj-brand-primary);
        }
        .cc-panel-title h3 {
            margin: 0;
            font-size: 14.5px;
            font-weight: 700;
        }
        .cc-count-pill {
            padding: 2px 9px;
            border-radius: 999px;
            font-size: 11px;
            font-weight: 700;
            background: var(--mj-bg-surface-sunken);
            color: var(--mj-text-secondary);
        }
        .cc-list {
            list-style: none;
            margin: 0;
            padding: 0;
            display: flex;
            flex-direction: column;
            gap: 8px;
        }
        .cc-list-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            padding: 10px 12px;
            border-radius: 10px;
            background: var(--mj-bg-surface);
            border: 1px solid var(--mj-border-subtle);
        }
        .cc-row-copy {
            display: flex;
            flex-direction: column;
            gap: 2px;
            min-width: 0;
        }
        .cc-row-copy strong {
            font-size: 13px;
            color: var(--mj-text-primary);
        }
        .cc-row-copy span {
            font-size: 12px;
            color: var(--mj-text-secondary);
        }
        .cc-pill {
            padding: 2px 8px;
            border-radius: 999px;
            font-size: 11px;
            font-weight: 700;
            white-space: nowrap;
        }
        .cc-pill-info {
            background: var(--mj-status-info-bg);
            color: var(--mj-status-info-text);
        }
        .cc-btn {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 5px 10px;
            border-radius: 8px;
            border: 1px solid var(--mj-border-default);
            background: var(--mj-bg-surface-card);
            color: var(--mj-brand-primary);
            font-size: 12px;
            font-weight: 650;
            cursor: pointer;
            white-space: nowrap;
        }
        .cc-empty {
            margin: 0;
            font-size: 12.5px;
            color: var(--mj-text-muted);
        }
        @container (max-width: 860px) {
            .cc-ov-grid {
                grid-template-columns: 1fr;
            }
        }
    `],
})
export class CommitteeOverviewTabComponent extends BaseSpaceTab implements OnInit, OnChanges {
    private readonly dataService = inject(CommitteeSpaceDataService);
    private readonly openArtifactInjected = inject(COLLAB_OPEN_ARTIFACT, { optional: true });
    private readonly cdr = inject(ChangeDetectorRef);

    @Input() public SpaceName = '';
    @Input() public CanSeeTeamSide = false;
    @Input() public DefaultBand: SpaceBand = 'Shared';
    @Input() public Bundle: CommitteeSpaceBundle | null = null;

    public loading = false;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    private loadedKey = '';

    public ngOnInit(): void {
        void this.loadIfNeeded();
    }

    public ngOnChanges(changes: SimpleChanges): void {
        if ('SpaceId' in changes || 'SpaceTypeCode' in changes) {
            void this.loadIfNeeded();
        }
    }

    public get effectiveCanSeeTeamSide(): boolean {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return Boolean(this.CanSeeTeamSide && (this.Bundle?.canSeeTeamSide ?? true));
    }

    public get openElectionMotions() {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return (this.Bundle?.motions ?? []).filter((m) => m.Election?.Status === 'Open');
    }

    public get upcomingMeetings() {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const now = Date.now();
        return (this.Bundle?.meetings ?? [])
            .filter((m) => m.Status !== 'Cancelled' && m.Status !== 'Completed' && new Date(m.StartsAt).getTime() >= now)
            .slice(0, 5);
    }

    public plainText(raw: string): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return StripMarkdownToPlainText(raw, 140);
    }

    public onForwardArtifact(request: SpaceArtifactOpenRequest): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.OpenArtifactRequested.emit(request);
        this.OpenArtifact?.(request);
        this.openArtifactInjected?.(request);
    }

    public onOpenMinute(artifactId: string, versionNumber?: number): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.onForwardArtifact({
            artifactId,
            versionNumber,
            canEdit: false,
            canShare: true,
            title: 'Committee Minutes',
        });
    }

    private async loadIfNeeded(): Promise<void> {
        if (!this.SpaceId) return;
        const typeCode = this.SpaceTypeCode === 'committee-term' ? 'committee-term' : 'committee';
        const nextKey = `${typeCode}:${this.SpaceId}`;
        if (this.loadedKey === nextKey && this.Bundle) return;
        this.loadedKey = nextKey;
        this.loading = true;
        this.cdr.markForCheck();
        try {
            this.Bundle = await this.dataService.LoadSpaceBundle(this.SpaceId, typeCode);
        } finally {
            this.loading = false;
            this.cdr.markForCheck();
        }
    }
}
