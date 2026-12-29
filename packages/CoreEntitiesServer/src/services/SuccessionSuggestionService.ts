import { RunView, UserInfo, LogError } from '@memberjunction/core';
import { AIPromptParams, type AIPromptRunResult } from '@memberjunction/ai-core-plus';
import { AIPromptRunner } from '@memberjunction/ai-prompts';
import { AIEngine } from '@memberjunction/aiengine';
import { chunkArray, extractValidGuids } from '../drivers/committee-driver-helpers.js';

/** Name of the metadata-defined MJ: AI Prompts record for succession suggestions. */
export const SUCCESSION_SUGGESTIONS_PROMPT_NAME = 'Committees - Succession Suggestions';

/**
 * AI succession suggestions for People & Terms (UX v2 screen 05).
 *
 * Honesty contract: every number shown to the user (attendance %, roles,
 * committee count) is computed HERE from the record — the LLM receives the
 * evidence as facts and contributes only the fit assessment and rationale,
 * choosing exclusively from the candidate pool we hand it. Suggestions are
 * never persisted; a human acts through the normal roster flow.
 */

export interface SuccessorSuggestion {
    PersonID: string;
    PersonName: string;
    CurrentRoles: string;
    AttendanceRate: number | null;
    CommitteeCount: number;
    Fit: string;
    Rationale: string;
}

export interface SuggestSuccessorsResult {
    Success: boolean;
    ErrorMessage?: string;
    Suggestions: SuccessorSuggestion[];
}

interface CandidateEvidence {
    PersonID: string;
    PersonName: string;
    Roles: string[];
    AttendanceRate: number | null;
    CommitteeCount: number;
}

interface MembershipRow {
    ID: string;
    TermID: string;
    PersonID: string;
    Person: string;
    Role: string;
    RoleID: string;
    Status: string;
    RenewalIntent: string | null;
}

interface TermRow {
    ID: string;
    ParentID: string | null;
    Status: string;
    StartedAt: string | null;
    PlannedCloseAt: string | null;
}

interface CommitteeRow {
    ID: string;
    Name: string;
}

interface MeetingRow {
    ID: string;
}

interface AttendeeRow {
    MeetingID: string;
    PersonID: string | null;
    AttendanceStatus: string;
}

interface RawSuccessorPick {
    PersonID?: string;
    Fit?: string;
    Rationale?: string;
}

interface SuccessionTemplateData {
    committeeName: string;
    openings: string[];
    candidates: Array<{
        PersonID: string;
        PersonName: string;
        RolesText: string;
        AttendanceText: string;
        CommitteeCount: number;
    }>;
    maxSuggestions: number;
}

function isRawSuccessorPick(item: unknown): item is RawSuccessorPick {
    return typeof item === 'object' && item !== null;
}

const MAX_CANDIDATES = 12;
const MAX_SUGGESTIONS = 3;
const MAX_QUERY_ROWS = 500;

export class SuccessionSuggestionService {
    public async GetSuggestions(committeeID: string, contextUser: UserInfo): Promise<SuggestSuccessorsResult> {
        try {
            const evidence = await this.buildEvidence(committeeID, contextUser);
            if (evidence.openings.length === 0 || evidence.candidates.length === 0) {
                return { Success: true, Suggestions: [] };
            }
            const templateData = this.buildTemplateData(evidence);
            const result = await this.executeSuccessionPrompt(templateData, contextUser);
            const picks = this.extractPicks(result);
            const byID = new Map(evidence.candidates.map(c => [c.PersonID.toLowerCase(), c]));
            const suggestions: SuccessorSuggestion[] = [];
            for (const pick of picks.slice(0, MAX_SUGGESTIONS)) {
                const cand = byID.get((pick.PersonID ?? '').toLowerCase());
                if (!cand) continue; // the LLM may only pick from the pool we provided
                suggestions.push({
                    PersonID: cand.PersonID,
                    PersonName: cand.PersonName,
                    CurrentRoles: cand.Roles.join(' · '),
                    AttendanceRate: cand.AttendanceRate,
                    CommitteeCount: cand.CommitteeCount,
                    Fit: String(pick.Fit ?? '').slice(0, 200),
                    Rationale: String(pick.Rationale ?? '').slice(0, 500),
                });
            }
            return { Success: true, Suggestions: suggestions };
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            LogError(`[SuccessionSuggestionService] ${message}`);
            return { Success: false, ErrorMessage: message, Suggestions: [] };
        }
    }

