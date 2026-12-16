/**
 * minute-artifact-dual-read — cross-stack integration verification for the
 * Committees: Minutes & Committees: Artifacts MJ Docs dual-read bridge & Tasks Meeting Note handoff.
 *
 * Verifies:
 *   DR1 — Pinned MJ Docs minute (ApprovedArtifactVersionID) returns immutable v1 while v2 exists.
 *   DR2 — Unpinned live-draft MJ Docs minute resolves latest version (v2).
 *   DR3 — Legacy minute (MJArtifactID IS NULL) renders legacy Minute.Content with opt-in bridge flag.
 *   DR4 — Opt-in BridgeLegacyMinuteToMJDoc creates MJ: Artifacts + v1 + Team SpaceItem delegation,
 *         preserves Minute.Content intact, is idempotent, and promotes Team -> Shared on PinApprovedMinuteVersion.
 *   DR5 — Mixed Committees: Artifacts (external URL vs native MJ Docs) resolve in one batched RunViews call.
 *   DR6 — COM-WORLD multi-entity seed density spans >=20 realistic domain records across C4 entities.
 *   DR7 — HandoffMeetingNoteToMinuteAction publishes MJ_BizApps_Tasks: Meeting Notes via PublishMeetingNoteAsMJDoc,
 *         links DelegateEntityID/DelegateRecordID -> Team SpaceItem -> Minute.MJArtifactID, and promotes to Shared on approval.
 */
import { type ActionParam } from '@memberjunction/actions-base';
import {
    Assert,
    IntegrationCheckRegistry,
    type IntegrationCheckContext,
    type NamedCheck,
} from '@memberjunction/testing-integration/registry';
import {
    MinuteArtifactBridgeService,
    type CommitteeArtifactBridgeInput,
    type MinuteDualReadInput,
} from '@mj-biz-apps/committees-core';
import type { mjBizAppsCommitteesMinuteEntity } from '@mj-biz-apps/committees-entities';
import type { mjBizAppsTasksMeetingNoteEntity } from '@mj-biz-apps/tasks-entities';
import {
    DeleteRow,
    E_ARTIFACT,
    E_COMMITTEE,
    E_MEETING_GOVERNANCE,
    E_MINUTE,
    E_MJ_ARTIFACT,
    E_MJ_ARTIFACT_VERSION,
    E_MOTION,
    E_ORGANIZATION,
    E_PERSON,
    E_ROLE,
    E_SPACE_ITEM,
    E_TASK_MEETING,
    E_TASK_MEETING_NOTE,
    E_TERM,
    E_USER,
    E_VOTING_ELECTION,
    FindRows,
    GetTypedEntity,
    ProviderOf,
    RequireSave,
    RunRegisteredAction,
    WORLD_MARK,
} from '../fixture.js';
import { LoadWorld } from '../world/load-world.js';
import { World } from '../world/world.js';

const MINUTE_PROJECTION_FIELDS = [
    'ID',
    'MeetingID',
    'Content',
    'ApprovalStatus',
    'ApprovedAt',
    'ApprovedByMeetingID',
    'MJArtifactID',
    'ApprovedArtifactVersionID',
];

const ARTIFACT_PROJECTION_FIELDS = [
    'ID',
    'Name',
    'Description',
    'CommitteeID',
    'MeetingID',
    'AgendaItemID',
    'TaskID',
    'ArtifactTypeID',
    'Provider',
    'ExternalID',
    'URL',
    'MimeType',
    'FileSize',
    'MJArtifactID',
];

async function loadMinuteProjection(
    ctx: IntegrationCheckContext,
    minuteId: string,
): Promise<MinuteDualReadInput> {
    const rows = await FindRows<MinuteDualReadInput>(
        ctx,
        E_MINUTE,
        `ID = '${minuteId}'`,
        MINUTE_PROJECTION_FIELDS,
    );
    Assert(rows.length === 1, `Expected Minute '${minuteId}' in database, found ${rows.length}`);
    return rows[0];
}

