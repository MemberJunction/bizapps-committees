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
import { CollabSpaceWorkWorkspaceComponent } from '@mj-biz-apps/collaboration-ng';
import { BaseSpaceTab, type SpaceBand } from '@mj-biz-apps/collaboration-ng-widgets';
import type { TaskViewMode } from '@mj-biz-apps/tasks-ng';
import type { TaskSummaryTile, TaskWbsGroup } from '@mj-biz-apps/tasks-ng-widgets';
import {
    CommitteeSpaceDataService,
    type CommitteeSpaceBundle,
} from '../../services/committee-space-data.service';

/**
 * Tab 5 (`work`): Thin containment wrapper around Collaboration's `<mjc-space-work-workspace>`
 * (Client Portal `ClientInitiativesWorkTabComponent` pattern) delivering WBS, List, Kanban,
 * and Gantt views for Committee Action Items out of the box.
 */
@RegisterClass(BaseSpaceTab, 'committee:work')
@Component({
    selector: 'committees-work-tab',
    standalone: true,
    imports: [CommonModule, CollabSpaceWorkWorkspaceComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <section class="cc-work-shell" aria-label="Committee Action Items Workspace">
            @if (loading && !Bundle) {
                <div class="cc-work-loading" role="status">
                    <i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>
                    <span>Loading committee action items...</span>
                </div>
            } @else {
                <mjc-space-work-workspace
                    [SpaceId]="SpaceId"
                    [SubSpaceGroups]="taskGroups"
                    [TaskBands]="Bundle?.taskBands ?? {}"
                    [CanSeeTeamSide]="effectiveCanSeeTeamSide"
                    [ReadOnly]="!canMutateWork"
                    [PreferenceKey]="PreferenceKey"
                    [AllowedViewModes]="allowedViewModes"
                    [LeadingSummaryTiles]="leadingSummaryTiles"
                    EmptyTitle="No action items yet"
                    EmptyMessage="Action items created from committee meetings or tasks will appear here across WBS, List, Kanban, and Gantt views."
                    (AfterStatusChange)="onWorkMutated()"
                    (AfterKanbanStatusChange)="onWorkMutated()"
                    (AfterTaskSaved)="onWorkMutated()"
                    (TaskMutated)="onWorkMutated()"
                />
            }
        </section>
    `,
    styles: [`
        :host {
            display: block;
        }
        .cc-work-shell {
            display: flex;
            flex-direction: column;
            gap: 14px;
            padding: 16px 20px 28px;
        }
        .cc-work-loading {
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
    `],
})
export class CommitteeWorkTabComponent extends BaseSpaceTab implements OnInit, OnChanges {
    private readonly dataService = inject(CommitteeSpaceDataService);
    private readonly cdr = inject(ChangeDetectorRef);

    public readonly PreferenceKey = 'Committees.SpaceWork.ViewMode';
    public readonly allowedViewModes: TaskViewMode[] = ['wbs', 'list', 'kanban', 'gantt'];  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility

    @Input() public CanSeeTeamSide = false;
    @Input() public DefaultBand: SpaceBand = 'Shared';

    public Bundle: CommitteeSpaceBundle | null = null;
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
        return Boolean(this.CanSeeTeamSide || this.Bundle?.canSeeTeamSide);
    }

    public get canMutateWork(): boolean {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return Boolean(this.Bundle?.canManageGovernance);
    }

    public get taskGroups(): readonly TaskWbsGroup[] {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        return this.Bundle?.taskGroups ?? [];
    }

    public get leadingSummaryTiles(): readonly TaskSummaryTile[] {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        const tasks = this.Bundle?.tasks ?? [];
        const overdue = tasks.filter(
            (t) => t.DueAt != null && new Date(t.DueAt) < new Date() && t.Status !== 'Completed'
        ).length;
        return [
            {
                Key: 'committees-total-actions',
                Label: 'Committee Action Items',
                Value: tasks.length,
                Subtext: `${overdue} overdue`,
                Icon: 'fa-solid fa-list-check',
                Tone: overdue > 0 ? 'warning' : 'info',
            },
        ];
    }

    public onWorkMutated(): void {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
        this.dataService.InvalidateCache();
        this.loadedKey = '';
        void this.loadIfNeeded();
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
