/**
 * CommitteeSpaceServerDriver
 * Server driver for the 'committee' SpaceType (C4 rebuild on Collaboration).
 */
import { RegisterClass, UUIDsEqual } from '@memberjunction/global';
import { type IMetadataProvider, RunView, type UserInfo } from '@memberjunction/core';
import { type MJUserEntity } from '@memberjunction/core-entities';
import { ResolvePersonIDForUser } from '@mj-biz-apps/common-entities';
import { CommitteesLookupEngine } from '@mj-biz-apps/committees-core';
import {
    CommitteeEntityCustom,
    TermEntityCustom,
    type mjBizAppsCommitteesCommitteeEntity,
} from '@mj-biz-apps/committees-entities';
import type { EffectiveSpaceRules } from '@mj-biz-apps/collaboration-core';
import {
    type mjBizAppsCollaborationSpaceEntity,
    type mjBizAppsCollaborationSpaceMemberEntity,
} from '@mj-biz-apps/collaboration-entities';
import {
    BaseSpaceTypeServerDriver,
    CollaborationEngine,
    type AgentContextParams,
    type AgentContextResult,
    type ChatChangeContext,
    type ChildSpaceChangeContext,
    type DriverBaseContext,
    type DriverValidationResult,
    type MemberChangeContext,
    type MessageValidationContext,
    type PersonSeatInput,
    type SpaceChangeContext,
    type SyncSeatsResult,
} from '@mj-biz-apps/collaboration-core-entities-server';
import {
    applyReadOnlyChatRules,
    chunkArray,
    COMMITTEE_MEMBERSHIP_SYNC_SOURCE,
    COMMITTEES_ENTITY_ID,
    extractValidGuids,
    FindOpenLinkedElectionsForCommittee,
    GUID_PATTERN,
    hasSharedViewerBand,
    isCommitteeSyncActive,
    MAX_CONTEXT_ROWS,
    ResolveEffectiveCommitteeReadOnlyState,
    runWithCommitteeSyncScope,
} from './committee-driver-helpers.js';

const SPACE_MEMBERS_ENTITY = 'MJ_BizApps_Collaboration: Space Members';

export { COMMITTEE_MEMBERSHIP_SYNC_SOURCE };

interface LinkedUserRow {
    ID: string;
}

interface TermSummaryRow {
    ID: string;
    Name: string;
    StartedAt: string | null;
    PlannedCloseAt: string | null;
}

interface RosterMemberRow {
    PersonID: string;
    Person: string;
    Role: string;
    RoleID: string;
}

interface MeetingRow {
    ID: string;
    Name: string;
    StartsAt: string;
}

interface MeetingGovernanceRow {
    MeetingID: string;
    HasExecutiveSession: boolean;
}

/** Per-committee serialization tail so concurrent SyncCommitteeSeats callers never collide on UQ_SpaceMember_Space_User. */
const activeSyncByCommittee = new Map<string, Promise<SyncSeatsResult>>();

/** Rank for deduplicating multiple active memberships per person: Owner (3) > Admin (2) > Member (1). */
function rolePrivilegeRank(roleTypeName: string): number {
    const normalized = roleTypeName.toLowerCase();
    if (normalized === 'owner') return 3;
    if (normalized === 'admin') return 2;
    return 1;
}

@RegisterClass(BaseSpaceTypeServerDriver, 'CommitteeSpaceServerDriver')
@RegisterClass(BaseSpaceTypeServerDriver, 'committee')
export class CommitteeSpaceServerDriver extends BaseSpaceTypeServerDriver {
    /**
     * Narrows interactive chat rules to read-only ('Owners') when this committee
     * or any ancestor committee is Dissolved or closed.
     */
    public override async AdjustRules(
        ctx: DriverBaseContext,
        rules: EffectiveSpaceRules
    ): Promise<EffectiveSpaceRules> {
        const state = await ResolveEffectiveCommitteeReadOnlyState(
            ctx,
            CommitteeEntityCustom.SPACE_TYPE_ID,
            TermEntityCustom.SPACE_TYPE_ID
        );
        if (state.readOnly) {
            return applyReadOnlyChatRules(rules);
        }
        return rules;
    }

