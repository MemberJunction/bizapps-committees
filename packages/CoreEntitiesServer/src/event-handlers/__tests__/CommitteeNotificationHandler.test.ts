import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
    BaseEntity,
    type BaseEntityEvent,
    type IMetadataProvider,
    RunView,
    type UserInfo,
} from '@memberjunction/core';
import { MJGlobal } from '@memberjunction/global';
import { NotificationEngine, type NotificationResult } from '@memberjunction/notifications';
import { MotionService, type SyncMotionResultsResult } from '@mj-biz-apps/committees-core';
import {
    __resetCommitteeNotificationCachesForTest,
    COMMITTEE_NOTIFICATION_TYPE_IDS,
    COMMITTEE_NOTIFICATION_TYPES,
    handleCommentSave,
    handleMeetingLinkSave,
    handleVotingElectionSave,
    InitCommitteeNotificationHandler,
} from '../CommitteeNotificationHandler.js';
import { COMMITTEES_ENTITY_ID } from '../../drivers/committee-driver-helpers.js';

const { resolveUserIDsForPeopleMock } = vi.hoisted(() => ({
    resolveUserIDsForPeopleMock: vi.fn(),
}));

vi.mock('@mj-biz-apps/common-entities', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@mj-biz-apps/common-entities')>();
    return {
        ...actual,
        ResolveUserIDsForPeople: resolveUserIDsForPeopleMock,
    };
});

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');

const COMMITTEE_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_COMMITTEE_ID = '11111111-1111-4111-8111-111111111199';
const TERM_ID = '22222222-2222-4222-8222-222222222222';
const MEETING_ID = '33333333-3333-4333-8333-333333333333';
const ELECTION_ID = '44444444-4444-4444-8444-444444444444';
const MOTION_ID = '55555555-5555-4555-8555-555555555555';
const COMMENT_ID = '66666666-6666-4666-8666-666666666601';
const PARENT_COMMENT_ID = '66666666-6666-4666-8666-666666666602';
const ELIGIBLE_VOTER_A = '77777777-7777-4777-8777-777777777701';
const ELIGIBLE_VOTER_B = '77777777-7777-4777-8777-777777777702';

const PERSON_A = 'aaaa0000-0000-4000-8000-000000000001';
const PERSON_B = 'aaaa0000-0000-4000-8000-000000000002';
const PERSON_C = 'aaaa0000-0000-4000-8000-000000000003';
const PERSON_D = 'aaaa0000-0000-4000-8000-000000000004';
const PERSON_OUTSIDER = 'aaaa0000-0000-4000-8000-000000000099';

const USER_A = 'bbbb0000-0000-4000-8000-000000000001';
const USER_B = 'bbbb0000-0000-4000-8000-000000000002';
const USER_C = 'bbbb0000-0000-4000-8000-000000000003';
const USER_D = 'bbbb0000-0000-4000-8000-000000000004';
const USER_OUTSIDER = 'bbbb0000-0000-4000-8000-000000000099';

const ACTING_USER = { ID: USER_A, Email: 'chair@example.org', Name: 'Committee Chair' } as UserInfo;

function createMockProvider(getEntityObjectImpl?: (entityName: string) => Promise<unknown>): IMetadataProvider {
    return {
        GetEntityObject: vi.fn(async (entityName: string) => {
            if (entityName === 'MJ: User Notifications') {
                throw new Error('Direct write to MJ: User Notifications is forbidden');
            }
            if (getEntityObjectImpl) {
                return getEntityObjectImpl(entityName);
            }
            throw new Error(`Unexpected GetEntityObject(${entityName})`);
        }),
        EntityByName: vi.fn(),
        Entities: [],
    } as unknown as IMetadataProvider;
}

function okSendResult(id = 'notif-1'): NotificationResult {
    return {
        success: true,
        inAppNotificationId: id,
        deliveryChannels: { inApp: true, email: false, sms: false },
    };
}

function collectProductionSourceFiles(dir: string): string[] {
    if (!existsSync(dir)) return [];
    const results: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '__tests__') {
            continue;
        }
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...collectProductionSourceFiles(full));
        } else if (
            /\.(ts|js|mjs|cjs)$/.test(entry.name) &&
            !/\.(test|spec)\.(ts|js|mjs|cjs)$/.test(entry.name)
        ) {
            results.push(full);
        }
    }
    return results;
}

