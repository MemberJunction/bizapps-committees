import { Component, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RegisterClassEx } from '@memberjunction/global';
import { BaseFormPanel } from '@memberjunction/ng-base-forms';
import { UserInfoEngine } from '@memberjunction/core-entities';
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
    imports: [CommonModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (Governance) {
            <div class="mj-entity-hero-header">
                <div class="mj-hero-top">
                    <div class="mj-hero-identity">
                        <div class="mj-hero-avatar">
                            <i class="fa-solid fa-calendar-check"></i>
                        </div>
                        <div>
                            <h1 class="mj-hero-title">{{ Governance.Meeting || 'Meeting Governance' }}</h1>
                            <div class="mj-hero-subline">
                                <span>Committee: {{ Governance.Committee || 'Committee' }}</span>
                                <span>•</span>
                                <span>Quorum: {{ Governance.QuorumMet ? 'Met' : (Governance.QuorumRequired != null ? Governance.QuorumRequired + ' required' : 'Pending') }}</span>
                            </div>
                        </div>
                    </div>
                    <div class="mj-hero-actions">
                        <button type="button" class="mj-hero-toggle-btn" (click)="ToggleCollapsed()" [title]="IsCollapsed ? 'Expand Header' : 'Collapse Header'">
                            <i class="fa-solid" [class.fa-chevron-up]="!IsCollapsed" [class.fa-chevron-down]="IsCollapsed"></i>
                        </button>
                    </div>
                </div>

                @if (!IsCollapsed) {
                    <div class="mj-hero-metrics-row">
                        <div class="mj-hero-metric">
                            <span class="mj-hero-metric-label">Governance ID</span>
                            <span class="mj-hero-metric-val">{{ Governance.ID.substring(0, 8) }}</span>
                        </div>
                        <div class="mj-hero-metric">
                            <span class="mj-hero-metric-label">Quorum Risk</span>
                            <span class="mj-hero-metric-val">{{ Governance.PredictedQuorumRiskBand || 'Unscored' }}</span>
                        </div>
                        <div class="mj-hero-metric">
                            <span class="mj-hero-metric-label">Executive Session</span>
                            <span class="mj-hero-metric-val">{{ Governance.HasExecutiveSession ? 'Yes' : 'No' }}</span>
                        </div>
                    </div>
                }
            </div>
        }
    `,
    styles: [`
        :host { display: block; width: 100%; }
        .mj-entity-hero-header {
            background: var(--mj-bg-surface-card);
            border-bottom: 1px solid var(--mj-border-default);
            padding: 16px 24px;
        }
        .mj-hero-top { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
        .mj-hero-identity { display: flex; align-items: center; gap: 14px; }
        .mj-hero-avatar {
            width: 44px; height: 44px; border-radius: 10px;
            display: flex; align-items: center; justify-content: center;
            font-size: 18px;
            background: var(--mj-brand-primary);
            color: var(--mj-text-inverse);
            flex-shrink: 0;
        }
        .mj-hero-title { font-size: 18px; font-weight: 800; color: var(--mj-text-primary); }
        .mj-hero-subline { font-size: 12.5px; color: var(--mj-text-secondary); margin-top: 2px; display: flex; gap: 8px; align-items: center; }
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
        .mj-hero-metric { display: flex; flex-direction: column; gap: 2px; }
        .mj-hero-metric-label { font-size: 10.5px; font-weight: 700; color: var(--mj-text-muted); text-transform: uppercase; }
        .mj-hero-metric-val { font-size: 14px; font-weight: 700; color: var(--mj-text-primary); font-family: monospace; }
    `]
})
export class MeetingHeaderPanel extends BaseFormPanel<mjBizAppsCommitteesMeetingGovernanceEntity> {
    public IsCollapsed = false;

    public ngOnInit(): void {
        const raw = UserInfoEngine.Instance.GetSetting(SETTING_KEY);
        if (raw) this.IsCollapsed = raw === 'true';
    }

    public get Governance(): mjBizAppsCommitteesMeetingGovernanceEntity | null {
        return this.Record;
    }

    public ToggleCollapsed(): void {
        this.IsCollapsed = !this.IsCollapsed;
        UserInfoEngine.Instance.SetSettingDebounced(SETTING_KEY, String(this.IsCollapsed));
    }
}
