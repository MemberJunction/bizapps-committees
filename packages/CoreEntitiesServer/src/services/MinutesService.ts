import { Metadata, RunView, UserInfo, LogError } from '@memberjunction/core';
import { AIPromptParams } from '@memberjunction/ai-core-plus';
import { AIPromptRunner } from '@memberjunction/ai-prompts';
import { AIEngine } from '@memberjunction/aiengine';
import { mjBizAppsTasksMeetingEntity } from '@mj-biz-apps/tasks-entities';
import { mjBizAppsCommitteesMinuteEntity } from '@mj-biz-apps/committees-entities';
import { assertPublicHttpsTarget, pinnedHttpsRequest } from '../security/ssrf-guard.js';
import { COMMITTEES_ENTITY_ID, GUID_PATTERN } from '../drivers/committee-driver-helpers.js';

/** Name of the metadata-defined MJ: AI Prompts record for meeting minutes drafting. */
export const DRAFT_MINUTES_PROMPT_NAME = 'Committees - Draft Meeting Minutes';

/**
 * Result returned by GenerateDraftMinutes. Content is Markdown-formatted
 * meeting minutes suitable for display and editing in the UI.
 */
export interface MinutesDraftResult {
    Success: boolean;
    ErrorMessage?: string;
    MeetingID: string;
    Content: string;
}

/** Result returned by SaveDraftMinutes. */
export interface MinutesSaveResult {
    Success: boolean;
    ErrorMessage?: string;
    MinuteID: string;
}

/** Read-only shape of a Tasks Meeting Agenda Item row from a simple RunView query. */
interface AgendaItemRow {
    ID: string;
    Sequence: number;
    Name: string;
    Description: string | null;
    Type: string | null;
    Status: string;
    Outcome: string | null;
    DurationMinutes: number | null;
}

/** Read-only shape of a Motion row from a simple RunView query. */
interface MotionRow {
    ID: string;
    Sequence: number;
    Name: string;
    Description: string | null;
    Result: string;
    ResultSummary: string | null;
    YesCount: number | null;
    NoCount: number | null;
    AbstainCount: number | null;
    Notes: string | null;
}

/** Read-only shape of a Tasks Meeting Attendee row from a simple RunView query. */
interface AttendeeRow {
    ID: string;
    AttendanceStatus: string;
    Person: string | null;
    DisplayName: string | null;
}

/** Read-only shape of a Tasks Meeting Link row. */
interface MeetingLinkRow {
    RecordID: string;
}

/** Read-only shape of a Tasks Meeting Note row. */
interface MeetingNoteRow {
    ID: string;
    Kind: string;
    Title: string | null;
    Body: string;
}

/** Read-only shape of a Committee Governance overlay row. */
interface MeetingGovernanceRow {
    CommitteeID: string;
    Committee: string | null;
    QuorumRequired: number | null;
    QuorumMet: boolean | null;
}

/** Read-only shape of a Committee name row. */
interface CommitteeRow {
    ID: string;
    Name: string;
}

/** Structured template data passed to the Committees - Draft Meeting Minutes prompt. */
interface DraftMinutesTemplateData {
    meetingName: string;
    meetingDate: string;
    committeeName: string;
    locationLine: string;
    quorumRequired: number | null;
    quorumMet: boolean | null;
    presentMembers: string[];
    absentMembers: string[];
    agendaItems: Array<{
        Sequence: number;
        Name: string;
        Type: string;
        Status: string;
        Description: string | null;
        Outcome: string | null;
    }>;
    motions: Array<{
        Name: string;
        Result: string;
        Tally: string;
        Description: string | null;
        Notes: string | null;
    }>;
    transcript: string | null;
}

/** Aggregated meeting data used to build the AI prompt. */
interface MeetingBundle {
    meeting: mjBizAppsTasksMeetingEntity;
    committeeName: string;
    governance: MeetingGovernanceRow | null;
    agendaItems: AgendaItemRow[];
    motions: MotionRow[];
    attendees: AttendeeRow[];
    storedNotesText: string | null;
}

/**
 * Service for generating AI-drafted meeting minutes from MJ_BizApps_Tasks: Meetings
 * data, Committees governance metadata (Motions, Meeting Governances), and an
 * optional transcript or stored Meeting Notes.
 */
