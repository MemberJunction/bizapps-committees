/**
 * TermSpaceServerDriver
 * Server driver for the 'committee-term' SpaceType (C4 rebuild on Collaboration).
 */
import { RegisterClass } from '@memberjunction/global';
import { type IMetadataProvider, RunView } from '@memberjunction/core';
import type { EffectiveSpaceRules } from '@mj-biz-apps/collaboration-core';
import {
    CommitteeEntityCustom,
    TermEntityCustom,
    type mjBizAppsCommitteesTermEntity,
} from '@mj-biz-apps/committees-entities';
import { CommitteesLookupEngine } from '@mj-biz-apps/committees-core';
import {
    BaseSpaceTypeServerDriver,
    type AgentContextParams,
    type AgentContextResult,
    type ChatChangeContext,
    type ChildSpaceChangeContext,
    type DriverBaseContext,
    type DriverValidationResult,
    type MessageValidationContext,
    type SpaceChangeContext,
} from '@mj-biz-apps/collaboration-core-entities-server';
import {
    applyReadOnlyChatRules,
    FindOpenLinkedElectionsForCommittee,
    GUID_PATTERN,
    hasSharedViewerBand,
    MAX_CONTEXT_ROWS,
    ResolveEffectiveCommitteeReadOnlyState,
} from './committee-driver-helpers.js';

interface TermRosterRow {
    Person: string;
    Role: string;
    RoleID: string;
}

@RegisterClass(BaseSpaceTypeServerDriver, 'TermSpaceServerDriver')
@RegisterClass(BaseSpaceTypeServerDriver, 'committee-term')
export class TermSpaceServerDriver extends BaseSpaceTypeServerDriver {
    /**
     * Narrows interactive chat rules to read-only when this Term is Completed/Closed
     * or when any ancestor Committee space is Dissolved/Closed.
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
     * Blocks creating/modifying chats when the Term is Completed or parent Committee is Dissolved.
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
                message: `Committee Term space is read-only (${state.reason ?? 'completed or dissolved'}).`,
            };
        }
        return { ok: true };
    }

    /**
     * Blocks posting new messages when the Term is Completed or parent Committee is Dissolved.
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
                message: `Committee Term space is read-only and cannot accept messages (${state.reason ?? 'completed or dissolved'}).`,
            };
        }
        return { ok: true };
    }

    /**
     * Validates changes to a Committee Term space:
     * - Refuses deleting an open term (ClosedAt must be set first).
     * - A Term space must always belong to a parent Committee space (ParentID is required).
     * - A Term space always inherits membership from its parent Committee.
     * - Syncs Term.Status === 'Completed' -> Space.ClosedAt.
     * - Refuses completing/closing a Term while any linked MJ_BizApps_Voting: Elections record
     *   on the parent committee is still Open.
     */
    public override async ValidateSpaceChange(ctx: SpaceChangeContext): Promise<DriverValidationResult> {
        if (ctx.kind === 'Delete' && ctx.space.ClosedAt == null) {
            return {
                ok: false,
                message: 'Cannot delete an open Committee Term space. Complete or close it first.',
            };
        }

        if (ctx.kind === 'Create' || ctx.kind === 'Move' || ctx.kind === 'Update') {
            if (!ctx.space.ParentID) {
                return {
                    ok: false,
                    message: 'A Committee Term space must have a parent Committee space (ParentID is required).',
                    field: 'ParentID',
                };
            }
            if (!ctx.space.InheritsMembership) {
                ctx.space.InheritsMembership = true;
            }
        }

        const leaf = ctx.space.LeafEntity as mjBizAppsCommitteesTermEntity | null;
        if (leaf && ctx.kind !== 'Create' && leaf.Status === 'Completed' && ctx.space.ClosedAt == null) {
            ctx.space.ClosedAt = new Date();
        }

        const wasAlreadyCompleted =
            ctx.oldValues?.['Status'] === 'Completed' || ctx.oldValues?.['ClosedAt'] != null;
        const isClosingOrCompleting =
            ctx.kind === 'Close' ||
            (!wasAlreadyCompleted &&
                (leaf?.Status === 'Completed' || (ctx.kind !== 'Create' && ctx.space.ClosedAt != null)));

        if (isClosingOrCompleting && ctx.space.ParentID && GUID_PATTERN.test(ctx.space.ParentID)) {
            const check = await FindOpenLinkedElectionsForCommittee(
                ctx.space.ParentID,
                ctx.provider as IMetadataProvider,
                ctx.actingUser
            );
            if (check.error) {
                return { ok: false, message: check.error };
            }
            if (check.openElections.length > 0) {
                return {
                    ok: false,
                    message: `Cannot complete or close a Committee Term while linked voting election "${check.openElections[0].Name}" is still Open.`,
                };
            }
        }

        return { ok: true };
    }

