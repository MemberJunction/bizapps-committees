/**
 * Committee Notification & Governance Sync Handler
 *
 * Subscribes to MJGlobal entity events for:
 * - MJ_BizApps_Tasks: Meeting Links (create) -> send `Committees: Meeting Scheduled` to active committee members
 *   not already invited via Tasks `Meeting Attendees` (deduped against core `Meeting Invitation`, Standard visibility only)
 * - Committees: Comments (create)            -> send `Committees: Comment & Mention` to active committee members
 *   who are the parent comment author or `@MentionedPersonIDs` (excluding the author, respecting Private meeting attendees)
 * - Committees: Memberships (save/delete)    -> sync Committee Space seats via CommitteeSpaceServerDriver
 * - Committees: Terms (save)                 -> sync parent Committee Space seats when Term changes
 * - MJ_BizApps_Voting: Elections (save)      -> auto-sync Committees: Motions tally when Election reaches Closed/Tallied/Certified
 *   and send `Committees: Motion Tally Certified` to the authorized `ResultsAudience` once a final, visible tally is synced
 *
 * All notifications route exclusively through `NotificationEngine.Instance.SendNotification(...)`
 * (zero direct writes to `MJ: User Notifications`).
 */
import {
    BaseEntity,
    BaseEntityEvent,
    DatabaseProviderBase,
    type IMetadataProvider,
    LogError,
    LogStatus,
    Metadata,
    RunView,
    UserInfo,
} from '@memberjunction/core';
import { UserCache } from '@memberjunction/generic-database-provider';
import { ResolveUserIDsForPeople } from '@mj-biz-apps/common-entities';
import { MJEvent, MJEventType, MJGlobal, UUIDsEqual } from '@memberjunction/global';
import { NotificationEngine, type SendNotificationParams } from '@memberjunction/notifications';
import { mjBizAppsTasksMeetingEntity, mjBizAppsTasksMeetingLinkEntity } from '@mj-biz-apps/tasks-entities';
import { mjBizAppsVotingElectionEntity } from '@mj-biz-apps/voting-entities';
import { MotionService, type SyncMotionResultsResult } from '@mj-biz-apps/committees-core';
import {
    mjBizAppsCommitteesCommentEntity,
    mjBizAppsCommitteesMembershipEntity,
    mjBizAppsCommitteesTermEntity,
} from '@mj-biz-apps/committees-entities';
import { BaseSpaceTypeServerDriver } from '@mj-biz-apps/collaboration-core-entities-server';
import { Subscription } from 'rxjs';
import { CommitteeSpaceServerDriver } from '../drivers/CommitteeSpaceServerDriver.js';
import {
    chunkArray,
    COMMITTEES_ENTITY_ID,
    extractValidGuids,
    GUID_PATTERN,
} from '../drivers/committee-driver-helpers.js';

const MEETING_LINKS_ENTITY = 'MJ_BizApps_Tasks: Meeting Links';
const COMMENTS_ENTITY = 'Committees: Comments';
const MEMBERSHIPS_ENTITY = 'Committees: Memberships';
const TERMS_ENTITY = 'Committees: Terms';
const ELECTIONS_ENTITY = 'MJ_BizApps_Voting: Elections';
const MAX_ROWS = 500;
const MAX_ATTENDEE_ROWS = 2000;
const NOTIFICATION_CONCURRENCY = 10;
const MAX_NOTIFIED_TALLY_CACHE = 500;

const ALLOWED_CLOSED_OR_LATER_TIMINGS = new Set<string>(['AfterClose', 'AfterVoting', 'Live']);
const ALLOWED_BROADCAST_AUDIENCES = new Set<string>(['HostMembers', 'Public', 'Eligible', 'Voters']);

/**
 * Canonical `MJ: User Notification Types` names owned by `bizapps-committees`.
 * Seeded via `metadata/notification-types/.committees-notification-types.json`.
 */
export const COMMITTEE_NOTIFICATION_TYPES = {
    MEETING_SCHEDULED: 'Committees: Meeting Scheduled',
    COMMENT_AND_MENTION: 'Committees: Comment & Mention',
    MOTION_TALLY_CERTIFIED: 'Committees: Motion Tally Certified',
} as const;

/**
 * Stable primary key UUIDs matching `metadata/notification-types/.committees-notification-types.json`.
 */
export const COMMITTEE_NOTIFICATION_TYPE_IDS = {
    MEETING_SCHEDULED: 'B6B143FE-3111-49A0-97E6-BE4809339A42',
    COMMENT_AND_MENTION: '09C466B3-040A-4BB5-8B50-70365F236480',
    MOTION_TALLY_CERTIFIED: '8D1B07A3-E0D0-494B-8CC6-3814C9D0802D',
} as const;

/**
 * TODO(edge-10): Remove this internal shim and the `as SendNotificationParams` cast once
 * `@memberjunction/notifications@6.3.0-edge.10` is published and the repo line bumps to Edge 10.
 */
interface Edge10SendNotificationParams extends SendNotificationParams {
    priority?: 'Low' | 'Normal' | 'High';
    needsAction?: boolean;
    resourceEntityName?: string;
    sourceApplicationId?: string;
    allowFallbackEmail?: boolean;
}

interface ElectionSnapshot {
    readonly id: string;
    readonly name: string;
    readonly status: string;
    readonly resultsTiming: string | null | undefined;
    readonly resultsAudience: string | null | undefined;
}

interface TermParentRow {
    ID: string;
    ParentID: string | null;
}

interface MotionSyncRow {
    ID: string;
    Name?: string | null;
    CommitteeID?: string | null;
    MeetingID?: string | null;
    Result?: string | null;
    ResultSummary?: string | null;
}

interface CommitteeNameRow {
    ID?: string;
    Name: string;
}

interface MeetingAttendeeRow {
    PersonID: string | null;
    UserID: string | null;
}

interface ParentCommentRow {
    ID: string;
    PersonID: string | null;
    CommitteeID: string | null;
    MeetingID?: string | null;
}

interface MeetingGovernanceCommitteeRow {
    MeetingID?: string | null;
    CommitteeID: string | null;
}

interface EligibleVoterRow {
    ID: string;
    PersonID: string | null;
}

interface ParticipationRow {
    EligibleVoterID: string | null;
}

interface ExistingNotificationRow {
    ID: string;
}

interface MotionTallyNotifyContext {
    readonly election: ElectionSnapshot;
    readonly existingNotifiedMotionIDs: Set<string> | null;
    readonly audienceScope: ElectionAudienceScope;
    readonly meetingCommitteeMap: Map<string, string>;
    readonly committeeContexts: Map<string, { name: string; memberPersonIDs: string[] }>;
    readonly contextUser: UserInfo;
    readonly md: IMetadataProvider;
}

interface InvitedParticipantsResult {
    ok: boolean;
    personIDs: Set<string>;
    userIDs: Set<string>;
}

interface ElectionAudienceScope {
    ok: boolean;
    /** Null means all active committee members (`HostMembers` / `Public`); Set restricts to allowed PersonIDs (lowercase). */
    allowedPersonIDs: Set<string> | null;
}

interface SyncedMotionItem {
    row: MotionSyncRow;
    sync: SyncMotionResultsResult;
}

/**
 * Initializes the global event subscription for committee notifications and space/voting sync.
 * Call once at server startup (from LoadCommitteesServer).
 */
export function InitCommitteeNotificationHandler(): void {
    const storeKey = '___Committees___NotificationHandler___Subscription';
    const store = MJGlobal.Instance.GetGlobalObjectStore();

    if (store[storeKey]) {
        return;
    }

    const subscription: Subscription = MJGlobal.Instance.GetEventListener(true).subscribe(
        (event: MJEvent) => {
            if (
                event.event === MJEventType.ComponentEvent &&
                event.eventCode === BaseEntity.BaseEventCode
            ) {
                const entityEvent = event.args as BaseEntityEvent;
                handleEntityEvent(entityEvent);
            }
        }
    );

    store[storeKey] = subscription;
    LogStatus('[Committees] Notification & governance handler initialized');
}

