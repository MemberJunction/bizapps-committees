import { describe, it, expect, vi, afterEach } from 'vitest';
import { BaseEntity, EntityFieldInfo, EntityInfo, UserInfo } from '@memberjunction/core';
import {
    CommitteeEntityCustom,
    TermEntityCustom,
    MembershipEntityCustom,
    MinuteEntityCustom,
    LoadCustomCommitteeEntity,
    LoadCustomTermEntity,
    LoadCustomMembershipEntity,
    LoadCustomMinuteEntity,
    mjBizAppsCommitteesCommitteeSchema,
    mjBizAppsCommitteesTermSchema,
    mjBizAppsCommitteesMeetingGovernanceSchema,
    mjBizAppsCommitteesMotionSchema,
    mjBizAppsCommitteesMinuteSchema,
    mjBizAppsCommitteesArtifactSchema,
    mjBizAppsCommitteesArtifactTypeSchema,
    mjBizAppsCommitteesCommentSchema,
    mjBizAppsCommitteesMembershipSchema,
    mjBizAppsCommitteesRoleSchema,
    mjBizAppsCommitteesTypeSchema,
} from '../index';
import * as EntitiesIndex from '../index';

function createEntityInfo(name: string, fields: Array<{ Name: string; Type?: string; AllowsNull?: boolean }>): EntityInfo {
    const info = new EntityInfo();
    info.Name = name;
    for (const f of fields) {
        info.Fields.push(new EntityFieldInfo({
            Name: f.Name,
            DisplayName: f.Name,
            Type: f.Type ?? 'nvarchar',
            AllowsNull: f.AllowsNull ?? true,
            IsVirtual: false,
            IsPrimaryKey: f.Name === 'ID',
            ReadOnly: false,
            NeedsQuotes: true,
            Length: 100,
        }));
    }
    return info;
}

