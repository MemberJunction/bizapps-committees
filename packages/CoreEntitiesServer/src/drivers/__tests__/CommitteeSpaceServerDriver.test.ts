import { describe, it, expect, beforeEach, vi } from 'vitest';
import { RunView, type IMetadataProvider, type RunViewResult, type UserInfo } from '@memberjunction/core';
import { MJGlobal } from '@memberjunction/global';
import {
    CommitteeEntityCustom,
    TermEntityCustom,
    type mjBizAppsCommitteesCommitteeEntity,
    type mjBizAppsCommitteesTermEntity,
} from '@mj-biz-apps/committees-entities';
import { CommitteesLookupEngine } from '@mj-biz-apps/committees-core';
import {
    BaseSpaceTypeServerDriver,
    CollaborationEngine,
    type AgentContextParams,
    type ChildSpaceChangeContext,
    type DriverBaseContext,
    type MemberChangeContext,
    type MessageValidationContext,
    type PersonSeatInput,
    type SpaceChangeContext,
} from '@mj-biz-apps/collaboration-core-entities-server';
import type { EffectiveSpaceRules } from '@mj-biz-apps/collaboration-core';
import type {
    mjBizAppsCollaborationSpaceEntity,
    mjBizAppsCollaborationSpaceMemberEntity,
} from '@mj-biz-apps/collaboration-entities';
import {
    COMMITTEE_MEMBERSHIP_SYNC_SOURCE,
    CommitteeSpaceServerDriver,
} from '../CommitteeSpaceServerDriver.js';
import { TermSpaceServerDriver } from '../TermSpaceServerDriver.js';

const COMMITTEE_ID = '11111111-1111-4111-8111-111111111111';
const PARENT_COMMITTEE_ID = '11111111-1111-4111-8111-111111111110';
const TERM_ID = '22222222-2222-4222-8222-222222222222';
const OWNER_ID = '33333333-3333-4333-8333-333333333333';
const CHAIR_ROLE_ID = '44444444-4444-4444-8444-444444444401';
const OFFICER_ROLE_ID = '44444444-4444-4444-8444-444444444402';
const MEMBER_ROLE_ID = '44444444-4444-4444-8444-444444444403';
const ELECTION_ID = '55555555-5555-4555-8555-555555555555';
const PERSON_CHAIR = '66666666-6666-4666-8666-666666666601';
const PERSON_OFFICER = '66666666-6666-4666-8666-666666666602';
const PERSON_MEMBER = '66666666-6666-4666-8666-666666666603';
const USER_1 = '77777777-7777-4777-8777-777777777701';

const ACTING_USER = { ID: OWNER_ID, Email: 'chair@example.org', Name: 'Chair' } as UserInfo;

function makeRules(): EffectiveSpaceRules {
    return {
        Chats: { WhoCanStart: 'Anyone', AgentReplyMode: 'MentionOrOneToOne', HistoryOnAdd: 'None' },
    } as Partial<EffectiveSpaceRules> as EffectiveSpaceRules;
}

function makeSpace(overrides: Partial<mjBizAppsCollaborationSpaceEntity> = {}): mjBizAppsCollaborationSpaceEntity {
    return {
        ID: COMMITTEE_ID,
        Name: 'Finance Committee',
        ParentID: null,
        OwnerID: OWNER_ID,
        SpaceTypeID: CommitteeEntityCustom.SPACE_TYPE_ID,
        InheritsMembership: false,
        ClosedAt: null,
        LeafEntity: null,
        ...overrides,
    } as mjBizAppsCollaborationSpaceEntity;
}

function makeCommitteeLeaf(status: mjBizAppsCommitteesCommitteeEntity['Status']): mjBizAppsCollaborationSpaceEntity['LeafEntity'] {
    const partial: Partial<mjBizAppsCommitteesCommitteeEntity> = { Status: status };
    return partial as mjBizAppsCollaborationSpaceEntity['LeafEntity'];
}

function makeTermLeaf(status: mjBizAppsCommitteesTermEntity['Status']): mjBizAppsCollaborationSpaceEntity['LeafEntity'] {
    const partial: Partial<mjBizAppsCommitteesTermEntity> = { Status: status };
    return partial as mjBizAppsCollaborationSpaceEntity['LeafEntity'];
}

