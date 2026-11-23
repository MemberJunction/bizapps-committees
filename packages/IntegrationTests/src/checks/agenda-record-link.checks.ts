/**
 * agenda-record-link — `AgendaItem.EntityID` + `RecordID`, an agenda item naming a record outside Committees.
 * Needs no COM-WORLD: it creates a committee, a meeting and agenda items of its own, links one to a BizApps
 * Common organization record, and removes them all.
 */
import {
    Assert,
    IntegrationCheckRegistry,
    type IntegrationCheckContext,
    type NamedCheck,
} from '@memberjunction/testing-integration/registry';
import { BaseEntity, CompositeKey } from '@memberjunction/core';
import type {
    mjBizAppsCommitteesAgendaItemEntity,
    mjBizAppsCommitteesCommitteeEntity,
    mjBizAppsCommitteesMeetingEntity,
} from '@mj-biz-apps/committees-entities';
import { DeleteRow, E_AGENDA, E_COMMITTEE, E_MEETING, E_ORGANIZATION, E_TYPE, FindRows, ProviderOf, RequireSave, UtcDay } from '../fixture.js';

interface IDRow { ID: string; }

interface LinkFixture {
    CommitteeID: string;
    MeetingID: string;
    OrganizationEntityID: string;
    OrganizationID: string;
    OrganizationName: string;
    AgendaItemIDs: string[];
}

let fixture: LinkFixture | null = null;

function F(): LinkFixture {
    Assert(fixture != null, 'agenda-record-link setup ran');
    return fixture!;
}

async function newRow<T extends BaseEntity>(ctx: IntegrationCheckContext, entityName: string): Promise<T> {
    const row = await ProviderOf(ctx).GetEntityObject<T>(entityName, ctx.User);
    row.NewRecord();
    return row;
}

async function newAgendaItem(ctx: IntegrationCheckContext, name: string): Promise<mjBizAppsCommitteesAgendaItemEntity> {
    const item = await newRow<mjBizAppsCommitteesAgendaItemEntity>(ctx, E_AGENDA);
    item.MeetingID = F().MeetingID; item.Sequence = F().AgendaItemIDs.length + 1; item.Name = name; item.ItemType = 'Discussion'; item.Status = 'Pending';
    return item;
}

async function setup(ctx: IntegrationCheckContext): Promise<void> {
    const [type] = await FindRows<IDRow>(ctx, E_TYPE, '', ['ID'], 'Name');
    const [organization] = await FindRows<{ ID: string; Name: string }>(ctx, E_ORGANIZATION, '', ['ID', 'Name'], 'Name');
    const organizationEntity = ProviderOf(ctx).EntityByName(E_ORGANIZATION);
    Assert(!!type && !!organization && !!organizationEntity, 'a committee type and a Common organization exist');
    const committee = await newRow<mjBizAppsCommitteesCommitteeEntity>(ctx, E_COMMITTEE);
    committee.Name = `Record Link Check ${Date.now()}`; committee.TypeID = type.ID; committee.Status = 'Active'; committee.IsPublic = false;
    await RequireSave(committee, 'committee');
    const meeting = await newRow<mjBizAppsCommitteesMeetingEntity>(ctx, E_MEETING);
    meeting.CommitteeID = committee.ID; meeting.Name = 'Record link meeting'; meeting.StartDateTime = UtcDay(3); meeting.TimeZone = 'UTC'; meeting.LocationType = 'Virtual'; meeting.Status = 'Scheduled';
    await RequireSave(meeting, 'meeting');
    fixture = {
        CommitteeID: committee.ID, MeetingID: meeting.ID, AgendaItemIDs: [],
        OrganizationEntityID: organizationEntity!.ID, OrganizationID: organization.ID, OrganizationName: organization.Name,
    };
}

async function teardown(ctx: IntegrationCheckContext): Promise<void> {
    if (fixture == null) return;
    for (const id of fixture.AgendaItemIDs) await DeleteRow(ctx, E_AGENDA, id);
    await DeleteRow(ctx, E_MEETING, fixture.MeetingID);
    await DeleteRow(ctx, E_COMMITTEE, fixture.CommitteeID);
    fixture = null;
}

export const AgendaRecordLinkChecks: NamedCheck[] = [
    {
        Id: 'agenda-record-link.RL1',
        Name: 'RL1 — an agenda item stores EntityID + RecordID, and the view names the entity',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const f = F();
            const item = await newAgendaItem(ctx, 'Linked item');
            item.EntityID = f.OrganizationEntityID;
            item.RecordID = f.OrganizationID;
            await RequireSave(item, 'linked agenda item');
            f.AgendaItemIDs.push(item.ID);
            const [row] = await FindRows<{ EntityID: string; RecordID: string; Entity: string }>(ctx, E_AGENDA, `ID = '${item.ID}'`, ['EntityID', 'RecordID', 'Entity']);
            Assert(row.EntityID.toLowerCase() === f.OrganizationEntityID.toLowerCase() && row.RecordID === f.OrganizationID, `stored link: ${JSON.stringify(row)}`);
            Assert(row.Entity === E_ORGANIZATION, `vwAgendaItems names the entity (${row.Entity})`);
            const name = await ProviderOf(ctx).GetEntityRecordName(E_ORGANIZATION, organizationKey(ctx, row.RecordID), ctx.User);
            Assert(name === f.OrganizationName, `the linked record resolves to its name (${name})`);
        },
    },
    {
        Id: 'agenda-record-link.RL2',
        Name: 'RL2 — an agenda item without a link is unchanged (both columns NULL)',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const item = await newAgendaItem(ctx, 'Plain item');
            await RequireSave(item, 'plain agenda item');
            F().AgendaItemIDs.push(item.ID);
            const [row] = await FindRows<{ EntityID: string | null; RecordID: string | null }>(ctx, E_AGENDA, `ID = '${item.ID}'`, ['EntityID', 'RecordID']);
            Assert(row.EntityID == null && row.RecordID == null, `plain item: ${JSON.stringify(row)}`);
        },
    },
    {
        Id: 'agenda-record-link.RL3',
        Name: 'RL3 — half a link (RecordID without EntityID) is refused (the validator CodeGen derives from CK_AgendaItem_RecordLink, or the constraint itself)',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const item = await newAgendaItem(ctx, 'Half link');
            item.RecordID = F().OrganizationID;
            const saved = await item.Save();
            if (saved) F().AgendaItemIDs.push(item.ID);
            Assert(!saved, 'an agenda item with RecordID and no EntityID is not saved');
            Assert(/CK_AgendaItem_RecordLink|must either both be specified or both be left blank/i.test(item.LatestResult?.CompleteMessage ?? ''), `refused by the record-link rule: ${item.LatestResult?.CompleteMessage ?? ''}`);
        },
    },
];

/** The organization's key, read against its entity's own key columns. */
function organizationKey(ctx: IntegrationCheckContext, recordID: string): CompositeKey {
    return CompositeKey.FromURLSegment(ProviderOf(ctx).EntityByName(E_ORGANIZATION), recordID);
}

for (const check of AgendaRecordLinkChecks) {
    IntegrationCheckRegistry.Instance.Register(check);
}
IntegrationCheckRegistry.Instance.RegisterLifecycle('agenda-record-link', { Setup: setup, Teardown: teardown });