export class MinutesService {
    /**
     * Generates a Markdown draft of meeting minutes for the given meeting.
     * If transcriptText is null, tries transcriptURLOverride (validated via SSRF guard)
     * or falls back to stored MJ_BizApps_Tasks: Meeting Notes text.
     */
    public async GenerateDraftMinutes(
        meetingID: string,
        transcriptText: string | null,
        contextUser: UserInfo,
        transcriptURLOverride: string | null = null
    ): Promise<MinutesDraftResult> {
        try {
            if (!GUID_PATTERN.test(meetingID)) {
                return { Success: false, ErrorMessage: 'Invalid meeting ID', MeetingID: meetingID, Content: '' };
            }
            const bundle = await this.loadMeetingBundle(meetingID, contextUser);
            if (!bundle) {
                return {
                    Success: false,
                    ErrorMessage: `Meeting ${meetingID} not found`,
                    MeetingID: meetingID,
                    Content: '',
                };
            }

            const fetchedTranscript = transcriptText == null && transcriptURLOverride
                ? await this.fetchTranscript(transcriptURLOverride)
                : null;
            const transcript = transcriptText ?? fetchedTranscript ?? bundle.storedNotesText;
            const templateData = this.buildTemplateData(bundle, transcript);
            const content = await this.executeMinutesPrompt(templateData, contextUser);

            return { Success: true, MeetingID: meetingID, Content: content };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            LogError(`[MinutesService] GenerateDraftMinutes failed for meeting ${meetingID}: ${message}`);
            return { Success: false, ErrorMessage: message, MeetingID: meetingID, Content: '' };
        }
    }

    /**
     * Saves (or updates) a draft Minute record for the given meeting.
     * If a Minute record already exists for the meeting it is updated;
     * otherwise a new Draft record is created.
     */
    public async SaveDraftMinutes(
        meetingID: string,
        content: string,
        contextUser: UserInfo
    ): Promise<MinutesSaveResult> {
        try {
            if (!GUID_PATTERN.test(meetingID)) {
                return { Success: false, ErrorMessage: 'Invalid meeting ID', MinuteID: '' };
            }
            const minute = await this.findOrCreateMinute(meetingID, contextUser);
            minute.MeetingID = meetingID;
            minute.Content = content;
            minute.ApprovalStatus = 'Draft';

            const saved = await minute.Save();
            if (!saved) {
                return { Success: false, ErrorMessage: 'Failed to save minute record', MinuteID: '' };
            }
            return { Success: true, MinuteID: minute.ID };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            LogError(`[MinutesService] SaveDraftMinutes failed for meeting ${meetingID}: ${message}`);
            return { Success: false, ErrorMessage: message, MinuteID: '' };
        }
    }

    /** Finds an existing Minute for the meeting, or creates a new entity object. */
    private async findOrCreateMinute(meetingID: string, contextUser: UserInfo): Promise<mjBizAppsCommitteesMinuteEntity> {
        const rv = new RunView();
        const result = await rv.RunView<mjBizAppsCommitteesMinuteEntity>({
            EntityName: 'Committees: Minutes',
            ExtraFilter: `MeetingID='${meetingID}'`,
            ResultType: 'entity_object',
            MaxRows: 1,
        }, contextUser);

        if (result.Success && result.Results && result.Results.length > 0) {
            return result.Results[0];
        }

        const md = new Metadata();
        return await md.GetEntityObject<mjBizAppsCommitteesMinuteEntity>('Committees: Minutes', contextUser);
    }

    // -------------------------------------------------------------------------
    // Data loading
    // -------------------------------------------------------------------------

