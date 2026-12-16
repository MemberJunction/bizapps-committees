import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, inject } from '@angular/core';
import { RegisterClass } from '@memberjunction/global';
import { BaseResourceComponent } from '@memberjunction/ng-shared';
import { ResourceData } from '@memberjunction/core-entities';
import { Metadata, RunView } from '@memberjunction/core';
import { MeetingDialogResult } from './meeting-edit-dialog.component';
import { CommitteePermissionHelper } from '../shared/committee-permission-helper';
import { OpenExternalUrl } from '../shared/open-external-url';

const COMMITTEES_ENTITY_ID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';

interface RawMeetingLinkRow { MeetingID: string; RecordID: string; }
interface RawCommitteeRow { ID: string; Name: string; }
interface RawMeetingRow {
    ID: string;
    Name: string;
    StartsAt: string | Date;
    EndsAt: string | Date | null;
    Status: string;
    LocationType: string | null;
    Location: string | null;
    VideoJoinURL: string | null;
}

@RegisterClass(BaseResourceComponent, 'MeetingListComponent')
@Component({
    standalone: false,
    selector: 'committees-meeting-list',
    templateUrl: './meeting-list.component.html',
    styleUrls: ['../shared/design-system.css', './meeting-list.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class MeetingListComponent extends BaseResourceComponent implements OnInit {
    UpcomingMeetings: Record<string, unknown>[] = [];
    PastMeetings: Record<string, unknown>[] = [];
    IsLoading = true;
    ActiveTab: 'upcoming' | 'past' = 'upcoming';

    ShowEditDialog = false;
    EditingMeetingID: string | null = null;

    ActiveView: 'list' | 'detail' = 'list';
    DetailMeetingID: string | null = null;

    IsStaff = false;

    private cdr = inject(ChangeDetectorRef);

    async ngOnInit(): Promise<void> {
        queueMicrotask(() => this.NotifyLoadStarted());
        await Promise.all([
            this.loadMeetings(),
            this.loadPermissions()
        ]);
        this.IsLoading = false;
        this.NotifyLoadComplete();
        this.cdr.markForCheck();
    }

    async GetResourceDisplayName(_data: ResourceData): Promise<string> {
        return 'Meetings';
    }

    async GetResourceIconClass(_data: ResourceData): Promise<string> {
        return 'fa-solid fa-calendar';
    }

    OnTabChanged(tab: 'upcoming' | 'past'): void {
        this.ActiveTab = tab;
        this.cdr.markForCheck();
    }

    GetLocationIcon(locationType: string): string {
        switch (locationType) {
            case 'Virtual': return 'fa-solid fa-video';
            case 'InPerson': return 'fa-solid fa-location-dot';
            default: return 'fa-solid fa-arrows-split-up-and-left';
        }
    }

    OnJoinMeeting(event: Event, url: string): void {
        event.stopPropagation();
        OpenExternalUrl(url);
    }

    OnCreateMeeting(): void {
        this.EditingMeetingID = null;
        this.ShowEditDialog = true;
        this.cdr.markForCheck();
    }

    OnOpenMeeting(meetingID: string, _isPast: boolean): void {
        this.DetailMeetingID = meetingID;
        this.ActiveView = 'detail';
        this.cdr.markForCheck();
    }

    OnBackToList(): void {
        this.ActiveView = 'list';
        this.DetailMeetingID = null;
        void this.loadMeetings();
        this.cdr.markForCheck();
    }

    async OnDialogClosed(result: MeetingDialogResult): Promise<void> {
        this.ShowEditDialog = false;
        if (result.Saved) {
            await this.loadMeetings();
        }
        this.cdr.markForCheck();
    }

    private async loadPermissions(): Promise<void> {
        this.IsStaff = await CommitteePermissionHelper.IsStaffUser();
    }

    private async loadMeetings(): Promise<void> {
        const rv = new RunView();
        const now = new Date().toISOString();
        const committeeEntityId = new Metadata().EntityByName('Committees: Committees')?.ID ?? COMMITTEES_ENTITY_ID;

        const [linksR, committeesR] = await rv.RunViews([
            {
                EntityName: 'MJ_BizApps_Tasks: Meeting Links',
                ExtraFilter: `EntityID = '${committeeEntityId}'`,
                Fields: ['MeetingID', 'RecordID'],
                ResultType: 'simple'
            },
            {
                EntityName: 'Committees: Committees',
                Fields: ['ID', 'Name'],
                ResultType: 'simple'
            }
        ]);

        const links: RawMeetingLinkRow[] = linksR.Success ? (linksR.Results as RawMeetingLinkRow[]) : [];
        const committeeNameById = new Map<string, string>(
            (committeesR.Success ? (committeesR.Results as RawCommitteeRow[]) : [])
                .map(c => [c.ID.toLowerCase(), c.Name])
        );
        const committeeByMeetingId = new Map<string, string>();
        for (const l of links) {
            const name = committeeNameById.get(l.RecordID.toLowerCase());
            if (name) committeeByMeetingId.set(l.MeetingID.toLowerCase(), name);
        }

        const linkedMeetingIds = [...new Set(links.map(l => l.MeetingID).filter(Boolean))];
        if (linkedMeetingIds.length === 0) {
            this.UpcomingMeetings = [];
            this.PastMeetings = [];
            return;
        }
        const idFilter = `ID IN (${linkedMeetingIds.map(id => `'${id}'`).join(',')})`;

        const [upcoming, past] = await rv.RunViews([
            {
                EntityName: 'MJ_BizApps_Tasks: Meetings',
                ExtraFilter: `${idFilter} AND StartsAt >= '${now}' AND Status NOT IN ('Cancelled', 'Completed')`,
                Fields: ['ID', 'Name', 'StartsAt', 'EndsAt', 'Status', 'LocationType', 'Location', 'VideoJoinURL'],
                OrderBy: 'StartsAt ASC',
                MaxRows: 50,
                ResultType: 'simple'
            },
            {
                EntityName: 'MJ_BizApps_Tasks: Meetings',
                ExtraFilter: `${idFilter} AND (StartsAt < '${now}' OR Status IN ('Cancelled', 'Completed'))`,
                Fields: ['ID', 'Name', 'StartsAt', 'EndsAt', 'Status', 'LocationType', 'Location', 'VideoJoinURL'],
                OrderBy: 'StartsAt DESC',
                MaxRows: 50,
                ResultType: 'simple'
            }
        ]);

        const mapMeeting = (m: RawMeetingRow): Record<string, unknown> => ({
            ...m,
            StartDateTime: m.StartsAt,
            EndDateTime: m.EndsAt,
            Committee: committeeByMeetingId.get(m.ID.toLowerCase()) ?? 'Committee',
        });

        this.UpcomingMeetings = upcoming.Success
            ? (upcoming.Results as RawMeetingRow[]).map(mapMeeting)
            : [];
        this.PastMeetings = past.Success
            ? (past.Results as RawMeetingRow[]).map(mapMeeting)
            : [];
    }
}

export function LoadMeetingList() { }