    // ── Evidence (deterministic) ────────────────────────────────

    private async buildEvidence(committeeID: string, contextUser: UserInfo) {
        const rv = new RunView();
        const [committeesR, termsR, membershipsR, meetingsR] = await rv.RunViews([
            {
                EntityName: 'Committees: Committees',
                Fields: ['ID', 'Name'],
                MaxRows: MAX_QUERY_ROWS,
                ResultType: 'simple',
            },
            {
                EntityName: 'Committees: Terms',
                Fields: ['ID', 'ParentID', 'Status', 'StartedAt', 'PlannedCloseAt'],
                MaxRows: MAX_QUERY_ROWS,
                ResultType: 'simple',
            },
            {
                EntityName: 'Committees: Memberships',
                ExtraFilter: "Status = 'Active'",
                Fields: ['ID', 'TermID', 'PersonID', 'Person', 'Role', 'RoleID', 'Status', 'RenewalIntent'],
                MaxRows: MAX_QUERY_ROWS,
                ResultType: 'simple',
            },
            {
                EntityName: 'MJ_BizApps_Tasks: Meetings',
                ExtraFilter: "Status = 'Completed'",
                Fields: ['ID'],
                MaxRows: MAX_QUERY_ROWS,
                ResultType: 'simple',
            },
        ], contextUser);

        const committees = committeesR.Success ? (committeesR.Results ?? []) as CommitteeRow[] : [];
        const terms = termsR.Success ? (termsR.Results ?? []) as TermRow[] : [];
        const memberships = membershipsR.Success ? (membershipsR.Results ?? []) as MembershipRow[] : [];
        const meetings = meetingsR.Success ? (meetingsR.Results ?? []) as MeetingRow[] : [];

        const committeesByID = new Map(committees.map(c => [c.ID.toLowerCase(), c.Name]));
        const termsByID = new Map(terms.map(t => [t.ID.toLowerCase(), t]));
        const committeeName = committeesByID.get(committeeID.toLowerCase()) ?? 'the committee';

        // Openings: current roster seats where intent = No (or empty active roster).
        const isTarget = (m: MembershipRow) =>
            (termsByID.get(m.TermID.toLowerCase())?.ParentID ?? '').toLowerCase() === committeeID.toLowerCase();
        const roster = memberships.filter(isTarget);
        const rosterPersonIDs = new Set(roster.map(m => m.PersonID.toLowerCase()));
        const openings = roster
            .filter(m => m.RenewalIntent === 'No')
            .map(m => `${m.Role} (held by ${m.Person}, declining renewal)`);
        if (openings.length === 0 && roster.length === 0) {
            openings.push('Committee has no active roster — all seats open');
        }

        // Candidate pool: active members of OTHER committees, not already on this one.
        const attendees = await this.loadAttendees(
            extractValidGuids(meetings.map(m => m.ID)),
            contextUser
        );
        const rates = this.attendanceRates(attendees);
        const byPerson = new Map<string, CandidateEvidence>();
        for (const m of memberships) {
            if (rosterPersonIDs.has(m.PersonID.toLowerCase())) continue;
            const term = termsByID.get(m.TermID.toLowerCase());
            if (!term || !term.ParentID) continue;
            const parentCommitteeName = committeesByID.get(term.ParentID.toLowerCase()) ?? 'Other Committee';
            const key = m.PersonID.toLowerCase();
            let c = byPerson.get(key);
            if (!c) {
                c = {
                    PersonID: m.PersonID,
                    PersonName: m.Person,
                    Roles: [],
                    AttendanceRate: rates.get(key) ?? null,
                    CommitteeCount: 0,
                };
                byPerson.set(key, c);
            }
            c.Roles.push(`${m.Role}, ${parentCommitteeName}`);
        }
        for (const c of byPerson.values()) {
            c.CommitteeCount = new Set(c.Roles.map(r => r.split(', ').slice(1).join(', '))).size;
        }
        // Rank: attendance desc (nulls last), then breadth of service.
        const candidates = [...byPerson.values()]
            .sort((a, b) => (b.AttendanceRate ?? -1) - (a.AttendanceRate ?? -1) || b.CommitteeCount - a.CommitteeCount)
            .slice(0, MAX_CANDIDATES);

        return { committeeName, openings, candidates };
    }

