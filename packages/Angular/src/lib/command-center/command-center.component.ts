import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, inject } from '@angular/core';
import { RegisterClass } from '@memberjunction/global';
import { CompositeKey } from '@memberjunction/core';
import { BaseResourceComponent, NavigationService } from '@memberjunction/ng-shared';
import { ResourceData } from '@memberjunction/core-entities';
import {
    CommitteeHealthService,
    GovernancePortfolio,
    CommitteeHealthRow,
    AttentionItem
} from '@mj-biz-apps/committees-core';
import { CommitteePermissionHelper } from '../shared/committee-permission-helper';

/**
 * Governance Command Center — portfolio-wide health overview.
 *
 * Loads the full GovernancePortfolio once via CommitteeHealthService and
 * hands typed slices to presentational children (stats, health grid,
 * this-week rail, needs-attention rail). All signal computation lives in
 * the service; this component only owns load/refresh/search/navigation.
 */
@RegisterClass(BaseResourceComponent, 'CommandCenterComponent')
@Component({
    standalone: false,
    selector: 'command-center',
    templateUrl: './command-center.component.html',
    styleUrls: ['../shared/design-system.css', './command-center-shared.css', './command-center.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class CommandCenterComponent extends BaseResourceComponent implements OnInit {
    Portfolio: GovernancePortfolio | null = null;
    FilteredRows: CommitteeHealthRow[] = [];
    IsLoading = true;
    AccessDenied = false;
    SearchText = '';
    Today = new Date();

    readonly SkeletonTiles = [0, 1, 2, 3];
    readonly SkeletonRows = [0, 1, 2, 3, 4, 5, 6, 7];
    readonly SkeletonRailItems = [0, 1, 2];

    private cdr = inject(ChangeDetectorRef);
    private navigation = inject(NavigationService);

    private static readonly MY_COMMITTEES_APP_ID = 'B5D2C7A4-3E61-4E8B-9F2A-6C815D9E4A01';
    private static readonly COMMITTEE_MGMT_APP_ID = 'B5D2C7A4-3E61-4E8B-9F2A-6C815D9E4A02';

    async ngOnInit(): Promise<void> {
        queueMicrotask(() => this.NotifyLoadStarted());
        const authorized = await CommitteePermissionHelper.CanAccessCommandCenter();
        if (!authorized) {
            this.AccessDenied = true;
            this.IsLoading = false;
            this.NotifyLoadComplete();
            this.cdr.markForCheck();
            await this.redirectToMemberHome();
            return;
        }
        await this.loadPortfolio();
        this.IsLoading = false;
        this.NotifyLoadComplete();
        this.cdr.markForCheck();
    }

    async RedirectToMyCommittees(): Promise<void> {
        await this.redirectToMemberHome();
    }

    private async redirectToMemberHome(): Promise<void> {
        try {
            if (typeof this.navigation?.SwitchToApp === 'function') {
                await this.navigation.SwitchToApp(
                    CommandCenterComponent.MY_COMMITTEES_APP_ID,
                    'My Committees',
                );
                return;
            }
        } catch {
            // Fall through to OpenNavItemByName when SwitchToApp fails or is unavailable
        }
        try {
            if (typeof this.navigation?.OpenNavItemByName === 'function') {
                await this.navigation.OpenNavItemByName(
                    'My Committees',
                    undefined,
                    CommandCenterComponent.MY_COMMITTEES_APP_ID,
                );
            }
        } catch {
            // Keep the AccessDenied card visible if navigation is unavailable
        }
    }

    async GetResourceDisplayName(_data: ResourceData): Promise<string> {
        return 'Command Center';
    }

    async GetResourceIconClass(_data: ResourceData): Promise<string> {
        return 'fa-solid fa-chart-simple';
    }

    async Refresh(): Promise<void> {
        this.IsLoading = true;
        this.cdr.markForCheck();
        await this.loadPortfolio();
        this.IsLoading = false;
        this.cdr.markForCheck();
    }

    OnSearchInput(event: Event): void {
        const input = event.target as HTMLInputElement;
        this.SearchText = input.value;
        this.applySearchFilter();
    }

    /** Navigates to a top-level tab of the Committee Management app. */
    NavigateToTab(tabName: string): void {
        if (typeof this.navigation?.SwitchToApp === 'function') {
            void this.navigation.SwitchToApp(CommandCenterComponent.COMMITTEE_MGMT_APP_ID, tabName);
            return;
        }
        if (typeof this.navigation?.OpenNavItemByName === 'function') {
            void this.navigation.OpenNavItemByName(tabName, undefined, CommandCenterComponent.COMMITTEE_MGMT_APP_ID);
        }
    }

    /** Staff: full Explorer record, not the in-app workspace slide-in. */
    OpenCommittee(committeeID: string): void {
        this.navigation.OpenEntityRecord(
            'Committees: Committees',
            CompositeKey.FromID(committeeID),
        );
    }

    OpenMeeting(meetingID: string): void {
        this.navigation.OpenEntityRecord(
            'MJ_BizApps_Tasks: Meetings',
            CompositeKey.FromID(meetingID),
        );
    }

    OnNewCommittee(): void {
        this.navigation.OpenNewEntityRecord('Committees: Committees');
    }

    OnRowSelected(row: CommitteeHealthRow): void {
        if (row.IsLocked) return;
        this.OpenCommittee(row.CommitteeID);
    }

    OnAttentionSelected(item: AttentionItem): void {
        this.OpenCommittee(item.CommitteeID);
    }

    OnMeetingSelected(meetingID: string): void {
        this.OpenMeeting(meetingID);
    }

    get HasCommittees(): boolean {
        return (this.Portfolio?.Summary.TotalCommittees ?? 0) > 0;
    }

    private async loadPortfolio(): Promise<void> {
        const service = new CommitteeHealthService();
        const [portfolio, isStaff, memberCommitteeIDs] = await Promise.all([
            service.GetPortfolio(),
            CommitteePermissionHelper.IsStaffUser(),
            CommitteePermissionHelper.GetMemberCommitteeIDs()
        ]);
        this.applyLockState(portfolio.Rows, isStaff, memberCommitteeIDs);
        this.Portfolio = portfolio;
        this.Today = new Date();
        this.applySearchFilter();
    }

    /**
     * A row is locked when the committee is private and the current user is
     * neither staff (Committee Management app access) nor an active member.
     */
    private applyLockState(rows: CommitteeHealthRow[], isStaff: boolean, memberIDs: Set<string>): void {
        for (const row of rows) {
            row.IsLocked = !row.IsPublic && !isStaff && !memberIDs.has(row.CommitteeID);
        }
    }

    private applySearchFilter(): void {
        const rows = this.Portfolio?.Rows ?? [];
        const term = this.SearchText.trim().toLowerCase();
        this.FilteredRows = term.length === 0
            ? rows
            : rows.filter(r =>
                r.Name.toLowerCase().includes(term)
                || r.TypeName.toLowerCase().includes(term)
                || (r.ChairName ?? '').toLowerCase().includes(term));
        this.cdr.markForCheck();
    }
}

export function LoadCommandCenter(): void { }
