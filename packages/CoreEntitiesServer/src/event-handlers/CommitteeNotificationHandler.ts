/**
 * Committee Notification & Governance Sync Handler
 *
 * Subscribes to MJGlobal entity events for:
 * - MJ_BizApps_Tasks: Meeting Links (create) -> send `Committees: Meeting Scheduled` to active committee members
 *   not already invited via Tasks `Meeting Attendees` (deduped against core `Meeting Invitation`)
 * - Committees: Comments (create)            -> send `Committees: Comment & Mention` to parent comment author + @mentioned people
 * - Committees: Memberships (save/delete)    -> sync Committee Space seats via CommitteeSpaceServerDriver
 * - Committees: Terms (save)                 -> sync parent Committee Space seats when Term changes
 * - MJ_BizApps_Voting: Elections (save)      -> auto-sync Committees: Motions tally when Election reaches Closed/Tallied/Certified
 *   and send `Committees: Motion Tally Certified` to active committee members when a final tally is synced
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
 * Edge-10-compatible extension of `SendNotificationParams` allowing Unified Inbox fields
 * (`priority`, `needsAction`, `resourceEntityName`, `sourceApplicationId`, `allowFallbackEmail`)
 * to compile cleanly against `@memberjunction/notifications@6.3.0-edge.4..8` and flow natively on Edge 10+.
 */
export interface Edge10SendNotificationParams extends SendNotificationParams {
    priority?: 'Low' | 'Normal' | 'High';
    needsAction?: boolean;
    resourceEntityName?: string;
    sourceApplicationId?: string;
    allowFallbackEmail?: boolean;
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
}

interface MeetingGovernanceCommitteeRow {
    CommitteeID: string | null;
}

