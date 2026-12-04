/**
 * Committee Notification & Governance Sync Handler
 *
 * Subscribes to MJGlobal entity events for:
 * - MJ_BizApps_Tasks: Meeting Links (create) -> notify active committee members when linked meeting is Scheduled
 * - Committees: Comments (create)            -> notify parent comment author + @mentioned people
 * - Committees: Memberships (save/delete)    -> sync Committee Space seats via CommitteeSpaceServerDriver
 * - Committees: Terms (save)                 -> sync parent Committee Space seats when Term changes
 * - MJ_BizApps_Voting: Elections (save)      -> auto-sync Committees: Motions tally when Election reaches Closed/Tallied/Certified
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
import { MJUserNotificationEntity } from '@memberjunction/core-entities';
import { MJEvent, MJEventType, MJGlobal, UUIDsEqual } from '@memberjunction/global';
import { mjBizAppsTasksMeetingEntity, mjBizAppsTasksMeetingLinkEntity } from '@mj-biz-apps/tasks-entities';
import { mjBizAppsVotingElectionEntity } from '@mj-biz-apps/voting-entities';
import { MotionService } from '@mj-biz-apps/committees-core';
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

interface TermParentRow {
    ID: string;
    ParentID: string | null;
}

interface MotionSyncRow {
    ID: string;
}

interface CommitteeNameRow {
    Name: string;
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

function enqueueCommitteeSeatSync(committeeId: string, fn: () => Promise<void>): Promise<void> {
    const key = committeeId.toLowerCase();
    const prev = committeeSeatSyncQueue.get(key) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(fn);
    const tracked = next.finally(() => {
        if (committeeSeatSyncQueue.get(key) === tracked) {
            committeeSeatSyncQueue.delete(key);
        }
    });
    committeeSeatSyncQueue.set(key, tracked);
    return tracked;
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

async function handleMeetingLinkSave(event: BaseEntityEvent): Promise<void> {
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

    const committeeID = link.RecordID;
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
    const committeeName = commRes.Success ? (commRes.Results?.[0]?.Name ?? 'Committee') : 'Committee';

    const userIDs = await getCommitteeMemberUserIDs(committeeID, contextUser);
    if (userIDs.length === 0) {
        return;
    }

    const dateStr = formatDate(meeting.StartsAt);
    const notifTitle = `Meeting Scheduled: ${meeting.Name}`;
    const notifMessage = `A meeting "${meeting.Name}" has been scheduled for ${dateStr} in ${committeeName}.`;

    await createNotificationsForUsers(userIDs, notifTitle, notifMessage, contextUser);
    LogStatus(`[Committees] Sent meeting notification to ${userIDs.length} member(s) for "${meeting.Name}"`);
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
// Voting Election Tally Hook (MJ_BizApps_Voting: Elections -> MotionService)
// ---------------------------------------------------------------------------

async function handleVotingElectionSave(event: BaseEntityEvent): Promise<void> {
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
    const rv = RunView.FromMetadataProvider(md);
    const motionRes = await rv.RunView<MotionSyncRow>(
        {
            EntityName: 'Committees: Motions',
            ExtraFilter: `VotingElectionID = '${election.ID}'`,
            Fields: ['ID'],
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
        }
    }
}

// ---------------------------------------------------------------------------
// Comment Notifications
// ---------------------------------------------------------------------------

async function handleCommentSave(event: BaseEntityEvent): Promise<void> {
    if (event.saveSubType !== 'create') {
        return;
    }

    const comment = event.baseEntity as mjBizAppsCommitteesCommentEntity;
    const contextUser = comment.ContextCurrentUser;
    if (!contextUser) {
        return;
    }

    const authorPersonID = comment.PersonID;
    const commentText = comment.CommentText;
    const committeeName = comment.Committee ?? '';
    const preview = commentText.length > 80 ? commentText.substring(0, 80) + '...' : commentText;

    const personIDsToResolve = new Set<string>();

    const parentCommentID = comment.ParentCommentID;
    if (parentCommentID && GUID_PATTERN.test(parentCommentID)) {
        const parentAuthorPersonID = await getCommentAuthorPersonID(parentCommentID, contextUser);
        if (parentAuthorPersonID && !UUIDsEqual(parentAuthorPersonID, authorPersonID)) {
            personIDsToResolve.add(parentAuthorPersonID);
        }
    }

    const mentionedJSON = comment.MentionedPersonIDs;
    if (mentionedJSON) {
        for (const id of parseMentionedPersonIDs(mentionedJSON)) {
            if (!UUIDsEqual(id, authorPersonID)) {
                personIDsToResolve.add(id);
            }
        }
    }

    const userIDsToNotify = new Set<string>(
        await getLinkedUserIDsForPeople([...personIDsToResolve], contextUser)
    );

    if (userIDsToNotify.size === 0) {
        return;
    }

    const authorName = comment.Person || 'Someone';
    const notifTitle = `New comment in ${committeeName}`;
    const notifMessage = `${authorName} commented: "${preview}"`;

    await createNotificationsForUsers([...userIDsToNotify], notifTitle, notifMessage, contextUser);
    LogStatus(`[Committees] Sent comment notification to ${userIDsToNotify.size} user(s)`);
}

async function getCommentAuthorPersonID(commentID: string, contextUser: UserInfo): Promise<string | null> {
    const rv = new RunView();
    const result = await rv.RunView<{ PersonID: string }>({
        EntityName: 'Committees: Comments',
        ExtraFilter: `ID='${commentID}'`,
        Fields: ['ID', 'PersonID'],
        ResultType: 'simple',
        MaxRows: 1,
    }, contextUser);

    if (!result.Success || result.Results.length === 0) {
        return null;
    }
    return result.Results[0].PersonID;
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
 * Returns MJ UserIDs for all active members in open Terms of a committee.
 * Three-step RLS-safe resolution (Terms -> Memberships -> People).
 */
