import '@angular/compiler';
import { ChangeDetectorRef, Injector, runInInjectionContext } from '@angular/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    BaseEntityResult,
    EntityFieldInfo,
    EntityInfo,
    Metadata,
    RunView,
    type RemoteOpResult,
    type RunViewResult,
} from '@memberjunction/core';
import {
    EnsureMeetingGovernanceOperation,
    type EnsureMeetingGovernanceOperationOutput,
} from '@mj-biz-apps/committees-core';
import {
    mjBizAppsTasksMeetingAttendeeEntity,
    mjBizAppsTasksMeetingEntity,
} from '@mj-biz-apps/tasks-entities';
import { CommitteePermissionHelper } from '../../shared/committee-permission-helper';
import { MeetingEditDialogComponent, type MeetingDialogResult } from '../meeting-edit-dialog.component';

const MEETING_ID = '1111abcd-1111-4111-8111-1111efab1111';
const COMMITTEE_ID_A = '2222abcd-2222-4222-8222-2222cdef2222';
const GOVERNANCE_ID = '4444abcd-4444-4444-8444-4444efab4444';
const LINK_ID = '5555abcd-5555-4555-8555-5555cdef5555';
const ORGANIZER_PERSON_ID = '6666abcd-6666-4666-8666-6666cdef6660';
const PERSON_ID_1 = '6666abcd-6666-4666-8666-6666cdef6661';
const PERSON_ID_2 = '6666abcd-6666-4666-8666-6666cdef6662';
const ATTENDEE_ID_1 = '7777abcd-7777-4777-8777-7777cdef7771';
const ATTENDEE_ID_2 = '7777abcd-7777-4777-8777-7777cdef7772';
const ATTENDEE_ID_DEL = '7777abcd-7777-4777-8777-7777cdef7779';

function makeEntityInfo(
    name: string,
    fieldDefs: Array<{ name: string; type: string; allowsNull?: boolean; pk?: boolean }>
): EntityInfo {
    const info = new EntityInfo();
    info.ID = '9999abcd-9999-4999-8999-9999cdef9999';
    info.Name = name;
    for (const def of fieldDefs) {
        info.Fields.push(
            new EntityFieldInfo({
                Name: def.name,
                DisplayName: def.name,
                Type: def.type,
                AllowsNull: def.allowsNull ?? def.name !== 'ID',
                IsPrimaryKey: def.pk ?? def.name === 'ID',
                AllowUpdateAPI: true,
                IsVirtual: false,
                ReadOnly: false,
            })
        );
    }
    return info;
}

function createDialog(): { dialog: MeetingEditDialogComponent; emitted: MeetingDialogResult[] } {
    const injector = Injector.create({
        providers: [
            {
                provide: ChangeDetectorRef,
                useValue: { markForCheck: vi.fn(), detectChanges: vi.fn() },
            },
        ],
    });
    const dialog = runInInjectionContext(injector, () => new MeetingEditDialogComponent());
    const emitted: MeetingDialogResult[] = [];
    dialog.DialogClosed.subscribe((r) => emitted.push(r));
    return { dialog, emitted };
}

function makeRealisticMeeting(options?: {
    saveOk?: boolean;
    errorMsg?: string;
    prepopulated?: boolean;
}): mjBizAppsTasksMeetingEntity {
    const info = makeEntityInfo('MJ_BizApps_Tasks: Meetings', [
        { name: 'ID', type: 'uniqueidentifier', pk: true, allowsNull: false },
        { name: 'Name', type: 'nvarchar', allowsNull: false },
        { name: 'StartsAt', type: 'datetimeoffset', allowsNull: false },
        { name: 'EndsAt', type: 'datetimeoffset', allowsNull: false },
        { name: 'TimeZone', type: 'nvarchar', allowsNull: false },
        { name: 'OrganizerPersonID', type: 'uniqueidentifier', allowsNull: false },
        { name: 'Status', type: 'nvarchar', allowsNull: false },
        { name: 'LocationType', type: 'nvarchar', allowsNull: false },
    ]);
    const meeting = new mjBizAppsTasksMeetingEntity(info);
    if (options?.prepopulated !== false) {
        meeting.ID = MEETING_ID;
        meeting.Name = 'Quarterly Governance Review';
        meeting.StartsAt = new Date('2026-06-01T15:00:00Z');
        meeting.EndsAt = new Date('2026-06-01T16:00:00Z');
        meeting.TimeZone = 'UTC';
        meeting.OrganizerPersonID = ORGANIZER_PERSON_ID;
        meeting.Status = 'Scheduled';
        meeting.LocationType = 'Virtual';
    } else {
        vi.spyOn(meeting, 'NewRecord').mockImplementation(() => {
            meeting.ID = MEETING_ID;
            return true;
        });
    }
    vi.spyOn(meeting, 'Save').mockImplementation(async () => {
        // Validate realistic required Tasks fields BEFORE saving (M8-04)
        const validation = meeting.Validate();
        if (!validation.Success) {
            const res = new BaseEntityResult();
            res.Success = false;
            res.Message = validation.Errors.map((e) => e.Message).join('; ');
            meeting.RegisterResultHistoryEntry(res);
            return false;
        }
        if (options?.saveOk === false) {
            const res = new BaseEntityResult();
            res.Success = false;
            res.Message = options.errorMsg ?? 'Meeting save failed';
            meeting.RegisterResultHistoryEntry(res);
            return false;
        }
        return true;
    });
    return meeting;
}

