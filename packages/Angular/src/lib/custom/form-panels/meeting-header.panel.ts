import { Component, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RegisterClassEx } from '@memberjunction/global';
import { BaseFormPanel } from '@memberjunction/ng-base-forms';
import { UserInfoEngine } from '@memberjunction/core-entities';
import {
    MJMetricComponent,
    MJRowComponent,
    MJRowContentDirective,
    MJRowLeadingDirective,
    MJRowTrailingDirective,
    MJSurfaceComponent,
} from '@memberjunction/ui-primitives-core/angular';
import type { PrimitiveTone } from '@memberjunction/ui-primitives-core/core';
import { mjBizAppsCommitteesMeetingGovernanceEntity } from '@mj-biz-apps/committees-entities';

const SETTING_KEY = 'mj.form.meetingGovernances.headerCollapsed';

@RegisterClassEx(BaseFormPanel, {
    key: 'form-panel:MeetingGovernances:header',
    metadata: {
        entity: 'Committees: Meeting Governances',
        slot: 'header',
        sortKey: 10,
    },
})
@Component({
    selector: 'bizapps-meeting-header-panel',
    standalone: true,
    imports: [
        CommonModule,
        MJSurfaceComponent,
        MJRowComponent,
        MJRowLeadingDirective,
        MJRowContentDirective,
        MJRowTrailingDirective,
        MJMetricComponent,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (Governance; as governance) {
            <mj-surface Level="bare" [Frameless]="true" Padding="none">
                <div class="mj-entity-hero-header">
                    <mj-row class="mj-hero-top" Density="sm">
                        <div mjRowLeading class="mj-hero-avatar" aria-hidden="true">
                            <i class="fa-solid fa-calendar-check"></i>
                        </div>
                        <div mjRowContent>
                            <h1 class="mj-hero-title">{{ governance.Meeting || 'Meeting Governance' }}</h1>
                            <div class="mj-hero-subline">
                                <span>Committee: {{ governance.Committee || 'Committee' }}</span>
                                <span aria-hidden="true">•</span>
                                <span>Quorum: {{ QuorumSummaryLabel }}</span>
                            </div>
                        </div>
                        <div mjRowTrailing class="mj-hero-actions">
                            <button
                                type="button"
                                class="mj-hero-toggle-btn"
                                (click)="ToggleCollapsed()"
                                [title]="IsCollapsed ? 'Expand Header' : 'Collapse Header'"
                                [attr.aria-label]="IsCollapsed ? 'Expand Header' : 'Collapse Header'"
                                [attr.aria-expanded]="!IsCollapsed">
                                <i
                                    class="fa-solid"
                                    [class.fa-chevron-up]="!IsCollapsed"
                                    [class.fa-chevron-down]="IsCollapsed"
                                    aria-hidden="true"></i>
                            </button>
                        </div>
                    </mj-row>

                    @if (!IsCollapsed) {
                        <div class="mj-hero-metrics-row">
                            <mj-metric
                                class="mj-hero-metric"
                                Label="Governance ID"
                                [Value]="ShortGovernanceId"
                                Size="xs"
                                Density="xs"
                                Tone="neutral" />
                            <mj-metric
                                class="mj-hero-metric"
                                Label="Quorum Risk"
                                [Value]="governance.PredictedQuorumRiskBand || 'Unscored'"
                                Size="xs"
                                Density="xs"
                                [Tone]="QuorumRiskTone" />
                            <mj-metric
                                class="mj-hero-metric"
                                Label="Executive Session"
                                [Value]="governance.HasExecutiveSession ? 'Yes' : 'No'"
                                Size="xs"
                                Density="xs"
                                [Tone]="governance.HasExecutiveSession ? 'warning' : 'neutral'" />
                        </div>
                    }
                </div>
            </mj-surface>
        }
    `,
    styles: [`
        :host { display: block; width: 100%; }
        .mj-entity-hero-header {
            background: var(--mj-bg-surface-card);
            border-bottom: 1px solid var(--mj-border-default);
            padding: 16px 24px;
        }
        .mj-hero-top {
            --mj-row-min-height: auto;
            --mj-row-padding-block: var(--mj-space-0);
            --mj-row-padding-inline: var(--mj-space-0);
            --mj-row-gap: var(--mj-space-3-5, 14px);
        }
        .mj-hero-avatar {
            width: 44px; height: 44px; border-radius: 10px;
            display: flex; align-items: center; justify-content: center;
            font-size: 18px;
            background: var(--mj-brand-primary);
            color: var(--mj-text-inverse);
            flex-shrink: 0;
        }
        .mj-hero-title { font-size: 18px; font-weight: 800; color: var(--mj-text-primary); margin: 0; }
        .mj-hero-subline { font-size: 12.5px; color: var(--mj-text-secondary); margin-top: 2px; display: flex; flex-wrap: wrap; gap: 2px 8px; align-items: center; }
        .mj-hero-toggle-btn {
            background: none; border: 1px solid var(--mj-border-default);
            color: var(--mj-text-muted); border-radius: 6px;
            padding: 6px 10px; cursor: pointer;
        }
        .mj-hero-metrics-row {
            display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
            gap: 12px; margin-top: 14px; padding-top: 12px;
            border-top: 1px solid var(--mj-border-subtle);
        }
        .mj-hero-metric {
            --mj-metric-label-text: var(--mj-text-muted);
        }
    `]
})
export class MeetingHeaderPanel extends BaseFormPanel<mjBizAppsCommitteesMeetingGovernanceEntity> {
    public IsCollapsed = false;

    public ngOnInit(): void {
        const raw = UserInfoEngine.Instance?.GetSetting(SETTING_KEY);
        if (raw) this.IsCollapsed = raw === 'true';
    }

    public get Governance(): mjBizAppsCommitteesMeetingGovernanceEntity | null {
        return this.Record ?? null;
    }

    public get ShortGovernanceId(): string {
        const id = this.Record?.ID;
        return typeof id === 'string' && id.length > 0 ? id.substring(0, 8) : '';
    }

    public get QuorumSummaryLabel(): string {
        const g = this.Record;
        if (!g) return 'Pending';
        if (g.QuorumMet) return 'Met';
        return g.QuorumRequired != null ? `${g.QuorumRequired} required` : 'Pending';
    }

    public get QuorumRiskTone(): PrimitiveTone {
        const band = this.Record?.PredictedQuorumRiskBand;
        if (band === 'High') return 'error';
        if (band === 'Medium') return 'warning';
        if (band === 'Low') return 'success';
        return 'neutral';
    }

    public ToggleCollapsed(): void {
        this.IsCollapsed = !this.IsCollapsed;
        UserInfoEngine.Instance?.SetSettingDebounced(SETTING_KEY, String(this.IsCollapsed));
    }
}
