import { UUIDsEqual } from '@memberjunction/global';
import { Component, EventEmitter, Input, Output, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, inject } from '@angular/core';
import { Metadata, RunView, type RunViewParams } from '@memberjunction/core';
import {
    EnsureMeetingGovernanceOperation,
    NormalizeUuid,
    SanitizeCallerErrorMessage,
} from '@mj-biz-apps/committees-core';
import { mjBizAppsCommitteesMeetingGovernanceEntity } from '@mj-biz-apps/committees-entities';
import {
    mjBizAppsTasksMeetingAgendaItemEntity,
    mjBizAppsTasksMeetingAttendeeEntity,
    mjBizAppsTasksMeetingEntity,
} from '@mj-biz-apps/tasks-entities';
import { AgendaItemDialogResult } from '../agenda/agenda-item-edit-dialog.component';
import { MotionDialogResult } from '../motions/motion-edit-dialog.component';
import { CommitteePermissionHelper } from '../shared/committee-permission-helper';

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
    IsOrganizer?: boolean;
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
    /** Tracks persisted committee ownership separately from the dropdown selection (M-05). */
    PersistedCommitteeID: string | null = null;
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
        const organizerId = this.Meeting?.OrganizerPersonID ?? null;
        return this.AllPeople.filter(p =>
            !this.VisibleAttendees.some(a => UUIDsEqual(a.PersonID, p.ID)) &&
            !(organizerId != null && UUIDsEqual(p.ID, organizerId))
        );
    }

    IsOrganizerAttendee(attendee: AttendeeRow): boolean {
        return Boolean(attendee.IsOrganizer) ||
            (this.Meeting?.OrganizerPersonID != null && UUIDsEqual(attendee.PersonID, this.Meeting.OrganizerPersonID));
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
        this.Meeting.EndsAt = new Date(this.EndDateTimeLocal);

        this.IsSaving = true;
        this.ErrorMessage = '';
        this.cdr.markForCheck();

        let stage: 'meeting' | 'governance' | 'attendees' = 'meeting';
        try {
            if (!this.Meeting.OrganizerPersonID) {
                const organizerId = await CommitteePermissionHelper.GetCurrentPersonID();
                if (!organizerId) {
                    this.ErrorMessage = 'Could not resolve an organizer person record for your account.';
                    return;
                }
                this.Meeting.OrganizerPersonID = organizerId;
            }
            if (!this.Meeting.TimeZone?.trim()) {
                this.Meeting.TimeZone = this.resolveDefaultTimeZone();
            }

            const success = await this.Meeting.Save();
            if (!success) {
                this.ErrorMessage = SanitizeCallerErrorMessage(
                    this.Meeting.LatestResult?.CompleteMessage ?? this.Meeting.LatestResult?.Message,
                    'Failed to save meeting. Please try again.'
                );
                return;
            }

            stage = 'governance';
            const govResult = await this.ensureCommitteeLinkAndGovernance();
            if (!govResult.Success) {
                const detail = SanitizeCallerErrorMessage(
                    govResult.ErrorMessage,
                    'Failed to save committee meeting governance.'
                );
                this.ErrorMessage = `Meeting changes were saved, but committee governance could not be updated: ${detail}`;
                return;
            }

            stage = 'attendees';
            const attendeeResult = await this.saveAttendees();
            if (!attendeeResult.Success) {
                const detail = SanitizeCallerErrorMessage(
                    attendeeResult.ErrorMessage,
                    'Failed to save meeting attendees.'
                );
                this.ErrorMessage = `Meeting and committee governance were saved, but attendee updates failed: ${detail}`;
                return;
            }

            this.DialogClosed.emit({ Saved: true, Meeting: this.Meeting });
        } catch (error) {
            const raw = error instanceof Error ? error.message : String(error);
            const detail = SanitizeCallerErrorMessage(raw, 'An unexpected error occurred while saving the meeting.');
            if (stage === 'meeting') {
                this.ErrorMessage = detail;
            } else if (stage === 'governance') {
                this.ErrorMessage = `Meeting changes were saved, but committee governance could not be updated: ${detail}`;
            } else {
                this.ErrorMessage = `Meeting and committee governance were saved, but attendee updates failed: ${detail}`;
            }
        } finally {
            this.IsSaving = false;
            this.cdr.markForCheck();
        }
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
        if (this.IsSaving || !this.SelectedPersonID) return;
        const person = this.AllPeople.find(p => UUIDsEqual(p.ID, this.SelectedPersonID));
        if (!person) return;
        if (this.Meeting?.OrganizerPersonID && UUIDsEqual(person.ID, this.Meeting.OrganizerPersonID)) {
            this.SelectedPersonID = null;
            this.cdr.markForCheck();
            return;
        }
        if (this.VisibleAttendees.some(a => UUIDsEqual(a.PersonID, person.ID))) {
            this.SelectedPersonID = null;
            this.cdr.markForCheck();
            return;
        }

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
        if (this.IsSaving || this.IsOrganizerAttendee(attendee)) return;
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
        if (!this.EndDateTimeLocal) {
            return 'End date/time is required.';
        }
        if (this.EndDateTimeLocal <= this.StartDateTimeLocal) {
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
            const start = new Date();
            start.setHours(start.getHours() + 1, 0, 0, 0);
            const startLocal = this.toLocalDateTimeString(start);
            let end = new Date(start.getTime() + 60 * 60 * 1000);
            let endLocal = this.toLocalDateTimeString(end);
            // Guard against DST fall-back hour where +60 elapsed minutes formats to the same local HH:MM (L10-02).
            while (endLocal <= startLocal) {
                end = new Date(end.getTime() + 60 * 60 * 1000);
                endLocal = this.toLocalDateTimeString(end);
            }
            this.StartDateTimeLocal = startLocal;
            this.EndDateTimeLocal = endLocal;
            this.Meeting.StartsAt = start;
            this.Meeting.EndsAt = end;
            this.Meeting.TimeZone = this.resolveDefaultTimeZone();
            const organizerPersonId = await CommitteePermissionHelper.GetCurrentPersonID();
            if (organizerPersonId) {
                this.Meeting.OrganizerPersonID = organizerPersonId;
            }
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
                    Fields: ['ID', 'PersonID', 'Person', 'AttendanceStatus', 'Role'],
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
            this.SelectedCommitteeID = this.matchCommitteeOptionId(govRow.CommitteeID);
            this.PersistedCommitteeID = govRow.CommitteeID;
        }
        if (attendeesResult?.Success) {
            this.Attendees = attendeesResult.Results.map((r: Record<string, unknown>) => ({
                ID: r['ID'] as string,
                PersonID: r['PersonID'] as string,
                DisplayName: (r['Person'] as string) || '',
                Status: (r['AttendanceStatus'] as AttendeeRow['Status']) || 'Unknown',
                IsNew: false,
                IsRemoved: false,
                IsOrganizer: r['Role'] === 'Organizer',
            }));
        }
        if (agendaResult?.Success) {
            this.AgendaItems = agendaResult.Results;
        }
        if (motionsResult?.Success) {
            this.Motions = motionsResult.Results;
        }
    }

    private async ensureCommitteeLinkAndGovernance(): Promise<{ Success: boolean; ErrorMessage?: string }> {
        if (!this.Meeting || !this.SelectedCommitteeID) return { Success: true };
        const normalizedCommitteeId = NormalizeUuid(this.SelectedCommitteeID);
        if (!normalizedCommitteeId) {
            return { Success: false, ErrorMessage: 'Please select a valid committee.' };
        }

        const result = await new EnsureMeetingGovernanceOperation().Execute({
            MeetingID: this.Meeting.ID,
            CommitteeID: normalizedCommitteeId,
            EnsureCommitteeLink: true,
            EnsureCommitteeMeetingType: false,
        });
        if (!result.Success || !result.Output) {
            return {
                Success: false,
                ErrorMessage: SanitizeCallerErrorMessage(
                    result.ErrorMessage,
                    'Failed to save committee meeting governance.'
                ),
            };
        }

        // Preserve exact-case committee option value so the disabled Angular <select> stays matched (L8-03, L9-01).
        this.SelectedCommitteeID = this.matchCommitteeOptionId(result.Output.CommitteeID);
        this.PersistedCommitteeID = result.Output.CommitteeID;
        return { Success: true };
    }

    private matchCommitteeOptionId(committeeId: string): string {
        const matchedOption = this.Committees.find(c => UUIDsEqual(c.ID, committeeId));
        return matchedOption ? matchedOption.ID : committeeId;
    }

    private resolveDefaultTimeZone(): string {
        try {
            const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
            if (typeof tz === 'string' && tz.trim().length > 0 && tz.trim().length <= 64) {
                return tz.trim();
            }
        } catch {
            // Fallback to UTC when Intl timezone resolution is unavailable.
        }
        return 'UTC';
    }

    private async saveAttendees(): Promise<{ Success: boolean; ErrorMessage?: string }> {
        const md = new Metadata();

        for (const attendee of this.Attendees.filter(a => a.IsRemoved && !a.IsNew)) {
            if (this.IsOrganizerAttendee(attendee)) {
                attendee.IsRemoved = false;
                continue;
            }
            if (!attendee.ID) {
                return {
                    Success: false,
                    ErrorMessage: `Cannot remove attendee ${attendee.DisplayName || attendee.PersonID}: missing attendee record ID.`,
                };
            }
            const entity = await md.GetEntityObject<mjBizAppsTasksMeetingAttendeeEntity>('MJ_BizApps_Tasks: Meeting Attendees');
            if (!entity) {
                return { Success: false, ErrorMessage: 'Could not initialize meeting attendee entity.' };
            }
            const loaded = await entity.Load(attendee.ID);
            if (!loaded) {
                return {
                    Success: false,
                    ErrorMessage: entity.LatestResult?.CompleteMessage ?? entity.LatestResult?.Message ?? `Failed to load attendee ${attendee.DisplayName || attendee.PersonID} for removal.`,
                };
            }
            // Recheck freshly loaded attendee identity & role before deleting (catches concurrent organizer promotion — M10-05).
            if (
                !UUIDsEqual(entity.MeetingID, this.Meeting!.ID) ||
                !UUIDsEqual(entity.PersonID, attendee.PersonID)
            ) {
                return {
                    Success: false,
                    ErrorMessage: `Attendee ${attendee.DisplayName || attendee.PersonID} changed concurrently; reload and try again.`,
                };
            }
            if (
                entity.Role === 'Organizer' ||
                (this.Meeting?.OrganizerPersonID != null && UUIDsEqual(entity.PersonID, this.Meeting.OrganizerPersonID))
            ) {
                attendee.IsOrganizer = true;
                attendee.IsRemoved = false;
                return {
                    Success: false,
                    ErrorMessage: `Cannot remove ${attendee.DisplayName || attendee.PersonID} because they are the meeting organizer.`,
                };
            }
            const deleted = await entity.Delete();
            if (!deleted) {
                return {
                    Success: false,
                    ErrorMessage: entity.LatestResult?.CompleteMessage ?? entity.LatestResult?.Message ?? `Failed to remove attendee ${attendee.DisplayName || attendee.PersonID}.`,
                };
            }
            this.Attendees = this.Attendees.filter(a => a !== attendee);
        }

        for (const attendee of this.Attendees.filter(a => a.IsNew && !a.IsRemoved)) {
            // Tasks' MeetingEntityServer.Save() automatically creates/maintains the Organizer attendee under UX_MeetingAttendee_Person (M9-02).
            if (this.IsOrganizerAttendee(attendee)) {
                attendee.IsNew = false;
                continue;
            }
            const entity = await md.GetEntityObject<mjBizAppsTasksMeetingAttendeeEntity>('MJ_BizApps_Tasks: Meeting Attendees');
            if (!entity) {
                return { Success: false, ErrorMessage: 'Could not initialize meeting attendee entity.' };
            }
            entity.NewRecord();
            entity.MeetingID = this.Meeting!.ID;
            entity.PersonID = attendee.PersonID;
            entity.AttendanceStatus = attendee.Status;
            const saved = await entity.Save();
            if (!saved) {
                return {
                    Success: false,
                    ErrorMessage: entity.LatestResult?.CompleteMessage ?? entity.LatestResult?.Message ?? `Failed to add attendee ${attendee.DisplayName || attendee.PersonID}.`,
                };
            }
            attendee.ID = entity.ID;
            attendee.IsNew = false;
        }

        return { Success: true };
    }

    private toLocalDateTimeString(date: Date): string {
        const d = new Date(date);
        const offset = d.getTimezoneOffset();
        const local = new Date(d.getTime() - offset * 60 * 1000);
        return local.toISOString().slice(0, 16);
    }
}

export function LoadMeetingEditDialog() { }