function makeRealAttendee(options: {
    id: string;
    meetingId?: string;
    personId?: string;
    role?: mjBizAppsTasksMeetingAttendeeEntity['Role'];
    loadOk?: boolean;
    deleteOk?: boolean;
    saveOk?: boolean;
    errorMsg?: string;
    onSave?: () => Promise<void>;
}): mjBizAppsTasksMeetingAttendeeEntity {
    const info = makeEntityInfo('MJ_BizApps_Tasks: Meeting Attendees', [
        { name: 'ID', type: 'uniqueidentifier', pk: true, allowsNull: false },
        { name: 'MeetingID', type: 'uniqueidentifier', allowsNull: false },
        { name: 'PersonID', type: 'uniqueidentifier', allowsNull: false },
        { name: 'Role', type: 'nvarchar', allowsNull: false },
        { name: 'AttendanceStatus', type: 'nvarchar', allowsNull: false },
    ]);
    const attendee = new mjBizAppsTasksMeetingAttendeeEntity(info);
    vi.spyOn(attendee, 'NewRecord').mockImplementation(() => {
        attendee.ID = options.id;
        return true;
    });
    vi.spyOn(attendee, 'Load').mockImplementation(async (id: string) => {
        if (options.loadOk === false) {
            const res = new BaseEntityResult();
            res.Success = false;
            res.Message = options.errorMsg ?? 'Attendee load failed';
            attendee.RegisterResultHistoryEntry(res);
            return false;
        }
        attendee.ID = id;
        attendee.MeetingID = options.meetingId ?? MEETING_ID;
        attendee.PersonID = options.personId ?? PERSON_ID_1;
        attendee.Role = options.role ?? 'Required';
        return true;
    });
    vi.spyOn(attendee, 'Delete').mockImplementation(async () => {
        if (options.deleteOk === false) {
            const res = new BaseEntityResult();
            res.Success = false;
            res.Message = options.errorMsg ?? 'Attendee delete failed';
            attendee.RegisterResultHistoryEntry(res);
            return false;
        }
        return true;
    });
    vi.spyOn(attendee, 'Save').mockImplementation(async () => {
        if (options.onSave) {
            await options.onSave();
        }
        if (options.saveOk === false) {
            const res = new BaseEntityResult();
            res.Success = false;
            res.Message = options.errorMsg ?? 'Attendee save failed';
            attendee.RegisterResultHistoryEntry(res);
            return false;
        }
        return true;
    });
    return attendee;
}

function makeOpSuccess(committeeId: string): RemoteOpResult<EnsureMeetingGovernanceOperationOutput> {
    return {
        Success: true,
        Output: {
            MeetingID: MEETING_ID,
            CommitteeID: committeeId,
            GovernanceID: GOVERNANCE_ID,
            GovernanceCreated: true,
            GovernanceUpdated: false,
            MeetingLinkID: LINK_ID,
            MeetingLinkCreated: true,
            MeetingLinkNormalized: false,
            MeetingTypeAssigned: false,
            MeetingTypeID: null,
        },
    };
}

function okView<T>(results: T[]): RunViewResult<T> {
    return {
        Success: true,
        Results: results,
        UserViewRunID: '',
        RowCount: results.length,
        TotalRowCount: results.length,
        ExecutionTime: 1,
        ErrorMessage: '',
    };
}