interface MeetingLinkCommitteeRow {
    RecordID: string | null;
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

// ---------------------------------------------------------------------------
// Meeting Scheduled Notifications (`Committees: Meeting Scheduled`)
// ---------------------------------------------------------------------------

/**
 * Sends `Committees: Meeting Scheduled` to active committee members who are not already
 * listed as attendees on the linked `Scheduled` meeting (avoiding duplicate notices alongside
 * core Tasks `Meeting Invitation`). Private meetings are skipped to preserve attendee privacy.
 */
export async function handleMeetingLinkSave(event: BaseEntityEvent): Promise<void> {
    if (event.saveSubType !== 'create') {
        return;
    }
    const link = event.baseEntity as mjBizAppsTasksMeetingLinkEntity;
    if (!UUIDsEqual(link.EntityID, COMMITTEES_ENTITY_ID) || !GUID_PATTERN.test(link.RecordID)) {
        return;
    }
    const contextUser = link.ContextCurrentUser;
    if (!contextUser || !GUID_PATTERN.test(link.MeetingID)) {
        return;
    }

    const md = resolveMetadataProvider(link);
    const meeting = await md.GetEntityObject<mjBizAppsTasksMeetingEntity>('MJ_BizApps_Tasks: Meetings', contextUser);
    if (!(await meeting.Load(link.MeetingID)) || meeting.Status !== 'Scheduled') {
        return;
    }

    // Never broadcast a Private meeting to the broader committee roster; explicit attendees
    // already receive Tasks' core `Meeting Invitation`.
    if (meeting.Visibility === 'Private') {
        return;
    }

    const committeeID = link.RecordID;
    const committeeName = await getCommitteeName(committeeID, contextUser, md);

    const memberPersonIDs = await getCommitteeMemberPersonIDs(committeeID, contextUser, md);
    if (memberPersonIDs.length === 0) {
        return;
    }

    // Deduplicate against members already invited via Tasks `Meeting Attendees` (core `Meeting Invitation`)
    // and the meeting organizer.
    const { personIDs: invitedPersonIDs, userIDs: invitedUserIDs } = await getInvitedMeetingParticipants(
        link.MeetingID,
        meeting.OrganizerPersonID,
        contextUser,
        md
    );

    const uninvitedPersonIDs = memberPersonIDs.filter((id) => !invitedPersonIDs.has(id.toLowerCase()));
    if (uninvitedPersonIDs.length === 0) {
        return;
    }

    const resolvedUserIDs = await getLinkedUserIDsForPeople(uninvitedPersonIDs, contextUser, md);
    const userIDs = resolvedUserIDs.filter((id) => !invitedUserIDs.has(id.toLowerCase()));
    if (userIDs.length === 0) {
        return;
    }

    const dateStr = formatDate(meeting.StartsAt);
    const notifTitle = `Meeting Scheduled: ${meeting.Name}`;
    const notifMessage = `A meeting "${meeting.Name}" has been scheduled for ${dateStr} in ${committeeName}.`;

    await sendCommitteeNotifications(
        userIDs,
        {
            typeNameOrId: COMMITTEE_NOTIFICATION_TYPES.MEETING_SCHEDULED,
            title: notifTitle,
            message: notifMessage,
            resourceRecordId: link.MeetingID,
            resourceEntityName: 'MJ_BizApps_Tasks: Meetings',
            resourceConfiguration: {
                entity: 'MJ_BizApps_Tasks: Meetings',
                recordId: link.MeetingID,
                committeeId: committeeID,
                committeeName,
            },
            priority: 'Normal',
            needsAction: false,
            templateData: {
                meetingId: link.MeetingID,
                meetingName: meeting.Name,
                startsAt: dateStr,
                committeeId: committeeID,
                committeeName,
            },
        },
        contextUser,
        md
    );
    LogStatus(`[Committees] Sent "${COMMITTEE_NOTIFICATION_TYPES.MEETING_SCHEDULED}" to ${userIDs.length} member(s) for "${meeting.Name}"`);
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
 * `Closed`, `Tallied`, or `Certified` status, and notifies active committee members with
 * `Committees: Motion Tally Certified` once a final, visible tally is newly synced (or changed).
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

    const md = resolveMetadataProvider(election);
    await enqueueVotingElectionSync(election.ID, () => processVotingElectionSave(election, contextUser, md));
}

async function processVotingElectionSave(
    election: mjBizAppsVotingElectionEntity,
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<void> {
    const rv = RunView.FromMetadataProvider(md);
    const motionRes = await rv.RunView<MotionSyncRow>(
        {
            EntityName: 'Committees: Motions',
            ExtraFilter: `VotingElectionID = '${election.ID}'`,
            Fields: ['ID', 'Name', 'CommitteeID', 'MeetingID', 'Result', 'ResultSummary'],
            MaxRows: 20,
            ResultType: 'simple',
        },
        contextUser
    );
    if (!motionRes.Success || !motionRes.Results || motionRes.Results.length === 0) {
        return;
    }

    const motionService = new MotionService();
    for (const row of motionRes.Results) {
        if (!GUID_PATTERN.test(row.ID)) continue;
        const sync = await motionService.SyncMotionResultsFromVoting(row.ID, contextUser, md);
        if (!sync.Success) {
            LogError(`[Committees] Voting tally sync failed for motion ${row.ID}: ${sync.ErrorMessage ?? 'unknown error'}`);
            continue;
        }

        if (!shouldNotifyMotionTallyCertified(row, sync)) {
            continue;
        }

        try {
            await notifyMotionTallyCertified(row, election, sync, contextUser, md);
        } catch (err) {
            LogError(
                `[Committees] Failed to send "${COMMITTEE_NOTIFICATION_TYPES.MOTION_TALLY_CERTIFIED}" for motion ${row.ID}: ${
                    err instanceof Error ? err.message : String(err)
                }`
            );
        }
    }
}

function shouldNotifyMotionTallyCertified(row: MotionSyncRow, sync: SyncMotionResultsResult): boolean {
    if (!sync.Success || !sync.Synced || !sync.Visible || !sync.IsFinal) {
        return false;
    }
    const previousResult = row.Result ?? 'Pending';
    const previousSummary = row.ResultSummary ?? null;
    if (previousResult === 'Pending') {
        return true;
    }
    if (sync.Result && sync.Result !== previousResult) {
        return true;
    }
    if (sync.ResultSummary != null && sync.ResultSummary !== previousSummary) {
        return true;
    }
    return false;
}

async function notifyMotionTallyCertified(
    motionRow: MotionSyncRow,
    election: mjBizAppsVotingElectionEntity,
    sync: SyncMotionResultsResult,
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<void> {
    const committeeID = await resolveCommitteeIDForMotionRow(motionRow, contextUser, md);
    if (!committeeID) {
        return;
    }

    const userIDs = await getCommitteeMemberUserIDs(committeeID, contextUser, md);
    if (userIDs.length === 0) {
        return;
    }

    const committeeName = await getCommitteeName(committeeID, contextUser, md);
    const motionName = motionRow.Name || election.Name || 'Motion';
    const outcomeLabel = sync.Result ?? 'Certified';
    const yesCount = sync.YesCount ?? 0;
    const noCount = sync.NoCount ?? 0;
    const abstainCount = sync.AbstainCount ?? 0;
    // Aggregate tally only — never include individual voter identities or roll-call attribution
    // so Confidential and Secret election anonymity invariants are preserved.
    const tallyDetail = sync.ResultSummary || `${yesCount} Yes, ${noCount} No, ${abstainCount} Abstain.`;
    const notifTitle = `Motion Tally Certified: ${motionName}`;
    const notifMessage = `The vote on "${motionName}" in ${committeeName} is finalized (${outcomeLabel}): ${tallyDetail}`;

    await sendCommitteeNotifications(
        userIDs,
        {
            typeNameOrId: COMMITTEE_NOTIFICATION_TYPES.MOTION_TALLY_CERTIFIED,
            title: notifTitle,
            message: notifMessage,
            resourceRecordId: motionRow.ID,
            resourceEntityName: 'Committees: Motions',
            resourceConfiguration: {
                entity: 'Committees: Motions',
                recordId: motionRow.ID,
                committeeId: committeeID,
                electionId: election.ID,
                committeeName,
                result: outcomeLabel,
            },
            priority: 'Normal',
            needsAction: false,
            templateData: {
                motionId: motionRow.ID,
                motionName,
                committeeId: committeeID,
                committeeName,
                electionId: election.ID,
                result: outcomeLabel,
                yesCount,
                noCount,
                abstainCount,
                resultSummary: tallyDetail,
            },
        },
        contextUser,
        md
    );
    LogStatus(
        `[Committees] Sent "${COMMITTEE_NOTIFICATION_TYPES.MOTION_TALLY_CERTIFIED}" to ${userIDs.length} member(s) for motion "${motionName}"`
    );
}

// ---------------------------------------------------------------------------
// Comment & Mention Notifications (`Committees: Comment & Mention`)
// ---------------------------------------------------------------------------

/**
 * Sends `Committees: Comment & Mention` to the parent comment author and `@MentionedPersonIDs`,
 * deduplicating recipients across both sources and excluding the comment author.
 */
export async function handleCommentSave(event: BaseEntityEvent): Promise<void> {
    if (event.saveSubType !== 'create') {
        return;
    }

    const comment = event.baseEntity as mjBizAppsCommitteesCommentEntity;
    const contextUser = comment.ContextCurrentUser;
    if (!contextUser) {
        return;
    }

    const md = resolveMetadataProvider(comment);
    const authorPersonID = comment.PersonID;
    const commentText = comment.CommentText ?? '';
    const committeeID = comment.CommitteeID;
    const committeeName = comment.Committee || 'Committee';
    const preview = commentText.length > 80 ? commentText.substring(0, 80) + '...' : commentText;

    const rawRecipientPersonIDs: string[] = [];

    const parentCommentID = comment.ParentCommentID;
    if (parentCommentID && GUID_PATTERN.test(parentCommentID)) {
        const parentRow = await getParentCommentInfo(parentCommentID, contextUser, md);
        const sameCommittee =
            !committeeID ||
            !parentRow?.CommitteeID ||
            UUIDsEqual(parentRow.CommitteeID, committeeID);
        if (
            sameCommittee &&
            parentRow?.PersonID &&
            GUID_PATTERN.test(parentRow.PersonID) &&
            !UUIDsEqual(parentRow.PersonID, authorPersonID)
        ) {
            rawRecipientPersonIDs.push(parentRow.PersonID);
        }
    }

    const mentionedJSON = comment.MentionedPersonIDs;
    if (mentionedJSON) {
        for (const id of parseMentionedPersonIDs(mentionedJSON)) {
            if (!UUIDsEqual(id, authorPersonID)) {
                rawRecipientPersonIDs.push(id);
            }
        }
    }

    const uniqueRecipientPersonIDs = extractValidGuids(rawRecipientPersonIDs);
    if (uniqueRecipientPersonIDs.length === 0) {
        return;
    }

    // Resolve recipient PersonIDs (plus authorPersonID when valid) in one batch so we can
    // also exclude the author if multiple Person records resolve to the same MJ UserID.
    const lookupPersonIDs =
        authorPersonID && GUID_PATTERN.test(authorPersonID)
            ? [...uniqueRecipientPersonIDs, authorPersonID]
            : uniqueRecipientPersonIDs;
    const personToUser = await resolveUserIDMapForPeople(lookupPersonIDs, contextUser, md);
    const authorUserID =
        authorPersonID && GUID_PATTERN.test(authorPersonID)
            ? personToUser.get(authorPersonID.toLowerCase()) ?? null
            : null;

    const candidateUserIDs: string[] = [];
    for (const personID of uniqueRecipientPersonIDs) {
        const userID = personToUser.get(personID.toLowerCase());
        if (userID && (!authorUserID || !UUIDsEqual(userID, authorUserID))) {
            candidateUserIDs.push(userID);
        }
    }
    const userIDsToNotify = extractValidGuids(candidateUserIDs);
    if (userIDsToNotify.length === 0) {
        return;
    }

    const authorName = comment.Person || 'Someone';
    const notifTitle = `New comment in ${committeeName}`;
    const notifMessage = `${authorName} commented: "${preview}"`;
    const resourceRecordId =
        comment.ID && GUID_PATTERN.test(comment.ID)
            ? comment.ID
            : committeeID && GUID_PATTERN.test(committeeID)
              ? committeeID
              : undefined;

    await sendCommitteeNotifications(
        userIDsToNotify,
        {
            typeNameOrId: COMMITTEE_NOTIFICATION_TYPES.COMMENT_AND_MENTION,
            title: notifTitle,
            message: notifMessage,
            resourceRecordId,
            resourceEntityName: 'Committees: Comments',
            resourceConfiguration: {
                entity: 'Committees: Comments',
                recordId: comment.ID,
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
        },
        contextUser,
        md
    );
    LogStatus(`[Committees] Sent "${COMMITTEE_NOTIFICATION_TYPES.COMMENT_AND_MENTION}" to ${userIDsToNotify.length} user(s)`);
}

async function getParentCommentInfo(
    commentID: string,
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<ParentCommentRow | null> {
    const rv = RunView.FromMetadataProvider(md);
    const result = await rv.RunView<ParentCommentRow>(
        {
            EntityName: 'Committees: Comments',
            ExtraFilter: `ID='${commentID}'`,
            Fields: ['ID', 'PersonID', 'CommitteeID'],
            ResultType: 'simple',
            MaxRows: 1,
        },
        contextUser
    );

    if (!result.Success || !result.Results || result.Results.length === 0) {
        return null;
    }
    return result.Results[0];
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

async function getCommitteeName(
    committeeID: string,
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<string> {
    if (!GUID_PATTERN.test(committeeID)) return 'Committee';
    const rv = RunView.FromMetadataProvider(md);
    const commRes = await rv.RunView<CommitteeNameRow>(
        {
            EntityName: 'Committees: Committees',
            ExtraFilter: `ID = '${committeeID}'`,
            Fields: ['Name'],
            MaxRows: 1,
            ResultType: 'simple',
        },
        contextUser
    );
    return commRes.Success ? (commRes.Results?.[0]?.Name ?? 'Committee') : 'Committee';
}

async function resolveCommitteeIDForMotionRow(
    motionRow: MotionSyncRow,
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<string | null> {
    if (motionRow.CommitteeID && GUID_PATTERN.test(motionRow.CommitteeID)) {
        return motionRow.CommitteeID;
    }
    if (!motionRow.MeetingID || !GUID_PATTERN.test(motionRow.MeetingID)) {
        return null;
    }

    const rv = RunView.FromMetadataProvider(md);
    const govRes = await rv.RunView<MeetingGovernanceCommitteeRow>(
        {
            EntityName: 'Committees: Meeting Governances',
            ExtraFilter: `MeetingID = '${motionRow.MeetingID}'`,
            Fields: ['CommitteeID'],
            MaxRows: 1,
            ResultType: 'simple',
        },
        contextUser
    );
    const govCommitteeID = govRes.Success ? govRes.Results?.[0]?.CommitteeID ?? null : null;
    if (govCommitteeID && GUID_PATTERN.test(govCommitteeID)) {
        return govCommitteeID;
    }

    const linkRes = await rv.RunView<MeetingLinkCommitteeRow>(
        {
            EntityName: MEETING_LINKS_ENTITY,
            ExtraFilter: `MeetingID = '${motionRow.MeetingID}' AND EntityID = '${COMMITTEES_ENTITY_ID}'`,
            Fields: ['RecordID'],
            MaxRows: 1,
            ResultType: 'simple',
        },
        contextUser
    );
    const linkCommitteeID = linkRes.Success ? linkRes.Results?.[0]?.RecordID ?? null : null;
    return linkCommitteeID && GUID_PATTERN.test(linkCommitteeID) ? linkCommitteeID : null;
}

/**
 * Returns lower-cased PersonID and UserID sets for everyone already listed on
 * `MJ_BizApps_Tasks: Meeting Attendees` (plus `organizerPersonID`) so they are
 * not double-notified alongside core Tasks `Meeting Invitation`.
 */
async function getInvitedMeetingParticipants(
    meetingID: string,
    organizerPersonID: string | null | undefined,
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<{ personIDs: Set<string>; userIDs: Set<string> }> {
    const personIDs = new Set<string>();
    const userIDs = new Set<string>();

    if (organizerPersonID && GUID_PATTERN.test(organizerPersonID)) {
        personIDs.add(organizerPersonID.toLowerCase());
    }

    const rv = RunView.FromMetadataProvider(md);
    const attendeesRes = await rv.RunView<MeetingAttendeeRow>(
        {
            EntityName: 'MJ_BizApps_Tasks: Meeting Attendees',
            ExtraFilter: `MeetingID = '${meetingID}'`,
            Fields: ['PersonID', 'UserID'],
            MaxRows: MAX_ROWS,
            ResultType: 'simple',
        },
        contextUser
    );

    if (!attendeesRes.Success) {
        LogError(
            `[Committees] Failed to load meeting attendees for dedup on meeting ${meetingID}: ${
                attendeesRes.ErrorMessage ?? 'unknown error'
            }`
        );
        return { personIDs, userIDs };
    }

    for (const row of attendeesRes.Results ?? []) {
        if (row.PersonID && GUID_PATTERN.test(row.PersonID)) {
            personIDs.add(row.PersonID.toLowerCase());
        }
        if (row.UserID && GUID_PATTERN.test(row.UserID)) {
            userIDs.add(row.UserID.toLowerCase());
        }
    }

    return { personIDs, userIDs };
}

/**
 * Returns unique valid PersonIDs for all active members in open Terms of a committee.
 * Two-step RLS-safe resolution (Terms -> Memberships).
 */
async function getCommitteeMemberPersonIDs(
    committeeID: string,
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<string[]> {
    if (!GUID_PATTERN.test(committeeID)) return [];
    const rv = RunView.FromMetadataProvider(md);

    const termsRes = await rv.RunView<{ ID: string }>(
        {
            EntityName: 'Committees: Terms',
            ExtraFilter: `ParentID = '${committeeID}' AND ClosedAt IS NULL`,
            Fields: ['ID'],
            MaxRows: MAX_ROWS,
            ResultType: 'simple',
        },
        contextUser
    );
    if (!termsRes.Success) {
        LogError(`[Committees] Failed to load open terms for committee ${committeeID}: ${termsRes.ErrorMessage}`);
        return [];
    }

    const termIDs = extractValidGuids((termsRes.Results ?? []).map((t) => t.ID));
    if (termIDs.length === 0) {
        return [];
    }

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
 * Returns MJ UserIDs for all active members in open Terms of a committee.
 * Three-step RLS-safe resolution (Terms -> Memberships -> users through BizApps Common's resolver).
 */
async function getCommitteeMemberUserIDs(
    committeeID: string,
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<string[]> {
    const personIDs = await getCommitteeMemberPersonIDs(committeeID, contextUser, md);
    if (personIDs.length === 0) {
        return [];
    }
    return getLinkedUserIDsForPeople(personIDs, contextUser, md);
}

/**
 * Resolves many PersonIDs to their MJ UserIDs in one batch, returning a lower-case-keyed map.
 */
async function resolveUserIDMapForPeople(
    personIDs: string[],
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<Map<string, string>> {
    const validIDs = extractValidGuids(personIDs);
    if (validIDs.length === 0) return new Map();
    try {
        return await ResolveUserIDsForPeople(validIDs, md, contextUser);
    } catch (error) {
        LogError(
            `[Committees] Failed to resolve users for people: ${error instanceof Error ? error.message : String(error)}`
        );
        return new Map();
    }
}

/**
 * Resolves many PersonIDs to unique MJ UserIDs in one batch, through BizApps Common's resolver.
 */
async function getLinkedUserIDsForPeople(
    personIDs: string[],
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<string[]> {
    const users = await resolveUserIDMapForPeople(personIDs, contextUser, md);
    return extractValidGuids([...users.values()]);
}

/**
 * Dispatches notifications for deduplicated recipients through `NotificationEngine.Instance.SendNotification(...)`.
 * Never writes directly to `MJ: User Notifications`.
 */
async function sendCommitteeNotifications(
    userIDs: string[],
    baseParams: Omit<Edge10SendNotificationParams, 'userId'>,
    contextUser: UserInfo,
    md: IMetadataProvider
): Promise<void> {
    const uniqueUserIDs = extractValidGuids(userIDs);
    if (uniqueUserIDs.length === 0) {
        return;
    }

    await NotificationEngine.Instance.Config(false, contextUser, md);

    const results = await Promise.allSettled(
        uniqueUserIDs.map(async (userId) => {
            const payload: Edge10SendNotificationParams = {
                ...baseParams,
                userId,
            };
            const res = await NotificationEngine.Instance.SendNotification(
                payload as SendNotificationParams,
                contextUser
            );
            if (!res.success) {
                LogError(
                    `[Committees] Failed to send "${baseParams.typeNameOrId}" notification to user ${userId}: ${
                        res.errors?.join('; ') || 'unknown error'
                    }`
                );
            }
        })
    );

    for (let i = 0; i < results.length; i++) {
        const outcome = results[i];
        if (outcome.status === 'rejected') {
            LogError(
                `[Committees] Error sending "${baseParams.typeNameOrId}" notification to user ${uniqueUserIDs[i]}: ${
                    outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason)
                }`
            );
        }
    }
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