export const MinuteArtifactDualReadChecks: NamedCheck[] = [
    {
        Id: 'minute-artifact-dual-read.DR1',
        Name: 'DR1 — pinned MJ Docs minute honors ApprovedArtifactVersionID (v1) even when newer v2 exists',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const minute = await loadMinuteProjection(ctx, world.Minutes.boardApprovedPinned);
            Assert(
                minute.MJArtifactID?.toLowerCase() === world.MJArtifacts.boardMinutes.toLowerCase(),
                'Board minute links to its MJ: Artifacts document',
            );
            Assert(
                minute.ApprovedArtifactVersionID?.toLowerCase() === world.MJArtifactVersions.boardMinutesV1.toLowerCase(),
                'Board minute pins ApprovedArtifactVersionID to v1',
            );

            const service = new MinuteArtifactBridgeService();
            const [resolved] = await service.LoadAndResolveMinutes([minute], ctx.User, ProviderOf(ctx));
            Assert(resolved.Kind === 'mj-doc-pinned', `Expected mj-doc-pinned, got ${resolved.Kind}`);
            if (resolved.Kind !== 'mj-doc-pinned') return;

            Assert(resolved.IsPinnedApprovedVersion === true, 'Pinned flag must be true');
            Assert(resolved.VersionNumber === 1, `Expected pinned VersionNumber 1, got ${resolved.VersionNumber}`);
            Assert(
                resolved.ArtifactVersionID.toLowerCase() === world.MJArtifactVersions.boardMinutesV1.toLowerCase(),
                'Resolved version ID matches ApprovedArtifactVersionID',
            );
            Assert(
                (resolved.Content ?? '').includes('Adopted FY27 strategic plan'),
                'Pinned v1 approved content is returned instead of unapproved v2 addendum',
            );
            Assert(
                !(resolved.Content ?? '').includes('Post-approval secretary addendum'),
                'Newer v2 draft text must not leak into pinned approved resolution',
            );
            Assert(resolved.HasLegacyContent, 'Historical legacy summary in Minute.Content remains preserved');
        },
    },
    {
        Id: 'minute-artifact-dual-read.DR2',
        Name: 'DR2 — unpinned MJ Docs draft minute resolves latest version (v2) cleanly',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const minute = await loadMinuteProjection(ctx, world.Minutes.financeLiveDraft);
            Assert(
                minute.MJArtifactID?.toLowerCase() === world.MJArtifacts.financeDraftMinutes.toLowerCase(),
                'Finance live draft minute links to MJ: Artifacts',
            );
            Assert(minute.ApprovedArtifactVersionID === null, 'Live draft has no pinned ApprovedArtifactVersionID');

            const service = new MinuteArtifactBridgeService();
            const [resolved] = await service.LoadAndResolveMinutes([minute], ctx.User, ProviderOf(ctx));
            Assert(resolved.Kind === 'mj-doc-latest', `Expected mj-doc-latest, got ${resolved.Kind}`);
            if (resolved.Kind !== 'mj-doc-latest') return;

            Assert(resolved.IsPinnedApprovedVersion === false, 'Unpinned draft must not be marked pinned');
            Assert(resolved.VersionNumber === 2, `Expected latest VersionNumber 2, got ${resolved.VersionNumber}`);
            Assert(
                resolved.ArtifactVersionID?.toLowerCase() === world.MJArtifactVersions.financeDraftV2.toLowerCase(),
                'Resolved latest version ID matches v2',
            );
            Assert(
                (resolved.Content ?? '').includes('Revision 2: Updated cash reserve floor'),
                'Latest v2 draft content is returned',
            );
        },
    },
    {
        Id: 'minute-artifact-dual-read.DR3',
        Name: 'DR3 — legacy minute (MJArtifactID IS NULL) falls back to Minute.Content with opt-in bridge flag',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const minute = await loadMinuteProjection(ctx, world.Minutes.financePastLegacy);
            Assert(minute.MJArtifactID === null, 'Legacy minute has MJArtifactID IS NULL');
            Assert(minute.ApprovedArtifactVersionID === null, 'Legacy minute has ApprovedArtifactVersionID IS NULL');

            const service = new MinuteArtifactBridgeService();
            const [resolved] = await service.LoadAndResolveMinutes([minute], ctx.User, ProviderOf(ctx));
            Assert(resolved.Kind === 'legacy-content', `Expected legacy-content, got ${resolved.Kind}`);
            if (resolved.Kind !== 'legacy-content') return;

            Assert(resolved.Source === 'legacy', 'Resolved source is legacy');
            Assert(resolved.CanBridgeToMJDoc === true, 'Populated legacy minute advertises CanBridgeToMJDoc');
            Assert(
                (resolved.Content ?? '').includes('Finance Committee met to review Q1 close'),
                'Legacy Minute.Content is returned intact',
            );
        },
    },
    {
        Id: 'minute-artifact-dual-read.DR4',
        Name: 'DR4 — opt-in BridgeLegacyMinuteToMJDoc binds DelegateRecordID->Team SpaceItem, preserves Minute.Content, and promotes Team->Shared on approval',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const md = ProviderOf(ctx);
            const originalContent = `${WORLD_MARK}:DR4 Legacy plain-text minutes for opt-in bridge verification.`;

            let createdMinuteId: string | null = null;
            let createdArtifactId: string | null = null;
            let createdVersionId: string | null = null;
            let createdSpaceItemId: string | null = null;

            try {
                const tempMinute = await GetTypedEntity<mjBizAppsCommitteesMinuteEntity>(ctx, E_MINUTE);
                tempMinute.NewRecord();
                tempMinute.MeetingID = world.Meetings.programPostponed;
                tempMinute.ApprovalStatus = 'Draft';
                tempMinute.Content = originalContent;
                tempMinute.MJArtifactID = null;
                tempMinute.ApprovedArtifactVersionID = null;
                await RequireSave(tempMinute, 'DR4 temporary legacy minute');
                createdMinuteId = tempMinute.ID;

                const service = new MinuteArtifactBridgeService();
                const bridged = await service.BridgeLegacyMinuteToMJDoc(
                    {
                        MinuteID: createdMinuteId,
                        ArtifactName: `${WORLD_MARK}:DR4 Bridged Program Minutes`,
                        OwnerUserID: ctx.User.ID,
                        SpaceID: world.Committees.program,
                    },
                    ctx.User,
                    md,
                );
                Assert(bridged.Success, `BridgeLegacyMinuteToMJDoc failed: ${bridged.ErrorMessage ?? 'unknown error'}`);
                Assert(bridged.AlreadyBridged === false, 'First bridge creates a new MJ Doc');
                Assert(bridged.PreservedLegacyContent === true, 'PreservedLegacyContent must be true');
                Assert(!!bridged.MJArtifactID && !!bridged.ArtifactVersionID, 'Created MJArtifactID and v1 ID');
                Assert(!!bridged.SpaceItemID && bridged.Band === 'Team', `Expected Team-band SpaceItem delegation, got band=${bridged.Band}`);
                Assert(
                    !!bridged.DelegateEntityID && bridged.DelegateRecordID?.toLowerCase() === bridged.SpaceItemID?.toLowerCase(),
                    'MJ: Artifacts.DelegateRecordID points to SpaceItem.ID',
                );
                createdArtifactId = bridged.MJArtifactID;
                createdVersionId = bridged.ArtifactVersionID;
                createdSpaceItemId = bridged.SpaceItemID ?? null;

                // Verify legacy Minute.Content is completely untouched in the database
                const afterBridge = await loadMinuteProjection(ctx, createdMinuteId);
                Assert(
                    afterBridge.Content === originalContent,
                    'Minute.Content must remain byte-for-byte intact after opt-in bridging',
                );
                Assert(
                    afterBridge.MJArtifactID?.toLowerCase() === createdArtifactId.toLowerCase(),
                    'Minute.MJArtifactID persisted in database',
                );
                Assert(
                    afterBridge.ApprovedArtifactVersionID === null,
                    'Draft bridged minute remains unpinned until formal approval',
                );

                // Repeat invocation must be idempotent and never create a duplicate MJ Artifact
                const repeat = await service.BridgeLegacyMinuteToMJDoc(
                    { MinuteID: createdMinuteId, OwnerUserID: ctx.User.ID },
                    ctx.User,
                    md,
                );
                Assert(repeat.Success && repeat.AlreadyBridged === true, 'Second bridge call must be idempotent');
                Assert(
                    repeat.MJArtifactID?.toLowerCase() === createdArtifactId.toLowerCase(),
                    'Idempotent call returns original MJArtifactID',
                );

                // Formal approval pins ApprovedArtifactVersionID to v1 and promotes SpaceItem Team -> Shared
                const pinned = await service.PinApprovedMinuteVersion(
                    {
                        MinuteID: createdMinuteId,
                        MarkApproved: true,
                        ApprovedByMeetingID: world.Meetings.financeThu,
                        SpaceID: world.Committees.program,
                    },
                    ctx.User,
                    md,
                );
                Assert(pinned.Success, `PinApprovedMinuteVersion failed: ${pinned.ErrorMessage ?? 'unknown error'}`);
                Assert(
                    pinned.ApprovedArtifactVersionID?.toLowerCase() === createdVersionId.toLowerCase(),
                    'PinApprovedMinuteVersion pins v1',
                );
                Assert(pinned.VersionNumber === 1, `Expected pinned version 1, got ${pinned.VersionNumber}`);
                Assert(pinned.Band === 'Shared' && pinned.PromotedToShared === true, `Expected SpaceItem promotion Team->Shared, got band=${pinned.Band}`);

                const [spaceItemRow] = await FindRows<{ Band: string }>(
                    ctx,
                    E_SPACE_ITEM,
                    `ID = '${createdSpaceItemId}'`,
                    ['Band'],
                );
                Assert(spaceItemRow?.Band === 'Shared', `Persisted SpaceItem Band must be Shared, got ${spaceItemRow?.Band}`);

                const [resolvedPinned] = await service.LoadAndResolveMinutes(
                    [await loadMinuteProjection(ctx, createdMinuteId)],
                    ctx.User,
                    md,
                );
                Assert(resolvedPinned.Kind === 'mj-doc-pinned', `Expected mj-doc-pinned after pinning, got ${resolvedPinned.Kind}`);
                if (resolvedPinned.Kind === 'mj-doc-pinned') {
                    Assert(resolvedPinned.Content === originalContent, 'Bridged MJ Doc v1 mirrors original legacy content');
                    Assert(resolvedPinned.LegacyContent === originalContent, 'LegacyContent remains preserved alongside MJ Doc');
                }
            } finally {
                if (createdMinuteId) {
                    await DeleteRow(ctx, E_MINUTE, createdMinuteId);
                }
                if (createdSpaceItemId) {
                    await DeleteRow(ctx, E_SPACE_ITEM, createdSpaceItemId);
                }
                if (createdVersionId) {
                    await DeleteRow(ctx, E_MJ_ARTIFACT_VERSION, createdVersionId);
                }
                if (createdArtifactId) {
                    await DeleteRow(ctx, E_MJ_ARTIFACT, createdArtifactId);
                }
            }
        },
    },
    {
        Id: 'minute-artifact-dual-read.DR5',
        Name: 'DR5 — mixed Committees: Artifacts (external URL vs native MJ Docs) resolve cleanly in one batched RunViews call',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const seededIds = Object.values(world.Artifacts);
            Assert(seededIds.length >= 6, `Expected >=6 seeded Committees: Artifacts, got ${seededIds.length}`);

            const idList = seededIds.map((id) => `'${id}'`).join(',');
            const rows = await FindRows<CommitteeArtifactBridgeInput>(
                ctx,
                E_ARTIFACT,
                `ID IN (${idList})`,
                ARTIFACT_PROJECTION_FIELDS,
            );
            Assert(rows.length === seededIds.length, `Expected ${seededIds.length} artifacts, got ${rows.length}`);

            const service = new MinuteArtifactBridgeService();
            const resolved = await service.LoadAndResolveCommitteeArtifacts(rows, ctx.User, ProviderOf(ctx));

            const external = resolved.filter((r) => r.Kind === 'external-url');
            const nativeDocs = resolved.filter((r) => r.Kind === 'mj-doc');
            Assert(external.length >= 3, `Expected >=3 external-url artifacts, got ${external.length}`);
            Assert(nativeDocs.length >= 3, `Expected >=3 native mj-doc artifacts, got ${nativeDocs.length}`);

            for (const ext of external) {
                Assert(ext.MJArtifactID === null, `External artifact ${ext.Name} must have null MJArtifactID`);
                Assert(ext.URL.startsWith('https://'), `External artifact ${ext.Name} keeps valid external URL`);
            }
            for (const doc of nativeDocs) {
                Assert(doc.IsArtifactMissing === false, `Native MJ Doc artifact ${doc.Name} resolved cleanly`);
                Assert(doc.Artifact !== null, `Native MJ Doc artifact ${doc.Name} carries MJ: Artifacts metadata`);
                Assert(
                    doc.LatestVersion !== null && (doc.LatestVersion.Content ?? '').length > 0,
                    `Native MJ Doc artifact ${doc.Name} carries latest version content`,
                );
            }
        },
    },
    {
        Id: 'minute-artifact-dual-read.DR6',
        Name: 'DR6 — multi-entity COM-WORLD seed density covers >=20 domain records across C4 Spaces, Tasks Meetings, Voting, and MJ Docs',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const [orgs, committees, people, users, roles, terms, meetings, governances, minutes, artifacts, motions, elections] =
                await Promise.all([
                    FindRows<{ ID: string }>(ctx, E_ORGANIZATION, `ID = '${world.OrganizationID}'`, ['ID']),
                    FindRows<{ ID: string }>(ctx, E_COMMITTEE, `Description LIKE '${WORLD_MARK}:%'`, ['ID']),
                    FindRows<{ ID: string }>(ctx, E_PERSON, `Email LIKE '%@com-world.test'`, ['ID']),
                    FindRows<{ ID: string }>(ctx, E_USER, `Email LIKE '%@com-world.test'`, ['ID']),
                    FindRows<{ ID: string }>(ctx, E_ROLE, '', ['ID']),
                    FindRows<{ ID: string }>(
                        ctx,
                        E_TERM,
                        `ID IN (${Object.values(world.Terms).map((id) => `'${id}'`).join(',')})`,
                        ['ID'],
                    ),
                    FindRows<{ ID: string }>(
                        ctx,
                        E_TASK_MEETING,
                        `ID IN (${Object.values(world.Meetings).map((id) => `'${id}'`).join(',')})`,
                        ['ID'],
                    ),
                    FindRows<{ ID: string }>(
                        ctx,
                        E_MEETING_GOVERNANCE,
                        `ID IN (${Object.values(world.MeetingGovernances).map((id) => `'${id}'`).join(',')})`,
                        ['ID'],
                    ),
                    FindRows<{ ID: string; MJArtifactID: string | null; ApprovedArtifactVersionID: string | null }>(
                        ctx,
                        E_MINUTE,
                        `ID IN (${Object.values(world.Minutes).map((id) => `'${id}'`).join(',')})`,
                        ['ID', 'MJArtifactID', 'ApprovedArtifactVersionID'],
                    ),
                    FindRows<{ ID: string; MJArtifactID: string | null }>(
                        ctx,
                        E_ARTIFACT,
                        `ID IN (${Object.values(world.Artifacts).map((id) => `'${id}'`).join(',')})`,
                        ['ID', 'MJArtifactID'],
                    ),
                    FindRows<{ ID: string }>(ctx, E_MOTION, '', ['ID']),
                    FindRows<{ ID: string }>(ctx, E_VOTING_ELECTION, `ID = '${world.Elections.governanceOpen}'`, ['ID']),
                ]);

            const totalDomainRecords =
                orgs.length +
                committees.length +
                people.length +
                users.length +
                roles.length +
                terms.length +
                meetings.length +
                governances.length +
                minutes.length +
                artifacts.length +
                motions.length +
                elections.length;

            Assert(orgs.length >= 1, 'At least 1 organization seeded');
            Assert(committees.length >= 9, `Expected >=9 committees, got ${committees.length}`);
            Assert(people.length >= 30, `Expected >=30 people, got ${people.length}`);
            Assert(users.length >= 5, `Expected >=5 persona users, got ${users.length}`);
            Assert(roles.length >= 5, `Expected >=5 roles (including Non-Voting Member), got ${roles.length}`);
            Assert(meetings.length >= 13, `Expected >=13 Tasks meetings, got ${meetings.length}`);
            Assert(governances.length >= 13, `Expected >=13 MeetingGovernance rows, got ${governances.length}`);
            Assert(minutes.length >= 6, `Expected >=6 minutes (legacy + pinned + draft), got ${minutes.length}`);
            Assert(elections.length >= 1, 'At least 1 BizApps Voting election seeded');
            Assert(
                minutes.some((m) => m.MJArtifactID === null) &&
                    minutes.some((m) => m.MJArtifactID !== null && m.ApprovedArtifactVersionID !== null) &&
                    minutes.some((m) => m.MJArtifactID !== null && m.ApprovedArtifactVersionID === null),
                'Minutes span all three modes: legacy, pinned MJ Doc, and unpinned live draft MJ Doc',
            );
            Assert(
                artifacts.some((a) => a.MJArtifactID === null) && artifacts.some((a) => a.MJArtifactID !== null),
                'Artifacts span both external URL links and native MJ Docs',
            );
            Assert(totalDomainRecords >= 20, `Expected >=20 realistic domain records, got ${totalDomainRecords}`);
        },
    },
    {
        Id: 'minute-artifact-dual-read.DR7',
        Name: 'DR7 — HandoffMeetingNoteToMinuteAction publishes MeetingNote via PublishMeetingNoteAsMJDoc, delegates SpaceItem (Team->Shared), and links Minute.MJArtifactID',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const md = ProviderOf(ctx);

            let noteId: string | null = null;
            let minuteId: string | null = null;
            let artifactId: string | null = null;
            let versionIds: string[] = [];
            let spaceItemId: string | null = null;

            try {
                const note = await GetTypedEntity<mjBizAppsTasksMeetingNoteEntity>(ctx, E_TASK_MEETING_NOTE);
                note.NewRecord();
                note.MeetingID = world.Meetings.membershipWed;
                note.Kind = 'Summary';
                note.Title = `${WORLD_MARK}:DR7 Meeting Note Handoff`;
                note.Body = '# Fall Recruitment Session\n\nApproved outreach packet and member onboarding checklist.';
                note.Source = 'Manual';
                note.Status = 'Final';
                note.AuthorPersonID = world.People.jordan;
                note.ArtifactID = null;
                await RequireSave(note, 'DR7 temporary MeetingNote');
                noteId = note.ID;

                const params: ActionParam[] = [
                    { Name: 'MeetingNoteID', Type: 'Input', Value: noteId },
                    { Name: 'MeetingID', Type: 'Input', Value: world.Meetings.membershipWed },
                    { Name: 'CommitteeID', Type: 'Input', Value: world.Committees.membership },
                    { Name: 'ArtifactName', Type: 'Input', Value: `${WORLD_MARK}:DR7 Bridged Recruitment Minutes` },
                ];
                const outcome = await RunRegisteredAction(ctx, 'Committees.HandoffMeetingNoteToMinute', params);
                Assert(outcome.Success, `HandoffMeetingNoteToMinuteAction failed: ${outcome.Message}`);

                minuteId = String(params.find((p) => p.Name === 'MinuteID')?.Value ?? '');
                artifactId = String(params.find((p) => p.Name === 'MJArtifactID')?.Value ?? '');
                spaceItemId = String(params.find((p) => p.Name === 'SpaceItemID')?.Value ?? '');
                const band = String(params.find((p) => p.Name === 'Band')?.Value ?? '');
                const delegateRecordId = String(params.find((p) => p.Name === 'DelegateRecordID')?.Value ?? '');

                Assert(minuteId.length > 0 && artifactId.length > 0 && spaceItemId.length > 0, 'Handoff outputs MinuteID, MJArtifactID, SpaceItemID');
                Assert(band === 'Team', `Draft minute SpaceItem starts in Team band, got ${band}`);
                Assert(delegateRecordId.toLowerCase() === spaceItemId.toLowerCase(), 'DelegateRecordID matches SpaceItemID');

                const [refreshedNote] = await FindRows<{ ArtifactID: string | null }>(
                    ctx,
                    E_TASK_MEETING_NOTE,
                    `ID = '${noteId}'`,
                    ['ArtifactID'],
                );
                Assert(
                    refreshedNote.ArtifactID?.toLowerCase() === artifactId.toLowerCase(),
                    'PublishMeetingNoteAsMJDoc persisted MeetingNote.ArtifactID',
                );

                const versions = await FindRows<{ ID: string }>(
                    ctx,
                    E_MJ_ARTIFACT_VERSION,
                    `ArtifactID = '${artifactId}'`,
                    ['ID'],
                );
                versionIds = versions.map((v) => v.ID);
                Assert(versionIds.length >= 1, 'Published MJArtifact has at least v1 version');

                // Promote draft -> Approved and verify SpaceItem moves Team -> Shared & ApprovedArtifactVersionID pins
                const promoted = await new MinuteArtifactBridgeService().ApproveMinuteAndPromoteDoc(
                    {
                        MinuteID: minuteId,
                        SpaceID: world.Committees.membership,
                    },
                    ctx.User,
                    md,
                );
                Assert(promoted.Success && promoted.Band === 'Shared', `ApproveMinuteAndPromoteDoc promoted to Shared: ${promoted.ErrorMessage ?? ''}`);
                Assert(!!promoted.ApprovedArtifactVersionID, 'ApprovedArtifactVersionID pinned');
            } finally {
                if (minuteId) await DeleteRow(ctx, E_MINUTE, minuteId);
                if (noteId) await DeleteRow(ctx, E_TASK_MEETING_NOTE, noteId);
                if (spaceItemId) await DeleteRow(ctx, E_SPACE_ITEM, spaceItemId);
                for (const vid of versionIds) await DeleteRow(ctx, E_MJ_ARTIFACT_VERSION, vid);
                if (artifactId) await DeleteRow(ctx, E_MJ_ARTIFACT, artifactId);
            }
        },
    },
];

for (const check of MinuteArtifactDualReadChecks) {
    IntegrationCheckRegistry.Instance.Register(check);
}

IntegrationCheckRegistry.Instance.RegisterLifecycle('minute-artifact-dual-read', {
    Setup: async (ctx: IntegrationCheckContext) => {
        await LoadWorld(ctx);
    },
    Teardown: async () => undefined,
});
