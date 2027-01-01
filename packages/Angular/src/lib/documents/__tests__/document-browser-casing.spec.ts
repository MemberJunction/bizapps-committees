import '@angular/compiler';
import { ChangeDetectorRef, Injector, runInInjectionContext } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EntityInfo, Metadata, RunView, type RunViewResult } from '@memberjunction/core';
import { NavigationService } from '@memberjunction/ng-shared';
import { CommitteeTaskService } from '@mj-biz-apps/committees-core';
import { CommitteePermissionHelper } from '../../shared/committee-permission-helper';
import { DocumentBrowserComponent } from '../document-browser.component';

const COMMITTEE_UPPER = '2222ABCD-2222-4222-8222-2222CDEF2222';
const COMMITTEE_LOWER = COMMITTEE_UPPER.toLowerCase();
const MEETING_UPPER = '1111ABCD-1111-4111-8111-1111EFAB1111';
const FILE_UPPER = '3333ABCD-3333-4333-8333-3333EFAB3333';
const COMM_ENT_ID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';
const MTG_ENT_ID = '6666ABCD-6666-4666-8666-6666EFAB6666';
const AGENDA_ENT_ID = '7777ABCD-7777-4777-8777-7777EFAB7777';
const TASK_ENT_ID = '8888ABCD-8888-4888-8888-8888EFAB8888';

function makeEnt(id: string, name: string): EntityInfo {
    const e = new EntityInfo();
    e.ID = id;
    e.Name = name;
    return e;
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

describe('DocumentBrowserComponent mixed-case committee UUID correlation (M9-01)', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('resolves visible files, CommitteeNames, and CommitteeFilter when Meeting Links store canonical lowercase committee UUIDs and committees/memberships use uppercase UUIDs', async () => {
        const injector = Injector.create({
            providers: [
                { provide: ChangeDetectorRef, useValue: { markForCheck: vi.fn(), detectChanges: vi.fn() } },
                { provide: NavigationService, useValue: {} },
            ],
        });
        const comp = runInInjectionContext(injector, () => new DocumentBrowserComponent());

        vi.spyOn(CommitteePermissionHelper, 'IsStaffUser').mockResolvedValue(false);
        vi.spyOn(CommitteePermissionHelper, 'IsOfficerInAny').mockResolvedValue(false);
        vi.spyOn(CommitteePermissionHelper, 'GetMemberCommitteeIDs').mockResolvedValue(new Set([COMMITTEE_UPPER]));
        vi.spyOn(CommitteeTaskService.prototype, 'GetTasks').mockResolvedValue([]);
        vi.spyOn(Metadata.prototype, 'EntityByName').mockImplementation((name: string) => {
            if (name === 'Committees: Committees') return makeEnt(COMM_ENT_ID, name);
            if (name === 'MJ_BizApps_Tasks: Meetings') return makeEnt(MTG_ENT_ID, name);
            if (name === 'MJ_BizApps_Tasks: Meeting Agenda Items') return makeEnt(AGENDA_ENT_ID, name);
            if (name === 'MJ_BizApps_Tasks: Tasks') return makeEnt(TASK_ENT_ID, name);
            throw new Error(`Unexpected entity ${name}`);
        });

        const runViewsSpy = vi.spyOn(RunView.prototype, 'RunViews').mockResolvedValueOnce([
            okView([{ FileID: FILE_UPPER, EntityID: MTG_ENT_ID, RecordID: MEETING_UPPER.toLowerCase() }]),
            okView([{ ID: 'cat1', Name: 'Minutes' }]),
            okView([{ ID: COMMITTEE_UPPER, Name: 'Audit Committee' }]),
            // Canonical lowercase Meeting Link RecordID + series-only row with MeetingID: null (M10-03)!
            okView([
                { MeetingID: null, RecordID: COMMITTEE_LOWER },
                { MeetingID: MEETING_UPPER, RecordID: COMMITTEE_LOWER },
            ]),
            okView([]),
        ]);
        vi.spyOn(RunView.prototype, 'RunView').mockResolvedValueOnce(
            okView([{ ID: FILE_UPPER.toLowerCase(), Name: 'Q3 Minutes.pdf', Category: 'Minutes', Description: '' }])
        );

        await comp.ngOnInit();

        expect(runViewsSpy.mock.calls[0][0][3].ExtraFilter).toContain('MeetingID IS NOT NULL');
        expect(comp.Committees).toEqual([{ ID: COMMITTEE_UPPER, Name: 'Audit Committee' }]);
        expect(comp.Files).toHaveLength(1);
        expect(comp.Files[0]['CommitteeNames']).toEqual(['Audit Committee']);

        comp.OnCommitteeFilterChanged(COMMITTEE_UPPER);
        expect(comp.FilteredFiles).toHaveLength(1);
    });
});
