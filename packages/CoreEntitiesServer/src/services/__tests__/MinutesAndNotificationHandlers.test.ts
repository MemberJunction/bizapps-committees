import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Metadata, RunView, type UserInfo } from '@memberjunction/core';
import { AIEngine } from '@memberjunction/aiengine';
import { MJGlobal } from '@memberjunction/global';
import { type mjBizAppsTasksMeetingEntity } from '@mj-biz-apps/tasks-entities';
import * as aiModel from '../aiModel.js';
import { MinutesService } from '../MinutesService.js';
import { SuccessionSuggestionService } from '../SuccessionSuggestionService.js';
import { InitCommitteeNotificationHandler } from '../../event-handlers/CommitteeNotificationHandler.js';

const MEETING_ID = '88888888-8888-4888-8888-888888888801';
const COMMITTEE_ID = '11111111-1111-4111-8111-111111111111';
const TERM_ID = '22222222-2222-4222-8222-222222222222';
const PERSON_ID = '66666666-6666-4666-8666-666666666601';

const ACTING_USER = { ID: 'user-1', Email: 'sec@example.org', Name: 'Secretary' } as UserInfo;

function mockMeetingEntity(name: string): mjBizAppsTasksMeetingEntity {
    const partial: Partial<mjBizAppsTasksMeetingEntity> = {
        Load: vi.fn().mockResolvedValue(true),
        ID: MEETING_ID,
        Name: name,
        StartsAt: new Date('2026-12-01T15:00:00Z'),
        LocationType: 'Virtual',
        Location: null,
        MeetingProvider: null,
    };
    return partial as mjBizAppsTasksMeetingEntity;
}

describe('MinutesService, SuccessionSuggestionService & CommitteeNotificationHandler (C4)', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        vi.spyOn(AIEngine.Instance, 'Config').mockResolvedValue();
    });

    it('rejects private/non-https transcriptURLOverride via SSRF guard before fetching', async () => {
        const service = new MinutesService();
        vi.spyOn(Metadata.prototype, 'GetEntityObject').mockResolvedValue(mockMeetingEntity('Security Review'));
        vi.spyOn(RunView.prototype, 'RunViews').mockResolvedValue([
            { Success: true, Results: [] },
            { Success: true, Results: [] },
            { Success: true, Results: [] },
            { Success: true, Results: [] },
            { Success: true, Results: [] },
            { Success: true, Results: [] },
        ] as Awaited<ReturnType<RunView['RunViews']>>);

        const res = await service.GenerateDraftMinutes(MEETING_ID, null, ACTING_USER, 'http://127.0.0.1/secret');
        expect(res.Success).toBe(false);
        expect(res.ErrorMessage).toContain('transcript URL');
    });

    it('queries C4 Tasks entities and Committee Motions in MinutesService.GenerateDraftMinutes', async () => {
        const service = new MinutesService();
        vi.spyOn(Metadata.prototype, 'GetEntityObject').mockResolvedValue(mockMeetingEntity('Q4 Audit Review'));

        const spyRunViews = vi.spyOn(RunView.prototype, 'RunViews').mockResolvedValue([
            { Success: true, Results: [{ ID: 'a-1', Sequence: 1, Name: 'Call to Order', Description: null, Type: 'Procedural', Status: 'Done', Outcome: 'Opened at 9:00', DurationMinutes: 5 }] },
            { Success: true, Results: [{ ID: 'm-1', Sequence: 1, Name: 'Approve Audit', Description: null, Result: 'Passed', ResultSummary: '7-0', YesCount: 7, NoCount: 0, AbstainCount: 0, Notes: null }] },
            { Success: true, Results: [{ ID: 'att-1', AttendanceStatus: 'Present', Person: 'Jane Doe', DisplayName: null }] },
            { Success: true, Results: [{ CommitteeID: COMMITTEE_ID, Committee: 'Audit Committee', QuorumRequired: 5, QuorumMet: true }] },
            { Success: true, Results: [{ RecordID: COMMITTEE_ID }] },
            { Success: true, Results: [{ ID: 'n-1', Kind: 'Notes', Title: 'Discussion', Body: 'Audit findings reviewed cleanly.' }] },
        ] as Awaited<ReturnType<RunView['RunViews']>>);

        const aiSpy = vi.spyOn(aiModel, 'CompletionWithFallback').mockResolvedValue('# Q4 Audit Review — Minutes');

        const res = await service.GenerateDraftMinutes(MEETING_ID, null, ACTING_USER);

        expect(res.Success).toBe(true);
        expect(res.Content).toBe('# Q4 Audit Review — Minutes');
        expect(spyRunViews).toHaveBeenCalledTimes(1);
        const batchArgs = spyRunViews.mock.calls[0][0].map(q => q.EntityName);
        expect(batchArgs).toEqual([
            'MJ_BizApps_Tasks: Meeting Agenda Items',
            'Committees: Motions',
            'MJ_BizApps_Tasks: Meeting Attendees',
            'Committees: Meeting Governances',
            'MJ_BizApps_Tasks: Meeting Links',
            'MJ_BizApps_Tasks: Meeting Notes',
        ]);
        expect(aiSpy.mock.calls[0][0]).toContain('Audit Committee');
        expect(aiSpy.mock.calls[0][0]).toContain('Audit findings reviewed cleanly.');
    });

    it('computes succession attendance rates from MJ_BizApps_Tasks: Meeting Attendees and ParentID terms', async () => {
        const service = new SuccessionSuggestionService();
        vi.spyOn(RunView.prototype, 'RunViews')
            .mockResolvedValueOnce([
                { Success: true, Results: [{ ID: COMMITTEE_ID, Name: 'Finance' }, { ID: 'other-comm', Name: 'Governance' }] },
                { Success: true, Results: [{ ID: TERM_ID, ParentID: COMMITTEE_ID, Status: 'Active' }, { ID: 'other-term', ParentID: 'other-comm', Status: 'Active' }] },
                { Success: true, Results: [{ ID: 'mem-other', TermID: 'other-term', PersonID: PERSON_ID, Person: 'Pat Candidate', Role: 'Member', RoleID: 'r-1', Status: 'Active', RenewalIntent: null }] },
                { Success: true, Results: [{ ID: MEETING_ID }] },
            ] as Awaited<ReturnType<RunView['RunViews']>>)
            .mockResolvedValueOnce([
                {
                    Success: true,
                    Results: [
                        { MeetingID: MEETING_ID, PersonID: PERSON_ID, AttendanceStatus: 'Present' },
                        { MeetingID: MEETING_ID, PersonID: PERSON_ID, AttendanceStatus: 'Absent' },
                    ],
                },
            ] as Awaited<ReturnType<RunView['RunViews']>>);

        vi.spyOn(aiModel, 'CompletionWithFallback').mockResolvedValue(
            JSON.stringify([{ PersonID: PERSON_ID, Fit: 'Strong Fit', Rationale: 'Active in Governance.' }])
        );

        const res = await service.GetSuggestions(COMMITTEE_ID, ACTING_USER);

        expect(res.Success).toBe(true);
        expect(res.Suggestions).toHaveLength(1);
        expect(res.Suggestions[0].PersonID).toBe(PERSON_ID);
        expect(res.Suggestions[0].AttendanceRate).toBe(50);
        expect(res.Suggestions[0].CurrentRoles).toContain('Governance');
    });

    it('registers global notification and sync subscription idempotently via InitCommitteeNotificationHandler', () => {
        InitCommitteeNotificationHandler();
        const store = MJGlobal.Instance.GetGlobalObjectStore();
        expect(store['___Committees___NotificationHandler___Subscription']).toBeDefined();
    });
});