async function getCommitteeMemberUserIDs(committeeID: string, contextUser: UserInfo): Promise<string[]> {
    if (!GUID_PATTERN.test(committeeID)) return [];
    const rv = new RunView();

    const termsRes = await rv.RunView<{ ID: string }>({
        EntityName: 'Committees: Terms',
        ExtraFilter: `ParentID = '${committeeID}' AND ClosedAt IS NULL`,
        Fields: ['ID'],
        MaxRows: MAX_ROWS,
        ResultType: 'simple',
    }, contextUser);
    if (!termsRes.Success) {
        LogError(`[Committees] Failed to load open terms for committee ${committeeID}: ${termsRes.ErrorMessage}`);
        return [];
    }

    const termIDs = extractValidGuids((termsRes.Results ?? []).map(t => t.ID));
    if (termIDs.length === 0) {
        return [];
    }

    const termChunks = chunkArray(termIDs);
    const membershipResults = await rv.RunViews(
        termChunks.map(chunk => ({
            EntityName: 'Committees: Memberships',
            ExtraFilter: `TermID IN (${chunk.map(id => `'${id}'`).join(',')}) AND Status = 'Active'`,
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

    const personIDs = extractValidGuids(rawPersonIDs);
    if (personIDs.length === 0) {
        return [];
    }

    return getLinkedUserIDsForPeople(personIDs, contextUser);
}

async function getLinkedUserIDsForPeople(personIDs: string[], contextUser: UserInfo): Promise<string[]> {
    const validIDs = extractValidGuids(personIDs);
    if (validIDs.length === 0) return [];
    const rv = new RunView();
    const chunks = chunkArray(validIDs);
    const results = await rv.RunViews(
        chunks.map(chunk => ({
            EntityName: 'MJ_BizApps_Common: People',
            ExtraFilter: `ID IN (${chunk.map(id => `'${id}'`).join(',')}) AND LinkedUserID IS NOT NULL`,
            Fields: ['ID', 'LinkedUserID'],
            MaxRows: MAX_ROWS,
            ResultType: 'simple' as const,
        })),
        contextUser
    );

    const userIDs: string[] = [];
    for (const result of results) {
        if (!result.Success) continue;
        for (const p of (result.Results ?? []) as Array<{ ID: string; LinkedUserID: string | null }>) {
            if (p.LinkedUserID) {
                userIDs.push(p.LinkedUserID);
            }
        }
    }
    return extractValidGuids(userIDs);
}

async function createNotificationsForUsers(
    userIDs: string[],
    title: string,
    message: string,
    contextUser: UserInfo
): Promise<void> {
    const md = new Metadata();

    const saves = userIDs.map(async (userID) => {
        const notification = await md.GetEntityObject<MJUserNotificationEntity>(
            'MJ: User Notifications',
            contextUser
        );
        notification.UserID = userID;
        notification.Title = title;
        notification.Message = message;
        notification.Unread = true;

        const saved = await notification.Save();
        if (!saved) {
            LogError(`[Committees] Failed to save notification for user ${userID}: ${notification.LatestResult?.CompleteMessage}`);
        }
    });

    await Promise.all(saves);
}

function formatDate(date: Date): string {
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