    /**
     * Term spaces are leaf spaces under a Committee and may not contain child spaces.
     */
    public override ValidateChildSpaceChange(ctx: ChildSpaceChangeContext): DriverValidationResult {
        if (
            ctx.kind === 'CreateChild' ||
            ctx.kind === 'MoveChildIn' ||
            ctx.kind === 'ReopenChild'
        ) {
            return {
                ok: false,
                message: 'Committee Term spaces cannot have child spaces.',
            };
        }
        return { ok: true };
    }

    /**
     * Builds band-aware agent context for a Committee Term space.
     * Redacts officer-only and succession details when Shared viewers are present.
     */
    public override async BuildAgentContext(ctx: AgentContextParams): Promise<AgentContextResult> {
        const md = ctx.provider as IMetadataProvider;
        let roster: TermRosterRow[] = [];

        if (GUID_PATTERN.test(ctx.space.ID)) {
            await CommitteesLookupEngine.Instance.Config(false, ctx.actingUser, md);
            const view = RunView.FromMetadataProvider(md);
            const memRes = await view.RunView<TermRosterRow>(
                {
                    EntityName: 'Committees: Memberships',
                    ExtraFilter: `TermID = '${ctx.space.ID}' AND Status = 'Active'`,
                    Fields: ['Person', 'Role', 'RoleID'],
                    MaxRows: MAX_CONTEXT_ROWS,
                    ResultType: 'simple',
                },
                ctx.actingUser
            );
            if (memRes.Success) {
                roster = memRes.Results ?? [];
            }
        }

        const hasSharedViewer = hasSharedViewerBand(ctx.viewerBands);
        const rolesById = new Map(
            CommitteesLookupEngine.Instance.Roles.map((r) => [r.ID.toLowerCase(), r])
        );
        const officerCount = roster.filter((r) => Boolean(rolesById.get((r.RoleID ?? '').toLowerCase())?.IsOfficer)).length;

        const instructions = [
            `This space is the "${ctx.space.Name}" term space (${roster.length} active membership(s)).`,
        ];

        if (hasSharedViewer) {
            instructions.push(
                'Shared-band committee participants are present. Strictly redact officer-only deliberations and private renewal/succession notes.'
            );
            return {
                instructions,
                contextData: {
                    termId: ctx.space.ID,
                    termName: ctx.space.Name,
                    committeeId: ctx.space.ParentID ?? null,
                    startedAt: ctx.space.StartedAt?.toISOString() ?? null,
                    plannedCloseAt: ctx.space.PlannedCloseAt?.toISOString() ?? null,
                    closedAt: ctx.space.ClosedAt?.toISOString() ?? null,
                    memberCount: roster.length,
                    redactedForSharedBand: true,
                },
            };
        }

        return {
            instructions,
            contextData: {
                termId: ctx.space.ID,
                termName: ctx.space.Name,
                committeeId: ctx.space.ParentID ?? null,
                startedAt: ctx.space.StartedAt?.toISOString() ?? null,
                plannedCloseAt: ctx.space.PlannedCloseAt?.toISOString() ?? null,
                closedAt: ctx.space.ClosedAt?.toISOString() ?? null,
                memberCount: roster.length,
                officerCount,
                redactedForSharedBand: false,
            },
        };
    }
}
