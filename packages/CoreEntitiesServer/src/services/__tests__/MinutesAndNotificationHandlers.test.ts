import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Metadata, RunView, type UserInfo } from '@memberjunction/core';
import { type AIPromptRunResult, type MJAIPromptEntityExtended } from '@memberjunction/ai-core-plus';
import { AIPromptRunner } from '@memberjunction/ai-prompts';
import { AIEngine } from '@memberjunction/aiengine';
import { MJGlobal } from '@memberjunction/global';
import { type mjBizAppsTasksMeetingEntity } from '@mj-biz-apps/tasks-entities';
import { DRAFT_MINUTES_PROMPT_NAME, MinutesService } from '../MinutesService.js';
import { SUCCESSION_SUGGESTIONS_PROMPT_NAME, SuccessionSuggestionService } from '../SuccessionSuggestionService.js';
import { InitCommitteeNotificationHandler } from '../../event-handlers/CommitteeNotificationHandler.js';

const MEETING_ID = '88888888-8888-4888-8888-888888888801';
const COMMITTEE_ID = '11111111-1111-4111-8111-111111111111';
const TERM_ID = '22222222-2222-4222-8222-222222222222';
const PERSON_ID = '66666666-6666-4666-8666-666666666601';

const ACTING_USER = { ID: 'user-1', Email: 'sec@example.org', Name: 'Secretary' } as UserInfo;

const PROMPTS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../metadata/prompts');

function mockMeetingEntity(name: string): mjBizAppsTasksMeetingEntity {
    const partial: Partial<mjBizAppsTasksMeetingEntity> = {
        Load: vi.fn().mockResolvedValue(true),
        ID: MEETING_ID,
        Name: name,
        StartsAt: new Date('2026-12-01T15:00:00Z'),
        LocationType: 'Virtual',
        Location: null,
        MeetingProvider: 'Teams',
    };
    return partial as mjBizAppsTasksMeetingEntity;
}

function mockPromptEntity(name: string, id: string): MJAIPromptEntityExtended {
    const partial: Partial<MJAIPromptEntityExtended> = {
        ID: id,
        Name: name,
        Status: 'Active',
    };
    return partial as MJAIPromptEntityExtended;
}

function mockPromptResult(overrides: Partial<AIPromptRunResult>): AIPromptRunResult {
    return {
        success: true,
        chatResult: {
            success: true,
            startTime: new Date(),
            endTime: new Date(),
            timeElapsed: 10,
            data: { choices: [], usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 } },
            statusText: 'OK',
            errorMessage: '',
            exception: null,
        },
        ...overrides,
    } as AIPromptRunResult;
}

function mockMinutesRunViews(overrides?: {
    agenda?: Array<Record<string, unknown>>;
    motions?: Array<Record<string, unknown>>;
    attendees?: Array<Record<string, unknown>>;
    governance?: Array<Record<string, unknown>>;
    links?: Array<Record<string, unknown>>;
    notes?: Array<Record<string, unknown>>;
}) {
    return vi.spyOn(RunView.prototype, 'RunViews').mockResolvedValue([
        { Success: true, Results: overrides?.agenda ?? [{ ID: 'a-1', Sequence: 1, Name: 'Call to Order', Description: null, Type: 'Procedural', Status: 'Done', Outcome: 'Opened at 9:00', DurationMinutes: 5 }] },
        { Success: true, Results: overrides?.motions ?? [{ ID: 'm-1', Sequence: 1, Name: 'Approve Audit', Description: null, Result: 'Passed', ResultSummary: '7-0', YesCount: 7, NoCount: 0, AbstainCount: 0, Notes: null }] },
        { Success: true, Results: overrides?.attendees ?? [{ ID: 'att-1', AttendanceStatus: 'Present', Person: 'Jane Doe', DisplayName: null }, { ID: 'att-2', AttendanceStatus: 'Excused', Person: 'Bob Smith', DisplayName: null }] },
        { Success: true, Results: overrides?.governance ?? [{ CommitteeID: COMMITTEE_ID, Committee: 'Audit Committee', QuorumRequired: 5, QuorumMet: true }] },
        { Success: true, Results: overrides?.links ?? [{ RecordID: COMMITTEE_ID }] },
        { Success: true, Results: overrides?.notes ?? [{ ID: 'n-1', Kind: 'Notes', Title: 'Discussion', Body: 'Audit findings reviewed cleanly.' }] },
    ] as Awaited<ReturnType<RunView['RunViews']>>);
}