    /**
     * Blocks creating/modifying chats when the Committee is Dissolved or Closed.
     */
    public override async ValidateChatChange(ctx: ChatChangeContext): Promise<DriverValidationResult> {
        const state = await ResolveEffectiveCommitteeReadOnlyState(
            ctx,
            CommitteeEntityCustom.SPACE_TYPE_ID,
            TermEntityCustom.SPACE_TYPE_ID
        );
        if (state.readOnly) {
            return {
                ok: false,
                message: `Committee space is read-only (${state.reason ?? 'dissolved or closed'}).`,
            };
        }
        return { ok: true };
    }

    /**
     * Blocks posting new messages when the Committee is Dissolved or Closed.
     */
    public override async ValidateMessage(ctx: MessageValidationContext): Promise<DriverValidationResult> {
        const state = await ResolveEffectiveCommitteeReadOnlyState(
            ctx,
            CommitteeEntityCustom.SPACE_TYPE_ID,
            TermEntityCustom.SPACE_TYPE_ID
        );
        if (state.readOnly) {
            return {
                ok: false,
                message: `Committee space is read-only and cannot accept messages (${state.reason ?? 'dissolved or closed'}).`,
            };
        }
        return { ok: true };
    }

    /**
     * Validates changes to a Committee space:
     * - Refuses deleting an open committee (ClosedAt must be set first).
     * - Syncs Committee.Status === 'Dissolved' -> Space.ClosedAt (Inactive/Pending stay open).
     * - Refuses closing/dissolving a committee while any linked MJ_BizApps_Voting: Elections record
     *   (via Motion.VotingElectionID) is still Open.
     */
    public override async ValidateSpaceChange(ctx: SpaceChangeContext): Promise<DriverValidationResult> {
        if (ctx.kind === 'Delete' && ctx.space.ClosedAt == null) {
            return {
                ok: false,
                message: 'Cannot delete an active Committee space. Dissolve or close it first.',
            };
        }

        const leaf = ctx.space.LeafEntity as mjBizAppsCommitteesCommitteeEntity | null;
        if (leaf && ctx.kind !== 'Create' && leaf.Status === 'Dissolved' && ctx.space.ClosedAt == null) {
            ctx.space.ClosedAt = new Date();
        }

        const isClosingOrDissolving =
            ctx.kind === 'Close' ||
            leaf?.Status === 'Dissolved' ||
            (ctx.kind !== 'Create' && ctx.space.ClosedAt != null && ctx.oldValues?.['ClosedAt'] == null);

        if (isClosingOrDissolving && GUID_PATTERN.test(ctx.space.ID)) {
            const check = await FindOpenLinkedElectionsForCommittee(
                ctx.space.ID,
                ctx.provider as IMetadataProvider,
                ctx.actingUser
            );
            if (check.error) {
                return { ok: false, message: check.error };
            }
            if (check.openElections.length > 0) {
                return {
                    ok: false,
                    message: `Cannot close or dissolve a Committee space while linked voting election "${check.openElections[0].Name}" is still Open.`,
                };
            }
        }

        return { ok: true };
    }

