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
    ViewChild,
    inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Metadata } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import {
    BaseSpaceTab,
    COLLAB_OPEN_ARTIFACT,
    SpaceMeetingsTabComponent,
    type NewSpaceMeetingDraft,
    type SpaceArtifactOpenRequest,
    type SpaceBand,
    type SpaceMeetingCardItem,
} from '@mj-biz-apps/collaboration-ng-widgets';
import type { mjBizAppsCommitteesMotionEntity } from '@mj-biz-apps/committees-entities';
import {
    CommitteeSpaceDataService,
    type CommitteeMeetingSummary,
    type CommitteeSpaceBundle,
} from '../../services/committee-space-data.service';

/**
 * Tab 2 (`meetings`): Thin parliamentary containment wrapper around Collaboration's
 * native `<mjc-space-meetings-tab>`, surfacing `MeetingGovernance` quorum status,
 * quick Capture Motion action, and Minutes MJ Doc link.
 */
@RegisterClass(BaseSpaceTab, 'committee:meetings')
@Component({
    selector: 'committees-meetings-tab',
    standalone: true,
    imports: [CommonModule, FormsModule, SpaceMeetingsTabComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <section class="cc-mtg-shell" aria-label="Committee Parliamentary Meetings">
            @if (Bundle) {
                <div class="cc-gov-bar">
                    <div class="cc-gov-pills">
                        <span class="cc-gov-pill" [attr.data-risk]="Bundle.quorumForecast.Level">
                            <i class="fa-solid fa-users-viewfinder" aria-hidden="true"></i>
                            Quorum Required: {{ Bundle.quorumForecast.Required }} of {{ Bundle.quorumForecast.VotingMemberCount }} voting seats
                            ({{ Bundle.quorumForecast.Level }} risk)
                        </span>
                        @if (latestGovernedMeeting; as mtg) {
                            @if (mtg.Governance; as gov) {
                                <span class="cc-gov-pill" [attr.data-met]="gov.QuorumMet === true">
                                    <i class="fa-solid fa-scale-balanced" aria-hidden="true"></i>
                                    {{ mtg.Name }}: {{ gov.QuorumMet ? 'Quorum Met' : 'Quorum Pending' }}
                                </span>
                            }
                            @if (mtg.MinuteMJArtifactID) {
                                <button
                                    type="button"
                                    class="cc-gov-link-btn"
                                    (click)="onOpenMinuteDoc(mtg)"
                                >
                                    <i class="fa-solid fa-file-lines" aria-hidden="true"></i>
                                    Minutes MJ Doc
                                </button>
                            }
                        }
                    </div>
                    @if (Bundle.canManageGovernance) {
                        <button
                            type="button"
                            class="cc-gov-action-btn"
                            (click)="toggleQuickMotion()"
                        >
                            <i class="fa-solid fa-gavel" aria-hidden="true"></i>
                            {{ showMotionForm ? 'Cancel Motion' : 'Capture Motion' }}
                        </button>
                    }
                </div>

                @if (showMotionForm) {
                    <form class="cc-motion-drawer" (ngSubmit)="onSaveQuickMotion()">
                        <div class="cc-motion-fields">
                            <label class="cc-field">
                                <span>Motion Title</span>
                                <input
                                    type="text"
                                    name="motionTitle"
                                    [(ngModel)]="quickMotionTitle"
                                    placeholder="Move to approve Q4 governance budget"
                                    required
                                />
                            </label>
                            <label class="cc-field">
                                <span>Meeting (optional)</span>
                                <select name="motionMeetingId" [(ngModel)]="quickMotionMeetingId">
                                    <option value="">Between meetings (e-ballot)</option>
                                    @for (m of Bundle.meetings; track m.ID) {
                                        <option [value]="m.ID">{{ m.Name }}</option>
                                    }
                                </select>
                            </label>
                        </div>
                        <label class="cc-field">
                            <span>Motion Text / Description</span>
                            <textarea
                                name="motionDescription"
                                rows="2"
                                [(ngModel)]="quickMotionDescription"
                                placeholder="Full parliamentary wording..."
                            ></textarea>
                        </label>
                        @if (motionError) {
                            <div class="cc-motion-err" role="alert">{{ motionError }}</div>
                        }
                        <div class="cc-motion-actions">
                            <button type="submit" class="cc-gov-action-btn" [disabled]="savingMotion || !quickMotionTitle.trim()">
                                {{ savingMotion ? 'Saving...' : 'Save Motion' }}
                            </button>
                        </div>
                    </form>
                }
            }

            <mjc-space-meetings-tab
                #innerMeetingsTab
                Title="Committee Meetings"
                Subtitle="Agendas, parliamentary sessions, quorum governance, and minutes"
                [SpaceName]="SpaceName || Bundle?.committee?.Name || 'Committee'"
                [CanSchedule]="CanSchedule || !!Bundle?.canManageGovernance"
                [CanSeeTeamSide]="CanSeeTeamSide || !!Bundle?.canSeeTeamSide"
                [IncludeSubSpaces]="true"
                [DefaultBand]="DefaultBand"
                [AllowedBands]="AllowedBands"
                [IsLoading]="loading"
                [Meetings]="Bundle?.meetingCards ?? []"
                (CreateMeetingRequested)="CreateMeetingRequested.emit($event)"
                (OpenMeetingRequested)="OpenMeetingRequested.emit($event)"
                (OpenMeetingChatRequested)="OpenMeetingChatRequested.emit($event)"
                (OpenTaskRequested)="OpenTaskRequested.emit($event)"
            />
        </section>
    `,
    styles: [`
        :host {
            display: block;
        }
        .cc-mtg-shell {
            display: flex;
            flex-direction: column;
            gap: 14px;
            padding: 16px 20px 28px;
        }
        .cc-gov-bar {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            padding: 12px 16px;
            border-radius: 12px;
            border: 1px solid var(--mj-border-default);
            background: var(--mj-bg-surface-card);
        }
        .cc-gov-pills {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 8px;
        }
        .cc-gov-pill {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 4px 10px;
            border-radius: 999px;
            font-size: 12px;
            font-weight: 650;
            background: var(--mj-bg-surface-sunken);
            color: var(--mj-text-secondary);
        }
        .cc-gov-pill[data-risk='High'] {
            background: var(--mj-status-error-bg);
            color: var(--mj-status-error-text);
        }
        .cc-gov-pill[data-risk='Medium'] {
            background: var(--mj-status-warning-bg);
            color: var(--mj-status-warning-text);
        }
        .cc-gov-pill[data-met='true'] {
            background: var(--mj-status-success-bg);
            color: var(--mj-status-success-text);
        }
        .cc-gov-link-btn,
        .cc-gov-action-btn {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 6px 12px;
            border-radius: 8px;
            border: 1px solid var(--mj-border-default);
            background: var(--mj-bg-surface);
            color: var(--mj-brand-primary);
            font-size: 12px;
            font-weight: 650;
            cursor: pointer;
        }
        .cc-gov-action-btn {
            border-color: var(--mj-brand-primary);
            background: var(--mj-brand-primary);
            color: var(--mj-text-inverse);
        }
        .cc-motion-drawer {
            display: flex;
            flex-direction: column;
            gap: 10px;
            padding: 14px 16px;
            border-radius: 12px;
            border: 1px solid var(--mj-border-default);
            background: var(--mj-bg-surface-card);
        }
        .cc-motion-fields {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
            gap: 10px;
        }
        .cc-field {
            display: flex;
            flex-direction: column;
            gap: 4px;
            font-size: 12px;
            font-weight: 600;
            color: var(--mj-text-secondary);
        }
        .cc-field input,
        .cc-field select,
        .cc-field textarea {
            padding: 7px 10px;
            border-radius: 8px;
            border: 1px solid var(--mj-border-default);
            background: var(--mj-bg-surface);
            color: var(--mj-text-primary);
            font-size: 13px;
        }
        .cc-motion-actions {
            display: flex;
            justify-content: flex-end;
        }
        .cc-motion-err {
            padding: 8px 10px;
            border-radius: 8px;
            background: var(--mj-status-error-bg);
            color: var(--mj-status-error-text);
            font-size: 12px;
        }
    `],
})
export class CommitteeMeetingsTabComponent extends BaseSpaceTab implements OnInit, OnChanges {
    private readonly dataService = inject(CommitteeSpaceDataService);
    private readonly openArtifactInjected = inject(COLLAB_OPEN_ARTIFACT, { optional: true });
    private readonly cdr = inject(ChangeDetectorRef);

    @ViewChild('innerMeetingsTab') private innerMeetingsTab?: SpaceMeetingsTabComponent;

    @Input() public SpaceName = '';
    @Input() public CanSchedule = false;
    @Input() public CanSeeTeamSide = false;
    @Input() public DefaultBand: SpaceBand = 'Shared';
    @Input() public AllowedBands: readonly SpaceBand[] = ['Shared', 'Team'];

    @Output() public CreateMeetingRequested = new EventEmitter<NewSpaceMeetingDraft>();
    @Output() public OpenMeetingRequested = new EventEmitter<SpaceMeetingCardItem>();
    @Output() public OpenMeetingChatRequested = new EventEmitter<SpaceMeetingCardItem>();
    @Output() public OpenTaskRequested = new EventEmitter<string>();

    public Bundle: CommitteeSpaceBundle | null = null;
    public loading = false;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public showMotionForm = false;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public savingMotion = false;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public quickMotionTitle = '';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public quickMotionDescription = '';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public quickMotionMeetingId = '';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public motionError = '';  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    private loadedKey = '';

    public ngOnInit(): void {
        void this.loadIfNeeded();
    }

    public ngOnChanges(changes: SimpleChanges): void {
        if ('SpaceId' in changes || 'SpaceTypeCode' in changes) {
            void this.loadIfNeeded();
        }
    }

    public get latestGovernedMeeting(): CommitteeMeetingSummary | null {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return (this.Bundle?.meetings ?? []).find((m) => m.Governance != null || m.MinuteMJArtifactID != null) ?? null;
    }

    public completeSchedule(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.innerMeetingsTab?.completeSchedule?.();
        this.dataService.InvalidateCache(this.SpaceId);
        this.loadedKey = '';
        void this.loadIfNeeded();
    }

    public failSchedule(errorMessage: string): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.innerMeetingsTab?.failSchedule?.(errorMessage);
    }

    public toggleQuickMotion(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.showMotionForm = !this.showMotionForm;
        this.motionError = '';
        this.cdr.markForCheck();
    }

    public onOpenMinuteDoc(meeting: CommitteeMeetingSummary): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (!meeting.MinuteMJArtifactID) return;
        const req: SpaceArtifactOpenRequest = {
            artifactId: meeting.MinuteMJArtifactID,
            versionNumber: meeting.MinuteApprovedVersionNumber ?? undefined,
            canEdit: this.Bundle?.canManageGovernance ?? false,
            canShare: true,
            title: `Minutes — ${meeting.Name}`,
        };
        this.OpenArtifactRequested.emit(req);
        this.OpenArtifact?.(req);
        this.openArtifactInjected?.(req);
    }

    public async onSaveQuickMotion(): Promise<void> {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        if (!this.Bundle || !this.quickMotionTitle.trim() || this.savingMotion) return;
        this.savingMotion = true;
        this.motionError = '';
        this.cdr.markForCheck();
        try {
            const md = new Metadata();
            const motion = await md.GetEntityObject<mjBizAppsCommitteesMotionEntity>('Committees: Motions');
            motion.CommitteeID = this.Bundle.resolvedCommitteeId;
            if (this.quickMotionMeetingId) {
                motion.MeetingID = this.quickMotionMeetingId;
            }
            motion.Name = this.quickMotionTitle.trim();
            motion.Description = this.quickMotionDescription.trim() || null;
            motion.Sequence = (this.Bundle.motions.length || 0) + 1;
            motion.Result = 'Pending';
            const ok = await motion.Save();
            if (!ok) {
                throw new Error(motion.LatestResult?.CompleteMessage ?? 'Failed to save motion.');
            }
            this.quickMotionTitle = '';
            this.quickMotionDescription = '';
            this.showMotionForm = false;
            this.dataService.InvalidateCache();
            this.loadedKey = '';
            await this.loadIfNeeded();
        } catch (err) {
            this.motionError = err instanceof Error ? err.message : 'Failed to create motion.';
        } finally {
            this.savingMotion = false;
            this.cdr.markForCheck();
        }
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
