import {
    DEFAULT_COLLABORATION_SETTINGS,
    DEFAULT_SPACE_RULES,
    ResolveSpaceConfiguration,
    type EffectiveSpaceRules,
} from '@mj-biz-apps/collaboration-core';
import {
    CollaborationEngine,
    type DriverBaseContext,
} from '@mj-biz-apps/collaboration-core-entities-server';
import type { mjBizAppsCollaborationSpaceEntity } from '@mj-biz-apps/collaboration-entities';
import { Assert, type IntegrationCheckContext } from '@memberjunction/testing-integration/registry';
import { E_SPACE, GetTypedEntity, LoadById, ProviderOf } from '../fixture.js';

export async function BuildTypedDriverContext(
    ctx: IntegrationCheckContext,
    spaceId: string,
    spaceTypeCode: 'committee' | 'committee-term',
): Promise<DriverBaseContext> {
    const md = ProviderOf(ctx);
    await CollaborationEngine.Instance.EnsureLoaded(ctx.User, md);
    const spaceType = CollaborationEngine.Instance.SpaceTypeByCode(spaceTypeCode);
    Assert(!!spaceType, `Collaboration SpaceType '${spaceTypeCode}' must be loaded`);

    const space = await GetTypedEntity<mjBizAppsCollaborationSpaceEntity>(ctx, E_SPACE);
    Assert(await LoadById(space, spaceId), `Load Collaboration Space '${spaceId}'`);

    const configuration = ResolveSpaceConfiguration({
        App: {
            Settings: DEFAULT_COLLABORATION_SETTINGS,
            Grants: [],
        },
        Type: {
            ID: spaceType!.ID,
            Settings: null,
            Grants: [],
        },
        Spaces: [
            {
                ID: space.ID,
                TypeID: space.SpaceTypeID,
                Settings: null,
                Grants: [],
            },
        ],
    });

    const effectiveRules: EffectiveSpaceRules = {
        ...DEFAULT_SPACE_RULES,
        Chats: {
            WhoCanStart: configuration.Settings.Chats.WhoCanStart,
            AgentReplyMode: configuration.Settings.Chats.AgentReplyMode,
            HistoryOnAdd: configuration.Settings.Chats.HistoryOnAdd,
        },
        Agents: {
            ListMode: configuration.Settings.Agents.ListMode,
        },
    };

    return {
        actingUser: ctx.User,
        provider: md,
        space,
        spaceType: spaceType!,
        configuration,
        effectiveRules,
    };
}
