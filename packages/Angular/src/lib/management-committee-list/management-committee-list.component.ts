import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, inject } from '@angular/core';
import { RegisterClass } from '@memberjunction/global';
import { CompositeKey, RunView } from '@memberjunction/core';
import { BaseResourceComponent, NavigationService } from '@memberjunction/ng-shared';
import { ResourceData } from '@memberjunction/core-entities';
import { mjBizAppsCommitteesCommitteeEntity } from '@mj-biz-apps/committees-entities';
import { CommitteeDialogResult } from '../committee-list/committee-edit-dialog.component';
import { StatusBadgeTone } from '../command-center/status-badge';

/** Lifecycle status union derived from the generated Committees entity. */
export type CommitteeStatus = mjBizAppsCommitteesCommitteeEntity['Status'];

/** Simple RunView projection for `Committees: Committees`. */
export interface RawCommitteeQueryRow {
    ID: string;
    Name: string;
    Description: string | null;
    Type: string | null;
    Status: CommitteeStatus;
    Parent: string | null;
    Organization: string | null;
}

/** Enriched committee card model displayed by `ManagementCommitteeListComponent`. */
export interface ManagementCommitteeRow extends RawCommitteeQueryRow {
    ParentCommittee: string | null;
    MemberCount: number;
}

interface TermParentRow {
    ID: string;
    ParentID: string;
}

interface MembershipTermRow {
    TermID: string;
}

/** Summary metrics rendered as `<mj-stat-tile>` cards above the committee directory. */
export interface ManagementCommitteeSummary {
    TotalCount: number;
    ActiveCount: number;
    InactiveOrDissolvedCount: number;
    TotalMemberCount: number;
}

