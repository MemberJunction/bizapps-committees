/**
 * Shared helpers. Every write goes through strongly typed BaseEntity subclasses on the check's
 * provider.
 */
import { BaseAction } from '@memberjunction/actions';
import { type ActionParam, type ActionResultSimple } from '@memberjunction/actions-base';
import {
    BaseEntity,
    CompositeKey,
    DatabaseProviderBase,
    RunView,
    UserInfo,
    type IMetadataProvider,
} from '@memberjunction/core';
import type { MJActionEntity } from '@memberjunction/core-entities';
import { IsValidUUID, MJGlobal } from '@memberjunction/global';
import type { CommitteeEntityCustom, TermEntityCustom } from '@mj-biz-apps/committees-entities';
import { Assert, type IntegrationCheckContext } from '@memberjunction/testing-integration/registry';
import { E_COMMITTEE, E_MJ_ROLE, E_TERM, E_USER, E_USER_ROLE, WORLD_MARK } from './entity-names.js';

export * from './entity-names.js';

export function Quote(value: string): string {
    return value.replace(/'/g, "''");
}

export function ProviderOf(ctx: IntegrationCheckContext): IMetadataProvider {
    return ctx.Provider;
}

/**
 * A BizApps Common view as raw SQL names it on this database, for a subquery inside an ExtraFilter. PostgreSQL keeps the
 * app schemas in lower case, so the SQL Server spelling in brackets names a schema that does not exist there.
 */
export function CommonView(ctx: IntegrationCheckContext, view: string): string {
    const provider = ctx.Provider;
    const postgres = provider instanceof DatabaseProviderBase && provider.PlatformKey === 'postgresql';
    return postgres ? `__mj_bizappscommon."${view}"` : `[__mj_BizAppsCommon].[${view}]`;
}

export function View(ctx: IntegrationCheckContext): RunView {
    return RunView.FromMetadataProvider(ctx.Provider);
}

export function UtcToday(): Date {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function UtcDay(offsetDays: number): Date {
    const day = UtcToday();
    day.setUTCDate(day.getUTCDate() + offsetDays);
    return day;
}

/** Next occurrence of weekday (0=Sun … 6=Sat) at `hourUtc`, at least `minDays` from today. */
export function UpcomingWeekday(weekday: number, hourUtc: number, minDays = 1): Date {
    const day = UtcToday();
    day.setUTCDate(day.getUTCDate() + minDays);
    while (day.getUTCDay() !== weekday) {
        day.setUTCDate(day.getUTCDate() + 1);
    }
    return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hourUtc, 0, 0));
}

export async function FindRows<T extends object>(
    ctx: IntegrationCheckContext,
    entityName: string,
    extraFilter: string,
    fields: string[],
    orderBy?: string,
): Promise<T[]> {
    const result = await View(ctx).RunView<T>(
        {
            EntityName: entityName,
            ExtraFilter: extraFilter || undefined,
            Fields: fields,
            OrderBy: orderBy,
            ResultType: 'simple',
        },
        ctx.User,
    );
    Assert(result.Success, `RunView ${entityName} failed — ${result.ErrorMessage ?? 'unknown error'}`);
    return result.Results ?? [];
}

export async function FindId(
    ctx: IntegrationCheckContext,
    entityName: string,
    extraFilter: string,
    orderBy?: string,
): Promise<string | null> {
    const rows = await FindRows<{ ID: string }>(ctx, entityName, extraFilter, ['ID'], orderBy);
    return rows[0]?.ID ?? null;
}

export async function RequireSave(
    entity: { Save: () => Promise<boolean>; LatestResult?: { CompleteMessage?: string; Message?: string } },
    what: string,
): Promise<void> {
    const ok = await entity.Save();
    Assert(
        ok,
        `${what} failed: ${entity.LatestResult?.CompleteMessage ?? entity.LatestResult?.Message ?? 'unknown error'}`,
    );
}

export function WorldFilter(key: string): string {
    return `Description LIKE '${Quote(WORLD_MARK + ':' + key)}%'`;
}

export function WorldDescription(key: string, rest: string): string {
    return `${WORLD_MARK}:${key} — ${rest}`;
}

export async function GetTypedEntity<T extends BaseEntity>(
    ctx: IntegrationCheckContext,
    entityName: string,
): Promise<T> {
    return ProviderOf(ctx).GetEntityObject<T>(entityName, ctx.User);
}

export async function LoadById<T extends BaseEntity>(row: T, id: string): Promise<boolean> {
    const key = new CompositeKey();
    key.KeyValuePairs.push({ FieldName: 'ID', Value: id });
    return row.InnerLoad(key);
}

interface UserRow {
    ID: string;
    Name: string;
    FirstName: string;
    LastName: string;
    Email: string;
    Type: string;
    IsActive: boolean;
}

interface UserRoleRow {
    RoleID: string;
    Role: string;
}