describe('MeetingEditDialogComponent RemoteOperation, scheduling realism, & attendee safety (H6, M8-04, M8-05, L8-02, L8-03)', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        vi.spyOn(CommitteePermissionHelper, 'GetCurrentPersonID').mockResolvedValue(ORGANIZER_PERSON_ID);
        vi.spyOn(CommitteePermissionHelper, 'IsStaffUser').mockResolvedValue(true);
    });

    it('initializes StartsAt, EndsAt (+60m), and OrganizerPersonID on new meeting scheduling, preserves selector option casing, and invokes EnsureMeetingGovernanceOperation (M8-04, L8-03)', async () => {
        const { dialog, emitted } = createDialog();
        const freshMeeting = makeRealisticMeeting({ prepopulated: false });

        vi.spyOn(Metadata.prototype, 'GetEntityObject').mockResolvedValueOnce(freshMeeting);
        vi.spyOn(RunView.prototype, 'RunViews').mockResolvedValueOnce([
            okView([{ ID: COMMITTEE_ID_A.toUpperCase(), Name: 'Audit Committee' }]),
            okView([{ ID: PERSON_ID_1, DisplayName: 'Alice' }]),
        ]);

        await dialog.ngOnInit();
        expect(dialog.StartDateTimeLocal).not.toBe('');
        expect(dialog.EndDateTimeLocal).not.toBe('');
        expect(dialog.EndDateTimeLocal > dialog.StartDateTimeLocal).toBe(true);
        expect(dialog.Meeting?.OrganizerPersonID).toBe(ORGANIZER_PERSON_ID);
        expect(typeof dialog.Meeting?.TimeZone).toBe('string');
        expect((dialog.Meeting?.TimeZone ?? '').length).toBeGreaterThan(0);

        dialog.Meeting!.Name = 'Board Audit Session';
        dialog.SelectedCommitteeID = COMMITTEE_ID_A.toUpperCase();

        let isSavingDuringOp = false;
        const execSpy = vi.spyOn(EnsureMeetingGovernanceOperation.prototype, 'Execute').mockImplementation(async () => {
            isSavingDuringOp = dialog.IsSaving;
            return makeOpSuccess(COMMITTEE_ID_A); // Lowercase canonical UUID returned by server
        });

        await dialog.OnSave();

        expect(isSavingDuringOp).toBe(true);
        expect(dialog.IsSaving).toBe(false);
        expect(execSpy).toHaveBeenCalledWith({
            MeetingID: MEETING_ID,
            CommitteeID: COMMITTEE_ID_A,
            EnsureCommitteeLink: true,
            EnsureCommitteeMeetingType: false,
        });
        // L8-03: SelectedCommitteeID preserves the exact-case option ID in Committees[]!
        expect(dialog.SelectedCommitteeID).toBe(COMMITTEE_ID_A.toUpperCase());
        expect(dialog.PersistedCommitteeID).toBe(COMMITTEE_ID_A);
        expect(emitted).toHaveLength(1);
        expect(emitted[0].Saved).toBe(true);
    });

    it('surfaces sanitized errors without emitting Saved: true when EnsureMeetingGovernanceOperation refuses or throws', async () => {
        const { dialog, emitted } = createDialog();
        dialog.Meeting = makeRealisticMeeting({ saveOk: true });
        dialog.SelectedCommitteeID = COMMITTEE_ID_A;
        dialog.StartDateTimeLocal = '2026-06-01T15:00';
        dialog.EndDateTimeLocal = '2026-06-01T16:00';

        vi.spyOn(EnsureMeetingGovernanceOperation.prototype, 'Execute').mockResolvedValueOnce({
            Success: false,
            ErrorMessage: 'Meeting already linked to another committee\nQuery: SELECT Secret FROM dbo.PrivateLinks',
        });
        const getEntitySpy = vi.spyOn(Metadata.prototype, 'GetEntityObject');

        await dialog.OnSave();
        expect(dialog.IsSaving).toBe(false);
        expect(dialog.PersistedCommitteeID).toBeNull();
        expect(dialog.ErrorMessage).toContain('Meeting changes were saved, but committee governance could not be updated');
        expect(dialog.ErrorMessage).not.toContain('SELECT Secret');
        expect(getEntitySpy).not.toHaveBeenCalled();
        expect(emitted).toHaveLength(0);

        vi.spyOn(EnsureMeetingGovernanceOperation.prototype, 'Execute').mockRejectedValueOnce(
            new Error('Network dropped\nParameters: ["secret"]')
        );
        await dialog.OnSave();
        expect(dialog.IsSaving).toBe(false);
        expect(dialog.ErrorMessage).toContain('committee governance could not be updated');
        expect(dialog.ErrorMessage).toContain('Network dropped');
        expect(dialog.ErrorMessage).not.toContain('secret');
        expect(emitted).toHaveLength(0);
    });

    it('blocks attendee add/remove mutations during deferred persistence, fails closed on missing removal ID, and tracks incremental retry state (M8-05, L8-02)', async () => {
        const { dialog, emitted } = createDialog();
        dialog.Meeting = makeRealisticMeeting({ saveOk: true });
        dialog.SelectedCommitteeID = COMMITTEE_ID_A;
        dialog.StartDateTimeLocal = '2026-06-01T15:00';
        dialog.EndDateTimeLocal = '2026-06-01T16:00';
        dialog.AllPeople = [
            { ID: PERSON_ID_1, DisplayName: 'First New' },
            { ID: PERSON_ID_2, DisplayName: 'Second New' },
        ];

        vi.spyOn(EnsureMeetingGovernanceOperation.prototype, 'Execute').mockResolvedValue(makeOpSuccess(COMMITTEE_ID_A));

        // 1. L8-02: Persisted removal missing ID fails cleanly & preserves pending removal row
        dialog.Attendees = [
            { ID: null, PersonID: PERSON_ID_1, DisplayName: 'Corrupt Row', Status: 'Present', IsNew: false, IsRemoved: true },
        ];
        await dialog.OnSave();
        expect(emitted).toHaveLength(0);
        expect(dialog.ErrorMessage).toContain('missing attendee record ID');
        expect(dialog.Attendees).toHaveLength(1);

        // 2. M8-05: During deferred attendee save, OnAddAttendee / OnRemoveAttendee are ignored!
        dialog.Attendees = [
            { ID: ATTENDEE_ID_DEL, PersonID: PERSON_ID_1, DisplayName: 'Removed Member', Status: 'Present', IsNew: false, IsRemoved: true },
            { ID: null, PersonID: PERSON_ID_1, DisplayName: 'First New', Status: 'Unknown', IsNew: true, IsRemoved: false },
            { ID: null, PersonID: PERSON_ID_2, DisplayName: 'Second New', Status: 'Unknown', IsNew: true, IsRemoved: false },
        ];

        const deletedEntity = makeRealAttendee({ id: ATTENDEE_ID_DEL, loadOk: true, deleteOk: true });
        const firstAdded = makeRealAttendee({
            id: ATTENDEE_ID_1,
            saveOk: true,
            onSave: async () => {
                // Attempt to mutate attendees while IsSaving === true -> MUST be ignored!
                dialog.SelectedPersonID = PERSON_ID_2;
                dialog.OnAddAttendee();
                dialog.OnRemoveAttendee(dialog.Attendees[0]);
            },
        });
        const secondFailed = makeRealAttendee({
            id: ATTENDEE_ID_2,
            saveOk: false,
            errorMsg: 'Duplicate attendee\nQuery: SELECT SecretAttendee FROM dbo.Attendees',
        });
        const secondRetryOk = makeRealAttendee({ id: ATTENDEE_ID_2, saveOk: true });

        const getEntitySpy = vi.spyOn(Metadata.prototype, 'GetEntityObject')
            .mockResolvedValueOnce(deletedEntity)
            .mockResolvedValueOnce(firstAdded)
            .mockResolvedValueOnce(secondFailed)
            .mockResolvedValueOnce(secondRetryOk);

        // Attempt 1: Delete ok, first add ok (concurrent mutations ignored), second add fails -> does NOT close dialog!
        await dialog.OnSave();
        expect(dialog.IsSaving).toBe(false);
        expect(emitted).toHaveLength(0);
        expect(dialog.ErrorMessage).toContain('Meeting and committee governance were saved, but attendee updates failed');
        expect(dialog.ErrorMessage).not.toContain('SELECT SecretAttendee');

        // Completed rows reconciled and no stray concurrent mutations occurred
        expect(dialog.Attendees).toHaveLength(2);
        expect(dialog.Attendees[0].ID).toBe(ATTENDEE_ID_1);
        expect(dialog.Attendees[0].IsNew).toBe(false);
        expect(dialog.Attendees[1].ID).toBeNull();
        expect(dialog.Attendees[1].IsNew).toBe(true);

        // Attempt 2: Only the failed second attendee is saved!
        await dialog.OnSave();
        expect(getEntitySpy).toHaveBeenCalledTimes(4);
        expect(dialog.Attendees[1].ID).toBe(ATTENDEE_ID_2);
        expect(dialog.Attendees[1].IsNew).toBe(false);
        expect(emitted).toHaveLength(1);
        expect(emitted[0].Saved).toBe(true);
    });

    it('excludes organizer from invite candidates, prevents organizer removal, and matches committee option casing on initial hydration (M9-02, L9-01)', async () => {
        const { dialog } = createDialog();
        dialog.MeetingID = MEETING_ID;
        const existingMeeting = makeRealisticMeeting({ prepopulated: true });
        vi.spyOn(existingMeeting, 'Load').mockResolvedValueOnce(true);
        vi.spyOn(Metadata.prototype, 'GetEntityObject').mockResolvedValueOnce(existingMeeting);
        vi.spyOn(RunView.prototype, 'RunViews').mockResolvedValueOnce([
            okView([{ ID: COMMITTEE_ID_A.toUpperCase(), Name: 'Audit Committee' }]),
            okView([
                { ID: ORGANIZER_PERSON_ID, DisplayName: 'Chair Organizer' },
                { ID: PERSON_ID_1, DisplayName: 'Alice Member' },
            ]),
            // Lowercase govRow.CommitteeID vs uppercase Committees[].ID (L9-01)
            okView([{ ID: GOVERNANCE_ID, CommitteeID: COMMITTEE_ID_A.toLowerCase() }]),
            okView([
                { ID: ATTENDEE_ID_1, PersonID: ORGANIZER_PERSON_ID, Person: 'Chair Organizer', AttendanceStatus: 'Present', Role: 'Organizer' },
            ]),
            okView([]),
            okView([]),
        ]);

        await dialog.ngOnInit();

        // L9-01: SelectedCommitteeID matches exact-case Committees[] option ID!
        expect(dialog.SelectedCommitteeID).toBe(COMMITTEE_ID_A.toUpperCase());
        expect(dialog.PersistedCommitteeID).toBe(COMMITTEE_ID_A.toLowerCase());

        // M9-02: Organizer excluded from AvailablePeople, OnAddAttendee ignores organizer, OnRemoveAttendee refuses removing organizer
        expect(dialog.AvailablePeople.map((p) => p.ID)).toEqual([PERSON_ID_1]);
        dialog.SelectedPersonID = ORGANIZER_PERSON_ID;
        dialog.OnAddAttendee();
        expect(dialog.Attendees).toHaveLength(1);

        const organizerRow = dialog.Attendees[0];
        expect(dialog.IsOrganizerAttendee(organizerRow)).toBe(true);
        dialog.OnRemoveAttendee(organizerRow);
        expect(organizerRow.IsRemoved).toBe(false);

        // M10-05: Attendee concurrently promoted to Organizer BEFORE delete is NOT deleted!
        const promotedRow = {
            ID: ATTENDEE_ID_2,
            PersonID: PERSON_ID_1,
            DisplayName: 'Alice Member',
            Status: 'Present' as const,
            IsNew: false,
            IsRemoved: true,
            IsOrganizer: false,
        };
        dialog.Attendees.push(promotedRow);
        dialog.StartDateTimeLocal = '2026-06-01T15:00';
        dialog.EndDateTimeLocal = '2026-06-01T16:00';
        vi.spyOn(EnsureMeetingGovernanceOperation.prototype, 'Execute').mockResolvedValueOnce(makeOpSuccess(COMMITTEE_ID_A));
        const promotedEntity = makeRealAttendee({
            id: ATTENDEE_ID_2,
            personId: PERSON_ID_1,
            role: 'Organizer',
            loadOk: true,
            deleteOk: true,
        });
        vi.spyOn(Metadata.prototype, 'GetEntityObject').mockResolvedValueOnce(promotedEntity);

        await dialog.OnSave();
        expect(promotedEntity.Delete).not.toHaveBeenCalled();
        expect(promotedRow.IsOrganizer).toBe(true);
        expect(promotedRow.IsRemoved).toBe(false);
        expect(dialog.ErrorMessage).toContain('meeting organizer');
    });
});