    /**
     * When a new Committee space is created, gives its `OwnerID` an active Owner seat on the space.
     *
     * The owner seats themself: on a space nobody is seated on, Collaboration lets only its owner write the first
     * seat. Without that seat nobody can add a term, a sub-committee or a member, or edit the committee, so a seat
     * that is not saved throws: Collaboration reports the failed reaction and the committee's save is taken back
     * with the reason. A creator Collaboration will not seat (someone who does not belong to the committee's
     * organization) is handled before the save, by {@link CommitteeEntityServer}.
     */
    public override async OnSpaceChanged(ctx: SpaceChangeContext): Promise<void> {
        if (ctx.kind !== 'Create') {
            return;
        }
        if (!GUID_PATTERN.test(ctx.space.ID) || !GUID_PATTERN.test(ctx.space.OwnerID)) {
            return;
        }
        const md = ctx.provider as IMetadataProvider;
        if (!md || typeof md.GetEntityObject !== 'function') {
            return;
        }
        await CollaborationEngine.Instance.EnsureLoaded(ctx.actingUser, md);
        const ownerRole = CollaborationEngine.Instance.SpaceRoleTypeByCode('owner');
        if (!ownerRole) {
            return;
        }
        if (await this.ownerHoldsSeat(ctx.space.ID, ctx.space.OwnerID, md, ctx.actingUser)) {
            return;
        }
        const seat = await md.GetEntityObject<mjBizAppsCollaborationSpaceMemberEntity>(SPACE_MEMBERS_ENTITY, ctx.actingUser);
        seat.NewRecord();
        seat.SpaceID = ctx.space.ID;
        seat.UserID = ctx.space.OwnerID;
        seat.SpaceRoleTypeID = ownerRole.ID;
        seat.Band = 'Team';
        seat.Status = 'Active';
        if (!(await seat.Save())) {
            const reason = seat.LatestResult?.CompleteMessage || 'no reason was given';
            throw new Error(`The owner seat of committee ${ctx.space.ID} could not be saved: ${reason}`);
        }
    }

    /** True when the space's owner already holds an Active seat on it; a failed read throws. */
    private async ownerHoldsSeat(spaceID: string, ownerID: string, md: IMetadataProvider, user: UserInfo): Promise<boolean> {
        const existing = await RunView.FromMetadataProvider(md).RunView<{ ID: string }>(
            {
                EntityName: SPACE_MEMBERS_ENTITY,
                ExtraFilter: `SpaceID = '${spaceID}' AND UserID = '${ownerID}' AND Status = 'Active'`,
                Fields: ['ID'],
                MaxRows: 1,
                ResultType: 'simple',
            },
            user
        );
        if (!existing.Success) {
            throw new Error(`The seats of committee ${spaceID} could not be read: ${existing.ErrorMessage ?? 'no reason was given'}`);
        }
        return (existing.Results?.length ?? 0) > 0;
    }

    /**
     * Validates child spaces under a Committee space:
     * - Refuses opening/moving/reopening child spaces under a dissolved/closed committee.
     * - Only 'committee-term' (Term) and 'committee' (sub-committee) child spaces are permitted.
     * - At most one open 'committee-term' child space (ClosedAt IS NULL) may exist under a committee at a time.
     * - 'committee-term' child spaces must inherit membership (InheritsMembership = true).
     * - 'committee' sub-committee child spaces have their own roster (InheritsMembership = false).
     */
    public override async ValidateChildSpaceChange(ctx: ChildSpaceChangeContext): Promise<DriverValidationResult> {
        if (
            ctx.kind !== 'CreateChild' &&
            ctx.kind !== 'MoveChildIn' &&
            ctx.kind !== 'ReopenChild' &&
            ctx.kind !== 'UpdateChild'
        ) {
            return { ok: true };
        }

        if (ctx.kind !== 'UpdateChild') {
            const parentState = await ResolveEffectiveCommitteeReadOnlyState(
                ctx,
                CommitteeEntityCustom.SPACE_TYPE_ID,
                TermEntityCustom.SPACE_TYPE_ID
            );
            if (parentState.readOnly) {
                return {
                    ok: false,
                    message: `Cannot add or reopen child spaces under a dissolved or closed Committee (${parentState.reason ?? ''}).`,
                };
            }
        }

        const childTypeId = ctx.childSpace.SpaceTypeID;
        const isTermChild = UUIDsEqual(childTypeId, TermEntityCustom.SPACE_TYPE_ID);
        const isSubCommitteeChild = UUIDsEqual(childTypeId, CommitteeEntityCustom.SPACE_TYPE_ID);

        if (!isTermChild && !isSubCommitteeChild) {
            return {
                ok: false,
                message: 'Only Committee Term spaces and Sub-Committee spaces may be placed under a Committee.',
                field: 'SpaceTypeID',
            };
        }

        if (isTermChild) {
            if (!ctx.childSpace.InheritsMembership) {
                return {
                    ok: false,
                    message: 'Committee term spaces must inherit membership from their parent committee.',
                    field: 'InheritsMembership',
                };
            }

            // Enforce at most one open term space per committee
            if (ctx.childSpace.ClosedAt == null && GUID_PATTERN.test(ctx.space.ID)) {
                const excludeSelf = GUID_PATTERN.test(ctx.childSpace.ID) ? ` AND ID <> '${ctx.childSpace.ID}'` : '';
                const view = RunView.FromMetadataProvider(ctx.provider as IMetadataProvider);
                const openTerms = await view.RunView<{ ID: string }>(
                    {
                        EntityName: 'MJ_BizApps_Collaboration: Spaces',
                        ExtraFilter: `ParentID = '${ctx.space.ID}' AND SpaceTypeID = '${TermEntityCustom.SPACE_TYPE_ID}' AND ClosedAt IS NULL${excludeSelf}`,
                        Fields: ['ID'],
                        MaxRows: 1,
                        ResultType: 'simple',
                    },
                    ctx.actingUser
                );
                if (!openTerms.Success) {
                    return {
                        ok: false,
                        message: 'Unable to verify open Committee Term uniqueness (fail-closed).',
                    };
                }
                if ((openTerms.Results?.length ?? 0) > 0) {
                    return {
                        ok: false,
                        message: 'A committee may have at most one open term space at a time. Close the current term before opening another.',
                    };
                }
            }
        }

        if (isSubCommitteeChild && ctx.childSpace.InheritsMembership) {
            return {
                ok: false,
                message: 'Sub-committees manage their own roster and must not inherit membership from the parent committee.',
                field: 'InheritsMembership',
            };
        }

        return { ok: true };
    }

