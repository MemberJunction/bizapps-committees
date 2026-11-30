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
import { mjBizAppsCommitteesCommitteeEntity } from '@mj-biz-apps/committees-entities';

const SETTING_KEY = 'mj.form.committees.headerCollapsed';

@RegisterClassEx(BaseFormPanel, {
    key: 'form-panel:Committees:header',
    metadata: {
        entity: 'Committees: Committees',
        slot: 'header',
        sortKey: 10,
    },
})
@Component({
    selector: 'bizapps-committee-header-panel',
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
        @if (Committee; as committee) {
            <mj-surface Level="bare" [Frameless]="true" Padding="none">
                <div class="mj-entity-hero-header">
                    <mj-row class="mj-hero-top" Density="sm">
                        <div mjRowLeading class="mj-hero-avatar" aria-hidden="true">
                            <i class="fa-solid fa-landmark"></i>
                        </div>
                        <div mjRowContent>
                            <h1 class="mj-hero-title">{{ committee.Name || 'Governance Committee' }}</h1>
                            <div class="mj-hero-subline">
                                @if (committee.Description) {
                                    <span>{{ committee.Description }}</span>
                                }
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
                                Label="Committee ID"
                                [Value]="ShortCommitteeId"
                                Size="xs"
                                Density="xs"
                                Tone="neutral" />
                            <mj-metric
                                class="mj-hero-metric mj-hero-metric-accent"
                                Label="Governance Body"
                                Value="Board Committee"
                                Size="xs"
                                Density="xs"
                                Tone="neutral" />
                        </div>
                    }
                </div>
            </mj-surface>
        }
    `,
    styles: [`
        :host { display: block; width: 100%; }
        .mj-entity-hero-header {
            background: linear-gradient(180deg, var(--mj-bg-surface) 0%, var(--mj-bg-surface-card) 100%);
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
            font-size: 18px; color: var(--mj-brand-on-primary); flex-shrink: 0;
            background: linear-gradient(135deg, var(--mj-brand-primary), var(--mj-brand-primary-hover));
        }
        .mj-hero-title { font-size: 18px; font-weight: 800; color: var(--mj-text-primary); margin: 0; }
        .mj-hero-subline { font-size: 12.5px; color: var(--mj-text-secondary); margin-top: 2px; }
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
        .mj-hero-metric-accent {
            --mj-metric-text: var(--mj-brand-primary);
        }
    `]
})
export class CommitteeHeaderPanel extends BaseFormPanel<mjBizAppsCommitteesCommitteeEntity> {
    public IsCollapsed = false;

    public ngOnInit(): void {
        const raw = UserInfoEngine.Instance?.GetSetting(SETTING_KEY);
        if (raw) this.IsCollapsed = raw === 'true';
    }

    public get Committee(): mjBizAppsCommitteesCommitteeEntity | null {
        return this.Record ?? null;
    }

    public get ShortCommitteeId(): string {
        const id = this.Record?.ID;
        return typeof id === 'string' && id.length > 0 ? id.substring(0, 8) : '';
    }

    public ToggleCollapsed(): void {
        this.IsCollapsed = !this.IsCollapsed;
        UserInfoEngine.Instance?.SetSettingDebounced(SETTING_KEY, String(this.IsCollapsed));
    }
}