/**
 * A persona as MJAPI sees them: a UserInfo with their MJ roles, so a RunView run as them
 * applies the row-level security filters their roles carry.
 */
export async function PersonaUser(ctx: IntegrationCheckContext, email: string): Promise<UserInfo> {
    const [row] = await FindRows<UserRow>(
        ctx,
        E_USER,
        `Email = '${Quote(email)}'`,
        ['ID', 'Name', 'FirstName', 'LastName', 'Email', 'Type', 'IsActive'],
    );
    Assert(!!row, `MJ user ${email} exists (the committees-world bundle creates the persona users)`);
    const roles = await FindRows<UserRoleRow>(ctx, E_USER_ROLE, `UserID = '${row.ID}'`, ['RoleID', 'Role']);
    Assert(roles.length > 0, `${email} holds at least one MJ role`);
    return new UserInfo(ProviderOf(ctx), {
        ID: row.ID,
        Name: row.Name,
        FirstName: row.FirstName,
        LastName: row.LastName,
        Email: row.Email,
        Type: row.Type,
        IsActive: row.IsActive,
        UserRoles: roles.map((r) => ({ UserID: row.ID, RoleID: r.RoleID, Role: r.Role })),
    });
}

/** The same user holding exactly `roleNames`: the permissions and row filters of those roles and no others. Nothing is written to the user's roles. */
export async function WithRoles(ctx: IntegrationCheckContext, user: UserInfo, roleNames: string[]): Promise<UserInfo> {
    const roles = await FindRows<{ ID: string; Name: string }>(ctx, E_MJ_ROLE, `Name IN (${roleNames.map((n) => `'${Quote(n)}'`).join(', ')})`, ['ID', 'Name']);
    Assert(roles.length === roleNames.length, `the MJ roles ${roleNames.join(', ')} exist (push the metadata first)`);
    return new UserInfo(ProviderOf(ctx), {
        ID: user.ID, Name: user.Name, FirstName: user.FirstName, LastName: user.LastName, Email: user.Email,
        Type: user.Type, IsActive: user.IsActive,
        UserRoles: roles.map((r) => ({ UserID: user.ID, RoleID: r.ID, Role: r.Name })),
    });
}

/** An unsaved row of `entityName`, as `user` (the harness's user when omitted). */
export async function NewRow<T extends BaseEntity>(ctx: IntegrationCheckContext, entityName: string, user?: UserInfo): Promise<T> {
    const row = await ProviderOf(ctx).GetEntityObject<T>(entityName, user ?? ctx.User);
    row.NewRecord();
    return row;
}

/** Saves a row that security must refuse. */
export async function AssertRefused(row: BaseEntity, what: string): Promise<void> {
    const saved = await row.Save();
    const message = row.LatestResult?.CompleteMessage ?? '';
    Assert(!saved, `${what} is refused`);
    Assert(/access denied|permission|row.level|not authori[sz]ed/i.test(message), `${what} is refused by security, not by: ${message}`);
}

/** Saves a row that must not be stored, whatever refuses it, and reads the entity back to confirm nothing was written. */
export async function AssertNotStored(ctx: IntegrationCheckContext, row: BaseEntity, entityName: string, filter: string, what: string): Promise<string> {
    const saved = await row.Save();
    const message = row.LatestResult?.CompleteMessage ?? '';
    const stored = await FindRows<{ ID: string }>(ctx, entityName, filter, ['ID']);
    // A row that saved anyway is removed before the check fails, so teardown can delete what the bundle built.
    for (const leaked of stored) await DeleteRow(ctx, entityName, leaked.ID);
    Assert(!saved && stored.length === 0, `${what} is refused and nothing is stored (saved: ${saved}, rows: ${stored.length}): ${message}`);
    return message;
}

/** A stored column value as a `simple` read returns it. */
export type StoredValue = string | number | boolean | Date | null;

/**
 * A stored row handed to `user` without the load their read permission would refuse: the values are read as the
 * harness's user and set on the user's entity object, so the save is the first thing security sees. `claimed` replaces stored
 * values before the hand-over: the row then says it already holds them, and a later change to another column carries them.
 */
export async function HandOver<T extends BaseEntity>(ctx: IntegrationCheckContext, entityName: string, id: string, user: UserInfo, claimed: Record<string, StoredValue> = {}): Promise<T> {
    const fields = ProviderOf(ctx).EntityByName(entityName)?.Fields.map((field) => field.Name) ?? [];
    const [stored] = await FindRows<Record<string, StoredValue>>(ctx, entityName, `ID = '${id}'`, fields);
    Assert(!!stored, `${entityName} ${id} exists`);
    const row = await ProviderOf(ctx).GetEntityObject<T>(entityName, user);
    Assert(await row.LoadFromData({ ...stored, ...claimed }) && row.IsSaved, `${entityName} ${id} is handed over as a saved row`);
    return row;
}

