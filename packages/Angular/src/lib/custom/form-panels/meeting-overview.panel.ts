import { Component, ChangeDetectionStrategy, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RunView } from '@memberjunction/core';
import { RegisterClassEx } from '@memberjunction/global';
import { BaseFormPanel, BaseFormsModule } from '@memberjunction/ng-base-forms';
import { mjBizAppsCommitteesMeetingGovernanceEntity } from '@mj-biz-apps/committees-entities';

interface AgendaItemRow {
    ID: string;
    Title: string;
    Sequence: number;
    DurationMinutes: number | null;
}

interface TasksMeetingRow {
    ID: string;
    Name: string;
    LocationType: string | null;
    TimeZone: string | null;
}

@RegisterClassEx(BaseFormPanel, {
    key: 'form-panel:MeetingGovernances:overview',
    metadata: {
        entity: 'Committees: Meeting Governances',
        slot: 'before-fields',
        sortKey: 10,
    },
})
@Component({
    selector: 'bizapps-meeting-overview-panel',
    standalone: true,
    imports: [CommonModule, BaseFormsModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="mj-meeting-overview-grid">
            <!-- Card 1: Agenda Topics -->
            <div class="mj-overview-card">
                <div class="mj-card-header">
                    <div class="mj-card-title"><i class="fa-solid fa-list-check mj-icon-primary"></i> Meeting Agenda</div>
                    <span class="mj-card-badge">{{ AgendaItems.length }} Topics</span>
                </div>
                <div class="mj-card-body">
                    @if (AgendaItems.length === 0) {
                        <span class="mj-empty-copy">No agenda items published for this meeting.</span>
                    } @else {
                        @for (item of AgendaItems; track item.ID) {
                            <div
                                class="mj-metric-row"
                                mjRecordLink
                                [EntityName]="'MJ_BizApps_Tasks: Meeting Agenda Items'"
                                [RecordID]="item.ID"
                                [DisplayName]="item.Title || ''"
                                (Navigate)="FormComponent.OnFormNavigate($event)">
                                <span class="mj-metric-label" [title]="item.Title || ''">{{ item.Sequence }}. {{ item.Title }}</span>
                                <span class="mj-pill mj-pill-blue">{{ item.DurationMinutes || 15 }}m</span>
                            </div>
                        }
                    }
                </div>
            </div>

            <!-- Card 2: Meeting Logistics -->
            <div class="mj-overview-card">
                <div class="mj-card-header">
                    <div class="mj-card-title"><i class="fa-solid fa-video mj-icon-success"></i> Meeting Logistics</div>
                    <span class="mj-card-badge">Details</span>
                </div>
                <div class="mj-card-body">
                    <div class="mj-metric-row">
                        <span class="mj-metric-label">Meeting Name</span>
                        <span class="mj-metric-val">{{ Meeting?.Name || Governance?.Meeting }}</span>
                    </div>
                    <div class="mj-metric-row">
                        <span class="mj-metric-label">Location Type</span>
                        <span class="mj-pill mj-pill-green">{{ Meeting?.LocationType || 'Hybrid' }}</span>
                    </div>
                    <div class="mj-metric-row">
                        <span class="mj-metric-label">Time Zone</span>
                        <span class="mj-metric-val">{{ Meeting?.TimeZone || 'UTC' }}</span>
                    </div>
                </div>
            </div>
        </div>
    `,
    styles: [`
        :host { display: block; width: 100%; margin-bottom: 20px; }
        .mj-meeting-overview-grid {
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
            gap: 12px;
        }
        .mj-metric-label {
            color: var(--mj-text-secondary);
            flex: 1;
            min-width: 0;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .mj-metric-val { font-weight: 600; color: var(--mj-text-primary); font-family: monospace; }
        .mj-pill { font-size: 10.5px; font-weight: 700; padding: 2px 6px; border-radius: 4px; flex-shrink: 0; }
        .mj-pill-green { background: var(--mj-status-success-bg); color: var(--mj-status-success-text); }
        .mj-pill-blue { background: var(--mj-status-info-bg); color: var(--mj-status-info-text); }
    `]
})
export class MeetingOverviewPanel extends BaseFormPanel<mjBizAppsCommitteesMeetingGovernanceEntity> implements OnInit {
    private cdr = inject(ChangeDetectorRef);
    public AgendaItems: AgendaItemRow[] = [];
    public Meeting: TasksMeetingRow | null = null;

    public get Governance(): mjBizAppsCommitteesMeetingGovernanceEntity | null {
        return this.Record;
    }

    public ngOnInit(): void {
        void this.LoadDetails();
    }

    private async LoadDetails(): Promise<void> {
        if (!this.Record?.MeetingID) return;
        try {
            const rv = new RunView();
            const [agendaRes, meetingRes] = await rv.RunViews([
                {
                    EntityName: 'MJ_BizApps_Tasks: Meeting Agenda Items',
                    ExtraFilter: `MeetingID = '${this.Record.MeetingID}'`,
                    Fields: ['ID', 'Title', 'Sequence', 'DurationMinutes'],
                    OrderBy: 'Sequence ASC',
                    MaxRows: 20,
                    ResultType: 'simple'
                },
                {
                    EntityName: 'MJ_BizApps_Tasks: Meetings',
                    ExtraFilter: `ID = '${this.Record.MeetingID}'`,
                    Fields: ['ID', 'Name', 'LocationType', 'TimeZone'],
                    MaxRows: 1,
                    ResultType: 'simple'
                }
            ]);
            if (agendaRes?.Success && agendaRes.Results) {
                this.AgendaItems = agendaRes.Results as AgendaItemRow[];
            }
            if (meetingRes?.Success && meetingRes.Results && meetingRes.Results.length > 0) {
                this.Meeting = (meetingRes.Results as TasksMeetingRow[])[0];
            }
            this.cdr.markForCheck();
        } catch (e) {
            console.error('Failed to load meeting overview details:', e);
        }
    }
}
