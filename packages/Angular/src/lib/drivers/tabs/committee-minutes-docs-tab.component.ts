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
import type { ResolvedCommitteeArtifact, ResolvedMinuteDocument } from '@mj-biz-apps/committees-core';
import {
    BaseSpaceTab,
    COLLAB_OPEN_ARTIFACT,
    CollabSpaceLibraryComponent,
    type LibraryCollection,
    type LibraryRowModel,
    type LibrarySmartView,
    type SpaceArtifactOpenRequest,
    type SpaceBand,
} from '@mj-biz-apps/collaboration-ng-widgets';
import { CommitteeArtifactPreviewComponent } from '../../documents/committee-artifact-preview.component';
import { MinuteDocumentViewerComponent } from '../../minutes/minute-document-viewer.component';
import {
    CommitteeSpaceDataService,
    type CommitteeSpaceBundle,
} from '../../services/committee-space-data.service';

/**
 * Tab 4 (`library`): Governance Minutes & Document Library built on Collaboration's
 * `<mjc-space-library>` + dual-read MJ Docs `<committees-minute-document-viewer>` and
 * `<committees-artifact-preview>`. Respects `Shared` vs `Team` band boundaries.
 */
@RegisterClass(BaseSpaceTab, 'committee:library')
@Component({
    selector: 'committees-minutes-docs-tab',
    standalone: true,
    imports: [
        CommonModule,
        CollabSpaceLibraryComponent,
        MinuteDocumentViewerComponent,
        CommitteeArtifactPreviewComponent,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <section class="cc-lib-shell" aria-label="Minutes and Governance Library">
            @if (loading && !Bundle) {
                <div class="cc-lib-loading" role="status">
                    <i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>
                    <span>Loading governance minutes and library...</span>
                </div>
            } @else {
                <div class="cc-lib-layout" [class.has-viewer]="!!(SelectedMinute || SelectedArtifact)">
                    <div class="cc-lib-main">
                        <mjc-space-library
                            [TotalCount]="VisibleRows.length"
                            [SharedCount]="SharedCount"
                            [TeamCount]="TeamCount"
                            [ActiveFolderId]="ActiveFolderId"
                            [ActiveBandFilter]="ActiveBandFilter"
                            [Collections]="Collections"
                            [SmartViews]="SmartViews"
                            [Rows]="VisibleRows"
                            [SelectedRowId]="SelectedRowId"
                            [ShowDrawer]="false"
                            [CanSeeTeamSide]="CanSeeTeam"
                            [CanShareItems]="Bundle?.canManageGovernance ?? false"
                            [SpaceName]="Bundle?.committee?.Name ?? 'Committee'"
                            [HasCustomDocsTab]="true"
                            [ExcludeArtifactsWhenCustomDocsTab]="false"
                            (FolderSelectRequested)="OnSelectFolder($event)"
                            (BandFilterChangeRequested)="OnBandFilterChange($event)"
                            (RowSelectRequested)="OnRowSelected($event)"
                        />
                    </div>

                    @if (SelectedMinute) {
                        <aside class="cc-doc-detail" aria-label="Selected Minute Document">
                            <header class="cc-detail-head">
                                <div>
                                    <h3>{{ MinuteTitle(SelectedMinute) }}</h3>
                                    <p>{{ SelectedMinute.ApprovalStatus }} · {{ SelectedMinute.ApprovalStatus === 'Approved' ? 'Shared' : 'Team' }}</p>
                                </div>
                                <div class="cc-detail-actions">
                                    @if (SelectedMinute.MJArtifactID) {
                                        <button
                                            type="button"
                                            class="cc-btn cc-btn-primary"
                                            (click)="OpenInSlideover(SelectedMinute.MJArtifactID, MinuteTitle(SelectedMinute))"
                                        >
                                            <i class="fa-solid fa-up-right-from-square" aria-hidden="true"></i>
                                            <span>Open Slideover</span>
                                        </button>
                                    }
                                    <button type="button" class="cc-btn" (click)="ClearSelection()">Close</button>
                                </div>
                            </header>
                            <committees-minute-document-viewer [ResolvedMinute]="SelectedMinute" />
                        </aside>
                    } @else if (SelectedArtifact) {
                        <aside class="cc-doc-detail" aria-label="Selected Committee Artifact">
                            <header class="cc-detail-head">
                                <div>
                                    <h3>{{ SelectedArtifact.Name }}</h3>
                                    <p>{{ SelectedArtifact.Provider }}</p>
                                </div>
                                <div class="cc-detail-actions">
                                    @if (SelectedArtifact.MJArtifactID) {
                                        <button
                                            type="button"
                                            class="cc-btn cc-btn-primary"
                                            (click)="OpenInSlideover(SelectedArtifact.MJArtifactID, SelectedArtifact.Name)"
                                        >
                                            <i class="fa-solid fa-up-right-from-square" aria-hidden="true"></i>
                                            <span>Open Slideover</span>
                                        </button>
                                    }
                                    <button type="button" class="cc-btn" (click)="ClearSelection()">Close</button>
                                </div>
                            </header>
                            <committees-artifact-preview [Artifact]="SelectedArtifact" />
                        </aside>
                    }
                </div>
            }
        </section>
    `,
    styles: [`
        :host {
            display: block;
            color: var(--mj-text-primary);
            font-family: var(--mj-font-family, Inter, sans-serif);
        }

        .cc-lib-shell {
            padding: 12px 16px;
        }

        .cc-lib-loading {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 24px 0;
            color: var(--mj-text-muted);
        }

        .cc-lib-layout {
            display: grid;
            grid-template-columns: minmax(0, 1fr);
            gap: 14px;
            align-items: start;
        }

        .cc-lib-layout.has-viewer {
            grid-template-columns: minmax(280px, 0.9fr) minmax(460px, 1.45fr);
        }

        .cc-lib-main,
        .cc-doc-detail {
            background: var(--mj-bg-surface);
            border: 1px solid var(--mj-border-default);
            border-radius: 12px;
            overflow: hidden;
        }

        .cc-doc-detail {
            padding: 14px 16px;
            display: flex;
            flex-direction: column;
            gap: 12px;
        }

        .cc-detail-head {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 10px;
            border-bottom: 1px solid var(--mj-border-default);
            padding-bottom: 10px;
        }

        .cc-detail-head h3 {
            margin: 0;
            font-size: 15px;
            font-weight: 700;
            color: var(--mj-text-primary);
        }

        .cc-detail-head p {
            margin: 2px 0 0;
            font-size: 12px;
            color: var(--mj-text-muted);
        }

        .cc-detail-actions {
            display: flex;
            align-items: center;
            gap: 6px;
        }

        .cc-btn {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            border-radius: 8px;
            padding: 6px 10px;
            font-size: 12px;
            font-weight: 600;
            border: 1px solid var(--mj-border-default);
            background: var(--mj-bg-surface);
            color: var(--mj-text-primary);
            cursor: pointer;
        }

        .cc-btn-primary {
            background: var(--mj-brand-primary);
            color: var(--mj-text-inverse);
            border-color: var(--mj-brand-primary);
        }

        @media (max-width: 960px) {
            .cc-lib-layout.has-viewer {
                grid-template-columns: minmax(0, 1fr);
            }
        }
    `],
})
export class CommitteeMinutesDocsTabComponent extends BaseSpaceTab implements OnInit, OnChanges {
    @Input() public override SpaceId = '';
    @Input() public override SpaceTypeCode = 'committee';
    @Input() public ViewerBand: SpaceBand = 'Shared';
    @Input() public CanSeeTeamSide = false;

    private readonly cdr = inject(ChangeDetectorRef);
    private readonly spaceData = inject(CommitteeSpaceDataService);
    private readonly openArtifact = inject(COLLAB_OPEN_ARTIFACT, { optional: true });

    public Bundle: CommitteeSpaceBundle | null = null;
    public loading = false;  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    public ActiveFolderId = 'all';
    public ActiveBandFilter: 'All' | 'Shared' | 'Team' = 'All';
    public SelectedRowId = '';
    public SelectedMinute: ResolvedMinuteDocument | null = null;
    public SelectedArtifact: ResolvedCommitteeArtifact | null = null;

    public ngOnInit(): void {
        void this.load(false);
    }

    public ngOnChanges(changes: SimpleChanges): void {
        if ((changes['SpaceId'] || changes['SpaceTypeCode']) && !changes['SpaceId']?.firstChange) {
            void this.load(false);
        }
    }

    public get CanSeeTeam(): boolean {
        return Boolean(this.CanSeeTeamSide || this.ViewerBand === 'Team' || this.Bundle?.canSeeTeamSide);
    }

    private get accessibleMinutes(): readonly (ResolvedMinuteDocument & { Band: SpaceBand })[] {
        return (this.Bundle?.minutes ?? [])
            .map((m) => ({
                ...m,
                Band: (m.ApprovalStatus === 'Approved' ? 'Shared' : 'Team') as SpaceBand,
            }))
            .filter((m) => this.CanSeeTeam || m.Band === 'Shared');
    }

    private get accessibleArtifacts(): readonly (ResolvedCommitteeArtifact & { Band: SpaceBand })[] {
        const bands = this.Bundle?.taskBands ?? {};
        return (this.Bundle?.artifacts ?? [])
            .map((a) => {
                const mjId = a.MJArtifactID ?? '';
                const band: SpaceBand =
                    bands[a.CommitteeArtifactID]
                    ?? bands[a.CommitteeArtifactID.toLowerCase()]
                    ?? (mjId ? (bands[mjId] ?? bands[mjId.toLowerCase()] ?? bands[`ID|${mjId}`]) : undefined)
                    ?? 'Shared';
                return { ...a, Band: band };
            })
            .filter((a) => this.CanSeeTeam || a.Band === 'Shared');
    }

    public MinuteTitle(m: ResolvedMinuteDocument): string {
        if ((m.Kind === 'mj-doc-pinned' || m.Kind === 'mj-doc-latest') && m.Artifact?.Name) {
            return m.Artifact.Name;
        }
        return m.ApprovalStatus === 'Approved' ? 'Approved Meeting Minutes' : 'Draft Meeting Minutes';
    }

    public get AllRows(): LibraryRowModel[] {
        const minuteRows: LibraryRowModel[] = this.accessibleMinutes.map((m) => ({
            id: `minute:${m.MinuteID}`,
            artifactId: m.MJArtifactID ?? undefined,
            entityName: m.MJArtifactID ? 'MJ: Artifacts' : 'Committees: Minutes',
            artifactType: m.ApprovalStatus === 'Approved' ? 'Approved Minutes' : 'Minutes Draft',
            kind: 'doc',
            name: this.MinuteTitle(m),
            folder: m.ApprovalStatus === 'Approved' ? 'approved-minutes' : 'draft-minutes',
            band: m.Band,
            who: 'Committee Secretary',
            when: m.ApprovalStatus === 'Approved' ? 'Approved' : 'Draft',
        }));

        const artifactRows: LibraryRowModel[] = this.accessibleArtifacts.map((a) => ({
            id: `artifact:${a.CommitteeArtifactID}`,
            artifactId: a.MJArtifactID ?? undefined,
            entityName: a.MJArtifactID ? 'MJ: Artifacts' : 'Committees: Artifacts',
            artifactType: a.Provider || 'Governance Document',
            kind: 'pdf',
            name: a.Name,
            folder: 'committee-artifacts',
            band: a.Band,
            who: 'Governance Staff',
            when: a.MJArtifactID ? 'MJ Doc' : 'External Link',
        }));

        return [...minuteRows, ...artifactRows];
    }

    public get VisibleRows(): LibraryRowModel[] {
        return this.AllRows.filter((r) => {
            if (this.ActiveBandFilter !== 'All' && r.band !== this.ActiveBandFilter) return false;
            if (this.ActiveFolderId === 'all') return true;
            if (this.ActiveFolderId === 'mj-docs') return Boolean(r.artifactId);
            if (this.ActiveFolderId === 'team-only') return r.band === 'Team';
            return r.folder === this.ActiveFolderId;
        });
    }

    public get SharedCount(): number {
        return this.AllRows.filter((r) => r.band === 'Shared').length;
    }

    public get TeamCount(): number {
        return this.AllRows.filter((r) => r.band === 'Team').length;
    }

    public get Collections(): LibraryCollection[] {
        const rows = this.AllRows;
        const result: LibraryCollection[] = [
            {
                id: 'approved-minutes',
                name: 'Approved Minutes',
                band: 'Shared',
                count: rows.filter((r) => r.folder === 'approved-minutes').length,
            },
            {
                id: 'committee-artifacts',
                name: 'Governance Artifacts',
                band: 'Shared',
                count: rows.filter((r) => r.folder === 'committee-artifacts').length,
            },
        ];
        if (this.CanSeeTeam) {
            result.push({
                id: 'draft-minutes',
                name: 'Draft & Review Minutes',
                band: 'Team',
                count: rows.filter((r) => r.folder === 'draft-minutes').length,
            });
        }
        return result;
    }

    public get SmartViews(): LibrarySmartView[] {
        const rows = this.AllRows;
        const views: LibrarySmartView[] = [
            {
                id: 'mj-docs',
                name: 'MJ Docs Snapshots',
                iconClass: 'fa-solid fa-file-shield',
                count: rows.filter((r) => Boolean(r.artifactId)).length,
            },
        ];
        if (this.CanSeeTeam) {
            views.push({
                id: 'team-only',
                name: 'Team-Band Drafts',
                iconClass: 'fa-solid fa-lock',
                count: rows.filter((r) => r.band === 'Team').length,
            });
        }
        return views;
    }

    public OnSelectFolder(folderId: string): void {
        this.ActiveFolderId = folderId;
        this.cdr.markForCheck();
    }

    public OnBandFilterChange(band: 'All' | 'Shared' | 'Team'): void {
        this.ActiveBandFilter = !this.CanSeeTeam && band === 'Team' ? 'Shared' : band;
        this.cdr.markForCheck();
    }

    public OnRowSelected(row: LibraryRowModel): void {
        this.SelectedRowId = row.id;
        this.SelectedMinute = null;
        this.SelectedArtifact = null;

        if (row.id.startsWith('minute:')) {
            const minuteId = row.id.slice('minute:'.length);
            this.SelectedMinute = this.Bundle?.minutes.find((m) => m.MinuteID === minuteId) ?? null;
        } else if (row.id.startsWith('artifact:')) {
            const artId = row.id.slice('artifact:'.length);
            this.SelectedArtifact = this.Bundle?.artifacts.find((a) => a.CommitteeArtifactID === artId) ?? null;
        }
        this.cdr.markForCheck();
    }

    public ClearSelection(): void {
        this.SelectedRowId = '';
        this.SelectedMinute = null;
        this.SelectedArtifact = null;
        this.cdr.markForCheck();
    }

    public OpenInSlideover(artifactId: string, title: string): void {
        const req: SpaceArtifactOpenRequest = { artifactId, title };
        this.openArtifact?.(req);
    }

    private async load(forceRefresh: boolean): Promise<void> {
        if (!this.SpaceId) return;
        this.loading = true;
        this.cdr.markForCheck();
        try {
            const spaceType: 'committee' | 'committee-term' =
                this.SpaceTypeCode === 'committee-term' ? 'committee-term' : 'committee';
            this.Bundle = await this.spaceData.LoadSpaceBundle(this.SpaceId, spaceType, forceRefresh);
            if (!this.SelectedMinute && !this.SelectedArtifact && this.accessibleMinutes.length > 0) {
                this.SelectedMinute = this.accessibleMinutes[0];
                this.SelectedRowId = `minute:${this.accessibleMinutes[0].MinuteID}`;
            }
        } finally {
            this.loading = false;
            this.cdr.markForCheck();
        }
    }
}
