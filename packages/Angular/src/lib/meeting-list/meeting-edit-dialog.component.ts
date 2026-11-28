import { UUIDsEqual } from '@memberjunction/global';
import { Component, EventEmitter, Input, Output, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, inject } from '@angular/core';
import { Metadata, RunView, type RunViewParams } from '@memberjunction/core';
import { mjBizAppsCommitteesMeetingGovernanceEntity } from '@mj-biz-apps/committees-entities';
import {
    mjBizAppsTasksMeetingAgendaItemEntity,
    mjBizAppsTasksMeetingAttendeeEntity,
    mjBizAppsTasksMeetingEntity,
    mjBizAppsTasksMeetingLinkEntity,
} from '@mj-biz-apps/tasks-entities';
import { AgendaItemDialogResult } from '../agenda/agenda-item-edit-dialog.component';
import { MotionDialogResult } from '../motions/motion-edit-dialog.component';
import { CommitteePermissionHelper } from '../shared/committee-permission-helper';

const COMMITTEES_ENTITY_ID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';

export interface MeetingDialogResult {
    Saved: boolean;
    Meeting: mjBizAppsTasksMeetingEntity | null;
}

interface AttendeeRow {
    ID: string | null;
    PersonID: string;
    DisplayName: string;
    Status: mjBizAppsTasksMeetingAttendeeEntity['AttendanceStatus'];
    IsNew: boolean;
    IsRemoved: boolean;
}

