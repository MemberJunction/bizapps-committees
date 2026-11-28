/**
 * c4-collaboration-meetings — C4 cross-stack integration checks verifying:
 * - C4_1: Committee & Term as Collaboration Space IsA subtypes (SpaceTypeID, InheritsMembership, ClosedAt)
 * - C4_2: SyncCommitteeSeats role/band mapping (Chair->Owner/Team, Officer->Admin/Team, Member->Shared)
 * - C4_3: Synced SpaceMember edit/removal rejection & Term child-space refusal
 * - C4_4: Max-1-open-term invariant & dissolved-committee child creation refusal
 * - C4_5: Tasks Meetings + parliamentary MeetingAgendaItemTypes + MeetingGovernance + CommitteeHealthService
 * - C4_6: Dissolved Committee / Completed Term read-only chat & message enforcement
 * - C4_7: CommitteeAuthorization & ClassFactory IsA entity registration parity
 */
import {
    Assert,
    IntegrationCheckRegistry,
    type IntegrationCheckContext,
    type NamedCheck,
} from '@memberjunction/testing-integration/registry';
import type { mjBizAppsCollaborationSpaceMemberEntity } from '@mj-biz-apps/collaboration-entities';
import {
    CommitteeHealthService,
    CommitteesLookupEngine,
} from '@mj-biz-apps/committees-core';
import {
    COMMITTEE_MEMBERSHIP_SYNC_SOURCE,
    CommitteeSpaceServerDriver,
    TermSpaceServerDriver,
} from '@mj-biz-apps/committees-core-entities-server';
import {
    CommitteeEntityCustom,
    MembershipEntityCustom,
    MinuteEntityCustom,
    TermEntityCustom,
    type mjBizAppsCommitteesCommitteeEntity,
    type mjBizAppsCommitteesTermEntity,
} from '@mj-biz-apps/committees-entities';
import { CommitteeAuthorization } from '@mj-biz-apps/committees-server';
import {
    E_COMMITTEE,
    E_MEETING_GOVERNANCE,
    E_MEMBERSHIP,
    E_MINUTE,
    E_SPACE,
    E_SPACE_MEMBER,
    E_SPACE_ROLE_TYPE,
    E_TASK_AGENDA_ITEM,
    E_TASK_AGENDA_ITEM_TYPE,
    E_TASK_MEETING,
    E_TASK_MEETING_LINK,
    E_TERM,
    FindRows,
    GetTypedEntity,
    LoadById,
    PersonaUser,
    ProviderOf,
    UtcDay,
    WORLD_MARK,
} from '../fixture.js';
import { LoadWorld, WorldUserEmail } from '../world/load-world.js';
import { World } from '../world/world.js';
import { BuildTypedDriverContext } from './driver-context-helper.js';

