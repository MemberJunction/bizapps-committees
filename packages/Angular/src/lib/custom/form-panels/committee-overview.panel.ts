import { Component, ChangeDetectionStrategy, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LogError, Metadata, RunView, type IMetadataProvider, type RunViewResult } from '@memberjunction/core';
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
import type { PrimitiveTone } from '@memberjunction/ui-primitives-core/core';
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

const ENTITY_COMMITTEES = 'Committees: Committees';
const ENTITY_MEETING_LINKS = 'MJ_BizApps_Tasks: Meeting Links';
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
            <div class="mj-committee-overview-grid">
                <!-- Card 1: Upcoming Meetings -->
                <mj-card class="mj-overview-card" Level="base" Elevation="none" Padding="none" Gap="none">
                    <div mjCardHeader class="mj-card-header">
                        <div class="mj-card-title">
                            <i class="fa-solid fa-calendar-days mj-icon-primary" aria-hidden="true"></i>
                            Scheduled Meetings
                        </div>
                        <mj-badge Tone="neutral" Variant="subtle" Size="xs" [Pill]="true">{{ Meetings.length }} Sessions</mj-badge>
                    </div>
                    <div mjCardBody class="mj-card-body">
                        @if (ErrorMessage) {
                            <mj-row class="mj-overview-row" Density="xs" Tone="error" data-state="error">
                                <span mjRowLeading aria-hidden="true">
                                    <mj-icon Name="alert-triangle" Size="sm" Tone="error" [Decorative]="true" />
                                </span>
                                <span mjRowContent class="mj-empty-copy" role="alert">{{ ErrorMessage }}</span>
                            </mj-row>
                        } @else if (Meetings.length === 0) {
                            <mj-row class="mj-overview-row" Density="xs" Tone="neutral" data-state="empty">
                                <span mjRowLeading aria-hidden="true">
                                    <mj-icon Name="info" Size="sm" Tone="neutral" [Decorative]="true" />
                                </span>
                                <span mjRowContent class="mj-empty-copy">No upcoming meetings scheduled.</span>
                            </mj-row>
                        } @else {
                            @for (m of Meetings; track m.ID) {
                                <mj-row
                                    class="mj-overview-row"
                                    Density="xs"
                                    [Interactive]="true"
                                    mjRecordLink
                                    [EntityName]="'MJ_BizApps_Tasks: Meetings'"
                                    [RecordID]="m.ID"
                                    [DisplayName]="m.Name"
                                    [Provider]="ResolvedProvider"
                                    (Navigate)="OnNavigate($event)">
                                    <span mjRowContent class="mj-metric-label" [title]="m.Name">{{ m.Name }}</span>
                                    <span mjRowTrailing>
                                        <mj-badge Tone="info" Variant="subtle" Size="xs">{{ m.LocationType || 'Hybrid' }}</mj-badge>
                                    </span>
                                </mj-row>
                            }
                        }
                    </div>
                </mj-card>

                <!-- Card 2: Committee Governance -->
                <mj-card class="mj-overview-card" Level="base" Elevation="none" Padding="none" Gap="none">
                    <div mjCardHeader class="mj-card-header">
                        <div class="mj-card-title">
                            <i class="fa-solid fa-scale-balanced mj-icon-success" aria-hidden="true"></i>
                            Committee Charter
                        </div>
                        <mj-badge Tone="neutral" Variant="subtle" Size="xs" [Pill]="true">Charter</mj-badge>
                    </div>
                    <div mjCardBody class="mj-card-body">
                        <mj-row class="mj-overview-row" Density="xs">
                            <span mjRowContent class="mj-metric-label">Committee Name</span>
                            <span mjRowTrailing class="mj-metric-val">{{ Committee?.Name }}</span>
                        </mj-row>
                        <mj-row class="mj-overview-row" Density="xs">
                            <span mjRowContent class="mj-metric-label">Quorum Status</span>
                            <span mjRowTrailing>
                                <mj-badge [Tone]="CommitteeStatusTone" Variant="subtle" Size="xs">{{ Committee?.Status || 'Active' }}</mj-badge>
                            </span>
                        </mj-row>
                    </div>
                </mj-card>
            </div>
        </mj-surface>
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
        }
        .mj-metric-label { color: var(--mj-text-secondary); }
        .mj-metric-val { font-weight: 600; color: var(--mj-text-primary); font-family: monospace; }
    `]
})
export class CommitteeOverviewPanel extends BaseFormPanel<mjBizAppsCommitteesCommitteeEntity> implements OnInit {
    private readonly cdr = inject(ChangeDetectorRef);
    public Meetings: MeetingRow[] = [];
    public ErrorMessage: string | null = null;

    public get Committee(): mjBizAppsCommitteesCommitteeEntity | null {
        return this.Record ?? null;
    }

    public get ResolvedProvider(): IMetadataProvider {
        return this.FormComponent?.ProviderToUse ?? Metadata.Provider;
    }

    public get CommitteeStatusTone(): PrimitiveTone {
        const status = this.Record?.Status;
        if (status === 'Dissolved') return 'error';
        if (status === 'Inactive') return 'warning';
        return 'success';
    }

    public ngOnInit(): void {
        void this.LoadUpcomingMeetings();
    }

    public OnNavigate(event: FormNavigationEvent): void {
        const form = this.FormComponent as BaseFormPanel<mjBizAppsCommitteesCommitteeEntity>['FormComponent'] | undefined;
        form?.OnFormNavigate(event);
    }

    private resetFailClosed(): void {
        this.Meetings = [];
        this.ErrorMessage = null;
        this.cdr.markForCheck();
    }

    private async LoadUpcomingMeetings(): Promise<void> {
        const committeeId = this.Record?.ID?.trim();
        if (!committeeId || !IsValidUUID(committeeId)) {
            this.resetFailClosed();
            return;
        }

        const provider = this.ResolvedProvider;
        const currentUser = provider?.CurrentUser;
        if (!currentUser?.ID || !IsValidUUID(currentUser.ID)) {
            this.resetFailClosed();
            return;
        }

        const committeesEntityId = provider.EntityByName(ENTITY_COMMITTEES)?.ID?.trim();
        if (!committeesEntityId || !IsValidUUID(committeesEntityId)) {
            this.resetFailClosed();
            return;
        }

        if (!canReadEntity(provider, ENTITY_MEETING_LINKS) || !canReadEntity(provider, ENTITY_MEETINGS)) {
            this.resetFailClosed();
            return;
        }

        this.ErrorMessage = null;
        try {
            const rv = RunView.FromMetadataProvider(provider);
            const [linkRes] = (await rv.RunViews([
                {
                    EntityName: ENTITY_MEETING_LINKS,
                    ExtraFilter: `EntityID = '${EscapeSQLString(committeesEntityId)}' AND RecordID = '${EscapeSQLString(committeeId)}'`,
                    Fields: ['MeetingID'],
                    MaxRows: 25,
                    ResultType: 'simple',
                },
            ])) as [RunViewResult<MeetingLinkRow> | undefined];

            if (!linkRes?.Success) {
                const msg = linkRes?.ErrorMessage || 'Failed to load committee meeting links.';
                LogError('CommitteeOverviewPanel.LoadUpcomingMeetings', undefined, msg);
                this.Meetings = [];
                this.ErrorMessage = msg;
                this.cdr.markForCheck();
                return;
            }

            const meetingIds = [
                ...new Set(
                    (linkRes.Results ?? [])
                        .map((r) => r.MeetingID?.trim())
                        .filter((id): id is string => Boolean(id) && IsValidUUID(id)),
                ),
            ];

            if (meetingIds.length === 0) {
                this.Meetings = [];
                this.cdr.markForCheck();
                return;
            }

            const [meetingsRes] = (await rv.RunViews([
                {
                    EntityName: ENTITY_MEETINGS,
                    ExtraFilter: `ID IN (${meetingIds.map((id) => `'${EscapeSQLString(id)}'`).join(',')})`,
                    Fields: ['ID', 'Name', 'StartsAt', 'LocationType'],
                    OrderBy: 'StartsAt DESC',
                    MaxRows: 10,
                    ResultType: 'simple',
                },
            ])) as [RunViewResult<MeetingRow> | undefined];

            if (!meetingsRes?.Success) {
                const msg = meetingsRes?.ErrorMessage || 'Failed to load committee meetings.';
                LogError('CommitteeOverviewPanel.LoadUpcomingMeetings', undefined, msg);
                this.Meetings = [];
                this.ErrorMessage = msg;
                this.cdr.markForCheck();
                return;
            }

            this.Meetings = meetingsRes.Results ?? [];
            this.cdr.markForCheck();
        } catch (e) {
            const err = e instanceof Error ? e : new Error(String(e));
            LogError('CommitteeOverviewPanel.LoadUpcomingMeetings', undefined, err);
            this.Meetings = [];
            this.ErrorMessage = err.message;
            this.cdr.markForCheck();
        }
    }
}