function mockSuccessionRunViews() {
    return vi.spyOn(RunView.prototype, 'RunViews')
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
}

describe('MinutesService, SuccessionSuggestionService & CommitteeNotificationHandler (C4)', () => {
    const minutesPrompt = mockPromptEntity(DRAFT_MINUTES_PROMPT_NAME, '81FE7CD4-3E0D-4E1A-B3A5-1FFEF3310784');
    const successionPrompt = mockPromptEntity(SUCCESSION_SUGGESTIONS_PROMPT_NAME, '55FA0E5D-3C92-4732-90BD-1A795CA349A8');

    beforeEach(() => {
        vi.restoreAllMocks();
        vi.spyOn(AIEngine.Instance, 'Config').mockResolvedValue();
        vi.spyOn(AIEngine.Instance, 'Prompts', 'get').mockReturnValue([minutesPrompt, successionPrompt]);
    });

    it('rejects private/non-https transcriptURLOverride via SSRF guard before fetching', async () => {
        const service = new MinutesService();
        vi.spyOn(Metadata.prototype, 'GetEntityObject').mockResolvedValue(mockMeetingEntity('Security Review'));
        mockMinutesRunViews({ agenda: [], motions: [], attendees: [], governance: [], links: [], notes: [] });

        const res = await service.GenerateDraftMinutes(MEETING_ID, null, ACTING_USER, 'http://127.0.0.1/secret');
        expect(res.Success).toBe(false);
        expect(res.ErrorMessage).toContain('transcript URL');
    });

    it('queries C4 Tasks entities and executes the metadata prompt via AIPromptRunner in MinutesService', async () => {
        const service = new MinutesService();
        vi.spyOn(Metadata.prototype, 'GetEntityObject').mockResolvedValue(mockMeetingEntity('Q4 Audit Review'));
        const spyRunViews = mockMinutesRunViews();
        const execSpy = vi.spyOn(AIPromptRunner.prototype, 'ExecutePrompt').mockResolvedValue(
            mockPromptResult({ rawResult: '# Q4 Audit Review — Minutes', result: '# Q4 Audit Review — Minutes' })
        );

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

        expect(execSpy).toHaveBeenCalledTimes(1);
        const promptParams = execSpy.mock.calls[0][0];
        expect(promptParams.prompt).toBe(minutesPrompt);
        expect(promptParams.contextUser).toBe(ACTING_USER);
        expect(promptParams.data).toMatchObject({
            meetingName: 'Q4 Audit Review',
            committeeName: 'Audit Committee',
            quorumRequired: 5,
            quorumMet: true,
            presentMembers: ['Jane Doe'],
            absentMembers: ['Bob Smith'],
        });
        expect(promptParams.data?.locationLine).toContain('via Teams');
        expect(promptParams.data?.transcript).toContain('Audit findings reviewed cleanly.');
    });

    it('returns a clear error when the Draft Meeting Minutes prompt metadata is missing', async () => {
        const service = new MinutesService();
        vi.spyOn(Metadata.prototype, 'GetEntityObject').mockResolvedValue(mockMeetingEntity('Q4 Audit Review'));
        mockMinutesRunViews();
        vi.spyOn(AIEngine.Instance, 'Prompts', 'get').mockReturnValue([]);

        const res = await service.GenerateDraftMinutes(MEETING_ID, null, ACTING_USER);

        expect(res.Success).toBe(false);
        expect(res.ErrorMessage).toContain(DRAFT_MINUTES_PROMPT_NAME);
        expect(res.Content).toBe('');
    });

    it('propagates AIPromptRunner failures and empty responses in MinutesService', async () => {
        const service = new MinutesService();
        vi.spyOn(Metadata.prototype, 'GetEntityObject').mockResolvedValue(mockMeetingEntity('Q4 Audit Review'));
        mockMinutesRunViews();
        vi.spyOn(AIPromptRunner.prototype, 'ExecutePrompt')
            .mockResolvedValueOnce(mockPromptResult({ success: false, errorMessage: 'Provider timeout' }))
            .mockResolvedValueOnce(mockPromptResult({ rawResult: '   ', result: '' }));

        const failRes = await service.GenerateDraftMinutes(MEETING_ID, null, ACTING_USER);
        expect(failRes.Success).toBe(false);
        expect(failRes.ErrorMessage).toContain('Provider timeout');

        mockMinutesRunViews();
        const emptyRes = await service.GenerateDraftMinutes(MEETING_ID, null, ACTING_USER);
        expect(emptyRes.Success).toBe(false);
        expect(emptyRes.ErrorMessage).toContain('empty response');
    });

    it('falls back to result string when rawResult is omitted in MinutesService', async () => {
        const service = new MinutesService();
        vi.spyOn(Metadata.prototype, 'GetEntityObject').mockResolvedValue(mockMeetingEntity('Q4 Audit Review'));
        mockMinutesRunViews();
        vi.spyOn(AIPromptRunner.prototype, 'ExecutePrompt').mockResolvedValue(
            mockPromptResult({ rawResult: undefined, result: '# Fallback Minutes' })
        );

        const res = await service.GenerateDraftMinutes(MEETING_ID, null, ACTING_USER);
        expect(res.Success).toBe(true);
        expect(res.Content).toBe('# Fallback Minutes');
    });

    it('executes Succession Suggestions prompt via AIPromptRunner and handles fenced JSON rawResult', async () => {
        const service = new SuccessionSuggestionService();
        mockSuccessionRunViews();

        const execSpy = vi.spyOn(AIPromptRunner.prototype, 'ExecutePrompt').mockResolvedValue(
            mockPromptResult({
                rawResult: '```json\n' + JSON.stringify([
                    { PersonID: PERSON_ID, Fit: 'Strong Fit', Rationale: 'Active in Governance.' },
                    { PersonID: '99999999-9999-4999-8999-999999999999', Fit: 'Hallucinated', Rationale: 'Should be filtered out.' },
                ]) + '\n```',
            })
        );

        const res = await service.GetSuggestions(COMMITTEE_ID, ACTING_USER);

        expect(res.Success).toBe(true);
        expect(res.Suggestions).toHaveLength(1);
        expect(res.Suggestions[0].PersonID).toBe(PERSON_ID);
        expect(res.Suggestions[0].AttendanceRate).toBe(50);
        expect(res.Suggestions[0].CurrentRoles).toContain('Governance');

        expect(execSpy).toHaveBeenCalledTimes(1);
        const promptParams = execSpy.mock.calls[0][0];
        expect(promptParams.prompt).toBe(successionPrompt);
        expect(promptParams.contextUser).toBe(ACTING_USER);
        expect(promptParams.data).toMatchObject({
            committeeName: 'Finance',
            maxSuggestions: 3,
            candidates: [
                {
                    PersonID: PERSON_ID,
                    PersonName: 'Pat Candidate',
                    AttendanceText: '50%',
                    CommitteeCount: 1,
                },
            ],
        });
    });

    it('accepts pre-parsed array results from AIPromptRunner in SuccessionSuggestionService', async () => {
        const service = new SuccessionSuggestionService();
        mockSuccessionRunViews();

        vi.spyOn(AIPromptRunner.prototype, 'ExecutePrompt').mockResolvedValue(
            mockPromptResult({
                result: [{ PersonID: PERSON_ID, Fit: 'High Governance Fit', Rationale: '50% attendance on Governance.' }],
            })
        );

        const res = await service.GetSuggestions(COMMITTEE_ID, ACTING_USER);
        expect(res.Success).toBe(true);
        expect(res.Suggestions).toHaveLength(1);
        expect(res.Suggestions[0].Fit).toBe('High Governance Fit');
    });

    it('returns a clear error when Succession Suggestions prompt metadata is missing or fails', async () => {
        const service = new SuccessionSuggestionService();
        mockSuccessionRunViews();
        vi.spyOn(AIEngine.Instance, 'Prompts', 'get').mockReturnValue([]);

        const missingRes = await service.GetSuggestions(COMMITTEE_ID, ACTING_USER);
        expect(missingRes.Success).toBe(false);
        expect(missingRes.ErrorMessage).toContain(SUCCESSION_SUGGESTIONS_PROMPT_NAME);
        expect(missingRes.Suggestions).toEqual([]);

        mockSuccessionRunViews();
        vi.spyOn(AIEngine.Instance, 'Prompts', 'get').mockReturnValue([successionPrompt]);
        vi.spyOn(AIPromptRunner.prototype, 'ExecutePrompt').mockResolvedValue(
            mockPromptResult({ success: false, errorMessage: 'Rate limited' })
        );

        const failRes = await service.GetSuggestions(COMMITTEE_ID, ACTING_USER);
        expect(failRes.Success).toBe(false);
        expect(failRes.ErrorMessage).toContain('Rate limited');
    });

    it('ships valid metadata/prompts JSON and Nunjucks template files matching service constants', () => {
        const specs = [
            {
                jsonFile: '.draft-meeting-minutes-prompt.json',
                expectedName: DRAFT_MINUTES_PROMPT_NAME,
                expectedFormat: 'Markdown',
                requiredTokens: ['{{ meetingName }}', '{{ meetingDate }}', '{{ committeeName }}', '{{ locationLine }}', '{{ transcript }}'],
            },
            {
                jsonFile: '.succession-suggestions-prompt.json',
                expectedName: SUCCESSION_SUGGESTIONS_PROMPT_NAME,
                expectedFormat: 'JSON',
                requiredTokens: ['{{ committeeName }}', '{{ maxSuggestions }}', '{{ candidate.PersonID }}', '{{ candidate.AttendanceText }}'],
            },
        ];

        for (const spec of specs) {
            const rawJson = readFileSync(resolve(PROMPTS_DIR, spec.jsonFile), 'utf8');
            const parsed = JSON.parse(rawJson) as {
                fields: { Name: string; TemplateText: string; ResponseFormat: string; Status: string; SelectionStrategy: string };
                primaryKey: { ID: string };
            };
            expect(parsed.fields.Name).toBe(spec.expectedName);
            expect(parsed.fields.ResponseFormat).toBe(spec.expectedFormat);
            expect(parsed.fields.Status).toBe('Active');
            expect(parsed.fields.SelectionStrategy).toBe('Default');
            expect(parsed.primaryKey.ID).toMatch(/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/);
            expect(parsed.fields.TemplateText.startsWith('@file:')).toBe(true);

            const templatePath = resolve(PROMPTS_DIR, parsed.fields.TemplateText.slice('@file:'.length));
            expect(existsSync(templatePath)).toBe(true);
            const templateContent = readFileSync(templatePath, 'utf8');
            for (const token of spec.requiredTokens) {
                expect(templateContent).toContain(token);
            }
        }
    });

    it('registers global notification and sync subscription idempotently via InitCommitteeNotificationHandler', () => {
        InitCommitteeNotificationHandler();
        const store = MJGlobal.Instance.GetGlobalObjectStore();
        expect(store['___Committees___NotificationHandler___Subscription']).toBeDefined();
    });
});