@Component({
    standalone: false,
    selector: 'meeting-edit-dialog',
    templateUrl: './meeting-edit-dialog.component.html',
    styleUrls: ['../shared/design-system.css', '../shared/slide-panel.css', './meeting-edit-dialog.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class MeetingEditDialogComponent implements OnInit {
    @Input() MeetingID: string | null = null;
    @Output() DialogClosed = new EventEmitter<MeetingDialogResult>();

    Meeting: mjBizAppsTasksMeetingEntity | null = null;
    Governance: mjBizAppsCommitteesMeetingGovernanceEntity | null = null;
    SelectedCommitteeID: string | null = null;
    TranscriptURL = '';

    IsLoading = true;
    IsSaving = false;
    ErrorMessage = '';
    ShowCancelConfirm = false;

    Committees: { ID: string; Name: string }[] = [];
    AllPeople: { ID: string; DisplayName: string }[] = [];

    Attendees: AttendeeRow[] = [];
    SelectedPersonID: string | null = null;

    AgendaItems: Record<string, unknown>[] = [];
    ShowAgendaDialog = false;
    EditingAgendaItemID: string | null = null;

    Motions: Record<string, unknown>[] = [];
    ShowMotionDialog = false;
    EditingMotionID: string | null = null;

    readonly StatusOptions: mjBizAppsTasksMeetingEntity['Status'][] =
        ['Draft', 'Scheduled', 'InProgress', 'Completed', 'Cancelled', 'Postponed'];

    readonly LocationTypeOptions: ('Virtual' | 'InPerson' | 'Hybrid')[] = ['Virtual', 'InPerson', 'Hybrid'];

    StartDateTimeLocal = '';
    EndDateTimeLocal = '';

    private cdr = inject(ChangeDetectorRef);

    get IsNew(): boolean {
        return this.MeetingID == null;
    }

    get DialogTitle(): string {
        return this.IsNew ? 'Schedule Meeting' : 'Edit Meeting';
    }

    get VisibleAttendees(): AttendeeRow[] {
        return this.Attendees.filter(a => !a.IsRemoved);
    }

    get AvailablePeople(): { ID: string; DisplayName: string }[] {
        const attendeePersonIDs = new Set(this.VisibleAttendees.map(a => a.PersonID));
        return this.AllPeople.filter(p => !attendeePersonIDs.has(p.ID));
    }

    async ngOnInit(): Promise<void> {
        await Promise.all([
            this.loadLookupsAndDetails(),
            this.loadOrCreateMeeting()
        ]);
        this.IsLoading = false;
        this.cdr.markForCheck();
    }

    async OnSave(): Promise<void> {
        if (!this.Meeting) return;

        const validationError = this.validate();
        if (validationError) {
            this.ErrorMessage = validationError;
            this.cdr.markForCheck();
            return;
        }

        this.Meeting.StartsAt = new Date(this.StartDateTimeLocal);
        if (this.EndDateTimeLocal) {
            this.Meeting.EndsAt = new Date(this.EndDateTimeLocal);
        }

        this.IsSaving = true;
        this.ErrorMessage = '';
        this.cdr.markForCheck();

        const success = await this.Meeting.Save();
        if (!success) {
            this.IsSaving = false;
            this.ErrorMessage = this.Meeting.LatestResult?.CompleteMessage ?? 'Failed to save meeting. Please try again.';
            this.cdr.markForCheck();
            return;
        }

        await this.ensureCommitteeLinkAndGovernance();
        await this.saveAttendees();

        this.IsSaving = false;
        this.DialogClosed.emit({ Saved: true, Meeting: this.Meeting });
    }

    async OnCancelMeeting(): Promise<void> {
        if (!this.Meeting || this.IsNew) return;

        this.IsSaving = true;
        this.ErrorMessage = '';
        this.cdr.markForCheck();

        this.Meeting.Status = 'Cancelled';
        const success = await this.Meeting.Save();
        this.IsSaving = false;

        if (success) {
            this.DialogClosed.emit({ Saved: true, Meeting: this.Meeting });
        } else {
            this.ErrorMessage = 'Failed to cancel meeting. Please try again.';
            this.cdr.markForCheck();
        }
    }

    OnClose(): void {
        this.DialogClosed.emit({ Saved: false, Meeting: null });
    }

    OnAddAttendee(): void {
        if (!this.SelectedPersonID) return;
        const person = this.AllPeople.find(p => UUIDsEqual(p.ID, this.SelectedPersonID));
        if (!person) return;

        this.Attendees.push({
            ID: null,
            PersonID: person.ID,
            DisplayName: person.DisplayName,
            Status: 'Unknown',
            IsNew: true,
            IsRemoved: false
        });
        this.SelectedPersonID = null;
        this.cdr.markForCheck();
    }

    OnRemoveAttendee(attendee: AttendeeRow): void {
        if (attendee.IsNew) {
            this.Attendees = this.Attendees.filter(a => a !== attendee);
        } else {
            attendee.IsRemoved = true;
        }
        this.cdr.markForCheck();
    }

    OnCreateMotion(): void {
        this.EditingMotionID = null;
        this.ShowMotionDialog = true;
        this.cdr.markForCheck();
    }

    OnEditMotion(motionID: string): void {
        this.EditingMotionID = motionID;
        this.ShowMotionDialog = true;
        this.cdr.markForCheck();
    }

    async OnMotionDialogClosed(result: MotionDialogResult): Promise<void> {
        this.ShowMotionDialog = false;
        if (result.Saved) {
            await this.loadMotions();
        }
        this.cdr.markForCheck();
    }

    GetResultClass(result: string): string {
        switch (result) {
            case 'Passed': return 'result-passed';
            case 'Failed': return 'result-failed';
            case 'Pending': return 'result-pending';
            case 'Tabled': return 'result-tabled';
            case 'Withdrawn': return 'result-withdrawn';
            default: return '';
        }
    }

    private async loadMotions(): Promise<void> {
        if (!this.MeetingID) return;
        const rv = new RunView();
        const result = await rv.RunView({
            EntityName: 'Committees: Motions',
            Fields: ['ID', 'Sequence', 'Name', 'Result', 'ResultSummary', 'MovedByMembership', 'SecondedByMembership', 'YesCount', 'NoCount', 'AbstainCount'],
            ExtraFilter: `MeetingID = '${this.MeetingID}'`,
            OrderBy: 'Sequence ASC',
            ResultType: 'simple'
        });
        if (result.Success) {
            this.Motions = result.Results;
        }
    }

    OnAddAgendaItem(): void {
        this.EditingAgendaItemID = null;
        this.ShowAgendaDialog = true;
        this.cdr.markForCheck();
    }

    OnEditAgendaItem(itemID: string): void {
        this.EditingAgendaItemID = itemID;
        this.ShowAgendaDialog = true;
        this.cdr.markForCheck();
    }

    async OnAgendaDialogClosed(result: AgendaItemDialogResult): Promise<void> {
        this.ShowAgendaDialog = false;
        if (result.Saved) {
            await this.loadAgendaItems();
        }
        this.cdr.markForCheck();
    }

    async OnMoveAgendaItem(itemID: string, direction: 'up' | 'down'): Promise<void> {
        const idx = this.AgendaItems.findIndex(a => a['ID'] === itemID);
        if (idx < 0) return;
        const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (swapIdx < 0 || swapIdx >= this.AgendaItems.length) return;

        const temp = this.AgendaItems[idx];
        this.AgendaItems[idx] = this.AgendaItems[swapIdx];
        this.AgendaItems[swapIdx] = temp;

        this.AgendaItems = this.AgendaItems.map((item, i) => ({ ...item, Sequence: i + 1 }));
        this.cdr.markForCheck();

        const md = new Metadata();
        const entityA = await md.GetEntityObject<mjBizAppsTasksMeetingAgendaItemEntity>('MJ_BizApps_Tasks: Meeting Agenda Items');
        const entityB = await md.GetEntityObject<mjBizAppsTasksMeetingAgendaItemEntity>('MJ_BizApps_Tasks: Meeting Agenda Items');
        await entityA.Load(this.AgendaItems[idx]['ID'] as string);
        await entityB.Load(this.AgendaItems[swapIdx]['ID'] as string);
        entityA.Sequence = this.AgendaItems[idx]['Sequence'] as number;
        entityB.Sequence = this.AgendaItems[swapIdx]['Sequence'] as number;
        await Promise.all([entityA.Save(), entityB.Save()]);
    }

    get NextAgendaSequence(): number {
        if (this.AgendaItems.length === 0) return 1;
        return Math.max(...this.AgendaItems.map(a => (a['Sequence'] as number) || 0)) + 1;
    }

    GetItemTypeIcon(type: string): string {
        switch ((type ?? '').toLowerCase()) {
            case 'information': return 'fa-solid fa-circle-info';
            case 'discussion': return 'fa-solid fa-comments';
            case 'action': return 'fa-solid fa-bolt';
            case 'vote': return 'fa-solid fa-check-to-slot';
            case 'report': return 'fa-solid fa-chart-bar';
            default: return 'fa-solid fa-ellipsis';
        }
    }

    private async loadAgendaItems(): Promise<void> {
        if (!this.MeetingID) return;
        const rv = new RunView();
        const result = await rv.RunView({
            EntityName: 'MJ_BizApps_Tasks: Meeting Agenda Items',
            Fields: ['ID', 'Sequence', 'Name', 'Type', 'DurationMinutes', 'Status', 'Presenter', 'PresenterPersonID'],
            ExtraFilter: `MeetingID = '${this.MeetingID}'`,
            OrderBy: 'Sequence ASC',
            ResultType: 'simple'
        });
        if (result.Success) {
            this.AgendaItems = result.Results;
        }
    }

    private validate(): string | null {
        if (!this.Meeting!.Name?.trim()) {
            return 'Meeting title is required.';
        }
        if (!this.SelectedCommitteeID) {
            return 'Please select a committee.';
        }
        if (!this.StartDateTimeLocal) {
            return 'Start date/time is required.';
        }
        if (this.EndDateTimeLocal && this.EndDateTimeLocal <= this.StartDateTimeLocal) {
            return 'End time must be after start time.';
        }
        return null;
    }

    private async loadOrCreateMeeting(): Promise<void> {
        const md = new Metadata();
        this.Meeting = await md.GetEntityObject<mjBizAppsTasksMeetingEntity>('MJ_BizApps_Tasks: Meetings');
        if (this.IsNew) {
            this.Meeting.NewRecord();
            this.Meeting.Status = 'Scheduled';
            this.Meeting.LocationType = 'Virtual';
            const now = new Date();
            now.setHours(now.getHours() + 1, 0, 0, 0);
            this.StartDateTimeLocal = this.toLocalDateTimeString(now);
        } else {
            await this.Meeting.Load(this.MeetingID!);
            this.StartDateTimeLocal = this.toLocalDateTimeString(this.Meeting.StartsAt);
            if (this.Meeting.EndsAt) {
                this.EndDateTimeLocal = this.toLocalDateTimeString(this.Meeting.EndsAt);
            }
        }
    }

    private async loadLookupsAndDetails(): Promise<void> {
        const rv = new RunView();
        const queries: RunViewParams[] = [
            {
                EntityName: 'Committees: Committees',
                Fields: ['ID', 'Name'],
                ExtraFilter: "Status = 'Active'",
                OrderBy: 'Name ASC',
                ResultType: 'simple'
            },
            {
                EntityName: 'MJ_BizApps_Common: People',
                Fields: ['ID', 'DisplayName'],
                OrderBy: 'DisplayName ASC',
                MaxRows: 500,
                ResultType: 'simple'
            },
        ];

        if (!this.IsNew && this.MeetingID) {
            queries.push(
                {
                    EntityName: 'Committees: Meeting Governances',
                    Fields: ['ID', 'CommitteeID'],
                    ExtraFilter: `MeetingID = '${this.MeetingID}'`,
                    ResultType: 'simple'
                },
                {
                    EntityName: 'MJ_BizApps_Tasks: Meeting Attendees',
                    Fields: ['ID', 'PersonID', 'Person', 'AttendanceStatus'],
                    ExtraFilter: `MeetingID = '${this.MeetingID}'`,
                    OrderBy: 'Person ASC',
                    ResultType: 'simple'
                },
                {
                    EntityName: 'MJ_BizApps_Tasks: Meeting Agenda Items',
                    Fields: ['ID', 'Sequence', 'Name', 'Type', 'DurationMinutes', 'Status', 'Presenter', 'PresenterPersonID'],
                    ExtraFilter: `MeetingID = '${this.MeetingID}'`,
                    OrderBy: 'Sequence ASC',
                    ResultType: 'simple'
                },
                {
                    EntityName: 'Committees: Motions',
                    Fields: ['ID', 'Sequence', 'Name', 'Result', 'ResultSummary', 'MovedByMembership', 'SecondedByMembership', 'YesCount', 'NoCount', 'AbstainCount'],
                    ExtraFilter: `MeetingID = '${this.MeetingID}'`,
                    OrderBy: 'Sequence ASC',
                    ResultType: 'simple'
                }
            );
        }

        const [results, isStaff] = await Promise.all([
            rv.RunViews(queries),
            CommitteePermissionHelper.IsStaffUser(),
        ]);

        const [committeesResult, peopleResult, govResult, attendeesResult, agendaResult, motionsResult] = results;

        const allCommittees = committeesResult?.Success
            ? committeesResult.Results as { ID: string; Name: string }[]
            : [];

        if (isStaff) {
            this.Committees = allCommittees;
        } else {
            const officerCommitteeIDs = await CommitteePermissionHelper.GetOfficerCommitteeIDs();
            this.Committees = officerCommitteeIDs.size > 0
                ? allCommittees.filter(c => officerCommitteeIDs.has(c.ID))
                : allCommittees;
        }

        if (peopleResult?.Success) {
            this.AllPeople = peopleResult.Results as { ID: string; DisplayName: string }[];
        }
        if (govResult?.Success && govResult.Results.length > 0) {
            const govRow = govResult.Results[0] as { ID: string; CommitteeID: string };
            this.SelectedCommitteeID = govRow.CommitteeID;
        }
        if (attendeesResult?.Success) {
            this.Attendees = attendeesResult.Results.map((r: Record<string, unknown>) => ({
                ID: r['ID'] as string,
                PersonID: r['PersonID'] as string,
                DisplayName: (r['Person'] as string) || '',
                Status: (r['AttendanceStatus'] as AttendeeRow['Status']) || 'Unknown',
                IsNew: false,
                IsRemoved: false
            }));
        }
        if (agendaResult?.Success) {
            this.AgendaItems = agendaResult.Results;
        }
        if (motionsResult?.Success) {
            this.Motions = motionsResult.Results;
        }
    }

    private async ensureCommitteeLinkAndGovernance(): Promise<void> {
        if (!this.Meeting || !this.SelectedCommitteeID) return;
        const md = new Metadata();
        const rv = new RunView();
        const committeeEntityId = md.EntityByName('Committees: Committees')?.ID ?? COMMITTEES_ENTITY_ID;

        const [linksR, govsR] = await rv.RunViews([
            {
                EntityName: 'MJ_BizApps_Tasks: Meeting Links',
                ExtraFilter: `MeetingID = '${this.Meeting.ID}' AND EntityID = '${committeeEntityId}' AND RecordID = '${this.SelectedCommitteeID}'`,
                Fields: ['ID'],
                MaxRows: 1,
                ResultType: 'simple'
            },
            {
                EntityName: 'Committees: Meeting Governances',
                ExtraFilter: `MeetingID = '${this.Meeting.ID}'`,
                ResultType: 'entity_object'
            }
        ]);

        if (linksR.Success && (linksR.Results?.length ?? 0) === 0) {
            const link = await md.GetEntityObject<mjBizAppsTasksMeetingLinkEntity>('MJ_BizApps_Tasks: Meeting Links');
            link.NewRecord();
            link.MeetingID = this.Meeting.ID;
            link.EntityID = committeeEntityId;
            link.RecordID = this.SelectedCommitteeID;
            await link.Save();
        }

        const existingGov = govsR.Success && govsR.Results?.length > 0
            ? (govsR.Results[0] as mjBizAppsCommitteesMeetingGovernanceEntity)
            : await md.GetEntityObject<mjBizAppsCommitteesMeetingGovernanceEntity>('Committees: Meeting Governances');
        if (!existingGov.IsSaved) {
            existingGov.NewRecord();
            existingGov.MeetingID = this.Meeting.ID;
        }
        existingGov.CommitteeID = this.SelectedCommitteeID;
        await existingGov.Save();
    }

    private async saveAttendees(): Promise<void> {
        const md = new Metadata();

        for (const attendee of this.Attendees.filter(a => a.IsRemoved && !a.IsNew)) {
            const entity = await md.GetEntityObject<mjBizAppsTasksMeetingAttendeeEntity>('MJ_BizApps_Tasks: Meeting Attendees');
            await entity.Load(attendee.ID!);
            await entity.Delete();
        }

        for (const attendee of this.Attendees.filter(a => a.IsNew && !a.IsRemoved)) {
            const entity = await md.GetEntityObject<mjBizAppsTasksMeetingAttendeeEntity>('MJ_BizApps_Tasks: Meeting Attendees');
            entity.NewRecord();
            entity.MeetingID = this.Meeting!.ID;
            entity.PersonID = attendee.PersonID;
            entity.AttendanceStatus = attendee.Status;
            await entity.Save();
        }
    }

    private toLocalDateTimeString(date: Date): string {
        const d = new Date(date);
        const offset = d.getTimezoneOffset();
        const local = new Date(d.getTime() - offset * 60 * 1000);
        return local.toISOString().slice(0, 16);
    }
}

export function LoadMeetingEditDialog() { }
