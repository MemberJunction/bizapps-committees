import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, inject } from '@angular/core';
import { RegisterClass, UUIDsEqual } from '@memberjunction/global';
import { BaseResourceComponent, NavigationService } from '@memberjunction/ng-shared';
import { ResourceData } from '@memberjunction/core-entities';
import { CompositeKey, Metadata, RunView } from '@memberjunction/core';
import { CommitteePermissionHelper } from '../shared/committee-permission-helper';
import { CommitteeTaskService, CommitteeTaskRow } from '@mj-biz-apps/committees-core';

const COMMITTEES_ENTITY_ID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';

interface DashboardIdRow {
    ID: string;
}

interface DashboardMeetingLinkRow {
    MeetingID: string;
    RecordID: string;
}

interface RawDashboardMeetingRow {
    ID: string;
    Name: string;
    StartsAt: string | Date;
    Status: string;
    LocationType?: string | null;
    VideoJoinURL?: string | null;
}

interface DashboardMeetingRow {
    ID: string;
    Name: string;
    StartDateTime: string | Date;
    Committee: string | null;
    Status: string;
    LocationType?: string | null;
    VideoJoinURL?: string | null;
}

interface DashboardFileLinkRow {
    FileID: string;
}

interface DashboardDocumentRow {
    ID: string;
    Name: string;
    Category: string | null;
    Provider: string | null;
    __mj_CreatedAt: string | Date | null;
}

interface TypedBatchResult<T> {
    Success: boolean;
    Results: T[];
}