@RegisterClass(BaseResourceComponent, 'ManagementCommitteeListComponent')
@Component({
    standalone: false,
    selector: 'management-committee-list',
    templateUrl: './management-committee-list.component.html',
    styleUrls: ['../shared/design-system.css', '../committee-list/committee-list.component.css', './management-committee-list.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ManagementCommitteeListComponent extends BaseResourceComponent implements OnInit {
    Committees: ManagementCommitteeRow[] = [];
    FilteredCommittees: ManagementCommitteeRow[] = [];
    IsLoading = true;
    SearchText = '';
    StatusFilter: 'All' | 'Active' | 'Inactive' | 'Dissolved' = 'Active';

    /** Dialog state */
    ShowEditDialog = false;
    EditingCommitteeID: string | null = null;

    /** Bulk-import panel visibility */
    ShowBulkImport = false;

    /** Expanded committee for inline membership panel */
    ExpandedCommitteeID: string | null = null;

    /** When set (via ?committeeId= from the Command Center), the workspace replaces the list. */
    WorkspaceCommitteeID: string | null = null;

    private cdr = inject(ChangeDetectorRef);
    private navigation = inject(NavigationService);

    async ngOnInit(): Promise<void> {
        queueMicrotask(() => this.NotifyLoadStarted());
        this.WorkspaceCommitteeID = this.readWorkspaceCommitteeId();
        if (this.navigation?.QueryParamChanged$ && this.getTabId()) {
            super.ngOnInit();
        }
        await this.loadCommittees();
        this.IsLoading = false;
        this.NotifyLoadComplete();
        this.cdr.markForCheck();
    }

    protected override OnQueryParamsChanged(params: Record<string, string>, _source: 'popstate' | 'deeplink'): void {
        this.WorkspaceCommitteeID = params['committeeId'] || null;
        this.cdr.markForCheck();
    }

    CloseWorkspace(): void {
        this.WorkspaceCommitteeID = null;
        if (this.getTabId()) {
            this.UpdateQueryParams({ committeeId: null });
        }
        this.cdr.markForCheck();
    }

    private readWorkspaceCommitteeId(): string | null {
        const queryParams = this.GetQueryParams();
        const fromQuery = queryParams['committeeId'];
        if (typeof fromQuery === 'string' && fromQuery.trim().length > 0) {
            return fromQuery;
        }
        const fromConfig = this.Data?.Configuration?.['committeeId'];
        if (typeof fromConfig === 'string' && fromConfig.trim().length > 0) {
            return fromConfig;
        }
        return null;
    }

    async GetResourceDisplayName(_data: ResourceData): Promise<string> {
        return 'Committees';
    }

    async GetResourceIconClass(_data: ResourceData): Promise<string> {
        return 'fa-solid fa-users-rectangle';
    }

    get Summary(): ManagementCommitteeSummary {
        let activeCount = 0;
        let totalMemberCount = 0;
        for (const c of this.Committees) {
            if (c.Status === 'Active') activeCount++;
            totalMemberCount += c.MemberCount;
        }
        return {
            TotalCount: this.Committees.length,
            ActiveCount: activeCount,
            InactiveOrDissolvedCount: Math.max(0, this.Committees.length - activeCount),
            TotalMemberCount: totalMemberCount,
        };
    }

    StatusTone(status: CommitteeStatus | string | null | undefined): StatusBadgeTone {
        switch (status) {
            case 'Active': return 'success';
            case 'Pending': return 'info';
            case 'Dissolved': return 'error';
            case 'Inactive':
            default:
                return 'neutral';
        }
    }

    OnSearchChanged(text: string): void {
        this.SearchText = text;
        this.applyFilters();
    }

    OnStatusFilterChanged(status: 'All' | 'Active' | 'Inactive' | 'Dissolved'): void {
        this.StatusFilter = status;
        this.applyFilters();
    }

    OnCreateCommittee(): void {
        this.navigation.OpenNewEntityRecord('Committees: Committees');
    }

    OnEditCommittee(committeeID: string): void {
        this.navigation.OpenEntityRecord(
            'Committees: Committees',
            CompositeKey.FromID(committeeID),
        );
    }

    OnToggleExpand(committeeID: string): void {
        this.ExpandedCommitteeID = this.ExpandedCommitteeID === committeeID ? null : committeeID;
        this.cdr.markForCheck();
    }

    async OnDialogClosed(result: CommitteeDialogResult): Promise<void> {
        this.ShowEditDialog = false;
        if (result.Saved) {
            await this.loadCommittees();
        }
        this.cdr.markForCheck();
    }

    OnOpenBulkImport(): void {
        this.ShowBulkImport = true;
        this.cdr.markForCheck();
    }

    async OnBulkImportClosed(event: { Imported: boolean }): Promise<void> {
        this.ShowBulkImport = false;
        if (event.Imported) {
            await this.loadCommittees();
        }
        this.cdr.markForCheck();
    }

    private applyFilters(): void {
        let result = this.Committees;
        if (this.StatusFilter !== 'All') {
            result = result.filter(c => c.Status === this.StatusFilter);
        }
        if (this.SearchText.trim()) {
            const term = this.SearchText.toLowerCase();
            result = result.filter(c =>
                (c.Name || '').toLowerCase().includes(term) ||
                (c.Description ?? '').toLowerCase().includes(term)
            );
        }
        this.FilteredCommittees = result;
        this.cdr.markForCheck();
    }

    private async loadCommittees(): Promise<void> {
        const rv = new RunView();
        const [committeesResult, termsResult, membershipsResult] = await rv.RunViews([
            {
                EntityName: 'Committees: Committees',
                ExtraFilter: '',
                Fields: ['ID', 'Name', 'Description', 'Type', 'Status', 'Parent', 'Organization'],
                OrderBy: 'Name ASC',
                ResultType: 'simple'
            },
            {
                EntityName: 'Committees: Terms',
                Fields: ['ID', 'ParentID'],
                ResultType: 'simple'
            },
            {
                EntityName: 'Committees: Memberships',
                ExtraFilter: "Status = 'Active'",
                Fields: ['TermID'],
                ResultType: 'simple'
            }
        ]);

        if (committeesResult.Success) {
            const termToCommittee = new Map<string, string>();
            if (termsResult.Success) {
                for (const t of termsResult.Results as TermParentRow[]) {
                    termToCommittee.set(t.ID, t.ParentID);
                }
            }

            const memberCounts = new Map<string, number>();
            if (membershipsResult.Success) {
                for (const m of membershipsResult.Results as MembershipTermRow[]) {
                    const cid = termToCommittee.get(m.TermID);
                    if (cid) memberCounts.set(cid, (memberCounts.get(cid) ?? 0) + 1);
                }
            }

            const rows = committeesResult.Results as RawCommitteeQueryRow[];
            this.Committees = rows.map(c => ({
                ...c,
                ParentCommittee: c.Parent ?? null,
                MemberCount: memberCounts.get(c.ID) ?? 0
            }));
            this.applyFilters();
        }
    }
}

export function LoadManagementCommitteeList(): void { }