/** Rows read as a persona: the same view the owner's FindRows uses, run as the persona (RLS applies). */
export async function FindRowsAs<T extends object>(
    ctx: IntegrationCheckContext,
    user: UserInfo,
    entityName: string,
    extraFilter: string,
    fields: string[],
): Promise<T[]> {
    const result = await View(ctx).RunView<T>(
        { EntityName: entityName, ExtraFilter: extraFilter || undefined, Fields: fields, ResultType: 'simple' },
        user,
    );
    Assert(result.Success, `RunView ${entityName} as ${user.Email} failed — ${result.ErrorMessage ?? 'unknown error'}`);
    return result.Results ?? [];
}

/** Deletes one row through BaseEntity as the harness's user; a missing row is not an error. */
export async function DeleteRow(ctx: IntegrationCheckContext, entityName: string, id: string): Promise<void> {
    const entity = await ProviderOf(ctx).GetEntityObject<BaseEntity>(entityName, ctx.User);
    const key = new CompositeKey();
    key.KeyValuePairs.push({ FieldName: 'ID', Value: id });
    if (!(await entity.InnerLoad(key))) return;
    Assert(await entity.Delete(), `delete ${entityName} ${id}: ${entity.LatestResult?.CompleteMessage ?? 'failed'}`);
}

/** Deletes a term, completing it first if it is open: an open term's space may not be deleted. A term that is not there is left alone. */
export async function DeleteTerm(ctx: IntegrationCheckContext, id: string): Promise<void> {
    const term = await ProviderOf(ctx).GetEntityObject<TermEntityCustom>(E_TERM, ctx.User);
    if (!(await term.Load(id))) return;
    if (term.ClosedAt == null) {
        term.Status = 'Completed';
        term.ClosedAt = new Date();
        await RequireSave(term, `completing ${E_TERM} ${id} before its delete`);
    }
    Assert(await term.Delete(), `delete ${E_TERM} ${id}: ${term.LatestResult?.CompleteMessage ?? 'failed'}`);
}

/**
 * Removes every seat row of a space. No save removes a synced seat or a space's last owner seat, and a space cannot be
 * deleted while it has seat rows, so a teardown removes them with a statement of its own.
 */
async function removeSeats(ctx: IntegrationCheckContext, spaceID: string): Promise<void> {
    const provider = ctx.Provider;
    if (!(provider instanceof DatabaseProviderBase) || !IsValidUUID(spaceID)) throw new Error(`The seats of space ${spaceID} cannot be removed: the provider runs no statement, or the ID is not a UUID.`);
    const seats = provider.PlatformKey === 'postgresql'
        ? '__mj_bizappscollaboration."SpaceMember" WHERE "SpaceID"'
        : '[__mj_BizAppsCollaboration].[SpaceMember] WHERE [SpaceID]';
    await provider.ExecuteSQL(`DELETE FROM ${seats} = '${spaceID}'`, [], undefined, ctx.User);
}

/** Deletes a committee with its seats, dissolving it first if it is open. A committee that is not there is left alone. */
export async function DeleteCommittee(ctx: IntegrationCheckContext, id: string): Promise<void> {
    const committee = await ProviderOf(ctx).GetEntityObject<CommitteeEntityCustom>(E_COMMITTEE, ctx.User);
    if (!(await committee.Load(id))) return;
    if (committee.ClosedAt == null) {
        committee.Status = 'Dissolved';
        committee.ClosedAt = new Date();
        await RequireSave(committee, `dissolving ${E_COMMITTEE} ${id} before its delete`);
    }
    await removeSeats(ctx, id);
    Assert(await committee.Delete(), `delete ${E_COMMITTEE} ${id}: ${committee.LatestResult?.CompleteMessage ?? 'failed'}`);
}

/** Instantiates and executes a registered MJ Action subclass with typed RunActionParams. */
export async function RunRegisteredAction(
    ctx: IntegrationCheckContext,
    driverClass: string,
    params: ActionParam[],
): Promise<ActionResultSimple> {
    const action = MJGlobal.Instance.ClassFactory.CreateInstance<BaseAction>(BaseAction, driverClass);
    Assert(!!action, `Action '${driverClass}' must be registered in ClassFactory`);
    const actionEntity = await GetTypedEntity<MJActionEntity>(ctx, 'MJ: Actions');
    const existingId = await FindId(
        ctx,
        'MJ: Actions',
        `DriverClass = '${Quote(driverClass)}' OR Name = '${Quote(driverClass)}'`,
    );
    if (existingId) {
        await LoadById(actionEntity, existingId);
    } else {
        actionEntity.NewRecord();
        actionEntity.Name = driverClass;
        actionEntity.DriverClass = driverClass;
    }
    return action!.Run({
        Action: actionEntity,
        Params: params,
        ContextUser: ctx.User,
        Provider: ProviderOf(ctx),
        Filters: [],
        SkipActionLog: true,
    });
}