/** Per-committee serialization tail so burst Membership/Term saves never race on SpaceMember inserts. */
const committeeSeatSyncQueue = new Map<string, Promise<void>>();

/** Per-election serialization tail so rapid Closed -> Tallied -> Certified saves never race on tally notifications. */
const votingElectionSyncQueue = new Map<string, Promise<void>>();

/** Bounded in-process fallback dedup set for tally notifications when all recipients have InApp disabled. */
const notifiedMotionTallies = new Set<string>();

function recordNotifiedMotionTally(motionId: string, key: string): void {
    const prefix = `${motionId.toLowerCase()}:`;
    for (const existing of notifiedMotionTallies) {
        if (existing.startsWith(prefix)) {
            notifiedMotionTallies.delete(existing);
        }
    }
    if (notifiedMotionTallies.size >= MAX_NOTIFIED_TALLY_CACHE) {
        const oldest = notifiedMotionTallies.values().next().value;
        if (oldest !== undefined) {
            notifiedMotionTallies.delete(oldest);
        }
    }
    notifiedMotionTallies.add(key);
}

/** Test-only helper to clear the in-process tally dedup cache between unit tests. */
export function __resetCommitteeNotificationCachesForTest(): void {
    notifiedMotionTallies.clear();
}

function enqueueSerialized(
    queue: Map<string, Promise<void>>,
    rawKey: string,
    fn: () => Promise<void>
): Promise<void> {
    const key = rawKey.toLowerCase();
    const prev = queue.get(key) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(fn);
    const tracked = next.finally(() => {
        if (queue.get(key) === tracked) {
            queue.delete(key);
        }
    });
    queue.set(key, tracked);
    return tracked;
}

function enqueueCommitteeSeatSync(committeeId: string, fn: () => Promise<void>): Promise<void> {
    return enqueueSerialized(committeeSeatSyncQueue, committeeId, fn);
}

function enqueueVotingElectionSync(electionId: string, fn: () => Promise<void>): Promise<void> {
    return enqueueSerialized(votingElectionSyncQueue, electionId, fn);
}

function schedulePostCommit(entity: BaseEntity, label: string, task: () => Promise<void>): void {
    const md = resolveMetadataProvider(entity);
    const wrapped = (): Promise<void> => task().catch(logHandlerError(label));
    if (md instanceof DatabaseProviderBase && typeof md.RunAfterCommit === 'function') {
        md.RunAfterCommit(wrapped, `Committees:${label}`);
        return;
    }
    void wrapped();
}

function handleEntityEvent(event: BaseEntityEvent): void {
    if (!event.baseEntity) {
        return;
    }
    const entity = event.baseEntity;
    const entityName = entity.EntityInfo.Name;

    if (event.type === 'save') {
        switch (entityName) {
            case MEETING_LINKS_ENTITY:
                schedulePostCommit(entity, 'MeetingLinkSave', () => handleMeetingLinkSave(event));
                break;
            case COMMENTS_ENTITY:
                schedulePostCommit(entity, 'CommentSave', () => handleCommentSave(event));
                break;
            case MEMBERSHIPS_ENTITY:
                schedulePostCommit(entity, 'MembershipSeatSync', () => handleMembershipChanged(event));
                break;
            case TERMS_ENTITY:
                schedulePostCommit(entity, 'TermSeatSync', () => handleTermSave(event));
                break;
            case ELECTIONS_ENTITY:
                schedulePostCommit(entity, 'VotingElectionSync', () => handleVotingElectionSave(event));
                break;
        }
        return;
    }

    if (event.type === 'delete' && entityName === MEMBERSHIPS_ENTITY) {
        schedulePostCommit(entity, 'MembershipDeleteSeatSync', () => handleMembershipChanged(event));
    }
}

function logHandlerError(handler: string): (err: unknown) => void {
    return (err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        LogError(`[Committees] ${handler} error: ${msg}`);
    };
}

function isMetadataProvider(provider: unknown): provider is IMetadataProvider {
    if (!provider || typeof provider !== 'object') return false;
    return 'GetEntityObject' in provider && 'EntityByName' in provider;
}

function resolveMetadataProvider(entity: BaseEntity): IMetadataProvider {
    if (isMetadataProvider(entity.ProviderToUse)) {
        return entity.ProviderToUse;
    }
    return Metadata.Provider;
}

function resolveSystemUser(): UserInfo | null {
    return UserCache.Instance?.GetSystemUser?.() ?? null;
}

// ---------------------------------------------------------------------------
// Meeting Scheduled Notifications (`Committees: Meeting Scheduled`)
// ---------------------------------------------------------------------------

/**
 * Sends `Committees: Meeting Scheduled` to active committee members who are not already
 * listed as attendees on the linked `Scheduled` meeting (avoiding duplicate notices alongside
 * core Tasks `Meeting Invitation`). Only `Standard` visibility meetings broadcast to the roster.
 *
 * Ordering contract: callers that create both `Meeting Attendees` and `Meeting Links` for a
 * scheduled meeting should persist `Meeting Attendees` before creating `Meeting Links` so
 * attendee deduplication sees the complete invitee list.
 */
export async function handleMeetingLinkSave(event: BaseEntityEvent): Promise<void> {
    if (event.saveSubType !== 'create') {
        return;
    }
    const link = event.baseEntity as mjBizAppsTasksMeetingLinkEntity;
    const contextUser = link.ContextCurrentUser;
    if (
        !contextUser ||
        !UUIDsEqual(link.EntityID, COMMITTEES_ENTITY_ID) ||
        !GUID_PATTERN.test(link.RecordID) ||
        !GUID_PATTERN.test(link.MeetingID)
    ) {
        return;
    }

    const md = resolveMetadataProvider(link);
    const meeting = await loadStandardScheduledMeeting(link.MeetingID, contextUser, md);
    if (!meeting) {
        return;
    }

    const context = await loadMeetingLinkNotificationContext(link.RecordID, link.MeetingID, contextUser, md);
    if (!context) {
        return;
    }

    const userIDs = await resolveUninvitedMemberUserIDs(
        context.memberPersonIDs,
        context.attendeeRows,
        meeting.OrganizerPersonID,
        contextUser,
        md
    );
    if (userIDs.length === 0) {
        return;
    }

    const payload = buildMeetingScheduledPayload(link.MeetingID, link.RecordID, context.committeeName, meeting);
    const deliveredCount = await sendCommitteeNotifications(userIDs, payload, contextUser, md);
    LogStatus(
        `[Committees] Sent "${COMMITTEE_NOTIFICATION_TYPES.MEETING_SCHEDULED}" to ${deliveredCount}/${userIDs.length} member(s) for "${meeting.Name}"`
    );
}