function makeBaseContext(space: mjBizAppsCollaborationSpaceEntity, provider: IMetadataProvider): DriverBaseContext {
    const rules = makeRules();
    return {
        space,
        actingUser: ACTING_USER,
        provider,
        effectiveRules: rules,
    } as Partial<DriverBaseContext> as DriverBaseContext;
}

function setupEngines(clientMemberPresent: boolean = true) {
    vi.spyOn(CommitteesLookupEngine.Instance, 'Config').mockResolvedValue();
    Object.defineProperty(CommitteesLookupEngine.Instance, 'Roles', {
        configurable: true,
        get: () => [
            { ID: CHAIR_ROLE_ID, Name: 'Chair', IsOfficer: true, IsVotingRole: true },
            { ID: OFFICER_ROLE_ID, Name: 'Secretary', IsOfficer: true, IsVotingRole: true },
            { ID: MEMBER_ROLE_ID, Name: 'Member', IsOfficer: false, IsVotingRole: true },
        ],
    });

    vi.spyOn(CollaborationEngine.Instance, 'EnsureLoaded').mockResolvedValue();
    vi.spyOn(CollaborationEngine.Instance, 'SpaceRoleTypeByCode').mockImplementation((code: string) => {
        if (code === 'owner') {
            return { ID: 'role-owner', Code: 'owner', Name: 'Owner', CanSeeTeamBand: true } as ReturnType<CollaborationEngine['SpaceRoleTypeByCode']>;
        }
        if (code === 'admin') {
            return { ID: 'role-admin', Code: 'admin', Name: 'Admin', CanSeeTeamBand: true } as ReturnType<CollaborationEngine['SpaceRoleTypeByCode']>;
        }
        if (code === 'member') {
            return { ID: 'role-member', Code: 'member', Name: 'Member', CanSeeTeamBand: true } as ReturnType<CollaborationEngine['SpaceRoleTypeByCode']>;
        }
        if (code === 'client-member' && clientMemberPresent) {
            return { ID: 'role-client-member', Code: 'client-member', Name: 'Outside member', CanSeeTeamBand: false } as ReturnType<CollaborationEngine['SpaceRoleTypeByCode']>;
        }
        return undefined;
    });
}

function makeProvider(
    viewResolver: (entityName: string, filter?: string) => { Success: boolean; Results: object[]; ErrorMessage?: string },
    spaceToLoad?: mjBizAppsCollaborationSpaceEntity
): IMetadataProvider {
    const runViewFn = vi.fn(async <T>(params: { EntityName: string; ExtraFilter?: string }): Promise<RunViewResult<T>> => {
        const res = viewResolver(params.EntityName, params.ExtraFilter);
        return {
            Success: res.Success,
            Results: res.Results as T[],
            RowCount: res.Results.length,
            TotalRowCount: res.Results.length,
            ExecutionTime: 1,
            ErrorMessage: res.ErrorMessage ?? '',
        };
    });
    const runViewsFn = vi.fn(async (paramsList: Array<{ EntityName: string; ExtraFilter?: string }>): Promise<RunViewResult<object>[]> =>
        paramsList.map(p => {
            const res = viewResolver(p.EntityName, p.ExtraFilter);
            return {
                Success: res.Success,
                Results: res.Results,
                RowCount: res.Results.length,
                TotalRowCount: res.Results.length,
                ExecutionTime: 1,
                ErrorMessage: res.ErrorMessage ?? '',
            };
        })
    );
    const provider = {
        Entities: [],
        CurrentUser: ACTING_USER,
        RunView: runViewFn,
        RunViews: runViewsFn,
        GetEntityObject: vi.fn(async () => ({
            Load: vi.fn(async (id: string) => Boolean(spaceToLoad && id === spaceToLoad.ID)),
            NewRecord: vi.fn(),
            Save: vi.fn(async () => true),
            ...(spaceToLoad ?? {}),
        })),
    };
    const partialRunView: Partial<RunView> = {
        RunView: runViewFn as RunView['RunView'],
        RunViews: runViewsFn as RunView['RunViews'],
    };
    vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue(partialRunView as RunView);
    return provider as Partial<IMetadataProvider> as IMetadataProvider;
}