@RegisterClass(BaseResourceComponent, 'CommitteeDashboardComponent')
@Component({
    standalone: false,
    selector: 'committees-dashboard',
    templateUrl: './committee-dashboard.component.html',
    styleUrls: ['../shared/design-system.css', './committee-dashboard.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class CommitteeDashboardComponent extends BaseResourceComponent implements OnInit {
    CommitteeCount = 0;
    ActiveMeetingCount = 0;
    OpenTaskCount = 0;
    OverdueTaskCount = 0;
    DocumentCount = 0;

    RecentMeetings: DashboardMeetingRow[] = [];
    UpcomingMeetings: DashboardMeetingRow[] = [];
    MyTasks: CommitteeTaskRow[] = [];
    RecentDocuments: DashboardDocumentRow[] = [];

    IsLoading = true;
    TodayString = new Date().toISOString().split('T')[0];

    private readonly cdr = inject(ChangeDetectorRef);
    private readonly navigation = inject(NavigationService);

    private static readonly COMMITTEES_APP_ID = 'B5D2C7A4-3E61-4E8B-9F2A-6C815D9E4A01';

    async ngOnInit(): Promise<void> {
        queueMicrotask(() => this.NotifyLoadStarted());
        await this.loadDashboardData();
        this.IsLoading = false;
        this.NotifyLoadComplete();
        this.cdr.markForCheck();
    }

    async GetResourceDisplayName(_data: ResourceData): Promise<string> {
        return 'Dashboard';
    }

    async GetResourceIconClass(_data: ResourceData): Promise<string> {
        return 'fa-solid fa-gauge';
    }

    NavigateToTab(tabName: string): void {
        if (typeof this.navigation?.SwitchToApp === 'function') {
            void this.navigation.SwitchToApp(CommitteeDashboardComponent.COMMITTEES_APP_ID, tabName);
            return;
        }
        if (typeof this.navigation?.OpenNavItemByName === 'function') {
            void this.navigation.OpenNavItemByName(tabName, undefined, CommitteeDashboardComponent.COMMITTEES_APP_ID);
        }
    }

    OpenMeetingRecord(meetingID: string): void {
        this.navigation.OpenEntityRecord('MJ_BizApps_Tasks: Meetings', CompositeKey.FromID(meetingID));
    }

    GetDocIcon(category: string | null | undefined): string {
        switch (category) {
            case 'Minutes': return 'fa-solid fa-file-lines';
            case 'Agenda': return 'fa-solid fa-list-check';
            case 'Recording': return 'fa-solid fa-video';
            case 'Transcript': return 'fa-solid fa-closed-captioning';
            case 'Presentation': return 'fa-solid fa-file-powerpoint';
            case 'Spreadsheet': return 'fa-solid fa-file-excel';
            case 'Image': return 'fa-solid fa-file-image';
            case 'Document': return 'fa-solid fa-file-word';
            default: return 'fa-solid fa-file';
        }
    }

    FormatStatus(status: string): string {
        if (!status) return '';
        return status.replace(/([a-z])([A-Z])/g, '$1 $2');
    }

    private async loadDashboardData(): Promise<void> {
        const myCommitteeIDs = await this.resolveUserCommitteeIDs();
        if (myCommitteeIDs.length === 0) {
            return;
        }

        const committeeFilter = myCommitteeIDs.map(id => `'${id}'`).join(',');
        const rv = new RunView();
        const today = new Date().toISOString().split('T')[0];
        const committeeEntityID = new Metadata().EntityByName('Committees: Committees')?.ID ?? COMMITTEES_ENTITY_ID;

        const tasksPromise = new CommitteeTaskService().GetTasks({});
        const [committeesR, meetingLinksR, fileLinksR] = await rv.RunViews([
            {
                EntityName: 'Committees: Committees',
                ExtraFilter: `Status='Active' AND ID IN (${committeeFilter})`,
                Fields: ['ID'],
                ResultType: 'simple'
            },
            {
                EntityName: 'MJ_BizApps_Tasks: Meeting Links',
                ExtraFilter: `EntityID = '${COMMITTEES_ENTITY_ID}' AND RecordID IN (${committeeFilter})`,
                Fields: ['MeetingID', 'RecordID'],
                ResultType: 'simple'
            },
            {
                EntityName: 'MJ: File Entity Record Links',
                Fields: ['FileID'],
                ExtraFilter: committeeEntityID
                    ? `EntityID = '${committeeEntityID}' AND RecordID IN (${committeeFilter})`
                    : '1=0',
                ResultType: 'simple'
            }
        ]);

        const meetingLinks = meetingLinksR.Success ? (meetingLinksR.Results as DashboardMeetingLinkRow[]) : [];
        const meetingIDs = [...new Set(meetingLinks.map(l => `'${l.MeetingID}'`))];

        let upcomingRows: RawDashboardMeetingRow[] = [];
        let recentRows: RawDashboardMeetingRow[] = [];
        if (meetingIDs.length > 0) {
            const meetingFilter = meetingIDs.join(',');
            const [upcomingR, recentR] = await rv.RunViews([
                {
                    EntityName: 'MJ_BizApps_Tasks: Meetings',
                    ExtraFilter: `StartsAt >= '${today}' AND Status IN ('Scheduled', 'Draft') AND ID IN (${meetingFilter})`,
                    Fields: ['ID', 'Name', 'StartsAt', 'Status', 'LocationType', 'VideoJoinURL'],
                    OrderBy: 'StartsAt ASC',
                    MaxRows: 10,
                    ResultType: 'simple'
                },
                {
                    EntityName: 'MJ_BizApps_Tasks: Meetings',
                    ExtraFilter: `Status = 'Completed' AND ID IN (${meetingFilter})`,
                    Fields: ['ID', 'Name', 'StartsAt', 'Status'],
                    OrderBy: 'StartsAt DESC',
                    MaxRows: 5,
                    ResultType: 'simple'
                }
            ]);
            upcomingRows = upcomingR.Success ? (upcomingR.Results as RawDashboardMeetingRow[]) : [];
            recentRows = recentR.Success ? (recentR.Results as RawDashboardMeetingRow[]) : [];
        }

        const tasks = (await tasksPromise).filter(t =>
            t.CommitteeIDs.some(cid => myCommitteeIDs.some(mine => UUIDsEqual(mine, cid))));

        this.CommitteeCount = (committeesR as TypedBatchResult<DashboardIdRow>).Success
            ? (committeesR as TypedBatchResult<DashboardIdRow>).Results.length
            : 0;
        this.UpcomingMeetings = upcomingRows.map(m => ({
            ID: m.ID,
            Name: m.Name,
            StartDateTime: m.StartsAt,
            Committee: null,
            Status: m.Status,
            LocationType: m.LocationType,
            VideoJoinURL: m.VideoJoinURL,
        }));
        this.ActiveMeetingCount = this.UpcomingMeetings.length;
        this.RecentMeetings = recentRows.map(m => ({
            ID: m.ID,
            Name: m.Name,
            StartDateTime: m.StartsAt,
            Committee: null,
            Status: m.Status,
        }));
        this.MyTasks = tasks.slice(0, 20);
        this.OpenTaskCount = tasks.length;
        this.OverdueTaskCount = tasks.filter(t => t.DueAt != null && t.DueAt < today).length;

        await this.loadRecentDocuments(rv, fileLinksR as TypedBatchResult<DashboardFileLinkRow>);
    }

    private async resolveUserCommitteeIDs(): Promise<string[]> {
        const memberships = await CommitteePermissionHelper.GetCurrentUserMemberships();
        return [...new Set(memberships.map(m => m.CommitteeID).filter(Boolean))];
    }

    private async loadRecentDocuments(rv: RunView, linksResult: TypedBatchResult<DashboardFileLinkRow>): Promise<void> {
        if (!linksResult.Success || linksResult.Results.length === 0) {
            this.RecentDocuments = [];
            this.DocumentCount = 0;
            return;
        }

        const fileIDs = [...new Set(linksResult.Results.map(l => l.FileID))];
        const fileIDFilter = fileIDs.map(id => `'${id}'`).join(', ');

        const filesResult = await rv.RunView<DashboardDocumentRow>({
            EntityName: 'MJ: Files',
            Fields: ['ID', 'Name', 'Category', 'Provider', '__mj_CreatedAt'],
            ExtraFilter: `ID IN (${fileIDFilter}) AND Status != 'Deleted'`,
            OrderBy: '__mj_CreatedAt DESC',
            MaxRows: 5,
            ResultType: 'simple'
        });

        if (filesResult.Success) {
            this.RecentDocuments = filesResult.Results ?? [];
            this.DocumentCount = this.RecentDocuments.length;
        }
    }
}

export function LoadCommitteeDashboard() { }
