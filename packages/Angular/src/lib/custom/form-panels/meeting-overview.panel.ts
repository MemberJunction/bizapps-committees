import { Component, ChangeDetectionStrategy, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LogError, Metadata, RunView, type IMetadataProvider, type RunViewParams, type RunViewResult } from '@memberjunction/core';
import { EscapeSQLString, IsValidUUID, RegisterClassEx } from '@memberjunction/global';
import { BaseFormPanel, BaseFormsModule, type FormNavigationEvent } from '@memberjunction/ng-base-forms';
import {
    MJBadgeComponent,
    MJCardBodyDirective,
    MJCardComponent,
    MJCardHeaderDirective,
    MJIconComponent,
    MJRowComponent,
    MJRowContentDirective,
    MJRowLeadingDirective,
    MJRowTrailingDirective,
    MJSurfaceComponent,
} from '@memberjunction/ui-primitives-core/angular';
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

const ENTITY_AGENDA_ITEMS = 'MJ_BizApps_Tasks: Meeting Agenda Items';
const ENTITY_MEETINGS = 'MJ_BizApps_Tasks: Meetings';

function canReadEntity(provider: IMetadataProvider | null | undefined, entityName: string): boolean {
    if (!provider || typeof provider.EntityByName !== 'function') return false;
    const currentUser = provider.CurrentUser;
    if (!currentUser?.ID || !IsValidUUID(currentUser.ID)) return false;
    const info = provider.EntityByName(entityName);
    if (!info) return false;
    if (typeof info.GetUserPermisions === 'function') {
        return info.GetUserPermisions(currentUser)?.CanRead === true;
    }
    return false;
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
    imports: [
        CommonModule,
        BaseFormsModule,
        MJSurfaceComponent,
        MJCardComponent,
        MJCardHeaderDirective,
        MJCardBodyDirective,
        MJBadgeComponent,
        MJRowComponent,
        MJRowLeadingDirective,
        MJRowContentDirective,
        MJRowTrailingDirective,
        MJIconComponent,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <mj-surface Level="bare" [Frameless]="true" Padding="none">
            <div class="mj-meeting-overview-grid">
                <!-- Card 1: Agenda Topics -->
                <mj-card class="mj-overview-card" Level="base" Elevation="none" Padding="none" Gap="none">
                    <div mjCardHeader class="mj-card-header">
                        <div class="mj-card-title">
                            <i class="fa-solid fa-list-check mj-icon-primary" aria-hidden="true"></i>
                            Meeting Agenda
                        </div>
                        <mj-badge Tone="neutral" Variant="subtle" Size="xs" [Pill]="true">{{ AgendaItems.length }} Topics</mj-badge>
                    </div>
                    <div mjCardBody class="mj-card-body">
                        @if (ErrorMessage) {
                            <mj-row class="mj-overview-row" Density="xs" Tone="error" data-state="error">
                                <span mjRowLeading aria-hidden="true">
                                    <mj-icon Name="alert-triangle" Size="sm" Tone="error" [Decorative]="true" />
                                </span>
                                <span mjRowContent class="mj-empty-copy" role="alert">{{ ErrorMessage }}</span>
                            </mj-row>
                        } @else if (AgendaItems.length === 0) {
                            <mj-row class="mj-overview-row" Density="xs" Tone="neutral" data-state="empty">
                                <span mjRowLeading aria-hidden="true">
                                    <mj-icon Name="info" Size="sm" Tone="neutral" [Decorative]="true" />
                                </span>
                                <span mjRowContent class="mj-empty-copy">No agenda items published for this meeting.</span>
                            </mj-row>
                        } @else {
                            @for (item of AgendaItems; track item.ID) {
                                <mj-row
                                    class="mj-overview-row"
                                    Density="xs"
                                    [Interactive]="true"
                                    mjRecordLink
                                    [EntityName]="'MJ_BizApps_Tasks: Meeting Agenda Items'"
                                    [RecordID]="item.ID"
                                    [DisplayName]="item.Title || ''"
                                    [Provider]="ResolvedProvider"
                                    (Navigate)="OnNavigate($event)">
                                    <span mjRowContent class="mj-metric-label" [title]="item.Title || ''">{{ item.Sequence }}. {{ item.Title }}</span>
                                    <span mjRowTrailing>
                                        <mj-badge Tone="info" Variant="subtle" Size="xs">{{ item.DurationMinutes || 15 }}m</mj-badge>
                                    </span>
                                </mj-row>
                            }
                        }
                    </div>
                </mj-card>

                <!-- Card 2: Meeting Logistics -->
                <mj-card class="mj-overview-card" Level="base" Elevation="none" Padding="none" Gap="none">
                    <div mjCardHeader class="mj-card-header">
                        <div class="mj-card-title">
                            <i class="fa-solid fa-video mj-icon-success" aria-hidden="true"></i>
                            Meeting Logistics
                        </div>
                        <mj-badge Tone="neutral" Variant="subtle" Size="xs" [Pill]="true">Details</mj-badge>
                    </div>
                    <div mjCardBody class="mj-card-body">
                        <mj-row class="mj-overview-row" Density="xs">
                            <span mjRowContent class="mj-metric-label">Meeting Name</span>
                            <span mjRowTrailing class="mj-metric-val">{{ Meeting?.Name || Governance?.Meeting }}</span>
                        </mj-row>
                        <mj-row class="mj-overview-row" Density="xs">
                            <span mjRowContent class="mj-metric-label">Location Type</span>
                            <span mjRowTrailing>
                                <mj-badge Tone="success" Variant="subtle" Size="xs">{{ Meeting?.LocationType || 'Hybrid' }}</mj-badge>
                            </span>
                        </mj-row>
                        <mj-row class="mj-overview-row" Density="xs">
                            <span mjRowContent class="mj-metric-label">Time Zone</span>
                            <span mjRowTrailing class="mj-metric-val">{{ Meeting?.TimeZone || 'UTC' }}</span>
                        </mj-row>
                    </div>
                </mj-card>
            </div>
        </mj-surface>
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
            overflow: hidden;
        }
        .mj-card-header {
            padding: 10px 14px;
            background: var(--mj-bg-surface);
            border-bottom: 1px solid var(--mj-border-default);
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
        .mj-card-body {
            padding: 14px;
            gap: 10px;
        }
        .mj-overview-row {
            --mj-row-min-height: auto;
            --mj-row-padding-block: var(--mj-space-0-5);
            --mj-row-padding-inline: var(--mj-space-1);
            font-size: 12px;
            gap: 12px;
        }
        .mj-metric-label {
            color: var(--mj-text-secondary);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .mj-metric-val { font-weight: 600; color: var(--mj-text-primary); font-family: monospace; }
    `]
})
export class MeetingOverviewPanel extends BaseFormPanel<mjBizAppsCommitteesMeetingGovernanceEntity> implements OnInit {
    private readonly cdr = inject(ChangeDetectorRef);
    public AgendaItems: AgendaItemRow[] = [];
    public Meeting: TasksMeetingRow | null = null;
    public ErrorMessage: string | null = null;

    public get Governance(): mjBizAppsCommitteesMeetingGovernanceEntity | null {
        return this.Record ?? null;
    }

    public get ResolvedProvider(): IMetadataProvider {
        return this.FormComponent?.ProviderToUse ?? Metadata.Provider;
    }

    public ngOnInit(): void {
        void this.LoadDetails();
    }

    public OnNavigate(event: FormNavigationEvent): void {
        const form = this.FormComponent as BaseFormPanel<mjBizAppsCommitteesMeetingGovernanceEntity>['FormComponent'] | undefined;
        form?.OnFormNavigate(event);
    }

    private resetFailClosed(): void {
        this.AgendaItems = [];
        this.Meeting = null;
        this.ErrorMessage = null;
        this.cdr.markForCheck();
    }

    private async LoadDetails(): Promise<void> {
        const meetingId = this.Record?.MeetingID?.trim();
        if (!meetingId || !IsValidUUID(meetingId)) {
            this.resetFailClosed();
            return;
        }

        const provider = this.ResolvedProvider;
        const currentUser = provider?.CurrentUser;
        if (!currentUser?.ID || !IsValidUUID(currentUser.ID)) {
            this.resetFailClosed();
            return;
        }

        const canReadAgenda = canReadEntity(provider, ENTITY_AGENDA_ITEMS);
        const canReadMeetings = canReadEntity(provider, ENTITY_MEETINGS);
        if (!canReadAgenda && !canReadMeetings) {
            this.resetFailClosed();
            return;
        }

        this.ErrorMessage = null;
        const escapedMeetingId = EscapeSQLString(meetingId);
        const queries: RunViewParams[] = [];
        let agendaQueryIdx = -1;
        let meetingQueryIdx = -1;

        if (canReadAgenda) {
            agendaQueryIdx = queries.length;
            queries.push({
                EntityName: ENTITY_AGENDA_ITEMS,
                ExtraFilter: `MeetingID = '${escapedMeetingId}'`,
                Fields: ['ID', 'Title', 'Sequence', 'DurationMinutes'],
                OrderBy: 'Sequence ASC',
                MaxRows: 20,
                ResultType: 'simple',
            });
        }
        if (canReadMeetings) {
            meetingQueryIdx = queries.length;
            queries.push({
                EntityName: ENTITY_MEETINGS,
                ExtraFilter: `ID = '${escapedMeetingId}'`,
                Fields: ['ID', 'Name', 'LocationType', 'TimeZone'],
                MaxRows: 1,
                ResultType: 'simple',
            });
        }

        try {
            const rv = RunView.FromMetadataProvider(provider);
            const results = await rv.RunViews(queries);
            const agendaRes = agendaQueryIdx >= 0
                ? (results[agendaQueryIdx] as RunViewResult<AgendaItemRow> | undefined)
                : undefined;
            const meetingRes = meetingQueryIdx >= 0
                ? (results[meetingQueryIdx] as RunViewResult<TasksMeetingRow> | undefined)
                : undefined;

            if ((agendaQueryIdx >= 0 && !agendaRes?.Success) || (meetingQueryIdx >= 0 && !meetingRes?.Success)) {
                const msg =
                    (agendaQueryIdx >= 0 && !agendaRes?.Success ? agendaRes?.ErrorMessage : undefined) ||
                    (meetingQueryIdx >= 0 && !meetingRes?.Success ? meetingRes?.ErrorMessage : undefined) ||
                    'Failed to load meeting overview details.';
                LogError('MeetingOverviewPanel.LoadDetails', undefined, msg);
                this.AgendaItems = [];
                this.Meeting = null;
                this.ErrorMessage = msg;
                this.cdr.markForCheck();
                return;
            }

            this.AgendaItems = agendaRes?.Results ?? [];
            this.Meeting = meetingRes?.Results?.[0] ?? null;
            this.cdr.markForCheck();
        } catch (e) {
            const err = e instanceof Error ? e : new Error(String(e));
            LogError('MeetingOverviewPanel.LoadDetails', undefined, err);
            this.AgendaItems = [];
            this.Meeting = null;
            this.ErrorMessage = err.message;
            this.cdr.markForCheck();
        }
    }
}