    /**
     * Validates member changes:
     * - Allows synchronized writes coming exclusively from active SyncCommitteeSeats scope.
     * - Refuses all manual SpaceMember edits (RoleChange, BandChange, Remove, or Invite) on
     *   seats synced with SyncSource='committees:membership' (including attempts to spoof SyncSource).
     * - Also blocks manual additions/modifications when the user holds an active committee membership
     *   in an open term of this committee.
     */
    public override async ValidateMemberChange(ctx: MemberChangeContext): Promise<DriverValidationResult> {
        const syncSource = (ctx.member.SyncSource ?? '').trim();
        const oldSyncSource = typeof ctx.oldValues?.['SyncSource'] === 'string'
            ? ctx.oldValues['SyncSource'].trim()
            : '';

        if (isCommitteeSyncActive(ctx.space.ID) && (syncSource === COMMITTEE_MEMBERSHIP_SYNC_SOURCE || ctx.kind === 'Remove')) {
            return { ok: true };
        }

        if (
            oldSyncSource === COMMITTEE_MEMBERSHIP_SYNC_SOURCE ||
            syncSource === COMMITTEE_MEMBERSHIP_SYNC_SOURCE
        ) {
            return {
                ok: false,
                message: "Seats managed by 'committees:membership' cannot be added, modified, or removed manually. Update Committee Memberships instead.",
                field: 'SyncSource',
            };
        }

        if (ctx.kind === 'Remove' || !GUID_PATTERN.test(ctx.space.ID)) {
            return { ok: true };
        }

        const view = RunView.FromMetadataProvider(ctx.provider as IMetadataProvider);
        const personId = await this.resolvePersonIdForMember(ctx, view);
        if (!personId || !GUID_PATTERN.test(personId)) {
            return { ok: true };
        }

        const openTerms = await view.RunView<{ ID: string }>(
            {
                EntityName: 'Committees: Terms',
                ExtraFilter: `ParentID = '${ctx.space.ID}' AND ClosedAt IS NULL`,
                Fields: ['ID'],
                MaxRows: MAX_CONTEXT_ROWS,
                ResultType: 'simple',
            },
            ctx.actingUser
        );
        if (!openTerms.Success) {
            return {
                ok: false,
                message: 'Unable to verify committee term membership lock (fail-closed).',
            };
        }

        const termIds = extractValidGuids((openTerms.Results ?? []).map((t) => t.ID));
        if (termIds.length === 0) {
            return { ok: true };
        }

        const activeMembership = await view.RunView<{ ID: string }>(
            {
                EntityName: 'Committees: Memberships',
                ExtraFilter: `PersonID = '${personId}' AND Status = 'Active' AND TermID IN (${termIds.map((id) => `'${id}'`).join(',')})`,
                Fields: ['ID'],
                MaxRows: 1,
                ResultType: 'simple',
            },
            ctx.actingUser
        );
        if (!activeMembership.Success) {
            return {
                ok: false,
                message: 'Unable to verify active committee membership for seat change (fail-closed).',
            };
        }
        if ((activeMembership.Results?.length ?? 0) > 0) {
            return {
                ok: false,
                message: 'Committee member seats are managed by committee membership and cannot be added or modified manually.',
                field: 'UserID',
            };
        }

        return { ok: true };
    }