    /** Loads the Tasks meeting entity and all related governance data needed for minute generation. */
    private async loadMeetingBundle(meetingID: string, contextUser: UserInfo): Promise<MeetingBundle | null> {
        const meeting = await this.loadMeeting(meetingID, contextUser);
        if (!meeting) return null;

        const rv = new RunView();
        const [agendaResult, motionResult, attendeeResult, govResult, linkResult, notesResult] = await rv.RunViews([
            {
                EntityName: 'MJ_BizApps_Tasks: Meeting Agenda Items',
                ExtraFilter: `MeetingID='${meetingID}'`,
                OrderBy: 'Sequence ASC',
                Fields: ['ID', 'Sequence', 'Name', 'Description', 'Type', 'Status', 'Outcome', 'DurationMinutes'],
                ResultType: 'simple',
            },
            {
                EntityName: 'Committees: Motions',
                ExtraFilter: `MeetingID='${meetingID}'`,
                OrderBy: 'Sequence ASC',
                Fields: ['ID', 'Sequence', 'Name', 'Description', 'Result', 'ResultSummary', 'YesCount', 'NoCount', 'AbstainCount', 'Notes'],
                ResultType: 'simple',
            },
            {
                EntityName: 'MJ_BizApps_Tasks: Meeting Attendees',
                ExtraFilter: `MeetingID='${meetingID}'`,
                Fields: ['ID', 'AttendanceStatus', 'Person', 'DisplayName'],
                ResultType: 'simple',
            },
            {
                EntityName: 'Committees: Meeting Governances',
                ExtraFilter: `MeetingID='${meetingID}'`,
                Fields: ['CommitteeID', 'Committee', 'QuorumRequired', 'QuorumMet'],
                MaxRows: 1,
                ResultType: 'simple',
            },
            {
                EntityName: 'MJ_BizApps_Tasks: Meeting Links',
                ExtraFilter: `MeetingID='${meetingID}' AND EntityID='${COMMITTEES_ENTITY_ID}'`,
                Fields: ['RecordID'],
                MaxRows: 1,
                ResultType: 'simple',
            },
            {
                EntityName: 'MJ_BizApps_Tasks: Meeting Notes',
                ExtraFilter: `MeetingID='${meetingID}'`,
                OrderBy: '__mj_CreatedAt ASC',
                Fields: ['ID', 'Kind', 'Title', 'Body'],
                ResultType: 'simple',
            },
        ], contextUser);

        const governance = govResult.Success && govResult.Results && govResult.Results.length > 0
            ? (govResult.Results as MeetingGovernanceRow[])[0]
            : null;

        let committeeName = governance?.Committee ?? '';
        const linkCommitteeID = linkResult.Success && linkResult.Results && linkResult.Results.length > 0
            ? (linkResult.Results as MeetingLinkRow[])[0].RecordID
            : governance?.CommitteeID ?? null;

        if (!committeeName && linkCommitteeID && GUID_PATTERN.test(linkCommitteeID)) {
            const commRes = await rv.RunView<CommitteeRow>({
                EntityName: 'Committees: Committees',
                ExtraFilter: `ID='${linkCommitteeID}'`,
                Fields: ['ID', 'Name'],
                MaxRows: 1,
                ResultType: 'simple',
            }, contextUser);
            if (commRes.Success && commRes.Results && commRes.Results.length > 0) {
                committeeName = commRes.Results[0].Name;
            }
        }

        const noteRows = notesResult.Success ? (notesResult.Results ?? []) as MeetingNoteRow[] : [];
        const storedNotesText = noteRows.length > 0
            ? noteRows
                .map(n => {
                    const heading = n.Title ? `### ${n.Title} (${n.Kind})` : `### ${n.Kind}`;
                    return `${heading}\n${n.Body}`;
                })
                .join('\n\n')
            : null;

        return {
            meeting,
            committeeName,
            governance,
            agendaItems: agendaResult.Success ? (agendaResult.Results ?? []) as AgendaItemRow[] : [],
            motions: motionResult.Success ? (motionResult.Results ?? []) as MotionRow[] : [],
            attendees: attendeeResult.Success ? (attendeeResult.Results ?? []) as AttendeeRow[] : [],
            storedNotesText,
        };
    }

    /** Loads a single Tasks Meeting entity by ID, returning null if not found. */
    private async loadMeeting(meetingID: string, contextUser: UserInfo): Promise<mjBizAppsTasksMeetingEntity | null> {
        const md = new Metadata();
        const meeting = await md.GetEntityObject<mjBizAppsTasksMeetingEntity>('MJ_BizApps_Tasks: Meetings', contextUser);
        const loaded = await meeting.Load(meetingID);
        return loaded ? meeting : null;
    }

