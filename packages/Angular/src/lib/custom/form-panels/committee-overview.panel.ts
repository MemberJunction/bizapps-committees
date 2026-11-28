import { Component, ChangeDetectionStrategy, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Metadata, RunView } from '@memberjunction/core';
import { RegisterClassEx } from '@memberjunction/global';
import { BaseFormPanel, BaseFormsModule } from '@memberjunction/ng-base-forms';
import { mjBizAppsCommitteesCommitteeEntity } from '@mj-biz-apps/committees-entities';

interface MeetingLinkRow {
    MeetingID: string;
}

interface MeetingRow {
    ID: string;
    Name: string;
    StartsAt: string;
    LocationType: string | null;
}

@RegisterClassEx(BaseFormPanel, {
    key: 'form-panel:Committees:overview',
    metadata: {
        entity: 'Committees: Committees',
        slot: 'before-fields',
        sortKey: 10,
    },
})
@Component({
    selector: 'bizapps-committee-overview-panel',
    standalone: true,
    imports: [CommonModule, BaseFormsModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="mj-committee-overview-grid">
            <!-- Card 1: Upcoming Meetings -->
            <div class="mj-overview-card">
                <div class="mj-card-header">
                    <div class="mj-card-title"><i class="fa-solid fa-calendar-days mj-icon-primary"></i> Scheduled Meetings</div>
                    <span class="mj-card-badge">{{ Meetings.length }} Sessions</span>
                </div>
                <div class="mj-card-body">
                    @if (Meetings.length === 0) {
                        <span class="mj-empty-copy">No upcoming meetings scheduled.</span>
                    } @else {
                        @for (m of Meetings; track m.ID) {
                            <div
                                class="mj-metric-row"
                                mjRecordLink
                                [EntityName]="'MJ_BizApps_Tasks: Meetings'"
                                [RecordID]="m.ID"
                                [DisplayName]="m.Name"
                                (Navigate)="FormComponent.OnFormNavigate($event)">
                                <span class="mj-metric-label">{{ m.Name }}</span>
                                <span class="mj-pill mj-pill-blue">{{ m.LocationType || 'Hybrid' }}</span>
                            </div>
                        }
                    }
                </div>
            </div>

            <!-- Card 2: Committee Governance -->
            <div class="mj-overview-card">
                <div class="mj-card-header">
                    <div class="mj-card-title"><i class="fa-solid fa-scale-balanced mj-icon-success"></i> Committee Charter</div>
                    <span class="mj-card-badge">Charter</span>
                </div>
                <div class="mj-card-body">
                    <div class="mj-metric-row">
                        <span class="mj-metric-label">Committee Name</span>
                        <span class="mj-metric-val">{{ Committee?.Name }}</span>
                    </div>
                    <div class="mj-metric-row">
                        <span class="mj-metric-label">Quorum Status</span>
                        <span class="mj-pill mj-pill-green">{{ Committee?.Status || 'Active' }}</span>
                    </div>
                </div>
            </div>
        </div>
    `,
    styles: [`
        :host { display: block; width: 100%; margin-bottom: 20px; }
        .mj-committee-overview-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
            gap: 16px;
        }
        .mj-overview-card {
            background: var(--mj-bg-surface-card);
            border: 1px solid var(--mj-border-default);
            border-radius: 10px;
            display: flex;
            flex-direction: column;
            overflow: hidden;
        }
        .mj-card-header {
            padding: 10px 14px;
            background: var(--mj-bg-surface);
            border-bottom: 1px solid var(--mj-border-default);
            display: flex;
            align-items: center;
            justify-content: space-between;
        }
        .mj-card-title {
            font-size: 12.5px;
            font-weight: 700;
            color: var(--mj-text-primary);
            display: flex;
            align-items: center;
            gap: 8px;
        }
        .mj-icon-primary { color: var(--mj-brand-primary); }
        .mj-icon-success { color: var(--mj-status-success); }
        .mj-empty-copy { font-size: 12px; color: var(--mj-text-muted); }
        .mj-card-badge {
            font-size: 11px;
            padding: 2px 7px;
            border-radius: 9999px;
            background: var(--mj-bg-surface-elevated);
            color: var(--mj-text-secondary);
            border: 1px solid var(--mj-border-default);
        }
        .mj-card-body {
            padding: 14px;
            display: flex;
            flex-direction: column;
            gap: 10px;
        }
        .mj-metric-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            font-size: 12px;
        }
        .mj-metric-label { color: var(--mj-text-secondary); }
        .mj-metric-val { font-weight: 600; color: var(--mj-text-primary); font-family: monospace; }
        .mj-pill { font-size: 10.5px; font-weight: 700; padding: 2px 6px; border-radius: 4px; }
        .mj-pill-green { background: var(--mj-status-success-bg); color: var(--mj-status-success-text); }
        .mj-pill-blue { background: var(--mj-status-info-bg); color: var(--mj-status-info-text); }
    `]
})
export class CommitteeOverviewPanel extends BaseFormPanel<mjBizAppsCommitteesCommitteeEntity> implements OnInit {
    private cdr = inject(ChangeDetectorRef);
    public Meetings: MeetingRow[] = [];

    public get Committee(): mjBizAppsCommitteesCommitteeEntity | null {
        return this.Record;
    }

    public ngOnInit(): void {
        void this.LoadUpcomingMeetings();
    }

    private async LoadUpcomingMeetings(): Promise<void> {
        if (!this.Record?.ID) return;
        try {
            const committeesEntityId = new Metadata().EntityByName('Committees: Committees')?.ID;
            if (!committeesEntityId) return;
            const rv = new RunView();
            const linkRes = await rv.RunView<MeetingLinkRow>({
                EntityName: 'MJ_BizApps_Tasks: Meeting Links',
                ExtraFilter: `EntityID = '${committeesEntityId}' AND RecordID = '${this.Record.ID}'`,
                Fields: ['MeetingID'],
                MaxRows: 25,
                ResultType: 'simple'
            });
            const meetingIds = linkRes.Success
                ? [...new Set((linkRes.Results ?? []).map((r) => r.MeetingID).filter(Boolean))]
                : [];
            if (meetingIds.length === 0) {
                this.Meetings = [];
                this.cdr.markForCheck();
                return;
            }
            const res = await rv.RunView<MeetingRow>({
                EntityName: 'MJ_BizApps_Tasks: Meetings',
                ExtraFilter: `ID IN (${meetingIds.map((id) => `'${id}'`).join(',')})`,
                Fields: ['ID', 'Name', 'StartsAt', 'LocationType'],
                OrderBy: 'StartsAt DESC',
                MaxRows: 10,
                ResultType: 'simple'
            });
            if (res.Success && res.Results) {
                this.Meetings = res.Results;
                this.cdr.markForCheck();
            }
        } catch (e) {
            console.error('Failed to load committee meetings:', e);
        }
    }
}