    /**
     * Syncs SpaceMember rows for a committee from its active Memberships in open Terms:
     * - Chair / Co-Chair -> Owner (Team band)
     * - IsOfficer = true -> Admin (Team band)
     * - Regular member   -> Shared band role ('Member' if CanSeeTeamBand=false, else Collaboration 'client-member')
     */
    public async SyncCommitteeSeats(
        committeeId: string,
        actingUser: UserInfo,
        provider: IMetadataProvider
    ): Promise<SyncSeatsResult> {
        if (!GUID_PATTERN.test(committeeId)) {
            return { added: 0, updated: 0, removed: 0, invited: 0, errors: ['Invalid committee ID'] };
        }

        const lockKey = committeeId.toLowerCase();
        const prior = activeSyncByCommittee.get(lockKey) ?? Promise.resolve(undefined);
        const run = prior
            .catch(() => undefined)
            .then(() => this.syncCommitteeSeatsSerialized(committeeId, actingUser, provider));
        const tracked = run.finally(() => {
            if (activeSyncByCommittee.get(lockKey) === tracked) {
                activeSyncByCommittee.delete(lockKey);
            }
        });
        activeSyncByCommittee.set(lockKey, tracked);
        return tracked;
    }

    private async syncCommitteeSeatsSerialized(
        committeeId: string,
        actingUser: UserInfo,
        provider: IMetadataProvider
    ): Promise<SyncSeatsResult> {
        const space = await provider.GetEntityObject<mjBizAppsCollaborationSpaceEntity>(
            'MJ_BizApps_Collaboration: Spaces',
            actingUser
        );
        if (!(await space.Load(committeeId))) {
            return { added: 0, updated: 0, removed: 0, invited: 0, errors: [`Committee space ${committeeId} not found`] };
        }

        await CommitteesLookupEngine.Instance.Config(false, actingUser, provider);
        await CollaborationEngine.Instance.EnsureLoaded(actingUser, provider);

        const regularMemberRoleTypeName = this.resolveSharedMemberRoleTypeName();
        const rolesById = new Map(
            CommitteesLookupEngine.Instance.Roles.map((r) => [r.ID.toLowerCase(), r])
        );

        const view = RunView.FromMetadataProvider(provider);
        const termsRes = await view.RunView<{ ID: string }>(
            {
                EntityName: 'Committees: Terms',
                ExtraFilter: `ParentID = '${committeeId}' AND ClosedAt IS NULL`,
                Fields: ['ID'],
                MaxRows: MAX_CONTEXT_ROWS,
                ResultType: 'simple',
            },
            actingUser
        );
        if (!termsRes.Success) {
            return {
                added: 0,
                updated: 0,
                removed: 0,
                invited: 0,
                errors: [`Failed to query open terms: ${termsRes.ErrorMessage ?? 'unknown error'}`],
            };
        }

        const termIds = extractValidGuids((termsRes.Results ?? []).map((t) => t.ID));
        const desiredByPerson = new Map<string, PersonSeatInput>();

        if (termIds.length > 0) {
            const membershipsRes = await view.RunView<{ PersonID: string; RoleID: string; Role: string }>(
                {
                    EntityName: 'Committees: Memberships',
                    ExtraFilter: `Status = 'Active' AND TermID IN (${termIds.map((id) => `'${id}'`).join(',')})`,
                    Fields: ['PersonID', 'RoleID', 'Role'],
                    MaxRows: MAX_CONTEXT_ROWS,
                    ResultType: 'simple',
                },
                actingUser
            );
            if (!membershipsRes.Success) {
                return {
                    added: 0,
                    updated: 0,
                    removed: 0,
                    invited: 0,
                    errors: [`Failed to query committee memberships: ${membershipsRes.ErrorMessage ?? 'unknown error'}`],
                };
            }

            for (const m of membershipsRes.Results ?? []) {
                if (!GUID_PATTERN.test(m.PersonID)) continue;
                const role = rolesById.get((m.RoleID ?? '').toLowerCase());
                const roleName = (role?.Name ?? m.Role ?? '').toLowerCase();

                let spaceRoleName = regularMemberRoleTypeName;
                if (roleName === 'chair' || roleName === 'co-chair') {
                    spaceRoleName = 'Owner';
                } else if (role?.IsOfficer) {
                    spaceRoleName = 'Admin';
                }

                const key = m.PersonID.toLowerCase();
                const existing = desiredByPerson.get(key);
                if (!existing || rolePrivilegeRank(spaceRoleName) > rolePrivilegeRank(existing.RoleTypeName)) {
                    desiredByPerson.set(key, {
                        PersonID: m.PersonID,
                        RoleTypeName: spaceRoleName,
                    });
                }
            }
        }

        const seats = Array.from(desiredByPerson.values());
        return runWithCommitteeSyncScope(committeeId, () =>
            this.SyncSeats(space, COMMITTEE_MEMBERSHIP_SYNC_SOURCE, seats, actingUser, provider)
        );
    }