async function loadStandardScheduledMeeting(
    meetingID: string,
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<mjBizAppsTasksMeetingEntity | null> {
    const meeting = await md.GetEntityObject<mjBizAppsTasksMeetingEntity>('MJ_BizApps_Tasks: Meetings', contextUser);
    if (!(await meeting.Load(meetingID)) || meeting.Status !== 'Scheduled') {
        return null;
    }
    // Allow-list Standard visibility only so Private or future restricted meetings never broadcast.
    if (meeting.Visibility !== 'Standard') {
        return null;
    }
    return meeting;
}

async function loadMeetingLinkNotificationContext(
    committeeID: string,
    meetingID: string,
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<{ committeeName: string; memberPersonIDs: string[]; attendeeRows: MeetingAttendeeRow[] } | null> {
    const rv = RunView.FromMetadataProvider(md);
    const [commRes, termsRes, attendeesRes] = await rv.RunViews(
        [
            {
                EntityName: 'Committees: Committees',
                ExtraFilter: `ID = '${committeeID}'`,
                Fields: ['Name'],
                MaxRows: 1,
                ResultType: 'simple',
            },
            {
                EntityName: 'Committees: Terms',
                ExtraFilter: `ParentID = '${committeeID}' AND ClosedAt IS NULL`,
                Fields: ['ID'],
                MaxRows: MAX_ROWS,
                ResultType: 'simple',
            },
            {
                EntityName: 'MJ_BizApps_Tasks: Meeting Attendees',
                ExtraFilter: `MeetingID = '${meetingID}'`,
                Fields: ['PersonID', 'UserID'],
                MaxRows: MAX_ATTENDEE_ROWS,
                ResultType: 'simple',
            },
        ],
        contextUser
    );

    if (!attendeesRes?.Success) {
        LogError(
            `[Committees] Failed to load meeting attendees for dedup on meeting ${meetingID}; skipping broadcast: ${
                attendeesRes?.ErrorMessage ?? 'unknown error'
            }`
        );
        return null;
    }
    const attendeeRows = (attendeesRes.Results ?? []) as MeetingAttendeeRow[];
    if (attendeeRows.length >= MAX_ATTENDEE_ROWS) {
        LogError(`[Committees] Meeting attendee query hit cap (${MAX_ATTENDEE_ROWS}) on meeting ${meetingID}; dedup may be incomplete.`);
    }

    if (!termsRes?.Success) {
        LogError(
            `[Committees] Failed to load open terms for committee ${committeeID}: ${termsRes?.ErrorMessage ?? 'unknown error'}`
        );
        return null;
    }
    const termIDs = extractValidGuids(((termsRes.Results ?? []) as Array<{ ID: string }>).map((t) => t.ID));
    const memberPersonIDs = await getActiveMemberPersonIDsForTerms(committeeID, termIDs, contextUser, rv);
    if (memberPersonIDs.length === 0) {
        return null;
    }

    const committeeName = commRes?.Success
        ? (((commRes.Results ?? []) as CommitteeNameRow[])[0]?.Name ?? 'Committee')
        : 'Committee';
    return { committeeName, memberPersonIDs, attendeeRows };
}

async function resolveUninvitedMemberUserIDs(
    memberPersonIDs: string[],
    attendeeRows: MeetingAttendeeRow[],
    organizerPersonID: string | null | undefined,
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<string[]> {
    const invitedPersonIDs = new Set<string>();
    const invitedUserIDs = new Set<string>();
    if (organizerPersonID && GUID_PATTERN.test(organizerPersonID)) {
        invitedPersonIDs.add(organizerPersonID.toLowerCase());
    }
    if (contextUser.ID && GUID_PATTERN.test(contextUser.ID)) {
        invitedUserIDs.add(contextUser.ID.toLowerCase());
    }
    for (const row of attendeeRows) {
        if (row.PersonID && GUID_PATTERN.test(row.PersonID)) {
            invitedPersonIDs.add(row.PersonID.toLowerCase());
        }
        if (row.UserID && GUID_PATTERN.test(row.UserID)) {
            invitedUserIDs.add(row.UserID.toLowerCase());
        }
    }

    const uninvitedPersonIDs = memberPersonIDs.filter((id) => !invitedPersonIDs.has(id.toLowerCase()));
    if (uninvitedPersonIDs.length === 0) {
        return [];
    }

    const resolvedUserIDs = await getLinkedUserIDsForPeople(uninvitedPersonIDs, contextUser, md);
    return resolvedUserIDs.filter((id) => !invitedUserIDs.has(id.toLowerCase()));
}

function buildMeetingScheduledPayload(
    meetingID: string,
    committeeID: string,
    committeeName: string,
    meeting: mjBizAppsTasksMeetingEntity
): Omit<Edge10SendNotificationParams, 'userId'> {
    const dateStr = formatDate(meeting.StartsAt);
    return {
        typeNameOrId: COMMITTEE_NOTIFICATION_TYPE_IDS.MEETING_SCHEDULED,
        title: `Meeting Scheduled: ${meeting.Name}`,
        message: `A meeting "${meeting.Name}" has been scheduled for ${dateStr} in ${committeeName}.`,
        resourceRecordId: meetingID,
        resourceEntityName: 'MJ_BizApps_Tasks: Meetings',
        resourceConfiguration: {
            entity: 'MJ_BizApps_Tasks: Meetings',
            recordId: meetingID,
            committeeId: committeeID,
            committeeName,
        },
        priority: 'Normal',
        needsAction: false,
        allowFallbackEmail: true,
        templateData: {
            meetingId: meetingID,
            meetingName: meeting.Name,
            startsAt: dateStr,
            committeeId: committeeID,
            committeeName,
        },
    };
}

// ---------------------------------------------------------------------------
// Space Seat Sync (Memberships & Terms -> CommitteeSpaceServerDriver)
// ---------------------------------------------------------------------------

async function handleMembershipChanged(event: BaseEntityEvent): Promise<void> {
    const membership = event.baseEntity as mjBizAppsCommitteesMembershipEntity;
    const contextUser = membership.ContextCurrentUser;
    if (!contextUser || !GUID_PATTERN.test(membership.TermID)) {
        return;
    }

    const md = resolveMetadataProvider(membership);
    const rv = RunView.FromMetadataProvider(md);
    const termRes = await rv.RunView<TermParentRow>(
        {
            EntityName: 'Committees: Terms',
            ExtraFilter: `ID = '${membership.TermID}'`,
            Fields: ['ID', 'ParentID'],
            MaxRows: 1,
            ResultType: 'simple',
        },
        contextUser
    );
    const committeeId = termRes.Success ? termRes.Results?.[0]?.ParentID ?? null : null;
    if (!committeeId || !GUID_PATTERN.test(committeeId)) {
        return;
    }

    const driver = resolveCommitteeDriver();
    await enqueueCommitteeSeatSync(committeeId, async () => {
        const syncRes = await driver.SyncCommitteeSeats(committeeId, contextUser, md);
        if (syncRes.errors.length > 0) {
            LogError(`[Committees] Seat sync reported errors for committee ${committeeId}: ${syncRes.errors.join('; ')}`);
        }
    });
}

async function handleTermSave(event: BaseEntityEvent): Promise<void> {
    const term = event.baseEntity as mjBizAppsCommitteesTermEntity;
    const contextUser = term.ContextCurrentUser;
    const committeeId = term.ParentID;
    if (!contextUser || !committeeId || !GUID_PATTERN.test(committeeId)) {
        return;
    }

    const md = resolveMetadataProvider(term);
    const driver = resolveCommitteeDriver();
    await enqueueCommitteeSeatSync(committeeId, async () => {
        const syncRes = await driver.SyncCommitteeSeats(committeeId, contextUser, md);
        if (syncRes.errors.length > 0) {
            LogError(`[Committees] Term-save seat sync reported errors for committee ${committeeId}: ${syncRes.errors.join('; ')}`);
        }
    });
}

function resolveCommitteeDriver(): CommitteeSpaceServerDriver {
    const created = MJGlobal.Instance.ClassFactory.CreateInstance<CommitteeSpaceServerDriver>(
        BaseSpaceTypeServerDriver,
        'committee'
    );
    return created ?? new CommitteeSpaceServerDriver();
}

// ---------------------------------------------------------------------------
// Voting Election Tally Hook (`Committees: Motion Tally Certified`)
// ---------------------------------------------------------------------------

/**
 * Syncs linked `Committees: Motions` when a `MJ_BizApps_Voting: Elections` record saves in
 * `Closed`, `Tallied`, or `Certified` status, and notifies authorized committee members
 * (strictly respecting `Election.ResultsTiming` and `Election.ResultsAudience`) with
 * `Committees: Motion Tally Certified` once a final, visible tally is synced.
 *
 * Opening a motion vote (`Status = 'Open'`) delegates ballot notifications exclusively to
 * `bizapps-voting` so members never receive duplicate ballot-open notices.
 */
export async function handleVotingElectionSave(event: BaseEntityEvent): Promise<void> {
    const election = event.baseEntity as mjBizAppsVotingElectionEntity;
    if (
        election.Status !== 'Closed' &&
        election.Status !== 'Tallied' &&
        election.Status !== 'Certified'
    ) {
        return;
    }
    const contextUser = election.ContextCurrentUser;
    if (!contextUser || !GUID_PATTERN.test(election.ID)) {
        return;
    }

    // Snapshot immutable election state at enqueue time so queued tasks never read later mutations.
    const snapshot: ElectionSnapshot = {
        id: election.ID,
        name: election.Name,
        status: election.Status,
        resultsTiming: election.ResultsTiming,
        resultsAudience: election.ResultsAudience,
    };
    const md = resolveMetadataProvider(election);
    await enqueueVotingElectionSync(snapshot.id, () => processVotingElectionSave(snapshot, contextUser, md));
}

async function processVotingElectionSave(
    election: ElectionSnapshot,
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<void> {
    if (!GUID_PATTERN.test(election.id)) {
        return;
    }

    const rv = RunView.FromMetadataProvider(md);
    const motionRes = await rv.RunView<MotionSyncRow>(
        {
            EntityName: 'Committees: Motions',
            ExtraFilter: `VotingElectionID = '${election.id}'`,
            Fields: ['ID', 'Name', 'CommitteeID', 'MeetingID', 'Result', 'ResultSummary'],
            MaxRows: 20,
            ResultType: 'simple',
        },
        contextUser
    );
    if (!motionRes.Success || !motionRes.Results || motionRes.Results.length === 0) {
        return;
    }

    const syncedItems = await syncMotionsForElection(motionRes.Results, contextUser, md);
    if (syncedItems.length === 0 || !isElectionAudienceBroadcastAllowed(election)) {
        return;
    }

    await notifySyncedMotionsForElection(syncedItems, election, contextUser, md);
}

async function syncMotionsForElection(
    motions: MotionSyncRow[],
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<SyncedMotionItem[]> {
    const motionService = new MotionService();
    const eligible: SyncedMotionItem[] = [];
    for (const row of motions) {
        if (!GUID_PATTERN.test(row.ID)) continue;
        const sync = await motionService.SyncMotionResultsFromVoting(row.ID, contextUser, md);
        if (!sync.Success) {
            LogError(`[Committees] Voting tally sync failed for motion ${row.ID}: ${sync.ErrorMessage ?? 'unknown error'}`);
            continue;
        }
        if (sync.Synced && sync.Visible && sync.IsFinal) {
            eligible.push({ row, sync });
        }
    }
    return eligible;
}

/**
 * Explicit allow-list mapping Voting's `ResultsTiming` against `Election.Status` and
 * `ResultsAudience`. Fails closed on `AdministratorsOnly`, `Administrators`, or unknown values:
 * - `AfterClose` / `AfterVoting` / `Live` -> allowed at `Closed`, `Tallied`, or `Certified`
 * - `AfterCertification`                  -> allowed ONLY at `Certified`
 */
function isElectionAudienceBroadcastAllowed(election: ElectionSnapshot): boolean {
    if (!election.resultsAudience || !ALLOWED_BROADCAST_AUDIENCES.has(election.resultsAudience)) {
        return false;
    }
    if (!election.resultsTiming) {
        return false;
    }
    if (ALLOWED_CLOSED_OR_LATER_TIMINGS.has(election.resultsTiming)) {
        return election.status === 'Closed' || election.status === 'Tallied' || election.status === 'Certified';
    }
    if (election.resultsTiming === 'AfterCertification') {
        return election.status === 'Certified';
    }
    return false;
}

async function notifySyncedMotionsForElection(
    items: SyncedMotionItem[],
    election: ElectionSnapshot,
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<void> {
    // Load election-level audience, per-motion dedup, and governance meeting map ONCE before notifying.
    const [audienceScope, existingNotifiedMotionIDs, meetingCommitteeMap] = await Promise.all([
        loadElectionAudienceScope(election, contextUser, md),
        loadExistingNotifiedMotionIDs(items.map((i) => i.row.ID), md),
        loadMeetingGovernanceCommitteeMap(items.map((i) => i.row), contextUser, md),
    ]);
    if (!audienceScope.ok) {
        return;
    }

    const committeeIDs = extractValidGuids(
        items.map((i) => resolveCommitteeIDFromMap(i.row, meetingCommitteeMap))
    );
    if (committeeIDs.length === 0) {
        return;
    }

    const committeeContexts = await loadCommitteeRosterContexts(committeeIDs, contextUser, md);
    if (!committeeContexts) {
        return;
    }
    const notifyCtx: MotionTallyNotifyContext = {
        election,
        existingNotifiedMotionIDs,
        audienceScope,
        meetingCommitteeMap,
        committeeContexts,
        contextUser,
        md,
    };

    for (const item of items) {
        try {
            await notifySingleMotionTally(item, notifyCtx);
        } catch (err) {
            LogError(
                `[Committees] Failed to send "${COMMITTEE_NOTIFICATION_TYPES.MOTION_TALLY_CERTIFIED}" for motion ${item.row.ID}: ${
                    err instanceof Error ? err.message : String(err)
                }`
            );
        }
    }
}

async function notifySingleMotionTally(
    { row: motionRow, sync }: SyncedMotionItem,
    ctx: MotionTallyNotifyContext
): Promise<void> {
    const outcomeLabel = sync.Result ?? 'Finalized';
    const tallyDetail = buildAggregateTallySummary(sync);
    const dedupKey = `${motionRow.ID.toLowerCase()}:${outcomeLabel}:${tallyDetail}`;

    if (shouldSkipDuplicateMotionNotification(motionRow, sync, ctx.existingNotifiedMotionIDs, dedupKey)) {
        return;
    }

    const committeeID = resolveCommitteeIDFromMap(motionRow, ctx.meetingCommitteeMap);
    if (!committeeID) {
        return;
    }
    const roster = ctx.committeeContexts.get(committeeID.toLowerCase());
    if (!roster || roster.memberPersonIDs.length === 0) {
        return;
    }

    const allowedAudience = ctx.audienceScope.allowedPersonIDs;
    const recipientPersonIDs =
        allowedAudience === null
            ? roster.memberPersonIDs
            : roster.memberPersonIDs.filter((id) => allowedAudience.has(id.toLowerCase()));
    if (recipientPersonIDs.length === 0) {
        return;
    }

    const userIDs = await getLinkedUserIDsForPeople(recipientPersonIDs, ctx.contextUser, ctx.md);
    if (userIDs.length === 0) {
        return;
    }

    const payload = buildMotionTallyPayload(
        motionRow,
        ctx.election,
        sync,
        committeeID,
        roster.name,
        outcomeLabel,
        tallyDetail
    );
    const deliveredCount = await sendCommitteeNotifications(userIDs, payload, ctx.contextUser, ctx.md);
    if (deliveredCount > 0) {
        recordNotifiedMotionTally(motionRow.ID, dedupKey);
    }
    LogStatus(
        `[Committees] Sent "${COMMITTEE_NOTIFICATION_TYPES.MOTION_TALLY_CERTIFIED}" to ${deliveredCount}/${userIDs.length} member(s) for motion "${motionRow.Name || ctx.election.name || 'Motion'}"`
    );
}

function shouldSkipDuplicateMotionNotification(
    motionRow: MotionSyncRow,
    sync: SyncMotionResultsResult,
    existingNotifiedMotionIDs: Set<string> | null,
    dedupKey: string
): boolean {
    if (notifiedMotionTallies.has(dedupKey)) {
        return true;
    }
    const previousResult = motionRow.Result ?? 'Pending';
    const previousSummary = motionRow.ResultSummary ?? null;
    const tallyRecountChanged =
        previousResult !== 'Pending' &&
        ((sync.Result != null && sync.Result !== previousResult) ||
            (sync.ResultSummary != null && sync.ResultSummary !== previousSummary));
    if (tallyRecountChanged) {
        return false;
    }

    if (existingNotifiedMotionIDs !== null) {
        if (existingNotifiedMotionIDs.has(motionRow.ID.toLowerCase())) {
            recordNotifiedMotionTally(motionRow.ID, dedupKey);
            return true;
        }
        return false;
    }

    if (previousResult !== 'Pending') {
        LogStatus(
            `[Committees] Durable dedup query unavailable and motion ${motionRow.ID} already had Result='${previousResult}'; skipping tally notification (fail-closed).`
        );
        return true;
    }
    return false;
}

function buildAggregateTallySummary(sync: SyncMotionResultsResult): string {
    const yesCount = sync.YesCount ?? 0;
    const noCount = sync.NoCount ?? 0;
    const abstainCount = sync.AbstainCount ?? 0;
    // Aggregate counts only — never include individual voter identities or roll-call attribution.
    return sync.ResultSummary || `${yesCount} Yes, ${noCount} No, ${abstainCount} Abstain.`;
}

function buildMotionTallyPayload(
    motionRow: MotionSyncRow,
    election: ElectionSnapshot,
    sync: SyncMotionResultsResult,
    committeeID: string,
    committeeName: string,
    outcomeLabel: string,
    tallyDetail: string
): Omit<Edge10SendNotificationParams, 'userId'> {
    const motionName = motionRow.Name || election.name || 'Motion';
    const isCertified = election.status === 'Certified';
    const notifTitle = isCertified
        ? `Motion Tally Certified: ${motionName}`
        : `Motion Tally Finalized: ${motionName}`;
    const stateVerb = isCertified ? 'certified' : 'finalized';

    return {
        typeNameOrId: COMMITTEE_NOTIFICATION_TYPE_IDS.MOTION_TALLY_CERTIFIED,
        title: notifTitle,
        message: `The vote on "${motionName}" in ${committeeName} is ${stateVerb} (${outcomeLabel}): ${tallyDetail}`,
        resourceRecordId: motionRow.ID,
        resourceEntityName: 'Committees: Motions',
        resourceConfiguration: {
            entity: 'Committees: Motions',
            recordId: motionRow.ID,
            committeeId: committeeID,
            electionId: election.id,
            committeeName,
            result: outcomeLabel,
            electionStatus: election.status,
        },
        priority: 'Normal',
        needsAction: false,
        templateData: {
            motionId: motionRow.ID,
            motionName,
            committeeId: committeeID,
            committeeName,
            electionId: election.id,
            electionStatus: election.status,
            result: outcomeLabel,
            yesCount: sync.YesCount ?? 0,
            noCount: sync.NoCount ?? 0,
            abstainCount: sync.AbstainCount ?? 0,
            resultSummary: tallyDetail,
        },
    };
}

/**
 * Loads the per-election `ResultsAudience` filter once per election save.
 * Fails closed (`ok: false`) on any query failure or unsupported audience.
 */
async function loadElectionAudienceScope(
    election: ElectionSnapshot,
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<ElectionAudienceScope> {
    if (election.resultsAudience === 'HostMembers' || election.resultsAudience === 'Public') {
        return { ok: true, allowedPersonIDs: null };
    }
    if (!GUID_PATTERN.test(election.id)) {
        return { ok: false, allowedPersonIDs: null };
    }

    const rv = RunView.FromMetadataProvider(md);
    if (election.resultsAudience === 'Eligible') {
        return loadEligibleAudiencePersonIDs(election.id, contextUser, rv);
    }
    if (election.resultsAudience === 'Voters') {
        return loadParticipatingVoterPersonIDs(election.id, contextUser, rv);
    }
    return { ok: false, allowedPersonIDs: null };
}

async function loadEligibleAudiencePersonIDs(
    electionID: string,
    contextUser: UserInfo,
    rv: RunView
): Promise<ElectionAudienceScope> {
    const eligibleRes = await rv.RunView<EligibleVoterRow>(
        {
            EntityName: 'MJ_BizApps_Voting: Eligible Voters',
            ExtraFilter: `ElectionID = '${electionID}'`,
            Fields: ['ID', 'PersonID'],
            MaxRows: MAX_ATTENDEE_ROWS,
            ResultType: 'simple',
        },
        contextUser
    );
    if (!eligibleRes.Success) {
        LogError(`[Committees] Failed to load eligible voters for election ${electionID}; skipping tally broadcast.`);
        return { ok: false, allowedPersonIDs: null };
    }
    const rows = eligibleRes.Results ?? [];
    if (rows.length >= MAX_ATTENDEE_ROWS) {
        LogError(`[Committees] Eligible voters query hit cap (${MAX_ATTENDEE_ROWS}) for election ${electionID}.`);
    }
    const allowed = new Set<string>(extractValidGuids(rows.map((r) => r.PersonID)).map((id) => id.toLowerCase()));
    return { ok: true, allowedPersonIDs: allowed };
}

async function loadParticipatingVoterPersonIDs(
    electionID: string,
    contextUser: UserInfo,
    rv: RunView
): Promise<ElectionAudienceScope> {
    const [eligibleRes, participationRes] = await rv.RunViews(
        [
            {
                EntityName: 'MJ_BizApps_Voting: Eligible Voters',
                ExtraFilter: `ElectionID = '${electionID}'`,
                Fields: ['ID', 'PersonID'],
                MaxRows: MAX_ATTENDEE_ROWS,
                ResultType: 'simple',
            },
            {
                EntityName: 'MJ_BizApps_Voting: Participations',
                ExtraFilter: `ElectionID = '${electionID}'`,
                Fields: ['EligibleVoterID'],
                MaxRows: MAX_ATTENDEE_ROWS,
                ResultType: 'simple',
            },
        ],
        contextUser
    );
    if (!eligibleRes?.Success || !participationRes?.Success) {
        LogError(`[Committees] Failed to load voter participation for election ${electionID}; skipping tally broadcast.`);
        return { ok: false, allowedPersonIDs: null };
    }
    const eligibleRows = (eligibleRes.Results ?? []) as EligibleVoterRow[];
    const participationRows = (participationRes.Results ?? []) as ParticipationRow[];
    if (eligibleRows.length >= MAX_ATTENDEE_ROWS || participationRows.length >= MAX_ATTENDEE_ROWS) {
        LogError(`[Committees] Voter participation query hit cap (${MAX_ATTENDEE_ROWS}) for election ${electionID}.`);
    }

    const voterIdToPerson = new Map<string, string>();
    for (const row of eligibleRows) {
        if (row.ID && GUID_PATTERN.test(row.ID) && row.PersonID && GUID_PATTERN.test(row.PersonID)) {
            voterIdToPerson.set(row.ID.toLowerCase(), row.PersonID.toLowerCase());
        }
    }
    const participated = new Set<string>();
    for (const row of participationRows) {
        if (row.EligibleVoterID && GUID_PATTERN.test(row.EligibleVoterID)) {
            const personID = voterIdToPerson.get(row.EligibleVoterID.toLowerCase());
            if (personID) participated.add(personID);
        }
    }
    return { ok: true, allowedPersonIDs: participated };
}

/**
 * Batched cross-instance read-only dedup check against `MJ: User Notifications` issuing one
 * `MaxRows: 1` query per motion in a single `RunViews` batch (avoiding cross-motion row truncation).
 * Requires the System user so RLS does not hide other recipients' notifications; returns `null`
 * if the System user is unavailable or any query fails so callers fail closed on non-Pending motions.
 */
async function loadExistingNotifiedMotionIDs(
    motionIDs: string[],
    md: IMetadataProvider
): Promise<Set<string> | null> {
    const validIDs = extractValidGuids(motionIDs);
    if (validIDs.length === 0) {
        return new Set<string>();
    }
    const systemUser = resolveSystemUser();
    if (!systemUser) {
        LogError('[Committees] System user unavailable for cross-instance tally dedup check; falling back to motion state.');
        return null;
    }
    try {
        const rv = RunView.FromMetadataProvider(md);
        const results = await rv.RunViews(
            validIDs.map((motionID) => ({
                EntityName: 'MJ: User Notifications',
                ExtraFilter: `ResourceRecordID = '${motionID}' AND NotificationTypeID = '${COMMITTEE_NOTIFICATION_TYPE_IDS.MOTION_TALLY_CERTIFIED}'`,
                Fields: ['ID'],
                MaxRows: 1,
                ResultType: 'simple' as const,
            })),
            systemUser
        );
        const found = new Set<string>();
        for (let i = 0; i < validIDs.length; i++) {
            const res = results[i];
            if (!res?.Success) {
                return null;
            }
            if (((res.Results ?? []) as ExistingNotificationRow[]).length > 0) {
                found.add(validIDs[i].toLowerCase());
            }
        }
        return found;
    } catch {
        return null;
    }
}

/**
 * Resolves owning `CommitteeID` for meeting-attached motions strictly via the authoritative 1:1
 * `Committees: Meeting Governances` extension table (never via lower-privilege `Meeting Links`).
 */
async function loadMeetingGovernanceCommitteeMap(
    motions: MotionSyncRow[],
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    const meetingIDs = extractValidGuids(
        motions.filter((m) => !m.CommitteeID || !GUID_PATTERN.test(m.CommitteeID)).map((m) => m.MeetingID)
    );
    if (meetingIDs.length === 0) {
        return result;
    }

    const rv = RunView.FromMetadataProvider(md);
    const inList = meetingIDs.map((id) => `'${id}'`).join(',');
    const govRes = await rv.RunView<MeetingGovernanceCommitteeRow>(
        {
            EntityName: 'Committees: Meeting Governances',
            ExtraFilter: `MeetingID IN (${inList})`,
            Fields: ['MeetingID', 'CommitteeID'],
            MaxRows: MAX_ROWS,
            ResultType: 'simple',
        },
        contextUser
    );
    if (govRes.Success) {
        for (const row of govRes.Results ?? []) {
            if (row.MeetingID && row.CommitteeID && GUID_PATTERN.test(row.MeetingID) && GUID_PATTERN.test(row.CommitteeID)) {
                result.set(row.MeetingID.toLowerCase(), row.CommitteeID);
            }
        }
    }
    return result;
}

function resolveCommitteeIDFromMap(motionRow: MotionSyncRow, meetingCommitteeMap: Map<string, string>): string | null {
    if (motionRow.CommitteeID && GUID_PATTERN.test(motionRow.CommitteeID)) {
        return motionRow.CommitteeID;
    }
    if (motionRow.MeetingID && GUID_PATTERN.test(motionRow.MeetingID)) {
        return meetingCommitteeMap.get(motionRow.MeetingID.toLowerCase()) ?? null;
    }
    return null;
}

async function loadCommitteeRosterContexts(
    committeeIDs: string[],
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<Map<string, { name: string; memberPersonIDs: string[] }> | null> {
    const contexts = new Map<string, { name: string; memberPersonIDs: string[] }>();
    const validCommitteeIDs = extractValidGuids(committeeIDs);
    if (validCommitteeIDs.length === 0) {
        return contexts;
    }

    const rv = RunView.FromMetadataProvider(md);
    const inList = validCommitteeIDs.map((id) => `'${id}'`).join(',');
    const [commRes, termsRes] = await rv.RunViews(
        [
            {
                EntityName: 'Committees: Committees',
                ExtraFilter: `ID IN (${inList})`,
                Fields: ['ID', 'Name'],
                MaxRows: validCommitteeIDs.length,
                ResultType: 'simple',
            },
            {
                EntityName: 'Committees: Terms',
                ExtraFilter: `ParentID IN (${inList}) AND ClosedAt IS NULL`,
                Fields: ['ID', 'ParentID'],
                MaxRows: MAX_ROWS,
                ResultType: 'simple',
            },
        ],
        contextUser
    );
    if (!termsRes?.Success) {
        LogError(`[Committees] Failed to load open terms for tally notification; skipping broadcast (fail-closed).`);
        return null;
    }

    const names = new Map<string, string>();
    if (commRes?.Success) {
        for (const row of (commRes.Results ?? []) as CommitteeNameRow[]) {
            if (row.ID && GUID_PATTERN.test(row.ID)) {
                names.set(row.ID.toLowerCase(), row.Name);
            }
        }
    }

    const termToCommittee = new Map<string, string>();
    for (const t of (termsRes.Results ?? []) as TermParentRow[]) {
        if (t.ID && t.ParentID && GUID_PATTERN.test(t.ID) && GUID_PATTERN.test(t.ParentID)) {
            termToCommittee.set(t.ID.toLowerCase(), t.ParentID.toLowerCase());
        }
    }

    const membersByCommittee = await loadActiveMembersByCommittee(termToCommittee, contextUser, rv);
    if (!membersByCommittee) {
        return null;
    }

    for (const committeeID of validCommitteeIDs) {
        const key = committeeID.toLowerCase();
        contexts.set(key, {
            name: names.get(key) ?? 'Committee',
            memberPersonIDs: extractValidGuids(membersByCommittee.get(key) ?? []),
        });
    }
    return contexts;
}

async function loadActiveMembersByCommittee(
    termToCommittee: Map<string, string>,
    contextUser: UserInfo,
    rv: RunView
): Promise<Map<string, string[]> | null> {
    const membersByCommittee = new Map<string, string[]>();
    const allTermIDs = [...termToCommittee.keys()];
    if (allTermIDs.length === 0) {
        return membersByCommittee;
    }

    const chunks = chunkArray(allTermIDs);
    const memberBatches = await rv.RunViews(
        chunks.map((chunk) => ({
            EntityName: 'Committees: Memberships',
            ExtraFilter: `TermID IN (${chunk.map((id) => `'${id}'`).join(',')}) AND Status = 'Active'`,
            Fields: ['TermID', 'PersonID'],
            MaxRows: MAX_ROWS,
            ResultType: 'simple' as const,
        })),
        contextUser
    );
    for (const batch of memberBatches) {
        if (!batch?.Success) {
            LogError('[Committees] Partial membership roster failure during tally notification; failing closed.');
            return null;
        }
        const rows = (batch.Results ?? []) as Array<{ TermID: string; PersonID: string }>;
        if (rows.length >= MAX_ROWS) {
            LogError(`[Committees] Membership roster query hit cap (${MAX_ROWS}); some members may be omitted.`);
        }
        for (const row of rows) {
            const commKey = row.TermID ? termToCommittee.get(row.TermID.toLowerCase()) : undefined;
            if (commKey && row.PersonID && GUID_PATTERN.test(row.PersonID)) {
                const list = membersByCommittee.get(commKey) ?? [];
                list.push(row.PersonID);
                membersByCommittee.set(commKey, list);
            }
        }
    }
    return membersByCommittee;
}

// ---------------------------------------------------------------------------
// Comment & Mention Notifications (`Committees: Comment & Mention`)
// ---------------------------------------------------------------------------

/**
 * Sends `Committees: Comment & Mention` to the parent comment author and `@MentionedPersonIDs`,
 * deduplicating recipients across both sources, excluding the comment author, restricting
 * recipients to active members of the owning committee, and respecting Private meeting attendee
 * boundaries when the comment is attached to a meeting.
 */
export async function handleCommentSave(event: BaseEntityEvent): Promise<void> {
    if (event.saveSubType !== 'create') {
        return;
    }

    const comment = event.baseEntity as mjBizAppsCommitteesCommentEntity;
    const contextUser = comment.ContextCurrentUser;
    const committeeID = comment.CommitteeID;
    if (!contextUser || !committeeID || !GUID_PATTERN.test(committeeID)) {
        return;
    }

    const md = resolveMetadataProvider(comment);
    const { candidatePersonIDs, activeMemberPersonIDs, inheritedMeetingID } = await loadCommentCandidateContext(
        comment,
        committeeID,
        contextUser,
        md
    );
    if (candidatePersonIDs.length === 0 || activeMemberPersonIDs.length === 0) {
        return;
    }

    // Security invariant: only active committee members may receive committee comment previews.
    const activeSet = new Set<string>(activeMemberPersonIDs.map((id) => id.toLowerCase()));
    const committeeRecipients = candidatePersonIDs.filter((id) => activeSet.has(id.toLowerCase()));
    if (committeeRecipients.length === 0) {
        return;
    }

    const effectiveMeetingID =
        comment.MeetingID && GUID_PATTERN.test(comment.MeetingID)
            ? comment.MeetingID
            : inheritedMeetingID;
    const userIDsToNotify = await resolveAuthorizedCommentUserIDs(
        comment,
        effectiveMeetingID,
        committeeRecipients,
        contextUser,
        md
    );
    if (userIDsToNotify.length === 0) {
        return;
    }

    const payload = buildCommentNotificationPayload(comment, committeeID);
    const deliveredCount = await sendCommitteeNotifications(userIDsToNotify, payload, contextUser, md);
    LogStatus(
        `[Committees] Sent "${COMMITTEE_NOTIFICATION_TYPES.COMMENT_AND_MENTION}" to ${deliveredCount}/${userIDsToNotify.length} user(s)`
    );
}

async function loadCommentCandidateContext(
    comment: mjBizAppsCommitteesCommentEntity,
    committeeID: string,
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<{ candidatePersonIDs: string[]; activeMemberPersonIDs: string[]; inheritedMeetingID: string | null }> {
    const authorPersonID = comment.PersonID;
    const mentionedPersonIDs = comment.MentionedPersonIDs
        ? parseMentionedPersonIDs(comment.MentionedPersonIDs).filter((id) => !UUIDsEqual(id, authorPersonID))
        : [];
    const hasParent = Boolean(comment.ParentCommentID && GUID_PATTERN.test(comment.ParentCommentID));
    if (!hasParent && mentionedPersonIDs.length === 0) {
        return { candidatePersonIDs: [], activeMemberPersonIDs: [], inheritedMeetingID: null };
    }

    const rv = RunView.FromMetadataProvider(md);
    const queries: Array<{
        EntityName: string;
        ExtraFilter: string;
        Fields: string[];
        MaxRows: number;
        ResultType: 'simple';
    }> = [
        {
            EntityName: 'Committees: Terms',
            ExtraFilter: `ParentID = '${committeeID}' AND ClosedAt IS NULL`,
            Fields: ['ID'],
            MaxRows: MAX_ROWS,
            ResultType: 'simple',
        },
    ];
    if (hasParent) {
        queries.push({
            EntityName: 'Committees: Comments',
            ExtraFilter: `ID = '${comment.ParentCommentID}'`,
            Fields: ['ID', 'PersonID', 'CommitteeID', 'MeetingID'],
            MaxRows: 1,
            ResultType: 'simple',
        });
    }

    const [termsRes, parentRes] = await rv.RunViews(queries, contextUser);
    const rawCandidates = [...mentionedPersonIDs];
    let inheritedMeetingID: string | null = null;
    if (hasParent && parentRes?.Success) {
        const parentRow = ((parentRes.Results ?? []) as ParentCommentRow[])[0];
        const sameCommittee = parentRow?.CommitteeID != null && UUIDsEqual(parentRow.CommitteeID, committeeID);
        if (sameCommittee && parentRow.MeetingID && GUID_PATTERN.test(parentRow.MeetingID)) {
            inheritedMeetingID = parentRow.MeetingID;
        }
        if (
            sameCommittee &&
            parentRow.PersonID &&
            GUID_PATTERN.test(parentRow.PersonID) &&
            !UUIDsEqual(parentRow.PersonID, authorPersonID)
        ) {
            rawCandidates.push(parentRow.PersonID);
        }
    }

    const candidatePersonIDs = extractValidGuids(rawCandidates);
    if (candidatePersonIDs.length === 0 || !termsRes?.Success) {
        return { candidatePersonIDs: [], activeMemberPersonIDs: [], inheritedMeetingID };
    }

    const termIDs = extractValidGuids(((termsRes.Results ?? []) as Array<{ ID: string }>).map((t) => t.ID));
    const activeMemberPersonIDs = await getActiveMemberPersonIDsForTerms(committeeID, termIDs, contextUser, rv);
    return { candidatePersonIDs, activeMemberPersonIDs, inheritedMeetingID };
}

async function resolveAuthorizedCommentUserIDs(
    comment: mjBizAppsCommitteesCommentEntity,
    effectiveMeetingID: string | null,
    committeeRecipients: string[],
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<string[]> {
    // If attached to a meeting (directly or via parent comment), check visibility:
    // non-Standard meetings restrict notices to invited attendees.
    let privateMeetingParticipants: InvitedParticipantsResult | null = null;
    if (effectiveMeetingID && GUID_PATTERN.test(effectiveMeetingID)) {
        const meeting = await md.GetEntityObject<mjBizAppsTasksMeetingEntity>('MJ_BizApps_Tasks: Meetings', contextUser);
        if (!(await meeting.Load(effectiveMeetingID))) {
            return [];
        }
        if (meeting.Visibility !== 'Standard') {
            privateMeetingParticipants = await getInvitedMeetingParticipants(
                effectiveMeetingID,
                meeting.OrganizerPersonID,
                contextUser,
                md
            );
            if (!privateMeetingParticipants.ok) {
                return [];
            }
        }
    }

    const authorPersonID = comment.PersonID;
    const lookupPersonIDs =
        authorPersonID && GUID_PATTERN.test(authorPersonID)
            ? [...committeeRecipients, authorPersonID]
            : committeeRecipients;
    const personToUser = await resolveUserIDMapForPeople(lookupPersonIDs, contextUser, md);
    const authorUserID =
        authorPersonID && GUID_PATTERN.test(authorPersonID)
            ? personToUser.get(authorPersonID.toLowerCase()) ?? null
            : null;

    const candidateUserIDs: string[] = [];
    for (const personID of committeeRecipients) {
        const userID = personToUser.get(personID.toLowerCase());
        if (!userID || (authorUserID && UUIDsEqual(userID, authorUserID))) {
            continue;
        }
        if (privateMeetingParticipants !== null) {
            const matchedByPerson = privateMeetingParticipants.personIDs.has(personID.toLowerCase());
            const matchedByUser = privateMeetingParticipants.userIDs.has(userID.toLowerCase());
            if (!matchedByPerson && !matchedByUser) {
                continue;
            }
        }
        candidateUserIDs.push(userID);
    }

    return extractValidGuids(candidateUserIDs);
}

function buildCommentNotificationPayload(
    comment: mjBizAppsCommitteesCommentEntity,
    committeeID: string
): Omit<Edge10SendNotificationParams, 'userId'> {
    const commentText = comment.CommentText ?? '';
    const committeeName = comment.Committee || 'Committee';
    const preview = commentText.length > 80 ? commentText.substring(0, 80) + '...' : commentText;
    const authorName = comment.Person || 'Someone';
    const hasCommentId = Boolean(comment.ID && GUID_PATTERN.test(comment.ID));
    const resourceEntityName = hasCommentId ? 'Committees: Comments' : 'Committees: Committees';
    const resourceRecordId = hasCommentId ? comment.ID : committeeID;

    return {
        typeNameOrId: COMMITTEE_NOTIFICATION_TYPE_IDS.COMMENT_AND_MENTION,
        title: `New comment in ${committeeName}`,
        message: `${authorName} commented: "${preview}"`,
        resourceRecordId,
        resourceEntityName,
        resourceConfiguration: {
            entity: resourceEntityName,
            recordId: resourceRecordId,
            committeeId: committeeID,
            meetingId: comment.MeetingID ?? undefined,
            committeeName,
        },
        priority: 'Normal',
        needsAction: false,
        templateData: {
            commentId: comment.ID,
            committeeId: committeeID,
            committeeName,
            authorName,
            preview,
        },
    };
}

function parseMentionedPersonIDs(json: string): string[] {
    try {
        const parsed: unknown = JSON.parse(json);
        if (Array.isArray(parsed)) {
            return parsed.filter((id): id is string => typeof id === 'string' && GUID_PATTERN.test(id));
        }
    } catch {
        // Invalid JSON — ignore
    }
    return [];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Returns lower-cased PersonID and UserID sets for everyone listed on
 * `MJ_BizApps_Tasks: Meeting Attendees` (plus `organizerPersonID`).
 * Returns `{ ok: false }` on query failure so callers fail closed.
 */
async function getInvitedMeetingParticipants(
    meetingID: string,
    organizerPersonID: string | null | undefined,
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<InvitedParticipantsResult> {
    const personIDs = new Set<string>();
    const userIDs = new Set<string>();

    if (!GUID_PATTERN.test(meetingID)) {
        return { ok: false, personIDs, userIDs };
    }
    if (organizerPersonID && GUID_PATTERN.test(organizerPersonID)) {
        personIDs.add(organizerPersonID.toLowerCase());
    }

    const rv = RunView.FromMetadataProvider(md);
    const attendeesRes = await rv.RunView<MeetingAttendeeRow>(
        {
            EntityName: 'MJ_BizApps_Tasks: Meeting Attendees',
            ExtraFilter: `MeetingID = '${meetingID}'`,
            Fields: ['PersonID', 'UserID'],
            MaxRows: MAX_ATTENDEE_ROWS,
            ResultType: 'simple',
        },
        contextUser
    );
    if (!attendeesRes.Success) {
        LogError(
            `[Committees] Failed to load meeting attendees on meeting ${meetingID}: ${
                attendeesRes.ErrorMessage ?? 'unknown error'
            }`
        );
        return { ok: false, personIDs, userIDs };
    }
    const rows = attendeesRes.Results ?? [];
    if (rows.length >= MAX_ATTENDEE_ROWS) {
        LogError(`[Committees] Meeting attendee query hit cap (${MAX_ATTENDEE_ROWS}) on meeting ${meetingID}.`);
    }

    for (const row of rows) {
        if (row.PersonID && GUID_PATTERN.test(row.PersonID)) {
            personIDs.add(row.PersonID.toLowerCase());
        }
        if (row.UserID && GUID_PATTERN.test(row.UserID)) {
            userIDs.add(row.UserID.toLowerCase());
        }
    }
    return { ok: true, personIDs, userIDs };
}

async function getActiveMemberPersonIDsForTerms(
    committeeID: string,
    termIDs: string[],
    contextUser: UserInfo,
    rv: RunView
): Promise<string[]> {
    if (termIDs.length === 0) return [];
    const termChunks = chunkArray(termIDs);
    const membershipResults = await rv.RunViews(
        termChunks.map((chunk) => ({
            EntityName: 'Committees: Memberships',
            ExtraFilter: `TermID IN (${chunk.map((id) => `'${id}'`).join(',')}) AND Status = 'Active'`,
            Fields: ['PersonID'],
            MaxRows: MAX_ROWS,
            ResultType: 'simple' as const,
        })),
        contextUser
    );

    const rawPersonIDs: string[] = [];
    for (const mRes of membershipResults) {
        if (!mRes.Success) {
            LogError(`[Committees] Failed to load memberships for committee ${committeeID}: ${mRes.ErrorMessage}`);
            continue;
        }
        for (const row of (mRes.Results ?? []) as Array<{ PersonID: string }>) {
            rawPersonIDs.push(row.PersonID);
        }
    }
    return extractValidGuids(rawPersonIDs);
}

/**
 * Resolves many PersonIDs to their MJ UserIDs in one batch, normalizing map keys to lower-case
 * regardless of database GUID casing (SQL Server uppercase vs PostgreSQL lowercase).
 */
async function resolveUserIDMapForPeople(
    personIDs: string[],
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<Map<string, string>> {
    const validIDs = extractValidGuids(personIDs);
    if (validIDs.length === 0) return new Map();
    try {
        const raw = await ResolveUserIDsForPeople(validIDs, md, contextUser);
        const normalized = new Map<string, string>();
        for (const [personId, userId] of raw.entries()) {
            if (GUID_PATTERN.test(personId) && GUID_PATTERN.test(userId)) {
                normalized.set(personId.toLowerCase(), userId);
            }
        }
        return normalized;
    } catch (error) {
        LogError(
            `[Committees] Failed to resolve users for people: ${error instanceof Error ? error.message : String(error)}`
        );
        return new Map();
    }
}

async function getLinkedUserIDsForPeople(
    personIDs: string[],
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<string[]> {
    const users = await resolveUserIDMapForPeople(personIDs, contextUser, md);
    return extractValidGuids([...users.values()]);
}

/**
 * Dispatches notifications for deduplicated recipients through `NotificationEngine.Instance.SendNotification(...)`
 * using the System user (preventing first-caller preference cache latch / RLS bypass) with bounded concurrency
 * (max 10 in-flight sends per wave). Never writes directly to `MJ: User Notifications`.
 */
async function sendCommitteeNotifications(
    userIDs: string[],
    baseParams: Omit<Edge10SendNotificationParams, 'userId'>,
    _contextUser: UserInfo,
    md: IMetadataProvider
): Promise<number> {
    const uniqueUserIDs = extractValidGuids(userIDs);
    if (uniqueUserIDs.length === 0) {
        return 0;
    }

    const engineUser = resolveSystemUser();
    if (!engineUser) {
        LogError(
            `[Committees] System user unavailable; skipping "${baseParams.typeNameOrId}" delivery to avoid latching NotificationEngine to an acting user.`
        );
        return 0;
    }
    await NotificationEngine.Instance.Config(false, engineUser, md);

    let deliveredCount = 0;
    for (const batch of chunkArray(uniqueUserIDs, NOTIFICATION_CONCURRENCY)) {
        const results = await Promise.allSettled(
            batch.map(async (userId) => {
                const payload: Edge10SendNotificationParams = { ...baseParams, userId };
                const res = await NotificationEngine.Instance.SendNotification(
                    payload as SendNotificationParams,
                    engineUser
                );
                if (!res.success) {
                    LogError(
                        `[Committees] Failed to send "${baseParams.typeNameOrId}" notification to user ${userId}: ${
                            res.errors?.join('; ') || 'unknown error'
                        }`
                    );
                }
                return res.success;
            })
        );
        for (let i = 0; i < results.length; i++) {
            const outcome = results[i];
            if (outcome.status === 'fulfilled' && outcome.value) {
                deliveredCount++;
            } else if (outcome.status === 'rejected') {
                LogError(
                    `[Committees] Error sending "${baseParams.typeNameOrId}" notification to user ${batch[i]}: ${
                        outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason)
                    }`
                );
            }
        }
    }
    return deliveredCount;
}

function formatDate(date: Date | null | undefined): string {
    if (!(date instanceof Date) || isNaN(date.getTime())) {
        return 'TBD';
    }
    return date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    });
}
