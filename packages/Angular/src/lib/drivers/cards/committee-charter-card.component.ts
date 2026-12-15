import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    EventEmitter,
    Input,
    type OnChanges,
    type OnInit,
    Output,
    type SimpleChanges,
    inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RegisterClassEx } from '@memberjunction/global';
import {
    BaseSpaceOverviewCard,
    COLLAB_OPEN_ARTIFACT,
    type SpaceArtifactOpenCallback,
    type SpaceArtifactOpenRequest,
} from '@mj-biz-apps/collaboration-ng-widgets';
import { StripMarkdownToPlainText } from '../../minutes/minute-dual-read.model';
import {
    CommitteeSpaceDataService,
    type CommitteeSpaceBundle,
} from '../../services/committee-space-data.service';
import { OpenExternalUrl } from '../../shared/open-external-url';

/**
 * Shared-band (`side: 'Shared'`) Overview Card surfacing Committee Charter, Active Term,
 * Next Meeting, Open Elections, and Recent Approved Minutes.
 */
@RegisterClassEx(BaseSpaceOverviewCard, {
    key: 'committee:charter',
    metadata: {
        spaceTypes: ['committee', 'committee-term'],
        side: 'Shared',
        placement: 'hero',
        sortKey: 10,
        contributionKey: 'committee-charter',
        title: 'Committee Charter & Active Term',
    },
})
@Component({
    selector: 'committees-charter-card',
    standalone: true,
    imports: [CommonModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <section class="cc-charter-hero" aria-label="Committee Charter and Active Governance Summary">
            @if (loading && !Bundle) {
                <div class="cc-card-loading" role="status">
                    <i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>
                    <span>Loading committee charter...</span>
                </div>
            } @else if (Bundle?.committee; as committee) {
                <header class="cc-hero-head">
                    <div class="cc-hero-identity">
                        <span class="cc-hero-badge" aria-hidden="true">
                            <i class="fa-solid fa-landmark"></i>
                        </span>
                        <div class="cc-hero-copy">
                            <div class="cc-hero-kicker">
                                <span>{{ committee.Type || 'Governance Committee' }}</span>
                                @if (committee.Organization) {
                                    <span aria-hidden="true">·</span>
                                    <span>{{ committee.Organization }}</span>
                                }
                            </div>
                            <h2>{{ committee.Name }}</h2>
                        </div>
                    </div>
                    <div class="cc-hero-pills">
                        <span class="cc-status-pill" [attr.data-status]="committee.Status">
                            {{ committee.Status }}
                        </span>
                        @if (committee.CharterDocumentURL) {
                            <button
                                type="button"
                                class="cc-link-btn"
                                (click)="onOpenCharter(committee.CharterDocumentURL)"
                            >
                                <i class="fa-solid fa-scroll" aria-hidden="true"></i>
                                Charter Doc
                            </button>
                        }
                    </div>
                </header>

                @if (charterSummary) {
                    <p class="cc-charter-copy">{{ charterSummary }}</p>
                }

                <div class="cc-kpi-strip">
                    <div class="cc-kpi">
                        <span class="cc-kpi-label">Active Term</span>
                        <strong class="cc-kpi-val">{{ Bundle?.activeTerm?.Name || 'No active term' }}</strong>
                        @if (Bundle?.activeTerm?.PlannedCloseAt; as closeAt) {
                            <span class="cc-kpi-sub">Ends {{ closeAt | date: 'mediumDate' }}</span>
                        }
                    </div>

                    <div class="cc-kpi">
                        <span class="cc-kpi-label">Next Meeting</span>
                        @if (nextMeeting; as mtg) {
                            <strong class="cc-kpi-val">{{ mtg.Name }}</strong>
                            <span class="cc-kpi-sub">{{ mtg.StartsAt | date: 'MMM d, h:mm a' }}</span>
                        } @else {
                            <strong class="cc-kpi-val">None scheduled</strong>
                            <span class="cc-kpi-sub">Schedule via Meetings tab</span>
                        }
                    </div>

                    <div class="cc-kpi">
                        <span class="cc-kpi-label">Open Elections</span>
                        <strong class="cc-kpi-val">{{ Bundle?.openElectionsCount ?? 0 }}</strong>
                        <span class="cc-kpi-sub">Active BizApps Voting ballots</span>
                    </div>

                    <div class="cc-kpi">
                        <span class="cc-kpi-label">Approved Minutes</span>
                        <strong class="cc-kpi-val">{{ Bundle?.approvedMinutes?.length ?? 0 }}</strong>
                        @if (latestApprovedMinute; as min) {
                            @if (min.MJArtifactID) {
                                <button
                                    type="button"
                                    class="cc-inline-doc-btn"
                                    (click)="onOpenMinuteDoc(min.MJArtifactID, latestApprovedVersion)"
                                >
                                    <i class="fa-solid fa-file-lines" aria-hidden="true"></i>
                                    Open Latest Approved
                                </button>
                            } @else {
                                <span class="cc-kpi-sub">Latest approved recorded</span>
                            }
                        } @else {
                            <span class="cc-kpi-sub">Awaiting formal approval</span>
                        }
                    </div>
                </div>
            }
        </section>
    `,
    styles: [`
        :host {
            display: block;
        }
        .cc-charter-hero {
            background: var(--mj-bg-surface-card);
            border: 1px solid var(--mj-border-default);
            border-radius: 14px;
            padding: 20px 22px;
            display: flex;
            flex-direction: column;
            gap: 14px;
            box-shadow: var(--mj-shadow-sm);
        }
        .cc-card-loading {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            color: var(--mj-text-secondary);
            font-size: 13px;
        }
        .cc-hero-head {
            display: flex;
            flex-wrap: wrap;
            justify-content: space-between;
            align-items: flex-start;
            gap: 12px;
        }
        .cc-hero-identity {
            display: flex;
            align-items: center;
            gap: 12px;
            min-width: 0;
        }
        .cc-hero-badge {
            width: 42px;
            height: 42px;
            border-radius: 10px;
            background: color-mix(in srgb, var(--mj-brand-primary) 14%, var(--mj-bg-surface));
            color: var(--mj-brand-primary);
            display: grid;
            place-items: center;
            font-size: 18px;
            flex: none;
        }
        .cc-hero-kicker {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
            font-size: 11.5px;
            font-weight: 600;
            color: var(--mj-text-muted);
            text-transform: uppercase;
            letter-spacing: 0.04em;
        }
        .cc-hero-copy h2 {
            margin: 2px 0 0;
            font-size: 18px;
            font-weight: 750;
            color: var(--mj-text-primary);
        }
        .cc-hero-pills {
            display: flex;
            align-items: center;
            gap: 8px;
        }
        .cc-status-pill {
            padding: 3px 10px;
            border-radius: 999px;
            font-size: 11.5px;
            font-weight: 700;
            background: var(--mj-status-success-bg);
            color: var(--mj-status-success-text);
        }
        .cc-status-pill[data-status='Dissolved'],
        .cc-status-pill[data-status='Inactive'] {
            background: var(--mj-status-warning-bg);
            color: var(--mj-status-warning-text);
        }
        .cc-link-btn,
        .cc-inline-doc-btn {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 5px 10px;
            border-radius: 8px;
            border: 1px solid var(--mj-border-default);
            background: var(--mj-bg-surface);
            color: var(--mj-brand-primary);
            font-size: 12px;
            font-weight: 650;
            cursor: pointer;
        }
        .cc-inline-doc-btn {
            padding: 2px 8px;
            font-size: 11.5px;
            align-self: flex-start;
        }
        .cc-charter-copy {
            margin: 0;
            font-size: 13.5px;
            line-height: 1.5;
            color: var(--mj-text-secondary);
        }
        .cc-kpi-strip {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
            gap: 12px;
        }
        .cc-kpi {
            background: var(--mj-bg-surface);
            border: 1px solid var(--mj-border-subtle);
            border-radius: 10px;
            padding: 12px 14px;
            display: flex;
            flex-direction: column;
            gap: 3px;
        }
        .cc-kpi-label {
            font-size: 11px;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.04em;
            color: var(--mj-text-muted);
        }
        .cc-kpi-val {
            font-size: 14.5px;
            font-weight: 700;
            color: var(--mj-text-primary);
        }
        .cc-kpi-sub {
            font-size: 11.5px;
            color: var(--mj-text-secondary);
        }
    `],
})
export class CommitteeCharterCardComponent extends BaseSpaceOverviewCard implements OnInit, OnChanges {
    private readonly dataService = inject(CommitteeSpaceDataService);
    private readonly openArtifactInjected = inject(COLLAB_OPEN_ARTIFACT, { optional: true });
    private readonly cdr = inject(ChangeDetectorRef);

    @Input() public Bundle: CommitteeSpaceBundle | null = null;
    @Input() public ManagedByParent = false;
    @Output() public OpenArtifactRequested = new EventEmitter<SpaceArtifactOpenRequest>();

    public loading = false;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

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

    public get charterSummary(): string {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const raw = this.Bundle?.committee?.MissionStatement || this.Bundle?.committee?.Description || '';
        return StripMarkdownToPlainText(raw, 360);
    }

    public get nextMeeting() {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const nowMs = Date.now();
        return (this.Bundle?.meetings ?? [])
            .filter((m) => m.Status !== 'Cancelled' && m.Status !== 'Completed' && new Date(m.StartsAt).getTime() >= nowMs)
            .sort((a, b) => new Date(a.StartsAt).getTime() - new Date(b.StartsAt).getTime())[0] ?? null;
    }

    public get latestApprovedMinute() {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return this.Bundle?.approvedMinutes?.[0] ?? null;
    }

    public get latestApprovedVersion(): number | undefined {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const min = this.latestApprovedMinute;
        if (min && (min.Kind === 'mj-doc-pinned' || min.Kind === 'mj-doc-latest')) {
            return min.VersionNumber ?? undefined;
        }
        return undefined;
    }

    public onOpenCharter(url: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        OpenExternalUrl(url);
    }

    public onOpenMinuteDoc(artifactId: string, versionNumber?: number): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const req: SpaceArtifactOpenRequest = {
            artifactId,
            versionNumber,
            canEdit: false,
            canShare: true,
            title: 'Approved Meeting Minutes',
        };
        this.OpenArtifactRequested.emit(req);
        this.openArtifactInjected?.(req);
    }

    private async ensureLoaded(): Promise<void> {
        if (!this.SpaceId) return;
        this.loading = true;
        this.cdr.markForCheck();
        try {
            this.Bundle = await this.dataService.LoadSpaceBundle(this.SpaceId, 'committee');
        } finally {
            this.loading = false;
            this.cdr.markForCheck();
        }
    }
}