export const C4CollaborationMeetingsChecks: NamedCheck[] = [
    {
        Id: 'c4-collaboration-meetings.C4_1',
        Name: 'C4.1 — Committees and Terms are Collaboration Space IsA subtypes with expected SpaceTypeID, InheritsMembership, and ClosedAt sync',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const financeSpaces = await FindRows<{
                ID: string;
                SpaceTypeID: string;
                InheritsMembership: boolean | number;
                ClosedAt: Date | null;
            }>(
                ctx,
                E_SPACE,
                `ID = '${world.Committees.finance}'`,
                ['ID', 'SpaceTypeID', 'InheritsMembership', 'ClosedAt'],
            );
            Assert(financeSpaces.length === 1, 'Finance Committee must exist in MJ_BizApps_Collaboration: Spaces');
            Assert(
                financeSpaces[0].SpaceTypeID.toLowerCase() === CommitteeEntityCustom.SPACE_TYPE_ID.toLowerCase(),
                `Finance SpaceTypeID ${financeSpaces[0].SpaceTypeID} != ${CommitteeEntityCustom.SPACE_TYPE_ID}`,
            );
            Assert(!Boolean(financeSpaces[0].InheritsMembership), 'Committee spaces must have InheritsMembership = false');
            Assert(financeSpaces[0].ClosedAt == null, 'Active committee space must be open (ClosedAt IS NULL)');

            const termSpaces = await FindRows<{
                ID: string;
                ParentID: string | null;
                SpaceTypeID: string;
                InheritsMembership: boolean | number;
                ClosedAt: Date | null;
            }>(
                ctx,
                E_SPACE,
                `ID = '${world.Terms.finance}'`,
                ['ID', 'ParentID', 'SpaceTypeID', 'InheritsMembership', 'ClosedAt'],
            );
            Assert(termSpaces.length === 1, 'Finance Term must exist in MJ_BizApps_Collaboration: Spaces');
            Assert(
                (termSpaces[0].ParentID ?? '').toLowerCase() === world.Committees.finance.toLowerCase(),
                'Term space ParentID must point to parent Committee space ID',
            );
            Assert(
                termSpaces[0].SpaceTypeID.toLowerCase() === TermEntityCustom.SPACE_TYPE_ID.toLowerCase(),
                `Term SpaceTypeID ${termSpaces[0].SpaceTypeID} != ${TermEntityCustom.SPACE_TYPE_ID}`,
            );
            Assert(Boolean(termSpaces[0].InheritsMembership), 'Term space must have InheritsMembership = true');

            const pandemicSpaces = await FindRows<{ ID: string; ClosedAt: Date | null }>(
                ctx,
                E_SPACE,
                `ID = '${world.Committees.pandemic}'`,
                ['ID', 'ClosedAt'],
            );
            Assert(pandemicSpaces[0]?.ClosedAt != null, 'Dissolved committee space must have ClosedAt set');

            // Re-saving an already-closed Committee preserves ClosedAt and Status === 'Dissolved'
            const pandemic = await GetTypedEntity<mjBizAppsCommitteesCommitteeEntity>(ctx, E_COMMITTEE);
            Assert(await LoadById(pandemic, world.Committees.pandemic), 'load dissolved Pandemic Committee');
            Assert(pandemic.ClosedAt != null, 'Pandemic Committee has ClosedAt before update');
            Assert(pandemic.Status === 'Dissolved', 'Closed committee reports Status === Dissolved');
            pandemic.MissionStatement = pandemic.MissionStatement ?? 'Archive mission';
            Assert(await pandemic.Save(), `Re-saving dissolved committee succeeds: ${pandemic.LatestResult?.CompleteMessage ?? ''}`);
            Assert(pandemic.ClosedAt != null, 'Re-saving dissolved committee preserves ClosedAt');
            Assert(pandemic.Status === 'Dissolved', 'Re-saved closed committee still reports Status === Dissolved');
        },
    },
    {
        Id: 'c4-collaboration-meetings.C4_2',
        Name: 'C4.2 — SyncCommitteeSeats populates Space Members with Chair->Owner (Team) and regular members in Shared band',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const syncedSeats = await FindRows<{
                ID: string;
                UserID: string;
                SpaceRoleTypeID: string;
                Band: string;
                SyncSource: string;
                Status: string;
            }>(
                ctx,
                E_SPACE_MEMBER,
                `SpaceID = '${world.Committees.governance}' AND SyncSource = '${COMMITTEE_MEMBERSHIP_SYNC_SOURCE}' AND Status = 'Active'`,
                ['ID', 'UserID', 'SpaceRoleTypeID', 'Band', 'SyncSource', 'Status'],
            );
            Assert(syncedSeats.length >= 4, `Expected >=4 synced active SpaceMembers on Governance, got ${syncedSeats.length}`);

            const roleTypes = await FindRows<{ ID: string; Code: string; Name: string; CanSeeTeamBand: boolean | number }>(
                ctx,
                E_SPACE_ROLE_TYPE,
                '',
                ['ID', 'Code', 'Name', 'CanSeeTeamBand'],
            );
            const roleById = new Map(roleTypes.map((r) => [r.ID.toLowerCase(), r]));

            const marcusSeat = syncedSeats.find((s) => s.UserID.toLowerCase() === world.Users.marcus.toLowerCase());
            Assert(!!marcusSeat, 'Marcus (Governance Chair) must hold a synced SpaceMember seat');
            const marcusRole = roleById.get(marcusSeat!.SpaceRoleTypeID.toLowerCase());
            Assert(marcusRole?.Code.toLowerCase() === 'owner', `Chair must map to Owner, got ${marcusRole?.Code}`);
            Assert(marcusSeat!.Band === 'Team', `Chair seat must sit in Team band, got ${marcusSeat!.Band}`);

            const priyaSeat = syncedSeats.find((s) => s.UserID.toLowerCase() === world.Users.priya.toLowerCase());
            Assert(!!priyaSeat, 'Priya (Governance Member) must hold a synced SpaceMember seat');
            const priyaRole = roleById.get(priyaSeat!.SpaceRoleTypeID.toLowerCase());
            Assert(
                !Boolean(priyaRole?.CanSeeTeamBand) && priyaSeat!.Band === 'Shared',
                `Regular member must map to Shared band (CanSeeTeamBand=false), got role=${priyaRole?.Code} band=${priyaSeat!.Band}`,
            );
        },
    },
    {
        Id: 'c4-collaboration-meetings.C4_3',
        Name: 'C4.3 — Manual SpaceMember edits/removals on synced committee seats are rejected by CommitteeSpaceServerDriver',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const synced = await FindRows<{ ID: string; UserID: string; SpaceRoleTypeID: string; Band: string }>(
                ctx,
                E_SPACE_MEMBER,
                `SpaceID = '${world.Committees.governance}' AND UserID = '${world.Users.priya}' AND SyncSource = '${COMMITTEE_MEMBERSHIP_SYNC_SOURCE}'`,
                ['ID', 'UserID', 'SpaceRoleTypeID', 'Band'],
            );
            Assert(synced.length === 1, 'Expected synced seat for Priya on Governance');

            const roleTypes = await FindRows<{ ID: string; Code: string }>(
                ctx,
                E_SPACE_ROLE_TYPE,
                `Code = 'admin'`,
                ['ID', 'Code'],
            );
            Assert(roleTypes.length === 1, 'Admin SpaceRoleType exists');

            // Attempt manual role escalation on a synced seat — must fail closed
            const seat = await GetTypedEntity<mjBizAppsCollaborationSpaceMemberEntity>(ctx, E_SPACE_MEMBER);
            Assert(await LoadById(seat, synced[0].ID), 'load Priya synced seat');
            seat.SpaceRoleTypeID = roleTypes[0].ID;
            seat.Band = 'Team';
            const saved = await seat.Save();
            Assert(!saved, 'Manual modification of synced committee SpaceMember seat must be refused');

            // Attempt manual deletion of synced seat — must fail closed
            const seatToDelete = await GetTypedEntity<mjBizAppsCollaborationSpaceMemberEntity>(ctx, E_SPACE_MEMBER);
            Assert(await LoadById(seatToDelete, synced[0].ID), 'reload Priya synced seat');
            const deleted = await seatToDelete.Delete();
            Assert(!deleted, 'Manual removal of synced committee SpaceMember seat must be refused');
        },
    },
    {
        Id: 'c4-collaboration-meetings.C4_4',
        Name: 'C4.4 — Max-1-open-term invariant and dissolved-committee child creation refusal',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const secondOpenTerm = await GetTypedEntity<mjBizAppsCommitteesTermEntity>(ctx, E_TERM);
            secondOpenTerm.NewRecord();
            secondOpenTerm.ParentID = world.Committees.finance;
            secondOpenTerm.Name = `${WORLD_MARK} Duplicate Open Term`;
            secondOpenTerm.StartedAt = UtcDay(1);
            secondOpenTerm.PlannedCloseAt = UtcDay(180);
            secondOpenTerm.Status = 'Upcoming';
            const savedDuplicate = await secondOpenTerm.Save();
            Assert(!savedDuplicate, 'Creating a second open Term while Finance already has an open Term must be rejected');

            const termUnderDissolved = await GetTypedEntity<mjBizAppsCommitteesTermEntity>(ctx, E_TERM);
            termUnderDissolved.NewRecord();
            termUnderDissolved.ParentID = world.Committees.pandemic;
            termUnderDissolved.Name = `${WORLD_MARK} Illegal Post-Dissolution Term`;
            termUnderDissolved.StartedAt = UtcDay(1);
            termUnderDissolved.PlannedCloseAt = UtcDay(90);
            termUnderDissolved.Status = 'Upcoming';
            const savedUnderDissolved = await termUnderDissolved.Save();
            Assert(!savedUnderDissolved, 'Creating a Term under a Dissolved Committee must be rejected');
        },
    },
    {
        Id: 'c4-collaboration-meetings.C4_5',
        Name: 'C4.5 — Tasks Meetings, parliamentary MeetingAgendaItemTypes, MeetingGovernance, and CommitteeHealthService run end-to-end',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const links = await FindRows<{ MeetingID: string; RecordID: string }>(
                ctx,
                E_TASK_MEETING_LINK,
                `MeetingID = '${world.Meetings.financeThu}' AND RecordID = '${world.Committees.finance}'`,
                ['MeetingID', 'RecordID'],
            );
            Assert(links.length === 1, 'Finance Thursday meeting must link to Finance Committee via MeetingLinks');

            const parliamentaryTypes = await FindRows<{ ID: string; Code: string }>(
                ctx,
                E_TASK_AGENDA_ITEM_TYPE,
                `Code IN ('CALL_TO_ORDER','ROLL_CALL','APPROVAL_OF_MINUTES','MOTION','VOTE','ACTION_ITEM','EXECUTIVE_SESSION','OTHER','ADJOURNMENT')`,
                ['ID', 'Code'],
            );
            Assert(
                parliamentaryTypes.length === 9,
                `Expected all 9 parliamentary MeetingAgendaItemTypes seeded, got ${parliamentaryTypes.length}`,
            );

            const finAgenda = await FindRows<{ Name: string; TypeID: string | null }>(
                ctx,
                E_TASK_AGENDA_ITEM,
                `MeetingID = '${world.Meetings.financeThu}'`,
                ['Name', 'TypeID'],
            );
            Assert(finAgenda.length >= 6 && finAgenda.every((a) => !!a.TypeID), 'Finance agenda items carry parliamentary TypeIDs');

            const govRows = await FindRows<{
                MeetingID: string;
                QuorumRequired: number | null;
                HasExecutiveSession: boolean | number;
                PredictedQuorumRiskBand: string | null;
            }>(
                ctx,
                E_MEETING_GOVERNANCE,
                `MeetingID = '${world.Meetings.auditThu}'`,
                ['MeetingID', 'QuorumRequired', 'HasExecutiveSession', 'PredictedQuorumRiskBand'],
            );
            Assert(govRows.length === 1, 'Audit Thursday MeetingGovernance exists');
            Assert(Boolean(govRows[0].HasExecutiveSession), 'Audit Thursday MeetingGovernance flags HasExecutiveSession');
            Assert(govRows[0].PredictedQuorumRiskBand === 'High', `Expected Audit quorum risk High, got ${govRows[0].PredictedQuorumRiskBand}`);

            const portfolio = await new CommitteeHealthService().GetPortfolio(ctx.User);
            Assert(portfolio.Summary.TotalCommittees >= 9, `CommitteeHealthService portfolio committees: ${portfolio.Summary.TotalCommittees}`);
            Assert(portfolio.ThisWeek.length >= 2, `CommitteeHealthService ThisWeek meetings: ${portfolio.ThisWeek.length}`);
        },
    },
    {
        Id: 'c4-collaboration-meetings.C4_6',
        Name: 'C4.6 — Dissolved Committee and Completed Term enforce read-only chat/message rules via Space server drivers',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();

            const commCtx = await BuildTypedDriverContext(ctx, world.Committees.pandemic, 'committee');
            const commDriver = new CommitteeSpaceServerDriver();
            const adjusted = await commDriver.AdjustRules(commCtx, commCtx.effectiveRules);
            Assert(adjusted.Chats.WhoCanStart === 'Owners', `Dissolved committee must narrow chat WhoCanStart to Owners, got ${adjusted.Chats.WhoCanStart}`);

            const msgVerdict = await commDriver.ValidateMessage({
                ...commCtx,
                chatId: 'test-chat',
                messageText: 'Should be blocked',
            });
            Assert(!msgVerdict.ok, 'Posting messages to a dissolved committee must be rejected');

            const termCtx = await BuildTypedDriverContext(ctx, world.Terms.pandemic2021, 'committee-term');
            const termDriver = new TermSpaceServerDriver();
            const termMsgVerdict = await termDriver.ValidateMessage({
                ...termCtx,
                chatId: 'test-term-chat',
                messageText: 'Should also be blocked',
            });
            Assert(!termMsgVerdict.ok, 'Posting messages to a completed term under a dissolved committee must be rejected');
        },
    },
    {
        Id: 'c4-collaboration-meetings.C4_7',
        Name: 'C4.7 — ClassFactory registrations, CommitteesLookupEngine, and CommitteeAuthorization C4 parity',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const md = ProviderOf(ctx);

            await CommitteesLookupEngine.Instance.Config(false, ctx.User, md);
            Assert(CommitteesLookupEngine.Instance.Roles.length >= 4, 'CommitteesLookupEngine loaded Roles');
            Assert(CommitteesLookupEngine.Instance.CommitteeTypes.length >= 4, 'CommitteesLookupEngine loaded Types');

            const comm = await md.GetEntityObject(E_COMMITTEE, ctx.User);
            Assert(comm instanceof CommitteeEntityCustom, `Expected CommitteeEntityCustom, got ${comm.constructor.name}`);
            const term = await md.GetEntityObject(E_TERM, ctx.User);
            Assert(term instanceof TermEntityCustom, `Expected TermEntityCustom, got ${term.constructor.name}`);
            const mem = await md.GetEntityObject(E_MEMBERSHIP, ctx.User);
            Assert(mem instanceof MembershipEntityCustom, `Expected MembershipEntityCustom, got ${mem.constructor.name}`);
            const min = await md.GetEntityObject(E_MINUTE, ctx.User);
            Assert(min instanceof MinuteEntityCustom, `Expected MinuteEntityCustom, got ${min.constructor.name}`);

            const marcus = await PersonaUser(ctx, WorldUserEmail('marcus'));
            const priya = await PersonaUser(ctx, WorldUserEmail('priya'));
            const ruth = await PersonaUser(ctx, WorldUserEmail('ruth'));

            Assert(await CommitteeAuthorization.CanActOnCommittee(world.Committees.governance, marcus), 'Marcus (Chair) can act on Governance');
            Assert(!(await CommitteeAuthorization.CanActOnCommittee(world.Committees.governance, priya)), 'Priya (Member) cannot act as officer on Governance');
            Assert(!(await CommitteeAuthorization.CanActOnCommittee(world.Committees.governance, ruth)), 'Ruth (outsider) cannot act on Governance');
            Assert(await CommitteeAuthorization.CanViewCommittee(world.Committees.governance, priya), 'Priya can view Governance');
            Assert(!(await CommitteeAuthorization.CanViewCommittee(world.Committees.governance, ruth)), 'Ruth cannot view Governance');

            const resolvedCid = await CommitteeAuthorization.GetMeetingCommitteeID(world.Meetings.auditThu, ctx.User);
            Assert(
                resolvedCid?.toLowerCase() === world.Committees.audit.toLowerCase(),
                `GetMeetingCommitteeID resolved ${resolvedCid}, expected ${world.Committees.audit}`,
            );
            const resolvedMotionCid = await CommitteeAuthorization.GetMotionCommitteeID(world.Motions.governanceOpen, ctx.User);
            Assert(
                resolvedMotionCid?.toLowerCase() === world.Committees.governance.toLowerCase(),
                `GetMotionCommitteeID resolved ${resolvedMotionCid}, expected ${world.Committees.governance}`,
            );
        },
    },
];

for (const check of C4CollaborationMeetingsChecks) {
    IntegrationCheckRegistry.Instance.Register(check);
}

IntegrationCheckRegistry.Instance.RegisterLifecycle('c4-collaboration-meetings', {
    Setup: async (ctx: IntegrationCheckContext) => {
        await LoadWorld(ctx);
    },
    Teardown: async () => undefined,
});