    private async loadAttendees(meetingIDs: string[], contextUser: UserInfo): Promise<AttendeeRow[]> {
        if (meetingIDs.length === 0) return [];
        const rv = new RunView();
        const chunks = chunkArray(meetingIDs);
        const results = await rv.RunViews(
            chunks.map(chunk => ({
                EntityName: 'MJ_BizApps_Tasks: Meeting Attendees',
                ExtraFilter: `MeetingID IN (${chunk.map(id => `'${id}'`).join(',')}) AND PersonID IS NOT NULL`,
                Fields: ['MeetingID', 'PersonID', 'AttendanceStatus'],
                MaxRows: MAX_QUERY_ROWS,
                ResultType: 'simple' as const,
            })),
            contextUser
        );

        const rows: AttendeeRow[] = [];
        for (const result of results) {
            if (!result.Success || !result.Results) continue;
            for (const row of result.Results as AttendeeRow[]) {
                rows.push(row);
            }
        }
        return rows;
    }

    private attendanceRates(attendees: AttendeeRow[]): Map<string, number> {
        const counts = new Map<string, { present: number; total: number }>();
        for (const a of attendees) {
            if (!a.PersonID) continue;
            if (a.AttendanceStatus === 'Unknown') continue;
            const key = a.PersonID.toLowerCase();
            const c = counts.get(key) ?? { present: 0, total: 0 };
            c.total++;
            if (a.AttendanceStatus === 'Present' || a.AttendanceStatus === 'Late' || a.AttendanceStatus === 'LeftEarly') {
                c.present++;
            }
            counts.set(key, c);
        }
        const rates = new Map<string, number>();
        for (const [k, c] of counts) {
            if (c.total > 0) rates.set(k, Math.round((c.present / c.total) * 100));
        }
        return rates;
    }

    // ── AI fit assessment ───────────────────────────────────────

    private buildTemplateData(ev: { committeeName: string; openings: string[]; candidates: CandidateEvidence[] }): SuccessionTemplateData {
        return {
            committeeName: ev.committeeName,
            openings: ev.openings,
            candidates: ev.candidates.map(c => ({
                PersonID: c.PersonID,
                PersonName: c.PersonName,
                RolesText: c.Roles.join('; '),
                AttendanceText: c.AttendanceRate != null ? `${c.AttendanceRate}%` : 'no completed meetings',
                CommitteeCount: c.CommitteeCount,
            })),
            maxSuggestions: MAX_SUGGESTIONS,
        };
    }

    private async executeSuccessionPrompt(templateData: SuccessionTemplateData, contextUser: UserInfo): Promise<AIPromptRunResult> {
        await AIEngine.Instance.Config(false, contextUser);
        const prompt = AIEngine.Instance.Prompts.find(p => p.Name === SUCCESSION_SUGGESTIONS_PROMPT_NAME);
        if (!prompt) {
            throw new Error(`AI prompt "${SUCCESSION_SUGGESTIONS_PROMPT_NAME}" not found in metadata — run mj sync push for metadata/prompts`);
        }

        const params = new AIPromptParams();
        params.prompt = prompt;
        params.contextUser = contextUser;
        params.data = { ...templateData };

        const result = await new AIPromptRunner().ExecutePrompt(params);
        if (!result.success) {
            throw new Error(result.errorMessage || `AI prompt "${SUCCESSION_SUGGESTIONS_PROMPT_NAME}" failed`);
        }
        return result;
    }

    private extractPicks(result: AIPromptRunResult): RawSuccessorPick[] {
        if (Array.isArray(result.result)) {
            return result.result.filter(isRawSuccessorPick);
        }
        const raw = typeof result.rawResult === 'string' && result.rawResult.trim()
            ? result.rawResult
            : typeof result.result === 'string'
                ? result.result
                : '';
        return this.parsePicks(raw);
    }

    private parsePicks(raw: string): RawSuccessorPick[] {
        const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
        try {
            const parsed: unknown = JSON.parse(cleaned);
            if (Array.isArray(parsed)) {
                return parsed.filter(isRawSuccessorPick);
            }
        } catch {
            const start = cleaned.indexOf('[');
            const end = cleaned.lastIndexOf(']');
            if (start >= 0 && end > start) {
                try {
                    const sliced: unknown = JSON.parse(cleaned.slice(start, end + 1));
                    if (Array.isArray(sliced)) {
                        return sliced.filter(isRawSuccessorPick);
                    }
                } catch {
                    // Fallback to empty array
                }
            }
        }
        return [];
    }
}