    /**
     * Injects band-aware committee governance context (current term, roster, quorum, and next meeting).
     * Strictly redacts officer-only and executive-session meeting details whenever Shared viewers are present.
     */
    public override async BuildAgentContext(ctx: AgentContextParams): Promise<AgentContextResult> {
        if (!GUID_PATTERN.test(ctx.space.ID)) {
            return { instructions: [], contextData: {} };
        }

        const md = ctx.provider as IMetadataProvider;
        await CommitteesLookupEngine.Instance.Config(false, ctx.actingUser, md);
        const rolesById = new Map(
            CommitteesLookupEngine.Instance.Roles.map((r) => [r.ID.toLowerCase(), r])
        );
        const votingRoleIds = new Set(
            CommitteesLookupEngine.Instance.Roles.filter((r) => r.IsVotingRole).map((r) => r.ID.toLowerCase())
        );

        const view = RunView.FromMetadataProvider(md);
        const [termsRes, linksRes] = await view.RunViews(
            [
                {
                    EntityName: 'Committees: Terms',
                    ExtraFilter: `ParentID = '${ctx.space.ID}' AND ClosedAt IS NULL`,
                    Fields: ['ID', 'Name', 'StartedAt', 'PlannedCloseAt'],
                    MaxRows: 10,
                    ResultType: 'simple',
                },
                {
                    EntityName: 'MJ_BizApps_Tasks: Meeting Links',
                    ExtraFilter: `EntityID = '${COMMITTEES_ENTITY_ID}' AND RecordID = '${ctx.space.ID}'`,
                    Fields: ['MeetingID'],
                    MaxRows: MAX_CONTEXT_ROWS,
                    ResultType: 'simple',
                },
            ],
            ctx.actingUser
        );

        const openTerms = (termsRes.Success ? termsRes.Results ?? [] : []) as TermSummaryRow[];
        const currentTerm = openTerms[0] ?? null;

        let roster: RosterMemberRow[] = [];
        if (currentTerm && GUID_PATTERN.test(currentTerm.ID)) {
            const memRes = await view.RunView<RosterMemberRow>(
                {
                    EntityName: 'Committees: Memberships',
                    ExtraFilter: `TermID = '${currentTerm.ID}' AND Status = 'Active'`,
                    Fields: ['PersonID', 'Person', 'Role', 'RoleID'],
                    MaxRows: MAX_CONTEXT_ROWS,
                    ResultType: 'simple',
                },
                ctx.actingUser
            );
            if (memRes.Success) {
                roster = memRes.Results ?? [];
            }
        }

        const votingCount = roster.filter((m) => votingRoleIds.has((m.RoleID ?? '').toLowerCase())).length;
        const quorumRequired = votingCount > 0 ? Math.floor(votingCount * 0.5) + 1 : 0;

        const hasSharedViewer = hasSharedViewerBand(ctx.viewerBands);
        const meetingIds = extractValidGuids(
            ((linksRes.Success ? linksRes.Results ?? [] : []) as Array<{ MeetingID: string }>).map((l) => l.MeetingID)
        );

        let nextMeeting: MeetingRow | null = null;
        let executiveSessionCount = 0;

        if (meetingIds.length > 0) {
            const nowIso = new Date().toISOString();
            const chunks = chunkArray(meetingIds);
            const meetingQueries = chunks.map((chunk) => ({
                EntityName: 'MJ_BizApps_Tasks: Meetings',
                ExtraFilter: `ID IN (${chunk.map((id) => `'${id}'`).join(',')}) AND StartsAt >= '${nowIso}' AND Status IN ('Draft', 'Scheduled')`,
                OrderBy: 'StartsAt ASC',
                MaxRows: 20,
                Fields: ['ID', 'Name', 'StartsAt'],
                ResultType: 'simple' as const,
            }));
            const govQueries = chunks.map((chunk) => ({
                EntityName: 'Committees: Meeting Governances',
                ExtraFilter: `MeetingID IN (${chunk.map((id) => `'${id}'`).join(',')}) AND HasExecutiveSession = 1`,
                Fields: ['MeetingID', 'HasExecutiveSession'],
                MaxRows: MAX_CONTEXT_ROWS,
                ResultType: 'simple' as const,
            }));

            const batchResults = await view.RunViews([...meetingQueries, ...govQueries], ctx.actingUser);
            const mtgResults = batchResults.slice(0, meetingQueries.length);
            const govResults = batchResults.slice(meetingQueries.length);

            const execMeetingIds = new Set<string>();
            for (const gRes of govResults) {
                if (!gRes.Success) continue;
                for (const row of (gRes.Results ?? []) as MeetingGovernanceRow[]) {
                    if (row.HasExecutiveSession) {
                        execMeetingIds.add(row.MeetingID.toLowerCase());
                    }
                }
            }
            executiveSessionCount = execMeetingIds.size;

            const upcomingMeetings: MeetingRow[] = [];
            for (const mRes of mtgResults) {
                if (!mRes.Success) continue;
                for (const m of (mRes.Results ?? []) as MeetingRow[]) {
                    upcomingMeetings.push(m);
                }
            }
            upcomingMeetings.sort((a, b) => new Date(a.StartsAt).getTime() - new Date(b.StartsAt).getTime());

            const visibleUpcoming = hasSharedViewer
                ? upcomingMeetings.filter((m) => !execMeetingIds.has(m.ID.toLowerCase()))
                : upcomingMeetings;
            nextMeeting = visibleUpcoming[0] ?? null;
        }

        const instructions: string[] = [
            `This space is the "${ctx.space.Name}" committee space governed by formal committee rules of order.`,
            currentTerm
                ? `Current active term: ${currentTerm.Name}.`
                : 'No active term is currently open for this committee.',
            `Active members: ${roster.length} (${votingCount} voting; quorum requires ${quorumRequired}).`,
        ];

        if (nextMeeting) {
            instructions.push(`Next scheduled meeting: "${nextMeeting.Name}" at ${nextMeeting.StartsAt}.`);
        }

        if (hasSharedViewer) {
            instructions.push(
                'Shared-band committee participants are present. Strictly redact officer-only deliberations, executive-session meetings/agendas, and private succession notes.'
            );
            return {
                instructions,
                contextData: {
                    committeeId: ctx.space.ID,
                    committeeName: ctx.space.Name,
                    currentTerm: currentTerm?.Name ?? null,
                    memberCount: roster.length,
                    votingMemberCount: votingCount,
                    quorumRequired,
                    roster: roster.map((r) => ({ name: r.Person, role: r.Role })),
                    nextMeeting: nextMeeting
                        ? { id: nextMeeting.ID, name: nextMeeting.Name, startedAt: nextMeeting.StartsAt }
                        : null,
                    redactedForSharedBand: true,
                },
            };
        }

        const officerCount = roster.filter((r) => Boolean(rolesById.get((r.RoleID ?? '').toLowerCase())?.IsOfficer)).length;
        instructions.push(`Officer-only (Team band) context: ${officerCount} officer(s); ${executiveSessionCount} meeting(s) flagged with executive sessions.`);

        return {
            instructions,
            contextData: {
                committeeId: ctx.space.ID,
                committeeName: ctx.space.Name,
                currentTerm: currentTerm?.Name ?? null,
                memberCount: roster.length,
                votingMemberCount: votingCount,
                officerCount,
                executiveSessionCount,
                quorumRequired,
                roster: roster.map((r) => ({
                    name: r.Person,
                    role: r.Role,
                    isOfficer: Boolean(rolesById.get((r.RoleID ?? '').toLowerCase())?.IsOfficer),
                })),
                nextMeeting: nextMeeting
                    ? { id: nextMeeting.ID, name: nextMeeting.Name, startedAt: nextMeeting.StartsAt }
                    : null,
                redactedForSharedBand: false,
            },
        };
    }