describe('CommitteeNotificationHandler (Wave 4B Unified Inbox)', () => {
    let configSpy: ReturnType<typeof vi.spyOn>;
    let sendSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        vi.restoreAllMocks();
        __resetCommitteeNotificationCachesForTest();
        resolveUserIDsForPeopleMock.mockReset();
        resolveUserIDsForPeopleMock.mockResolvedValue(new Map());
        configSpy = vi.spyOn(NotificationEngine.Instance, 'Config').mockResolvedValue();
        sendSpy = vi.spyOn(NotificationEngine.Instance, 'SendNotification').mockResolvedValue(okSendResult());
    });

    // -----------------------------------------------------------------------
    // Metadata & Direct-Write Static Guards
    // -----------------------------------------------------------------------

    describe('Metadata & zero direct-write guarantees', () => {
        it('ships valid metadata/notification-types JSON matching all 3 Edge 10 Unified Inbox types', () => {
            const syncCfgPath = resolve(REPO_ROOT, 'metadata/notification-types/.mj-sync.json');
            const dataPath = resolve(REPO_ROOT, 'metadata/notification-types/.committees-notification-types.json');
            const rootSyncPath = resolve(REPO_ROOT, 'metadata/.mj-sync.json');

            expect(existsSync(syncCfgPath)).toBe(true);
            expect(existsSync(dataPath)).toBe(true);

            const syncCfg = JSON.parse(readFileSync(syncCfgPath, 'utf8')) as { entity: string };
            expect(syncCfg.entity).toBe('MJ: User Notification Types');

            const rootSync = JSON.parse(readFileSync(rootSyncPath, 'utf8')) as { directoryOrder: string[] };
            expect(rootSync.directoryOrder).toContain('notification-types');

            const records = JSON.parse(readFileSync(dataPath, 'utf8')) as Array<{
                fields: Record<string, unknown>;
                primaryKey: { ID: string };
            }>;
            expect(records).toHaveLength(3);

            const byName = new Map(records.map((r) => [String(r.fields.Name), r]));

            const meetingType = byName.get(COMMITTEE_NOTIFICATION_TYPES.MEETING_SCHEDULED);
            expect(meetingType).toBeDefined();
            expect(meetingType?.primaryKey.ID).toBe(COMMITTEE_NOTIFICATION_TYPE_IDS.MEETING_SCHEDULED);
            expect(meetingType?.fields).toMatchObject({
                DefaultPriority: 'Normal',
                Priority: 10,
                DefaultNeedsAction: false,
                DefaultInApp: true,
                DefaultEmail: true,
                DefaultSMS: false,
                AllowUserPreference: true,
                Icon: 'fa-users-rectangle',
                Color: '#1F5F99',
                WrapInBrandKit: true,
            });

            const commentType = byName.get(COMMITTEE_NOTIFICATION_TYPES.COMMENT_AND_MENTION);
            expect(commentType).toBeDefined();
            expect(commentType?.primaryKey.ID).toBe(COMMITTEE_NOTIFICATION_TYPE_IDS.COMMENT_AND_MENTION);
            expect(commentType?.fields).toMatchObject({
                DefaultPriority: 'Normal',
                Priority: 10,
                DefaultNeedsAction: false,
                DefaultInApp: true,
                DefaultEmail: false,
                DefaultSMS: false,
                AllowUserPreference: true,
                Icon: 'fa-comments',
                Color: '#264FAF',
                WrapInBrandKit: true,
            });

            const motionType = byName.get(COMMITTEE_NOTIFICATION_TYPES.MOTION_TALLY_CERTIFIED);
            expect(motionType).toBeDefined();
            expect(motionType?.primaryKey.ID).toBe(COMMITTEE_NOTIFICATION_TYPE_IDS.MOTION_TALLY_CERTIFIED);
            expect(motionType?.fields).toMatchObject({
                DefaultPriority: 'Normal',
                Priority: 10,
                DefaultNeedsAction: false,
                DefaultInApp: true,
                DefaultEmail: false,
                DefaultSMS: false,
                AllowUserPreference: true,
                Icon: 'fa-gavel',
                Color: '#2E7D32',
                WrapInBrandKit: true,
            });
        });

        it('has ZERO direct writes to MJ: User Notifications anywhere in packages/*/src production code', () => {
            const packagesDir = resolve(REPO_ROOT, 'packages');
            const files: string[] = [];
            for (const pkg of readdirSync(packagesDir, { withFileTypes: true })) {
                if (!pkg.isDirectory()) continue;
                files.push(...collectProductionSourceFiles(join(packagesDir, pkg.name, 'src')));
            }
            expect(files.length).toBeGreaterThan(0);

            const directWritePattern = /(GetEntityObject|NewEntity)[\s\S]{0,160}['"`]MJ:\s*User Notifications['"`]/;
            const entityImportPattern = /\bMJUserNotificationEntity\b/;
            const violations: string[] = [];
            for (const file of files) {
                const text = readFileSync(file, 'utf8');
                if (directWritePattern.test(text) || entityImportPattern.test(text)) {
                    violations.push(file);
                }
            }
            expect(violations).toEqual([]);
        });

        it('registers global subscription idempotently without replacing the existing subscription', () => {
            const store = MJGlobal.Instance.GetGlobalObjectStore();
            InitCommitteeNotificationHandler();
            const first = store['___Committees___NotificationHandler___Subscription'];
            expect(first).toBeDefined();
            InitCommitteeNotificationHandler();
            const second = store['___Committees___NotificationHandler___Subscription'];
            expect(second).toBe(first);
        });
    });

    // -----------------------------------------------------------------------
    // 1. Committees: Meeting Scheduled (with Meeting Invitation dedup)
    // -----------------------------------------------------------------------

    describe('handleMeetingLinkSave (Committees: Meeting Scheduled)', () => {
        it('sends via NotificationEngine and dedupes members already invited via Meeting Attendees, Organizer, or acting user', async () => {
            const mockMeeting = {
                Load: vi.fn().mockResolvedValue(true),
                ID: MEETING_ID,
                Name: 'Q4 Audit Review',
                Status: 'Scheduled',
                Visibility: 'Standard',
                StartsAt: new Date('2026-12-15T16:00:00Z'),
                OrganizerPersonID: PERSON_A,
            };
            const md = createMockProvider(async (name) => {
                if (name === 'MJ_BizApps_Tasks: Meetings') return mockMeeting;
                throw new Error(`Unexpected entity ${name}`);
            });

            const runViewsMock = vi
                .fn()
                // Call 1: batched Committee Name + Open Terms + Meeting Attendees
                .mockResolvedValueOnce([
                    { Success: true, Results: [{ Name: 'Audit Committee' }] },
                    { Success: true, Results: [{ ID: TERM_ID }] },
                    {
                        Success: true,
                        Results: [
                            { PersonID: PERSON_B.toUpperCase(), UserID: null },
                            { PersonID: null, UserID: USER_C.toUpperCase() },
                        ],
                    },
                ])
                // Call 2: Active Memberships for open Terms
                .mockResolvedValueOnce([
                    {
                        Success: true,
                        Results: [
                            { PersonID: PERSON_A }, // Organizer -> excluded
                            { PersonID: PERSON_B }, // Attendee by PersonID -> excluded
                            { PersonID: PERSON_C }, // Attendee by UserID -> excluded
                            { PersonID: PERSON_D }, // Uninvited active member -> SHOULD BE NOTIFIED
                        ],
                    },
                ]);
            vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue({
                RunView: vi.fn(),
                RunViews: runViewsMock,
            } as unknown as RunView);

            // Return UPPER-CASE keys to verify SQL Server GUID casing normalization
            resolveUserIDsForPeopleMock.mockResolvedValue(
                new Map<string, string>([
                    [PERSON_C.toUpperCase(), USER_C],
                    [PERSON_D.toUpperCase(), USER_D],
                ])
            );

            await handleMeetingLinkSave({
                type: 'save',
                saveSubType: 'create',
                baseEntity: {
                    EntityID: COMMITTEES_ENTITY_ID,
                    RecordID: COMMITTEE_ID,
                    MeetingID: MEETING_ID,
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                    EntityInfo: { Name: 'MJ_BizApps_Tasks: Meeting Links' },
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            expect(configSpy).toHaveBeenCalledWith(false, ACTING_USER, md);
            expect(sendSpy).toHaveBeenCalledTimes(1);
            const sentParams = sendSpy.mock.calls[0][0] as Record<string, unknown>;
            expect(sentParams).toMatchObject({
                userId: USER_D,
                typeNameOrId: COMMITTEE_NOTIFICATION_TYPE_IDS.MEETING_SCHEDULED,
                title: 'Meeting Scheduled: Q4 Audit Review',
                resourceRecordId: MEETING_ID,
                resourceEntityName: 'MJ_BizApps_Tasks: Meetings',
                priority: 'Normal',
                needsAction: false,
            });
            expect(sentParams.message).toContain('Audit Committee');
            expect(sendSpy.mock.calls[0][1]).toBe(ACTING_USER);
            expect(md.GetEntityObject).not.toHaveBeenCalledWith('MJ: User Notifications', expect.anything());
        });

        it('skips non-Standard visibility meetings (allow-list: Private or restricted visibility never broadcasts)', async () => {
            for (const visibility of ['Private', 'Confidential', undefined]) {
                const mockMeeting = {
                    Load: vi.fn().mockResolvedValue(true),
                    ID: MEETING_ID,
                    Name: 'Executive Session',
                    Status: 'Scheduled',
                    Visibility: visibility,
                    StartsAt: new Date('2026-12-15T16:00:00Z'),
                    OrganizerPersonID: PERSON_A,
                };
                const md = createMockProvider(async () => mockMeeting);

                await handleMeetingLinkSave({
                    type: 'save',
                    saveSubType: 'create',
                    baseEntity: {
                        EntityID: COMMITTEES_ENTITY_ID,
                        RecordID: COMMITTEE_ID,
                        MeetingID: MEETING_ID,
                        ContextCurrentUser: ACTING_USER,
                        ProviderToUse: md,
                    } as unknown as BaseEntity,
                } as BaseEntityEvent);
            }

            expect(sendSpy).not.toHaveBeenCalled();
        });

        it('fails closed (skips broadcast) when Meeting Attendees query fails for dedup', async () => {
            const mockMeeting = {
                Load: vi.fn().mockResolvedValue(true),
                ID: MEETING_ID,
                Name: 'Q4 Audit Review',
                Status: 'Scheduled',
                Visibility: 'Standard',
                StartsAt: new Date('2026-12-15T16:00:00Z'),
                OrganizerPersonID: PERSON_A,
            };
            const md = createMockProvider(async () => mockMeeting);
            vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue({
                RunView: vi.fn(),
                RunViews: vi.fn().mockResolvedValueOnce([
                    { Success: true, Results: [{ Name: 'Audit Committee' }] },
                    { Success: true, Results: [{ ID: TERM_ID }] },
                    { Success: false, ErrorMessage: 'Transient DB timeout', Results: [] },
                ]),
            } as unknown as RunView);

            await handleMeetingLinkSave({
                type: 'save',
                saveSubType: 'create',
                baseEntity: {
                    EntityID: COMMITTEES_ENTITY_ID,
                    RecordID: COMMITTEE_ID,
                    MeetingID: MEETING_ID,
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            expect(sendSpy).not.toHaveBeenCalled();
        });

        it('skips non-create saves and non-Scheduled meetings', async () => {
            const mockMeeting = {
                Load: vi.fn().mockResolvedValue(true),
                ID: MEETING_ID,
                Name: 'Past Meeting',
                Status: 'Completed',
                Visibility: 'Standard',
                StartsAt: new Date('2026-10-01T16:00:00Z'),
            };
            const md = createMockProvider(async () => mockMeeting);

            await handleMeetingLinkSave({
                type: 'save',
                saveSubType: 'update',
                baseEntity: {
                    EntityID: COMMITTEES_ENTITY_ID,
                    RecordID: COMMITTEE_ID,
                    MeetingID: MEETING_ID,
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            await handleMeetingLinkSave({
                type: 'save',
                saveSubType: 'create',
                baseEntity: {
                    EntityID: COMMITTEES_ENTITY_ID,
                    RecordID: COMMITTEE_ID,
                    MeetingID: MEETING_ID,
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            expect(sendSpy).not.toHaveBeenCalled();
        });

        it('continues notifying remaining recipients when one NotificationEngine send fails', async () => {
            const mockMeeting = {
                Load: vi.fn().mockResolvedValue(true),
                ID: MEETING_ID,
                Name: 'Annual Review',
                Status: 'Scheduled',
                Visibility: 'Standard',
                StartsAt: new Date('2026-12-20T16:00:00Z'),
                OrganizerPersonID: null,
            };
            const md = createMockProvider(async () => mockMeeting);
            vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue({
                RunView: vi.fn(),
                RunViews: vi
                    .fn()
                    .mockResolvedValueOnce([
                        { Success: true, Results: [{ Name: 'Finance Committee' }] },
                        { Success: true, Results: [{ ID: TERM_ID }] },
                        { Success: true, Results: [] },
                    ])
                    .mockResolvedValueOnce([
                        { Success: true, Results: [{ PersonID: PERSON_B }, { PersonID: PERSON_C }] },
                    ]),
            } as unknown as RunView);
            resolveUserIDsForPeopleMock.mockResolvedValue(
                new Map([
                    [PERSON_B.toLowerCase(), USER_B],
                    [PERSON_C.toLowerCase(), USER_C],
                ])
            );
            sendSpy
                .mockRejectedValueOnce(new Error('Transient delivery error'))
                .mockResolvedValueOnce(okSendResult('notif-2'));

            await handleMeetingLinkSave({
                type: 'save',
                saveSubType: 'create',
                baseEntity: {
                    EntityID: COMMITTEES_ENTITY_ID,
                    RecordID: COMMITTEE_ID,
                    MeetingID: MEETING_ID,
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            expect(sendSpy).toHaveBeenCalledTimes(2);
        });
    });

    // -----------------------------------------------------------------------
    // 2. Committees: Comment & Mention (with dedup + committee/meeting authz)
    // -----------------------------------------------------------------------

    describe('handleCommentSave (Committees: Comment & Mention)', () => {
        it('sends via NotificationEngine, dedupes parent author + @mentions, filters outsiders, and handles uppercase map keys', async () => {
            const mockMeeting = {
                Load: vi.fn().mockResolvedValue(true),
                ID: MEETING_ID,
                Visibility: 'Standard',
            };
            const md = createMockProvider(async (name) => {
                if (name === 'MJ_BizApps_Tasks: Meetings') return mockMeeting;
                throw new Error(`Unexpected entity ${name}`);
            });

            vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue({
                RunView: vi.fn().mockImplementation(async (params: { EntityName: string }) => {
                    if (params.EntityName === 'Committees: Comments') {
                        return {
                            Success: true,
                            Results: [{ ID: PARENT_COMMENT_ID, PersonID: PERSON_B, CommitteeID: COMMITTEE_ID }],
                        };
                    }
                    if (params.EntityName === 'Committees: Terms') {
                        return { Success: true, Results: [{ ID: TERM_ID }] };
                    }
                    return { Success: true, Results: [] };
                }),
                RunViews: vi.fn().mockResolvedValue([
                    {
                        Success: true,
                        // Only PERSON_A, PERSON_B, PERSON_C are active committee members (PERSON_OUTSIDER is not)
                        Results: [{ PersonID: PERSON_A }, { PersonID: PERSON_B }, { PersonID: PERSON_C }],
                    },
                ]),
            } as unknown as RunView);

            // Return UPPER-CASE keys (SQL Server style) to verify case normalization
            resolveUserIDsForPeopleMock.mockResolvedValue(
                new Map([
                    [PERSON_A.toUpperCase(), USER_A],
                    [PERSON_B.toUpperCase(), USER_B],
                    [PERSON_C.toUpperCase(), USER_C],
                    [PERSON_OUTSIDER.toUpperCase(), USER_OUTSIDER],
                ])
            );

            await handleCommentSave({
                type: 'save',
                saveSubType: 'create',
                baseEntity: {
                    ID: COMMENT_ID,
                    CommitteeID: COMMITTEE_ID,
                    Committee: 'Standards Committee',
                    MeetingID: MEETING_ID,
                    PersonID: PERSON_A,
                    Person: 'Alice Chair',
                    ParentCommentID: PARENT_COMMENT_ID,
                    MentionedPersonIDs: JSON.stringify([
                        PERSON_A, // author -> excluded
                        PERSON_B.toUpperCase(), // duplicate of parent author -> deduped
                        PERSON_C, // valid active member -> notified
                        PERSON_OUTSIDER, // outsider -> blocked!
                        'not-a-guid',
                    ]),
                    CommentText: 'A'.repeat(100),
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            expect(sendSpy).toHaveBeenCalledTimes(2);
            const sentUserIds = sendSpy.mock.calls.map((c: unknown[]) => (c[0] as { userId: string }).userId).sort();
            expect(sentUserIds).toEqual([USER_B, USER_C].sort());
            expect(sentUserIds).not.toContain(USER_OUTSIDER);

            const firstPayload = sendSpy.mock.calls[0][0] as Record<string, unknown>;
            expect(firstPayload).toMatchObject({
                typeNameOrId: COMMITTEE_NOTIFICATION_TYPE_IDS.COMMENT_AND_MENTION,
                title: 'New comment in Standards Committee',
                resourceRecordId: COMMENT_ID,
                resourceEntityName: 'Committees: Comments',
                priority: 'Normal',
                needsAction: false,
            });
            expect(String(firstPayload.message)).toContain('Alice Chair commented:');
            expect(String(firstPayload.message)).toContain('...');
        });

        it('restricts comments on Private meetings to invited meeting attendees only', async () => {
            const mockMeeting = {
                Load: vi.fn().mockResolvedValue(true),
                ID: MEETING_ID,
                Visibility: 'Private',
                OrganizerPersonID: PERSON_A,
            };
            const md = createMockProvider(async (name) => {
                if (name === 'MJ_BizApps_Tasks: Meetings') return mockMeeting;
                throw new Error(`Unexpected entity ${name}`);
            });

            vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue({
                RunView: vi.fn().mockImplementation(async (params: { EntityName: string }) => {
                    if (params.EntityName === 'Committees: Terms') {
                        return { Success: true, Results: [{ ID: TERM_ID }] };
                    }
                    if (params.EntityName === 'MJ_BizApps_Tasks: Meeting Attendees') {
                        // Only PERSON_B is invited to the Private meeting; PERSON_C is not!
                        return { Success: true, Results: [{ PersonID: PERSON_B, UserID: USER_B }] };
                    }
                    return { Success: true, Results: [] };
                }),
                RunViews: vi.fn().mockResolvedValue([
                    { Success: true, Results: [{ PersonID: PERSON_A }, { PersonID: PERSON_B }, { PersonID: PERSON_C }] },
                ]),
            } as unknown as RunView);

            resolveUserIDsForPeopleMock.mockResolvedValue(
                new Map([
                    [PERSON_A.toLowerCase(), USER_A],
                    [PERSON_B.toLowerCase(), USER_B],
                    [PERSON_C.toLowerCase(), USER_C],
                ])
            );

            await handleCommentSave({
                type: 'save',
                saveSubType: 'create',
                baseEntity: {
                    ID: COMMENT_ID,
                    CommitteeID: COMMITTEE_ID,
                    Committee: 'Executive Committee',
                    MeetingID: MEETING_ID,
                    PersonID: PERSON_A,
                    Person: 'Alice Chair',
                    ParentCommentID: null,
                    MentionedPersonIDs: JSON.stringify([PERSON_B, PERSON_C]),
                    CommentText: 'Private session notes',
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            expect(sendSpy).toHaveBeenCalledTimes(1);
            expect((sendSpy.mock.calls[0][0] as { userId: string }).userId).toBe(USER_B);
        });

        it('ignores parent comment author when parent comment belongs to a different committee', async () => {
            const md = createMockProvider();
            vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue({
                RunView: vi.fn().mockResolvedValue({
                    Success: true,
                    Results: [{ ID: PARENT_COMMENT_ID, PersonID: PERSON_B, CommitteeID: OTHER_COMMITTEE_ID }],
                }),
            } as unknown as RunView);

            await handleCommentSave({
                type: 'save',
                saveSubType: 'create',
                baseEntity: {
                    ID: COMMENT_ID,
                    CommitteeID: COMMITTEE_ID,
                    Committee: 'Standards Committee',
                    PersonID: PERSON_A,
                    Person: 'Alice Chair',
                    ParentCommentID: PARENT_COMMENT_ID,
                    MentionedPersonIDs: null,
                    CommentText: 'Cross-committee reference test',
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            expect(resolveUserIDsForPeopleMock).not.toHaveBeenCalled();
            expect(sendSpy).not.toHaveBeenCalled();
        });

        it('handles invalid MentionedPersonIDs JSON gracefully and skips non-create saves', async () => {
            const md = createMockProvider();

            await handleCommentSave({
                type: 'save',
                saveSubType: 'create',
                baseEntity: {
                    ID: COMMENT_ID,
                    CommitteeID: COMMITTEE_ID,
                    Committee: 'Standards Committee',
                    PersonID: PERSON_A,
                    Person: 'Alice Chair',
                    ParentCommentID: null,
                    MentionedPersonIDs: '{malformed-json',
                    CommentText: 'Hello',
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            await handleCommentSave({
                type: 'save',
                saveSubType: 'update',
                baseEntity: {
                    ID: COMMENT_ID,
                    CommitteeID: COMMITTEE_ID,
                    PersonID: PERSON_A,
                    MentionedPersonIDs: JSON.stringify([PERSON_B]),
                    CommentText: 'Edited',
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            expect(sendSpy).not.toHaveBeenCalled();
        });
    });

    // -----------------------------------------------------------------------
    // 3. Committees: Motion Tally Certified (handleVotingElectionSave)
    // -----------------------------------------------------------------------

    describe('handleVotingElectionSave (Committees: Motion Tally Certified)', () => {
        function mockSyncResult(overrides?: Partial<SyncMotionResultsResult>): SyncMotionResultsResult {
            return {
                Success: true,
                MotionID: MOTION_ID,
                ElectionID: ELECTION_ID,
                Synced: true,
                Visible: true,
                IsFinal: true,
                Result: 'Passed',
                YesCount: 6,
                NoCount: 1,
                AbstainCount: 1,
                ResultSummary: 'Tallied via BizApps Voting (Passed): 6 Yes, 1 No, 1 Abstain (8 cast).',
                ...overrides,
            };
        }

        it('syncs motion tally and sends Committees: Motion Tally Certified to all active members for HostMembers audience', async () => {
            const md = createMockProvider();
            const syncSpy = vi
                .spyOn(MotionService.prototype, 'SyncMotionResultsFromVoting')
                .mockResolvedValue(mockSyncResult());

            vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue({
                RunView: vi.fn().mockImplementation(async (params: { EntityName: string }) => {
                    switch (params.EntityName) {
                        case 'Committees: Motions':
                            return {
                                Success: true,
                                Results: [
                                    {
                                        ID: MOTION_ID,
                                        Name: 'Approve FY2027 Budget',
                                        CommitteeID: COMMITTEE_ID,
                                        MeetingID: null,
                                        Result: 'Pending',
                                        ResultSummary: null,
                                    },
                                ],
                            };
                        case 'MJ: User Notifications':
                            return { Success: true, Results: [] };
                        case 'Committees: Terms':
                            return { Success: true, Results: [{ ID: TERM_ID }] };
                        case 'Committees: Committees':
                            return { Success: true, Results: [{ Name: 'Finance Committee' }] };
                        default:
                            return { Success: true, Results: [] };
                    }
                }),
                RunViews: vi.fn().mockResolvedValue([
                    { Success: true, Results: [{ PersonID: PERSON_A }, { PersonID: PERSON_B }] },
                ]),
            } as unknown as RunView);

            resolveUserIDsForPeopleMock.mockResolvedValue(
                new Map([
                    [PERSON_A.toLowerCase(), USER_A],
                    [PERSON_B.toLowerCase(), USER_B],
                ])
            );

            await handleVotingElectionSave({
                type: 'save',
                saveSubType: 'update',
                baseEntity: {
                    ID: ELECTION_ID,
                    Name: 'Budget Election',
                    Status: 'Certified',
                    ResultsTiming: 'AfterClose',
                    ResultsAudience: 'HostMembers',
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            expect(syncSpy).toHaveBeenCalledWith(MOTION_ID, ACTING_USER, md);
            expect(sendSpy).toHaveBeenCalledTimes(2);

            const sentUserIds = sendSpy.mock.calls.map((c: unknown[]) => (c[0] as { userId: string }).userId).sort();
            expect(sentUserIds).toEqual([USER_A, USER_B].sort());

            const payload = sendSpy.mock.calls[0][0] as Record<string, unknown>;
            expect(payload).toMatchObject({
                typeNameOrId: COMMITTEE_NOTIFICATION_TYPE_IDS.MOTION_TALLY_CERTIFIED,
                title: 'Motion Tally Certified: Approve FY2027 Budget',
                resourceRecordId: MOTION_ID,
                resourceEntityName: 'Committees: Motions',
                priority: 'Normal',
                needsAction: false,
            });
            expect(String(payload.message)).toContain('Finance Committee');
            expect(String(payload.message)).toContain('certified');
            expect(String(payload.message)).toContain('Passed');
            expect(String(payload.message)).toContain('6 Yes, 1 No, 1 Abstain');
        });

        it('enforces ResultsAudience=Voters by notifying only active committee members who participated', async () => {
            const md = createMockProvider();
            vi.spyOn(MotionService.prototype, 'SyncMotionResultsFromVoting').mockResolvedValue(mockSyncResult());

            vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue({
                RunView: vi.fn().mockImplementation(async (params: { EntityName: string }) => {
                    switch (params.EntityName) {
                        case 'Committees: Motions':
                            return {
                                Success: true,
                                Results: [
                                    {
                                        ID: MOTION_ID,
                                        Name: 'Motion Alpha',
                                        CommitteeID: COMMITTEE_ID,
                                        MeetingID: null,
                                        Result: 'Pending',
                                        ResultSummary: null,
                                    },
                                ],
                            };
                        case 'MJ: User Notifications':
                            return { Success: true, Results: [] };
                        case 'Committees: Terms':
                            return { Success: true, Results: [{ ID: TERM_ID }] };
                        case 'Committees: Committees':
                            return { Success: true, Results: [{ Name: 'Audit Committee' }] };
                        default:
                            return { Success: true, Results: [] };
                    }
                }),
                RunViews: vi
                    .fn()
                    // Call 1: Active committee memberships (PERSON_A, PERSON_B, PERSON_C)
                    .mockResolvedValueOnce([
                        {
                            Success: true,
                            Results: [{ PersonID: PERSON_A }, { PersonID: PERSON_B }, { PersonID: PERSON_C }],
                        },
                    ])
                    // Call 2: Eligible Voters + Participations (only PERSON_B voted!)
                    .mockResolvedValueOnce([
                        {
                            Success: true,
                            Results: [
                                { ID: ELIGIBLE_VOTER_A, PersonID: PERSON_A },
                                { ID: ELIGIBLE_VOTER_B, PersonID: PERSON_B },
                            ],
                        },
                        {
                            Success: true,
                            Results: [{ EligibleVoterID: ELIGIBLE_VOTER_B }],
                        },
                    ]),
            } as unknown as RunView);

            resolveUserIDsForPeopleMock.mockResolvedValue(new Map([[PERSON_B.toLowerCase(), USER_B]]));

            await handleVotingElectionSave({
                type: 'save',
                saveSubType: 'update',
                baseEntity: {
                    ID: ELECTION_ID,
                    Name: 'Alpha Vote',
                    Status: 'Certified',
                    ResultsTiming: 'AfterClose',
                    ResultsAudience: 'Voters',
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            expect(sendSpy).toHaveBeenCalledTimes(1);
            expect((sendSpy.mock.calls[0][0] as { userId: string }).userId).toBe(USER_B);
        });

        it('enforces ResultsAudience=Administrators and ResultsTiming=AdministratorsOnly by skipping member broadcast', async () => {
            const md = createMockProvider();
            vi.spyOn(MotionService.prototype, 'SyncMotionResultsFromVoting').mockResolvedValue(mockSyncResult());
            vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue({
                RunView: vi.fn().mockResolvedValue({
                    Success: true,
                    Results: [
                        {
                            ID: MOTION_ID,
                            Name: 'Restricted Motion',
                            CommitteeID: COMMITTEE_ID,
                            MeetingID: null,
                            Result: 'Pending',
                            ResultSummary: null,
                        },
                    ],
                }),
            } as unknown as RunView);

            await handleVotingElectionSave({
                type: 'save',
                saveSubType: 'update',
                baseEntity: {
                    ID: ELECTION_ID,
                    Name: 'Admin-Only Election',
                    Status: 'Certified',
                    ResultsTiming: 'AfterClose',
                    ResultsAudience: 'Administrators',
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            await handleVotingElectionSave({
                type: 'save',
                saveSubType: 'update',
                baseEntity: {
                    ID: ELECTION_ID,
                    Name: 'Admin-Timing Election',
                    Status: 'Certified',
                    ResultsTiming: 'AdministratorsOnly',
                    ResultsAudience: 'HostMembers',
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            expect(sendSpy).not.toHaveBeenCalled();
        });

        it('resolves CommitteeID via Meeting Governance fallback when Motion.CommitteeID is null', async () => {
            const md = createMockProvider();
            vi.spyOn(MotionService.prototype, 'SyncMotionResultsFromVoting').mockResolvedValue(mockSyncResult());

            vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue({
                RunView: vi.fn().mockImplementation(async (params: { EntityName: string }) => {
                    switch (params.EntityName) {
                        case 'Committees: Motions':
                            return {
                                Success: true,
                                Results: [
                                    {
                                        ID: MOTION_ID,
                                        Name: 'Adopt Standards Charter',
                                        CommitteeID: null,
                                        MeetingID: MEETING_ID,
                                        Result: 'Pending',
                                        ResultSummary: null,
                                    },
                                ],
                            };
                        case 'MJ: User Notifications':
                            return { Success: true, Results: [] };
                        case 'Committees: Terms':
                            return { Success: true, Results: [{ ID: TERM_ID }] };
                        case 'Committees: Committees':
                            return { Success: true, Results: [{ Name: 'Standards Committee' }] };
                        default:
                            return { Success: true, Results: [] };
                    }
                }),
                RunViews: vi
                    .fn()
                    // Call 1: batched MeetingGovernance + MeetingLinks fallback
                    .mockResolvedValueOnce([
                        { Success: true, Results: [{ CommitteeID: COMMITTEE_ID }] },
                        { Success: true, Results: [] },
                    ])
                    // Call 2: Active memberships
                    .mockResolvedValueOnce([
                        { Success: true, Results: [{ PersonID: PERSON_C }] },
                    ]),
            } as unknown as RunView);

            resolveUserIDsForPeopleMock.mockResolvedValue(new Map([[PERSON_C.toLowerCase(), USER_C]]));

            await handleVotingElectionSave({
                type: 'save',
                saveSubType: 'update',
                baseEntity: {
                    ID: ELECTION_ID,
                    Name: 'Charter Election',
                    Status: 'Tallied',
                    ResultsTiming: 'AfterClose',
                    ResultsAudience: 'Public',
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            expect(sendSpy).toHaveBeenCalledTimes(1);
            const payload = sendSpy.mock.calls[0][0] as Record<string, unknown>;
            expect(payload.userId).toBe(USER_C);
            expect(payload.title).toBe('Motion Tally Finalized: Adopt Standards Charter');
        });

        it('does NOT notify when election is Open (ballot notices delegated to bizapps-voting)', async () => {
            const md = createMockProvider();
            const syncSpy = vi.spyOn(MotionService.prototype, 'SyncMotionResultsFromVoting');

            await handleVotingElectionSave({
                type: 'save',
                saveSubType: 'update',
                baseEntity: {
                    ID: ELECTION_ID,
                    Name: 'Open Vote',
                    Status: 'Open',
                    ResultsTiming: 'AfterClose',
                    ResultsAudience: 'HostMembers',
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            expect(syncSpy).not.toHaveBeenCalled();
            expect(sendSpy).not.toHaveBeenCalled();
        });

        it('tests Synced=true+Visible=false and Synced=true+IsFinal=false gates in isolation', async () => {
            const md = createMockProvider();
            vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue({
                RunView: vi.fn().mockResolvedValue({
                    Success: true,
                    Results: [
                        {
                            ID: MOTION_ID,
                            Name: 'Confidential Motion',
                            CommitteeID: COMMITTEE_ID,
                            MeetingID: null,
                            Result: 'Pending',
                            ResultSummary: null,
                        },
                    ],
                }),
            } as unknown as RunView);

            vi.spyOn(MotionService.prototype, 'SyncMotionResultsFromVoting')
                .mockResolvedValueOnce(mockSyncResult({ Synced: true, Visible: false, IsFinal: true }))
                .mockResolvedValueOnce(mockSyncResult({ Synced: true, Visible: true, IsFinal: false }))
                .mockResolvedValueOnce(mockSyncResult({ Synced: false, Visible: true, IsFinal: true }));

            for (const status of ['Closed', 'Tallied', 'Certified']) {
                await handleVotingElectionSave({
                    type: 'save',
                    saveSubType: 'update',
                    baseEntity: {
                        ID: ELECTION_ID,
                        Name: 'Confidential Election',
                        Status: status,
                        ResultsTiming: 'AfterClose',
                        ResultsAudience: 'HostMembers',
                        ContextCurrentUser: ACTING_USER,
                        ProviderToUse: md,
                    } as unknown as BaseEntity,
                } as BaseEntityEvent);
            }

            expect(sendSpy).not.toHaveBeenCalled();
        });

        it('still notifies once even if Motion.Result was pre-written while running, and suppresses repeat saves once notified', async () => {
            const md = createMockProvider();
            const existingSummary = 'Tallied via BizApps Voting (Passed): 6 Yes, 1 No, 1 Abstain (8 cast).';
            vi.spyOn(MotionService.prototype, 'SyncMotionResultsFromVoting').mockResolvedValue(
                mockSyncResult({ Result: 'Passed', ResultSummary: existingSummary })
            );

            let notificationExists = false;
            vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue({
                RunView: vi.fn().mockImplementation(async (params: { EntityName: string }) => {
                    switch (params.EntityName) {
                        case 'Committees: Motions':
                            return {
                                Success: true,
                                Results: [
                                    {
                                        ID: MOTION_ID,
                                        Name: 'Approve FY2027 Budget',
                                        CommitteeID: COMMITTEE_ID,
                                        MeetingID: null,
                                        // Already written earlier via syncWhileRunning!
                                        Result: 'Passed',
                                        ResultSummary: existingSummary,
                                    },
                                ],
                            };
                        case 'MJ: User Notifications':
                            return {
                                Success: true,
                                Results: notificationExists ? [{ ID: 'existing-notif-1' }] : [],
                            };
                        case 'Committees: Terms':
                            return { Success: true, Results: [{ ID: TERM_ID }] };
                        case 'Committees: Committees':
                            return { Success: true, Results: [{ Name: 'Finance Committee' }] };
                        default:
                            return { Success: true, Results: [] };
                    }
                }),
                RunViews: vi.fn().mockResolvedValue([
                    { Success: true, Results: [{ PersonID: PERSON_A }] },
                ]),
            } as unknown as RunView);

            resolveUserIDsForPeopleMock.mockResolvedValue(new Map([[PERSON_A.toLowerCase(), USER_A]]));

            // First final save: 0 existing notifications -> MUST notify once even though Motion.Result was pre-populated
            await handleVotingElectionSave({
                type: 'save',
                saveSubType: 'update',
                baseEntity: {
                    ID: ELECTION_ID,
                    Name: 'Budget Election',
                    Status: 'Certified',
                    ResultsTiming: 'AfterClose',
                    ResultsAudience: 'HostMembers',
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            expect(sendSpy).toHaveBeenCalledTimes(1);

            // Simulate another MJAPI instance (clear in-process cache) with durable DB notification present
            __resetCommitteeNotificationCachesForTest();
            notificationExists = true;

            await handleVotingElectionSave({
                type: 'save',
                saveSubType: 'update',
                baseEntity: {
                    ID: ELECTION_ID,
                    Name: 'Budget Election',
                    Status: 'Certified',
                    ResultsTiming: 'AfterClose',
                    ResultsAudience: 'HostMembers',
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            // Still only 1 total call across both saves!
            expect(sendSpy).toHaveBeenCalledTimes(1);
        });

        it('does NOT notify when SyncMotionResultsFromVoting fails', async () => {
            const md = createMockProvider();
            vi.spyOn(MotionService.prototype, 'SyncMotionResultsFromVoting').mockResolvedValue({
                Success: false,
                MotionID: MOTION_ID,
                ElectionID: ELECTION_ID,
                Synced: false,
                Visible: false,
                IsFinal: false,
                ErrorMessage: 'Voting service unavailable',
            });

            vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue({
                RunView: vi.fn().mockResolvedValue({
                    Success: true,
                    Results: [
                        {
                            ID: MOTION_ID,
                            Name: 'Approve FY2027 Budget',
                            CommitteeID: COMMITTEE_ID,
                            MeetingID: null,
                            Result: 'Pending',
                            ResultSummary: null,
                        },
                    ],
                }),
            } as unknown as RunView);

            await handleVotingElectionSave({
                type: 'save',
                saveSubType: 'update',
                baseEntity: {
                    ID: ELECTION_ID,
                    Name: 'Budget Election',
                    Status: 'Closed',
                    ResultsTiming: 'AfterClose',
                    ResultsAudience: 'HostMembers',
                    ContextCurrentUser: ACTING_USER,
                    ProviderToUse: md,
                } as unknown as BaseEntity,
            } as BaseEntityEvent);

            expect(sendSpy).not.toHaveBeenCalled();
        });
    });
});