describe('Slice 1: IsA Space Entities (Committee & Term) & Custom Subclasses', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('exports all 11 C4 entity schemas and removes dropped legacy entity schemas', () => {
        expect(mjBizAppsCommitteesCommitteeSchema).toBeDefined();
        expect(mjBizAppsCommitteesTermSchema).toBeDefined();
        expect(mjBizAppsCommitteesMeetingGovernanceSchema).toBeDefined();
        expect(mjBizAppsCommitteesMotionSchema).toBeDefined();
        expect(mjBizAppsCommitteesMinuteSchema).toBeDefined();
        expect(mjBizAppsCommitteesArtifactSchema).toBeDefined();
        expect(mjBizAppsCommitteesArtifactTypeSchema).toBeDefined();
        expect(mjBizAppsCommitteesCommentSchema).toBeDefined();
        expect(mjBizAppsCommitteesMembershipSchema).toBeDefined();
        expect(mjBizAppsCommitteesRoleSchema).toBeDefined();
        expect(mjBizAppsCommitteesTypeSchema).toBeDefined();

        const exportKeys = Object.keys(EntitiesIndex);
        expect(exportKeys).not.toContain('mjBizAppsCommitteesMeetingSchema');
        expect(exportKeys).not.toContain('mjBizAppsCommitteesAgendaItemSchema');
        expect(exportKeys).not.toContain('mjBizAppsCommitteesAttendanceSchema');
        expect(exportKeys).not.toContain('mjBizAppsCommitteesVideoProviderSchema');
        expect(exportKeys).not.toContain('mjBizAppsCommitteesBallotSchema');
        expect(exportKeys).not.toContain('mjBizAppsCommitteesVoteSchema');
    });

    it('includes inherited Space columns and drops shadowed columns on Committee & Term Zod schemas', () => {
        expect(mjBizAppsCommitteesCommitteeSchema.shape).toHaveProperty('SpaceTypeID');
        expect(mjBizAppsCommitteesCommitteeSchema.shape).toHaveProperty('ParentID');
        expect(mjBizAppsCommitteesCommitteeSchema.shape).toHaveProperty('Name');
        expect(mjBizAppsCommitteesCommitteeSchema.shape).toHaveProperty('StartedAt');
        expect(mjBizAppsCommitteesCommitteeSchema.shape).toHaveProperty('ClosedAt');
        expect(mjBizAppsCommitteesCommitteeSchema.shape).toHaveProperty('OwnerID');
        expect(mjBizAppsCommitteesCommitteeSchema.shape).toHaveProperty('InheritsMembership');
        expect(mjBizAppsCommitteesCommitteeSchema.shape).not.toHaveProperty('ParentCommitteeID');
        expect(mjBizAppsCommitteesCommitteeSchema.shape).not.toHaveProperty('FormationDate');
        expect(mjBizAppsCommitteesCommitteeSchema.shape).not.toHaveProperty('DissolutionDate');

        expect(mjBizAppsCommitteesTermSchema.shape).toHaveProperty('SpaceTypeID');
        expect(mjBizAppsCommitteesTermSchema.shape).toHaveProperty('ParentID');
        expect(mjBizAppsCommitteesTermSchema.shape).toHaveProperty('Name');
        expect(mjBizAppsCommitteesTermSchema.shape).toHaveProperty('StartedAt');
        expect(mjBizAppsCommitteesTermSchema.shape).toHaveProperty('PlannedCloseAt');
        expect(mjBizAppsCommitteesTermSchema.shape).toHaveProperty('ClosedAt');
        expect(mjBizAppsCommitteesTermSchema.shape).not.toHaveProperty('CommitteeID');
        expect(mjBizAppsCommitteesTermSchema.shape).not.toHaveProperty('StartDate');
        expect(mjBizAppsCommitteesTermSchema.shape).not.toHaveProperty('EndDate');
    });

    it('invokes tree-shaking loader functions and defines expected SpaceType constants', () => {
        LoadCustomCommitteeEntity();
        LoadCustomTermEntity();
        LoadCustomMembershipEntity();
        LoadCustomMinuteEntity();

        expect(CommitteeEntityCustom.SPACE_TYPE_ID).toBe('5FABEBE3-0207-4DB2-8B4C-8DAF0178A3C6');
        expect(TermEntityCustom.SPACE_TYPE_ID).toBe('B7CA4E22-91F3-4E04-A812-3C9F08D42E11');
        expect(MinuteEntityCustom).toBeDefined();
    });

    it('defaults SpaceTypeID, OwnerID, InheritsMembership=false and maps aliases on CommitteeEntityCustom', () => {
        const entityInfo = createEntityInfo('Committees: Committees', [
            { Name: 'ID' },
            { Name: 'SpaceTypeID' },
            { Name: 'ParentID' },
            { Name: 'OwnerID' },
            { Name: 'InheritsMembership', Type: 'bit' },
            { Name: 'StartedAt', Type: 'datetimeoffset' },
            { Name: 'ClosedAt', Type: 'datetimeoffset' },
            { Name: 'Status' },
        ]);
        const committee = new CommitteeEntityCustom(entityInfo);
        const user = new UserInfo(undefined, { ID: '11111111-1111-1111-1111-111111111111', Name: 'Test Chair' });
        vi.spyOn(BaseEntity.prototype, 'ContextCurrentUser', 'get').mockReturnValue(user);

        committee.NewRecord();
        expect(committee.SpaceTypeID).toBe(CommitteeEntityCustom.SPACE_TYPE_ID);
        expect(committee.OwnerID).toBe('11111111-1111-1111-1111-111111111111');
        expect(committee.InheritsMembership).toBe(false);

        const formed = new Date('2026-01-15T00:00:00.000Z');
        committee.FormationDate = formed;
        expect(committee.StartedAt).toEqual(formed);
        expect(committee.FormationDate).toEqual(formed);

        committee.ParentCommitteeID = '22222222-2222-2222-2222-222222222222';
        expect(committee.ParentID).toBe('22222222-2222-2222-2222-222222222222');
        expect(committee.ParentCommitteeID).toBe('22222222-2222-2222-2222-222222222222');

        committee.Status = 'Active';
        expect(committee.Status).toBe('Active');
        committee.ClosedAt = new Date('2026-11-01T00:00:00.000Z');
        expect(committee.Status).toBe('Dissolved');
    });

    it('defaults SpaceTypeID, OwnerID, InheritsMembership=true and maps aliases on TermEntityCustom', () => {
        const entityInfo = createEntityInfo('Committees: Terms', [
            { Name: 'ID' },
            { Name: 'SpaceTypeID' },
            { Name: 'ParentID' },
            { Name: 'OwnerID' },
            { Name: 'InheritsMembership', Type: 'bit' },
            { Name: 'StartedAt', Type: 'datetimeoffset' },
            { Name: 'PlannedCloseAt', Type: 'datetimeoffset' },
            { Name: 'ClosedAt', Type: 'datetimeoffset' },
            { Name: 'Status' },
        ]);
        const term = new TermEntityCustom(entityInfo);
        const user = new UserInfo(undefined, { ID: '11111111-1111-1111-1111-111111111111', Name: 'Test Chair' });
        vi.spyOn(BaseEntity.prototype, 'ContextCurrentUser', 'get').mockReturnValue(user);

        term.NewRecord();
        expect(term.SpaceTypeID).toBe(TermEntityCustom.SPACE_TYPE_ID);
        expect(term.OwnerID).toBe('11111111-1111-1111-1111-111111111111');
        expect(term.InheritsMembership).toBe(true);

        term.CommitteeID = '33333333-3333-3333-3333-333333333333';
        expect(term.ParentID).toBe('33333333-3333-3333-3333-333333333333');
        expect(term.CommitteeID).toBe('33333333-3333-3333-3333-333333333333');

        const start = new Date('2026-01-01T00:00:00.000Z');
        const end = new Date('2026-12-31T00:00:00.000Z');
        term.StartDate = start;
        term.EndDate = end;
        expect(term.StartedAt).toEqual(start);
        expect(term.PlannedCloseAt).toEqual(end);
        expect(term.EndDate).toEqual(end);

        term.ClosedAt = new Date('2026-11-15T00:00:00.000Z');
        expect(term.Status).toBe('Completed');
    });

    it('enforces MembershipEntityCustom validation rules (date ordering, active role, UUID guard, auto EndDate)', async () => {
        const entityInfo = createEntityInfo('Committees: Memberships', [
            { Name: 'ID' },
            { Name: 'PersonID' },
            { Name: 'RoleID' },
            { Name: 'TermID' },
            { Name: 'Status' },
            { Name: 'StartDate', Type: 'datetimeoffset' },
            { Name: 'EndDate', Type: 'datetimeoffset' },
        ]);
        const membership = new MembershipEntityCustom(entityInfo);

        membership.Status = 'Active';
        membership.RoleID = '';
        membership.StartDate = new Date('2026-06-01T00:00:00.000Z');
        membership.EndDate = new Date('2026-01-01T00:00:00.000Z');
        const invalidRes = membership.Validate();
        expect(invalidRes.Success).toBe(false);
        expect(invalidRes.Errors.some((e) => e.Source === 'EndDate')).toBe(true);
        expect(invalidRes.Errors.some((e) => e.Source === 'RoleID')).toBe(true);

        membership.PersonID = 'not-a-uuid';
        membership.TermID = 'also-invalid';
        const asyncRes = await membership.ValidateAsync();
        expect(asyncRes.Success).toBe(false);
        expect(asyncRes.Errors.some((e) => e.Source === 'PersonID')).toBe(true);
        expect(asyncRes.Errors.some((e) => e.Source === 'TermID')).toBe(true);

        const ended = new MembershipEntityCustom(entityInfo);
        ended.Status = 'Ended';
        expect(ended.EndDate).toBeInstanceOf(Date);
    });
});