    /**
     * Resolves the Collaboration SpaceRoleType string for regular non-officer members so that
     * their seat lands in the Shared band (CanSeeTeamBand = false).
     * Prefers 'Member' when 'member' has CanSeeTeamBand=false (e.g. test/custom configs),
     * otherwise uses Collaboration's canonical Shared-band contributor role 'client-member'.
     */
    private resolveSharedMemberRoleTypeName(): string {
        const memberRole = CollaborationEngine.Instance.SpaceRoleTypeByCode('member');
        if (memberRole && !memberRole.CanSeeTeamBand) {
            return memberRole.Name;
        }
        const sharedMemberRole = CollaborationEngine.Instance.SpaceRoleTypeByCode('client-member');
        if (sharedMemberRole && !sharedMemberRole.CanSeeTeamBand) {
            return sharedMemberRole.Code;
        }
        return 'Member';
    }

    private async resolvePersonIdForMember(ctx: MemberChangeContext, view: RunView): Promise<string | null> {
        if (ctx.member.PersonID && GUID_PATTERN.test(ctx.member.PersonID)) {
            return ctx.member.PersonID;
        }
        if (!ctx.member.UserID || !GUID_PATTERN.test(ctx.member.UserID)) {
            return null;
        }

        const md = ctx.provider as IMetadataProvider;
        try {
            const userEntity = await md.GetEntityObject<MJUserEntity>('MJ: Users', ctx.actingUser);
            if (await userEntity.Load(ctx.member.UserID)) {
                const resolved = await ResolvePersonIDForUser(
                    userEntity,
                    md,
                    ctx.actingUser
                );
                if (resolved) return resolved;
            }
        } catch {
            // Fall back to direct People lookup when MJ: Users is unavailable
        }

        const peopleRes = await view.RunView<LinkedUserRow>(
            {
                EntityName: 'MJ_BizApps_Common: People',
                ExtraFilter: `LinkedUserID = '${ctx.member.UserID}'`,
                Fields: ['ID'],
                MaxRows: 1,
                ResultType: 'simple',
            },
            ctx.actingUser
        );
        return peopleRes.Success ? peopleRes.Results?.[0]?.ID ?? null : null;
    }
}