    /**
     * Fetches transcript text from a URL, returning null on fetch failure.
     * SECURITY (SSRF): the URL is caller-supplied, so it is validated against the shared SSRF
     * guard first — a disallowed target (non-https, private/loopback/metadata address) throws
     * a descriptive error rather than being fetched. Redirects are refused.
     */
    private async fetchTranscript(url: string | null): Promise<string | null> {
        if (!url) return null;
        const vetted = await assertPublicHttpsTarget(url, 'transcript URL');
        try {
            const response = await pinnedHttpsRequest(vetted, { method: 'GET', timeoutMs: 30_000 });
            if (!response.ok) {
                LogError(`[MinutesService] Failed to fetch transcript from ${url}: HTTP ${response.status}`);
                return null;
            }
            return await response.text();
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            LogError(`[MinutesService] Transcript fetch error: ${message}`);
            return null;
        }
    }

    // -------------------------------------------------------------------------
    // Prompt data assembly & execution
    // -------------------------------------------------------------------------

    /** Assembles Nunjucks template variables from the meeting bundle and optional transcript/notes. */
    private buildTemplateData(bundle: MeetingBundle, transcript: string | null): DraftMinutesTemplateData {
        const { meeting, committeeName, governance, agendaItems, motions, attendees } = bundle;

        const meetingDate = new Date(meeting.StartsAt).toLocaleDateString('en-US', {
            weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
        });
        const locationLine = [
            meeting.LocationType,
            meeting.Location ?? null,
            meeting.MeetingProvider ? `via ${meeting.MeetingProvider}` : null,
        ].filter(Boolean).join(' — ');

        const nameOf = (r: AttendeeRow) => r.Person || r.DisplayName || 'Unknown Attendee';
        const presentMembers = attendees
            .filter(r => r.AttendanceStatus === 'Present' || r.AttendanceStatus === 'Late' || r.AttendanceStatus === 'LeftEarly')
            .map(nameOf);
        const absentMembers = attendees
            .filter(r => r.AttendanceStatus === 'Absent' || r.AttendanceStatus === 'Excused')
            .map(nameOf);

        return {
            meetingName: meeting.Name,
            meetingDate,
            committeeName,
            locationLine,
            quorumRequired: governance?.QuorumRequired ?? null,
            quorumMet: governance?.QuorumMet ?? null,
            presentMembers,
            absentMembers,
            agendaItems: agendaItems.map(item => ({
                Sequence: item.Sequence,
                Name: item.Name,
                Type: item.Type ?? 'Item',
                Status: item.Status,
                Description: item.Description,
                Outcome: item.Outcome,
            })),
            motions: motions.map(m => ({
                Name: m.Name,
                Result: m.Result,
                Tally: m.ResultSummary
                    ? m.ResultSummary
                    : m.YesCount != null ? `${m.YesCount} Yes / ${m.NoCount ?? 0} No / ${m.AbstainCount ?? 0} Abstain` : '',
                Description: m.Description,
                Notes: m.Notes,
            })),
            transcript,
        };
    }

    /** Executes the metadata-defined draft minutes prompt through AIPromptRunner. */
    private async executeMinutesPrompt(templateData: DraftMinutesTemplateData, contextUser: UserInfo): Promise<string> {
        await AIEngine.Instance.Config(false, contextUser);
        const prompt = AIEngine.Instance.Prompts.find(p => p.Name === DRAFT_MINUTES_PROMPT_NAME);
        if (!prompt) {
            throw new Error(`AI prompt "${DRAFT_MINUTES_PROMPT_NAME}" not found in metadata — run mj sync push for metadata/prompts`);
        }

        const params = new AIPromptParams();
        params.prompt = prompt;
        params.contextUser = contextUser;
        params.data = { ...templateData };

        const result = await new AIPromptRunner().ExecutePrompt(params);
        if (!result.success) {
            throw new Error(result.errorMessage || `AI prompt "${DRAFT_MINUTES_PROMPT_NAME}" failed`);
        }

        const content = typeof result.rawResult === 'string' && result.rawResult.trim()
            ? result.rawResult
            : typeof result.result === 'string'
                ? result.result
                : '';
        if (!content.trim()) {
            throw new Error(`AI prompt "${DRAFT_MINUTES_PROMPT_NAME}" returned an empty response`);
        }
        return content;
    }
}