describe('CommitteeSpaceServerDriver & TermSpaceServerDriver (C4)', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        setupEngines(true);
    });

    it('registers CommitteeSpaceServerDriver and TermSpaceServerDriver via @RegisterClass', () => {
        const comm = MJGlobal.Instance.ClassFactory.CreateInstance<BaseSpaceTypeServerDriver>(
            BaseSpaceTypeServerDriver,
            'committee'
        );
        const term = MJGlobal.Instance.ClassFactory.CreateInstance<BaseSpaceTypeServerDriver>(
            BaseSpaceTypeServerDriver,
            'committee-term'
        );
        expect(comm).toBeInstanceOf(CommitteeSpaceServerDriver);
        expect(term).toBeInstanceOf(TermSpaceServerDriver);
    });

    it('refuses closing or dissolving a Committee when a linked MJ_BizApps_Voting: Elections record is Open', async () => {
        const provider = makeProvider((entityName) => {
            if (entityName === 'Committees: Motions') {
                return {
                    Success: true,
                    Results: [{ ID: 'm-1', Name: 'Approve Budget', VotingElectionID: ELECTION_ID }],
                };
            }
            if (entityName === 'MJ_BizApps_Tasks: Meeting Links') {
                return { Success: true, Results: [] };
            }
            if (entityName === 'MJ_BizApps_Voting: Elections') {
                return {
                    Success: true,
                    Results: [{ ID: ELECTION_ID, Name: 'Budget Vote' }],
                };
            }
            return { Success: true, Results: [] };
        });

        const driver = new CommitteeSpaceServerDriver();
        const res = await driver.ValidateSpaceChange({
            ...makeBaseContext(makeSpace({ LeafEntity: makeCommitteeLeaf('Dissolved') }), provider),
            kind: 'Close',
        } as SpaceChangeContext);

        expect(res.ok).toBe(false);
        expect(res.message).toContain('Budget Vote');
    });

    it('enforces at most one open committee-term child space per committee', async () => {
        const provider = makeProvider((entityName) => {
            if (entityName === 'MJ_BizApps_Collaboration: Spaces') {
                return { Success: true, Results: [{ ID: 'existing-open-term' }] };
            }
            return { Success: true, Results: [] };
        });

        const driver = new CommitteeSpaceServerDriver();
        const res = await driver.ValidateChildSpaceChange({
            ...makeBaseContext(makeSpace(), provider),
            childSpace: makeSpace({
                ID: TERM_ID,
                ParentID: COMMITTEE_ID,
                SpaceTypeID: TermEntityCustom.SPACE_TYPE_ID,
                InheritsMembership: true,
                ClosedAt: null,
            }),
            kind: 'CreateChild',
        } as ChildSpaceChangeContext);

        expect(res.ok).toBe(false);
        expect(res.message).toContain('at most one open term space');
    });

    it('maps Chair/Co-Chair -> Owner (Team), IsOfficer -> Admin (Team), and regular members -> Shared band role in SyncCommitteeSeats', async () => {
        const space = makeSpace();
        const provider = makeProvider((entityName) => {
            if (entityName === 'Committees: Terms') {
                return { Success: true, Results: [{ ID: TERM_ID }] };
            }
            if (entityName === 'Committees: Memberships') {
                return {
                    Success: true,
                    Results: [
                        { PersonID: PERSON_CHAIR, RoleID: CHAIR_ROLE_ID, Role: 'Chair' },
                        { PersonID: PERSON_OFFICER, RoleID: OFFICER_ROLE_ID, Role: 'Secretary' },
                        { PersonID: PERSON_MEMBER, RoleID: MEMBER_ROLE_ID, Role: 'Member' },
                    ],
                };
            }
            return { Success: true, Results: [] };
        }, space);

        const driver = new CommitteeSpaceServerDriver();
        const captured: { source: string; seats: PersonSeatInput[] } = { source: '', seats: [] };
        vi.spyOn(driver, 'SyncSeats').mockImplementation(async (_sp, source, seats) => {
            captured.source = source;
            captured.seats = seats;
            return { added: 3, updated: 0, removed: 0, invited: 0, errors: [] };
        });

        const result = await driver.SyncCommitteeSeats(COMMITTEE_ID, ACTING_USER, provider);
        expect(result.added).toBe(3);
        expect(captured.source).toBe(COMMITTEE_MEMBERSHIP_SYNC_SOURCE);
        expect(captured.seats).toEqual([
            { PersonID: PERSON_CHAIR, RoleTypeName: 'Owner' },
            { PersonID: PERSON_OFFICER, RoleTypeName: 'Admin' },
            { PersonID: PERSON_MEMBER, RoleTypeName: 'client-member' },
        ]);
    });

    it('blocks manual SpaceMember edits and removals on synced seats while allowing writes during active SyncCommitteeSeats scope', async () => {
        const space = makeSpace();
        const provider = makeProvider((entityName) => {
            if (entityName === 'Committees: Terms') {
                return { Success: true, Results: [{ ID: TERM_ID }] };
            }
            if (entityName === 'Committees: Memberships') {
                return { Success: true, Results: [] };
            }
            return { Success: true, Results: [] };
        }, space);

        const driver = new CommitteeSpaceServerDriver();

        const manualRemove = await driver.ValidateMemberChange({
            ...makeBaseContext(space, provider),
            kind: 'Remove',
            member: {
                SpaceID: COMMITTEE_ID,
                UserID: USER_1,
                SyncSource: COMMITTEE_MEMBERSHIP_SYNC_SOURCE,
            } as mjBizAppsCollaborationSpaceMemberEntity,
        } as MemberChangeContext);
        expect(manualRemove.ok).toBe(false);

        const spoofedInvite = await driver.ValidateMemberChange({
            ...makeBaseContext(space, provider),
            kind: 'Invite',
            member: {
                SpaceID: COMMITTEE_ID,
                UserID: USER_1,
                SyncSource: COMMITTEE_MEMBERSHIP_SYNC_SOURCE,
            } as mjBizAppsCollaborationSpaceMemberEntity,
        } as MemberChangeContext);
        expect(spoofedInvite.ok).toBe(false);

        let insideSyncResultOk = false;
        vi.spyOn(driver, 'SyncSeats').mockImplementation(async (sp, source, _seats, user, prov) => {
            const verdict = await driver.ValidateMemberChange({
                ...makeBaseContext(sp, prov),
                actingUser: user,
                kind: 'RoleChange',
                member: {
                    SpaceID: COMMITTEE_ID,
                    UserID: USER_1,
                    SyncSource: source,
                } as mjBizAppsCollaborationSpaceMemberEntity,
            } as MemberChangeContext);
            insideSyncResultOk = verdict.ok;
            return { added: 0, updated: 1, removed: 0, invited: 0, errors: [] };
        });

        await driver.SyncCommitteeSeats(COMMITTEE_ID, ACTING_USER, provider);
        expect(insideSyncResultOk).toBe(true);
    });

    it('walks ancestors for read-only chat/message enforcement when Committee is Dissolved or Term is Completed', async () => {
        const provider = makeProvider((entityName, filter) => {
            if (entityName === 'MJ_BizApps_Collaboration: Spaces' && filter?.includes(PARENT_COMMITTEE_ID)) {
                return {
                    Success: true,
                    Results: [
                        {
                            ID: PARENT_COMMITTEE_ID,
                            ParentID: null,
                            SpaceTypeID: CommitteeEntityCustom.SPACE_TYPE_ID,
                            ClosedAt: null,
                        },
                    ],
                };
            }
            if (entityName === 'Committees: Committees') {
                return { Success: true, Results: [{ ID: PARENT_COMMITTEE_ID, Status: 'Dissolved' }] };
            }
            return { Success: true, Results: [] };
        });

        const termDriver = new TermSpaceServerDriver();
        const termSpace = makeSpace({
            ID: TERM_ID,
            ParentID: PARENT_COMMITTEE_ID,
            SpaceTypeID: TermEntityCustom.SPACE_TYPE_ID,
            InheritsMembership: true,
            ClosedAt: null,
        });

        const baseCtx = makeBaseContext(termSpace, provider);
        const adjusted = await termDriver.AdjustRules(baseCtx, makeRules());
        expect(adjusted.Chats.WhoCanStart).toBe('Owners');

        const msgCtx: Partial<MessageValidationContext> = {
            ...baseCtx,
            chatId: 'chat-1',
            messageText: 'Hello',
        };
        const msgCheck = await termDriver.ValidateMessage(msgCtx as MessageValidationContext);
        expect(msgCheck.ok).toBe(false);
    });

    it('redacts executive-session meetings and officer-only data in BuildAgentContext when Shared viewers exist', async () => {
        const provider = makeProvider((entityName) => {
            if (entityName === 'Committees: Terms') {
                return { Success: true, Results: [{ ID: TERM_ID, Name: '2026 Term', StartedAt: null, PlannedCloseAt: null }] };
            }
            if (entityName === 'Committees: Memberships') {
                return {
                    Success: true,
                    Results: [
                        { PersonID: PERSON_CHAIR, Person: 'Alice Chair', Role: 'Chair', RoleID: CHAIR_ROLE_ID },
                        { PersonID: PERSON_MEMBER, Person: 'Bob Member', Role: 'Member', RoleID: MEMBER_ROLE_ID },
                    ],
                };
            }
            if (entityName === 'MJ_BizApps_Tasks: Meeting Links') {
                return {
                    Success: true,
                    Results: [
                        { MeetingID: '88888888-8888-4888-8888-888888888801' },
                        { MeetingID: '88888888-8888-4888-8888-888888888802' },
                    ],
                };
            }
            if (entityName === 'Committees: Meeting Governances') {
                return {
                    Success: true,
                    Results: [{ MeetingID: '88888888-8888-4888-8888-888888888801', HasExecutiveSession: true }],
                };
            }
            if (entityName === 'MJ_BizApps_Tasks: Meetings') {
                return {
                    Success: true,
                    Results: [
                        { ID: '88888888-8888-4888-8888-888888888801', Name: 'Closed Executive Session', StartsAt: '2026-12-01T10:00:00Z' },
                        { ID: '88888888-8888-4888-8888-888888888802', Name: 'Public Quarterly Review', StartsAt: '2026-12-05T10:00:00Z' },
                    ],
                };
            }
            return { Success: true, Results: [] };
        });

        const driver = new CommitteeSpaceServerDriver();
        const baseCtx = makeBaseContext(makeSpace(), provider);

        const teamParams: Partial<AgentContextParams> = {
            ...baseCtx,
            chatId: 'chat-team',
            viewerBands: { [USER_1]: 'Team' },
        };
        const teamOnly = await driver.BuildAgentContext(teamParams as AgentContextParams);
        expect(teamOnly.contextData?.['redactedForSharedBand']).toBe(false);
        expect(teamOnly.contextData?.['executiveSessionCount']).toBe(1);
        expect((teamOnly.contextData?.['nextMeeting'] as { name: string })?.name).toBe('Closed Executive Session');

        const sharedParams: Partial<AgentContextParams> = {
            ...baseCtx,
            chatId: 'chat-shared',
            viewerBands: { [USER_1]: 'Team', 'u-2': 'Shared' },
        };
        const withShared = await driver.BuildAgentContext(sharedParams as AgentContextParams);
        expect(withShared.contextData?.['redactedForSharedBand']).toBe(true);
        expect(withShared.contextData?.['executiveSessionCount']).toBeUndefined();
        expect((withShared.contextData?.['nextMeeting'] as { name: string })?.name).toBe('Public Quarterly Review');
    });

    it('refuses closing or completing a TermSpace when the parent committee has an Open voting election', async () => {
        const provider = makeProvider((entityName) => {
            if (entityName === 'Committees: Motions') {
                return { Success: true, Results: [{ ID: 'm-1', Name: 'Officer Slate', VotingElectionID: ELECTION_ID }] };
            }
            if (entityName === 'MJ_BizApps_Tasks: Meeting Links') {
                return { Success: true, Results: [] };
            }
            if (entityName === 'MJ_BizApps_Voting: Elections') {
                return { Success: true, Results: [{ ID: ELECTION_ID, Name: '2026 Officer Election' }] };
            }
            return { Success: true, Results: [] };
        });

        const termDriver = new TermSpaceServerDriver();
        const space = makeSpace({
            ID: TERM_ID,
            ParentID: COMMITTEE_ID,
            SpaceTypeID: TermEntityCustom.SPACE_TYPE_ID,
            InheritsMembership: true,
            LeafEntity: makeTermLeaf('Completed'),
        });
        const res = await termDriver.ValidateSpaceChange({
            ...makeBaseContext(space, provider),
            kind: 'Close',
        } as SpaceChangeContext);

        expect(res.ok).toBe(false);
        expect(res.message).toContain('2026 Officer Election');
    });

    describe('owner seat of a new committee', () => {
        const SEATS = 'MJ_BizApps_Collaboration: Space Members';

        interface SeatDouble {
            SpaceID?: string; UserID?: string; SpaceRoleTypeID?: string; Band?: string; Status?: string;
            LatestResult: { CompleteMessage: string };
            NewRecord: () => void;
            Save: () => Promise<boolean>;
        }

        function seatProvider(existingSeats: object[], saved: boolean, readOk: boolean = true): { provider: IMetadataProvider; seat: SeatDouble } {
            const provider = makeProvider((entity) => entity === SEATS
                ? { Success: readOk, Results: existingSeats, ErrorMessage: readOk ? undefined : 'the read failed' }
                : { Success: true, Results: [] });
            const seat: SeatDouble = {
                LatestResult: { CompleteMessage: 'Seat refused: the person does not belong to the organization.' },
                NewRecord: vi.fn(),
                Save: vi.fn(async () => saved),
            };
            provider.GetEntityObject = vi.fn(async () => seat) as IMetadataProvider['GetEntityObject'];
            return { provider, seat };
        }

        function createContext(provider: IMetadataProvider): SpaceChangeContext {
            return { ...makeBaseContext(makeSpace(), provider), kind: 'Create' } as SpaceChangeContext;
        }

        it('has the owner seat themself: the seat is read and saved as the acting user', async () => {
            const { provider, seat } = seatProvider([], true);
            await new CommitteeSpaceServerDriver().OnSpaceChanged(createContext(provider));
            expect(provider.GetEntityObject).toHaveBeenCalledWith(SEATS, ACTING_USER);
            expect(vi.mocked(provider.RunView).mock.calls[0][1]).toBe(ACTING_USER);
            expect(seat.Save).toHaveBeenCalledTimes(1);
            expect(seat).toMatchObject({ SpaceID: COMMITTEE_ID, UserID: OWNER_ID, SpaceRoleTypeID: 'role-owner', Band: 'Team', Status: 'Active' });
        });

        it('throws with the reason when the owner seat is not saved', async () => {
            const { provider } = seatProvider([], false);
            await expect(new CommitteeSpaceServerDriver().OnSpaceChanged(createContext(provider)))
                .rejects.toThrow(`The owner seat of committee ${COMMITTEE_ID} could not be saved: Seat refused: the person does not belong to the organization.`);
        });

        it('throws when the seats cannot be read, and saves nothing', async () => {
            const { provider, seat } = seatProvider([], true, false);
            await expect(new CommitteeSpaceServerDriver().OnSpaceChanged(createContext(provider)))
                .rejects.toThrow(`The seats of committee ${COMMITTEE_ID} could not be read: the read failed`);
            expect(seat.Save).not.toHaveBeenCalled();
        });

        it('leaves an owner who already holds a seat alone', async () => {
            const { provider, seat } = seatProvider([{ ID: 'seat-1' }], true);
            await new CommitteeSpaceServerDriver().OnSpaceChanged(createContext(provider));
            expect(seat.Save).not.toHaveBeenCalled();
        });
    });
});
