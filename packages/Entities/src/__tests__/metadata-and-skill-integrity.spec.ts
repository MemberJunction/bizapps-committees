import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const REPO_ROOT = resolve(__dirname, '../../../../');

interface MjAppDependency {
    version: string;
    repository: string;
}

interface MjAppPackageEntry {
    name: string;
    role: string;
}

interface MjAppManifest {
    version: string;
    mjVersionRange: string;
    dependencies: Record<string, MjAppDependency>;
    packages: {
        prefix: string;
        server: MjAppPackageEntry[];
        client: MjAppPackageEntry[];
        shared: MjAppPackageEntry[];
    };
}

interface CodeGenISARelationship {
    ChildEntity: string;
    ParentEntity: string;
    SchemaName: string;
}

interface CodeGenSchemaInfo {
    ISARelationships: CodeGenISARelationship[];
}

interface SpaceTypeMetadataEntry {
    primaryKey: { ID: string };
    fields: {
        Code: string;
        Name: string;
        ServerDriverClass: string;
        UIDriverClass: string;
        SpaceExtensionEntity: string;
        Configuration: {
            PromptParts?: Array<{ Name: string; Role: string; Text: string }>;
            Children?: { AllowedTypeCodes?: string[] };
        };
    };
}

interface MeetingAgendaItemTypeMetadataEntry {
    primaryKey: { ID: string };
    fields: {
        Name: string;
        Code: string;
        IsActive: boolean;
    };
}

interface RLSFilterMetadataEntry {
    primaryKey: { ID: string };
    fields: {
        Name: string;
        FilterText: string;
        /** JSON: `{ "FilterText": { "postgresql": "..." } }`. */
        PlatformVariants?: string;
    };
}

interface RLSFilterPlatformVariants {
    FilterText?: { postgresql?: string };
}

interface WritePermissionEntry {
    fields: {
        EntityID: string;
        RoleID: string;
        CanRead?: boolean | 0 | 1;
        CanCreate?: boolean | 0 | 1;
        CanUpdate?: boolean | 0 | 1;
        CanDelete?: boolean | 0 | 1;
        CreateRLSFilterID?: string;
        UpdateRLSFilterID?: string;
        DeleteRLSFilterID?: string;
    };
}

/** The entities whose rows belong to one committee, and so are written only under a row filter. */
const COMMITTEE_RECORD_ENTITIES = [
    'Committees: Memberships',
    'Committees: Meeting Governances',
    'Committees: Motions',
    'Committees: Minutes',
    'Committees: Artifacts',
    'Committees: Comments',
];

const FILTER_LOOKUP = '@lookup:MJ: Row Level Security Filters.Name=';

/** What MemberJunction refuses in a row filter that a permission already uses. */
const REFUSED_IN_A_FILTER_IN_USE = /\b(UNION|INTERSECT|EXCEPT)\b|--|\/\*|;/i;

function postgresFilterText(filter: RLSFilterMetadataEntry): string | undefined {
    if (!filter.fields.PlatformVariants) return undefined;
    return (JSON.parse(filter.fields.PlatformVariants) as RLSFilterPlatformVariants).FilterText?.postgresql;
}

function readJson<T>(relativePath: string): T {
    const raw = readFileSync(resolve(REPO_ROOT, relativePath), 'utf8');
    return JSON.parse(raw) as T;
}

describe('Slice 1: OpenApp Manifest, CodeGen Schema Info & Metadata Integrity', () => {
    it('declares Era 6.3 manifest ranges and all 4 upstream OpenApp dependencies', () => {
        const manifest = readJson<MjAppManifest>('mj-app.json');
        expect(manifest.version).toMatch(/^(6\.3\.0-edge\.\d+|7\.\d+\.\d+)/);
        expect(manifest.mjVersionRange).toBe('>=6.3.0-edge.4 <6.4.0');

        for (const depName of [
            'mj-bizapps-common',
            'mj-bizapps-tasks',
            'mj-bizapps-collaboration',
            'mj-bizapps-voting',
        ]) {
            const dep = manifest.dependencies[depName];
            expect(dep).toBeDefined();
            expect(dep.version).toMatch(/^>=7\.\d+\.\d+ <8\.0\.0$/);
            expect(dep.repository).toMatch(/^https:\/\/github\.com\/MemberJunction\//);
        }

        const packageNames = [
            ...manifest.packages.server,
            ...manifest.packages.client,
            ...manifest.packages.shared,
        ].map((p) => p.name);
        expect(packageNames).toContain('@mj-biz-apps/committees-server');
        expect(packageNames).toContain('@mj-biz-apps/committees-core-entities-server');
        expect(packageNames).toContain('@mj-biz-apps/committees-actions');
        expect(packageNames).toContain('@mj-biz-apps/committees-ng');
        expect(packageNames).toContain('@mj-biz-apps/committees-entities');
        expect(packageNames).toContain('@mj-biz-apps/committees-core');
    });

    it('declares Committee and Term IsA relationships to MJ_BizApps_Collaboration: Spaces', () => {
        const schemaInfo = readJson<CodeGenSchemaInfo>('codegen-schema-info.json');
        expect(schemaInfo.ISARelationships).toEqual([
            {
                ChildEntity: 'Committees: Committees',
                ParentEntity: 'MJ_BizApps_Collaboration: Spaces',
                SchemaName: '__mj_BizAppsCommittees',
            },
            {
                ChildEntity: 'Committees: Terms',
                ParentEntity: 'MJ_BizApps_Collaboration: Spaces',
                SchemaName: '__mj_BizAppsCommittees',
            },
        ]);
    });

    it('removes legacy ML metadata folders and keeps C4 metadata directories registered', () => {
        for (const legacyDir of [
            'metadata/ml-models',
            'metadata/ml-training-pipelines',
            'metadata/ml-model-scoring-bindings',
            'metadata/record-processes',
        ]) {
            expect(existsSync(resolve(REPO_ROOT, legacyDir))).toBe(false);
        }

        const syncConfig = readJson<{ directoryOrder: string[] }>('metadata/.mj-sync.json');
        expect(syncConfig.directoryOrder).toContain('space-types');
        expect(syncConfig.directoryOrder).toContain('meeting-agenda-item-types');
        expect(syncConfig.directoryOrder).toContain('meeting-types');
        expect(syncConfig.directoryOrder.indexOf('meeting-types')).toBeGreaterThan(
            syncConfig.directoryOrder.indexOf('meeting-agenda-item-types')
        );
        expect(syncConfig.directoryOrder).toContain('chief-of-staff-skills');
    });

    it('pushes space types after the row filters and entity permissions their subtypes are checked against', () => {
        // Collaboration checks a space type's subtype entity when the type is saved: every role that reads the subtype must
        // read Spaces under the same row filter. On a fresh database those filters arrive with entity-permissions.
        const order = readJson<{ directoryOrder: string[] }>('metadata/.mj-sync.json').directoryOrder;
        expect(order.indexOf('space-types')).toBeGreaterThan(order.indexOf('entity-permissions'));
        expect(order.indexOf('entity-permissions')).toBeGreaterThan(order.indexOf('row-level-security-filters'));
    });

    it('gives each Committees role the same read filter on Spaces, Committees and Terms', () => {
        const perms = readJson<Array<{ fields: { EntityID: string; RoleID: string; CanRead?: boolean | number; ReadRLSFilterID?: string } }>>(
            'metadata/entity-permissions/.entity-permissions.json'
        );
        const entityOf = (value: string): string => value.slice(value.indexOf('Name=') + 'Name='.length);
        const readFilter = (entity: string, role: string): string | null | undefined => {
            const row = perms.find((p) => entityOf(p.fields.EntityID) === entity && p.fields.RoleID === role && Boolean(p.fields.CanRead));
            return row === undefined ? undefined : (row.fields.ReadRLSFilterID ?? null);
        };
        const organizationRoles = ['Committees Organization Manager', 'Committees Organization Viewer'].map((name) => `@lookup:MJ: Roles.Name=${name}`);
        for (const role of organizationRoles) {
            const onSpaces = readFilter('MJ_BizApps_Collaboration: Spaces', role);
            expect(onSpaces).toBe('@lookup:MJ: Row Level Security Filters.Name=Committees: Organization Committee Spaces');
            expect(readFilter('Committees: Committees', role)).toBe(onSpaces);
            expect(readFilter('Committees: Terms', role)).toBe(onSpaces);
        }
        // The roles Collaboration itself seats (its own metadata gives them Visible Spaces on Spaces) read both subtypes under it.
        for (const role of ['@lookup:MJ: Roles.Name=UI', '@lookup:MJ: Roles.Name=Space Participant']) {
            for (const entity of ['Committees: Committees', 'Committees: Terms']) {
                expect(readFilter(entity, role)).toBe('@lookup:MJ: Row Level Security Filters.Name=Collaboration: Visible Spaces');
            }
        }
        // No other role reads a subtype: each would need a matching read on Spaces.
        const subtypeReaders = new Set(
            perms.filter((p) => ['Committees: Committees', 'Committees: Terms'].includes(entityOf(p.fields.EntityID)) && Boolean(p.fields.CanRead)).map((p) => p.fields.RoleID)
        );
        expect([...subtypeReaders].sort()).toEqual([...organizationRoles, '@lookup:MJ: Roles.Name=Space Participant', '@lookup:MJ: Roles.Name=UI'].sort());
    });

    it('defines Committee and Term SpaceTypes with PromptParts and C4 drivers', () => {
        const spaceTypes = readJson<SpaceTypeMetadataEntry[]>('metadata/space-types/.space-types.json');
        const committee = spaceTypes.find((s) => s.fields.Code === 'committee');
        const term = spaceTypes.find((s) => s.fields.Code === 'committee-term');

        expect(committee?.fields.SpaceExtensionEntity).toBe('Committees: Committees');
        expect(committee?.fields.ServerDriverClass).toBe('CommitteeSpaceServerDriver');
        expect(committee?.fields.UIDriverClass).toBe('CommitteeSpaceUIDriver');
        expect(committee?.fields.Configuration.Children?.AllowedTypeCodes).toEqual(['committee', 'committee-term']);
        expect(committee?.fields.Configuration.PromptParts?.length).toBeGreaterThanOrEqual(2);

        expect(term?.fields.SpaceExtensionEntity).toBe('Committees: Terms');
        expect(term?.fields.ServerDriverClass).toBe('TermSpaceServerDriver');
        expect(term?.fields.UIDriverClass).toBe('TermSpaceUIDriver');
        expect(term?.fields.Configuration.PromptParts?.length).toBeGreaterThanOrEqual(1);
    });

    it('seeds all 9 parliamentary MeetingAgendaItemType rows', () => {
        const items = readJson<MeetingAgendaItemTypeMetadataEntry[]>(
            'metadata/meeting-agenda-item-types/.meeting-agenda-item-types.json'
        );
        const codes = items.map((i) => i.fields.Code);
        expect(codes).toEqual(
            expect.arrayContaining([
                'CALL_TO_ORDER',
                'ROLL_CALL',
                'APPROVAL_OF_MINUTES',
                'MOTION',
                'VOTE',
                'ACTION_ITEM',
                'EXECUTIVE_SESSION',
                'OTHER',
                'ADJOURNMENT',
            ])
        );
        expect(items).toHaveLength(9);
    });

    it('seeds the COMMITTEE MeetingType with parliamentary AgendaTemplate and omitted ExtensionEntity for v7.x IS-A & Tasks 7.0+ safety', () => {
        const syncMeta = readJson<{ entity: string; pull?: { filter?: string } }>(
            'metadata/meeting-types/.mj-sync.json'
        );
        expect(syncMeta.entity).toBe('MJ_BizApps_Tasks: Meeting Types');
        expect(syncMeta.pull?.filter).toContain('4E9C34B3-B69F-490B-B5B5-EB24E3BF9541');

        const types = readJson<
            Array<{
                primaryKey: { ID: string };
                fields: {
                    Name: string;
                    Code: string;
                    IconClass: string;
                    DefaultDurationMinutes: number;
                    DefaultLocationType: string;
                    DefaultVisibility: string;
                    AgendaTemplate: string;
                    ExtensionEntity?: string | null;
                    IsActive: boolean;
                    Sequence: number;
                };
            }>
        >('metadata/meeting-types/.meeting-types.json');

        const syncConfig = readJson<{
            entity: string;
            pull: { excludeFields: string[] };
        }>('metadata/meeting-types/.mj-sync.json');
        expect(syncConfig.entity).toBe('MJ_BizApps_Tasks: Meeting Types');
        expect(syncConfig.pull.excludeFields).toContain('ExtensionEntity');

        expect(types).toHaveLength(1);
        const committeeType = types[0];
        expect(committeeType.primaryKey.ID).toBe('4E9C34B3-B69F-490B-B5B5-EB24E3BF9541');
        expect(committeeType.fields.Code).toBe('COMMITTEE');
        expect(committeeType.fields.Name).toBe('Committee Meeting');
        expect(committeeType.fields.IconClass).toBe('fa-solid fa-gavel');
        expect(committeeType.fields.Sequence).toBe(600);
        expect(committeeType.fields.IsActive).toBe(true);
        expect(committeeType.fields.DefaultDurationMinutes).toBe(60);
        expect(committeeType.fields.DefaultLocationType).toBe('Virtual');
        expect(committeeType.fields.DefaultVisibility).toBe('Standard');

        // MeetingGovernance is a published v7.x 1:1 FK table (own ID PK + MeetingID UNIQUE FK), not a
        // shared-PK IS-A child of MJ_BizApps_Tasks: Meetings. Omitting ExtensionEntity leaves the column
        // SQL NULL on Wave 1+ schemas (satisfying MJ Core 6.3 BaseEntity.validateSubtypeTypeRowFields())
        // while staying compatible with Tasks >=7.0.0 schemas that do not yet carry ExtensionEntity.
        const schemaInfo = readJson<CodeGenSchemaInfo>('codegen-schema-info.json');
        const govIsISAChild = schemaInfo.ISARelationships.some(
            (r) => r.ChildEntity === 'Committees: Meeting Governances' && r.ParentEntity === 'MJ_BizApps_Tasks: Meetings'
        );
        expect(govIsISAChild).toBe(false);
        expect('ExtensionEntity' in committeeType.fields).toBe(false);
        expect(committeeType.fields.ExtensionEntity).toBeUndefined();

        const agendaItemTypes = readJson<MeetingAgendaItemTypeMetadataEntry[]>(
            'metadata/meeting-agenda-item-types/.meeting-agenda-item-types.json'
        );
        const validCodes = new Set(agendaItemTypes.map((i) => i.fields.Code));
        const parsedTemplate = JSON.parse(committeeType.fields.AgendaTemplate) as {
            items: Array<{ title: string; typeCode: string; durationMinutes: number }>;
        };
        expect(parsedTemplate.items.map((i) => i.typeCode)).toEqual([
            'CALL_TO_ORDER',
            'ROLL_CALL',
            'APPROVAL_OF_MINUTES',
            'MOTION',
            'ACTION_ITEM',
            'ADJOURNMENT',
        ]);
        for (const item of parsedTemplate.items) {
            expect(typeof item.title).toBe('string');
            expect(item.title.trim().length, `blank title on ${item.typeCode}`).toBeGreaterThan(0);
            expect(validCodes.has(item.typeCode), `unknown typeCode: ${item.typeCode}`).toBe(true);
            expect(item.durationMinutes).toBeGreaterThan(0);
        }
        const totalMinutes = parsedTemplate.items.reduce((sum, i) => sum + i.durationMinutes, 0);
        expect(totalMinutes).toBe(committeeType.fields.DefaultDurationMinutes);
    });

    it('replaces legacy Vote RLS filter with 8 Collaboration Data Reach RLS filters', () => {
        const filters = readJson<RLSFilterMetadataEntry[]>(
            'metadata/row-level-security-filters/.row-level-security-filters.json'
        );
        const names = filters.map((f) => f.fields.Name);
        expect(names).not.toContain('Committees: Visible Votes');
        // The 8 Collaboration Data Reach filters, beside the 12 organization-scoped and 7 seat-holder filters checked below
        expect(names.filter((n) => n.startsWith('Collaboration: Data Reach - '))).toHaveLength(8);
        expect(names.filter((n) => n.startsWith('Committees: Organization '))).toEqual([
            'Committees: Organization Committees',
            'Committees: Organization Committee Records',
            'Committees: Organization Memberships',
            'Committees: Organization Terms',
            'Committees: Organization Motions',
            'Committees: Organization Motion Writes',
            'Committees: Organization Documents',
            'Committees: Organization Document Writes',
            'Committees: Organization Minutes',
            'Committees: Organization Minute Writes',
            'Committees: Organization Comment Writes',
            'Committees: Organization Committee Spaces',
        ]);
        expect(names.filter((n) => n.startsWith('Committees: Seat Holder '))).toEqual([
            'Committees: Seat Holder Committee Records',
            'Committees: Seat Holder Motion Writes',
            'Committees: Seat Holder Document Writes',
            'Committees: Seat Holder Minute Writes',
            'Committees: Seat Holder Comment Writes',
            'Committees: Seat Holder Membership Creates',
            'Committees: Seat Holder Membership Updates',
        ]);
        expect(names).toHaveLength(27);
        expect(names).toContain('Collaboration: Data Reach - Committees: Committees');
        expect(names).toContain('Collaboration: Data Reach - Committees: Meeting Governance');

        const perms = readJson<Array<{ fields: { EntityID: string; RoleID: string; ReadRLSFilterID?: string } }>>(
            'metadata/entity-permissions/.entity-permissions.json'
        );
        const entities = perms.map((p) => p.fields.EntityID);
        expect(entities.some((e) => e.includes('Committees: Votes') || e.includes('Committees: Ballots'))).toBe(false);
        expect(
            perms.some(
                (p) =>
                    p.fields.EntityID.includes('Committees: Meeting Governances') &&
                    p.fields.RoleID.includes('Space Participant')
            )
        ).toBe(true);
    });

    it('keeps every row filter inside what MemberJunction accepts when a filter in use is saved again', () => {
        // MJ screens a role's row filter on save once a permission uses it, and refuses set operators, comments and statement
        // separators. A filter that used one would install on an empty database and then refuse every later change to it.
        const filters = readJson<RLSFilterMetadataEntry[]>('metadata/row-level-security-filters/.row-level-security-filters.json');
        for (const filter of filters) {
            expect(filter.fields.FilterText, filter.fields.Name).not.toMatch(REFUSED_IN_A_FILTER_IN_USE);
            expect(postgresFilterText(filter) ?? '', filter.fields.Name).not.toMatch(REFUSED_IN_A_FILTER_IN_USE);
        }
    });

    it('gives every Committees row filter PostgreSQL text', () => {
        // The SQL Server text uses brackets, TRY_CAST and GETUTCDATE(). Without a variant, PostgreSQL gets that text and every
        // read and write the filter guards fails.
        const filters = readJson<RLSFilterMetadataEntry[]>('metadata/row-level-security-filters/.row-level-security-filters.json');
        const scoped = filters.filter((f) => f.fields.Name.startsWith('Committees: '));
        expect(scoped).toHaveLength(19);
        for (const filter of scoped) {
            const text = postgresFilterText(filter);
            expect(text, filter.fields.Name).toBeTruthy();
            expect(text, filter.fields.Name).not.toMatch(/\[__mj|\]\.\[|TRY_CAST|GETUTCDATE|UNIQUEIDENTIFIER|N'/);
            expect(text, filter.fields.Name).toContain("'{{UserID}}'");
        }
    });

    it('checks every reference of a row an Organization Manager creates or changes', () => {
        // A read filter accepts a row when any one of its references is the organization's. Used for a write, that let a manager
        // file a motion or a document under another organization's committee through one of their own meetings.
        const perms = readJson<WritePermissionEntry[]>('metadata/entity-permissions/.entity-permissions.json');
        const filters = readJson<RLSFilterMetadataEntry[]>('metadata/row-level-security-filters/.row-level-security-filters.json');
        const expected: Record<string, { Filter: string; References: string[] }> = {
            'Committees: Motions': {
                Filter: 'Committees: Organization Motion Writes',
                References: ['CommitteeID', 'MeetingID', 'AgendaItemID', 'MovedByMembershipID', 'SecondedByMembershipID'],
            },
            'Committees: Artifacts': {
                Filter: 'Committees: Organization Document Writes',
                References: ['CommitteeID', 'MeetingID', 'AgendaItemID'],
            },
            'Committees: Minutes': {
                Filter: 'Committees: Organization Minute Writes',
                References: ['MeetingID', 'ArtifactID', 'ApprovedByMeetingID'],
            },
            'Committees: Comments': {
                Filter: 'Committees: Organization Comment Writes',
                References: ['MeetingID', 'AgendaItemID', 'ArtifactID', 'ParentCommentID'],
            },
        };
        for (const [entity, rule] of Object.entries(expected)) {
            const lookup = `@lookup:MJ: Row Level Security Filters.Name=${rule.Filter}`;
            const row = perms.find((p) => p.fields.EntityID.endsWith(`=${entity}`) && p.fields.RoleID.endsWith('=Committees Organization Manager'));
            expect(row?.fields.CreateRLSFilterID, entity).toBe(lookup);
            expect(row?.fields.UpdateRLSFilterID, entity).toBe(lookup);
            const filter = filters.find((f) => f.fields.Name === rule.Filter);
            for (const text of [filter?.fields.FilterText ?? '', filter ? postgresFilterText(filter) ?? '' : '']) {
                for (const reference of rule.References) {
                    expect(text, `${rule.Filter}: ${reference}`).toMatch(new RegExp(`\\("?${reference}"? IS NULL OR "?${reference}"? IN \\(`));
                }
            }
        }
    });

    it('grants no role an unfiltered write on a committee\'s records', () => {
        // A permission that grants an operation with no filter for it exempts its holder from every other role's filter for
        // that operation on the entity, so one unfiltered grant undoes the filters of every role beside it.
        const perms = readJson<WritePermissionEntry[]>('metadata/entity-permissions/.entity-permissions.json');
        const onRecords = perms.filter((p) => COMMITTEE_RECORD_ENTITIES.some((entity) => p.fields.EntityID.endsWith(`=${entity}`)));
        // Committees Staff administer every committee: the one role this app gives an unfiltered write, checked below
        const writes = onRecords.filter((p) => !p.fields.RoleID.endsWith('=Committees Staff'));
        expect(writes.filter((p) => p.fields.CanCreate || p.fields.CanUpdate).length).toBeGreaterThanOrEqual(2 * COMMITTEE_RECORD_ENTITIES.length);
        for (const { fields } of writes) {
            const row = `${fields.RoleID} on ${fields.EntityID}`;
            if (fields.CanCreate) expect(fields.CreateRLSFilterID, row).toContain(FILTER_LOOKUP);
            if (fields.CanUpdate) expect(fields.UpdateRLSFilterID, row).toContain(FILTER_LOOKUP);
            if (fields.CanDelete) expect(fields.DeleteRLSFilterID, row).toContain(FILTER_LOOKUP);
        }
    });

    it('gives Committees Staff create and update on a committee\'s records in their own right, and no read or delete', () => {
        // Staff wrote these rows through Space Participant's grant while it was unfiltered. Without a grant of their own, a
        // staff member with no seat on a committee could not manage it once that grant followed the seat.
        const perms = readJson<WritePermissionEntry[]>('metadata/entity-permissions/.entity-permissions.json');
        for (const entity of COMMITTEE_RECORD_ENTITIES) {
            const row = perms.find((p) => p.fields.EntityID.endsWith(`=${entity}`) && p.fields.RoleID.endsWith('=Committees Staff'));
            expect(row, entity).toBeDefined();
            expect([Boolean(row?.fields.CanCreate), Boolean(row?.fields.CanUpdate), Boolean(row?.fields.CanRead), Boolean(row?.fields.CanDelete)], entity)
                .toEqual([true, true, false, false]);
        }
        const staffRows = perms.filter((p) => p.fields.RoleID.endsWith('=Committees Staff'));
        expect(staffRows).toHaveLength(COMMITTEE_RECORD_ENTITIES.length);

        const authorizations = readJson<Array<{ fields: { AuthorizationID: string; RoleID: string; Type: string } }>>(
            'metadata/authorization-roles/.authorization-roles.json'
        );
        const held = authorizations
            .filter((a) => a.fields.RoleID.endsWith('=Committees Staff') && a.fields.Type === 'Allow')
            .map((a) => a.fields.AuthorizationID.split('Name=')[1]);
        expect(held.sort()).toEqual(['Administer Spaces of Every Organization', 'Configure Spaces']);
    });

    it('checks every reference of a row a Space Participant creates or changes against the seats they hold', () => {
        const perms = readJson<WritePermissionEntry[]>('metadata/entity-permissions/.entity-permissions.json');
        const filters = readJson<RLSFilterMetadataEntry[]>('metadata/row-level-security-filters/.row-level-security-filters.json');
        const expected: Record<string, { Create: string; Update: string; References: string[] }> = {
            'Committees: Meeting Governances': { Create: 'Committee Records', Update: 'Committee Records', References: [] },
            'Committees: Motions': { Create: 'Motion Writes', Update: 'Motion Writes', References: ['CommitteeID', 'MeetingID', 'AgendaItemID', 'MovedByMembershipID', 'SecondedByMembershipID'] },
            'Committees: Artifacts': { Create: 'Document Writes', Update: 'Document Writes', References: ['CommitteeID', 'MeetingID', 'AgendaItemID'] },
            'Committees: Minutes': { Create: 'Minute Writes', Update: 'Minute Writes', References: ['MeetingID', 'ArtifactID', 'ApprovedByMeetingID'] },
            'Committees: Comments': { Create: 'Comment Writes', Update: 'Comment Writes', References: ['MeetingID', 'AgendaItemID', 'ArtifactID', 'ParentCommentID'] },
            'Committees: Memberships': { Create: 'Membership Creates', Update: 'Membership Updates', References: [] },
        };
        for (const [entity, rule] of Object.entries(expected)) {
            const row = perms.find((p) => p.fields.EntityID.endsWith(`=${entity}`) && p.fields.RoleID.endsWith('=Space Participant'));
            expect(row?.fields.CreateRLSFilterID, entity).toBe(`${FILTER_LOOKUP}Committees: Seat Holder ${rule.Create}`);
            expect(row?.fields.UpdateRLSFilterID, entity).toBe(`${FILTER_LOOKUP}Committees: Seat Holder ${rule.Update}`);
            expect(Boolean(row?.fields.CanDelete), entity).toBe(false);
            for (const name of new Set([rule.Create, rule.Update])) {
                const filter = filters.find((f) => f.fields.Name === `Committees: Seat Holder ${name}`);
                for (const text of [filter?.fields.FilterText ?? '', filter ? postgresFilterText(filter) ?? '' : '']) {
                    // Every seat-holder filter decides on the caller's own Active seats
                    expect(text, name).toMatch(/vwSpaceMembers["\]] ps WHERE ps\."?UserID"? = /);
                    expect(text, name).toMatch(/ps\."?Status"? = N?'Active'/);
                    for (const reference of rule.References) {
                        expect(text, `${name}: ${reference}`).toMatch(new RegExp(`\\("?${reference}"? IS NULL OR "?${reference}"? IN \\(`));
                    }
                }
            }
        }
    });

    it('lets a seat holder write records only with a contributing seat, and the roster only with an owner or admin seat', () => {
        const filters = readJson<RLSFilterMetadataEntry[]>('metadata/row-level-security-filters/.row-level-security-filters.json');
        const texts = (name: string): string[] => {
            const filter = filters.find((f) => f.fields.Name === `Committees: Seat Holder ${name}`);
            return [filter?.fields.FilterText ?? '', filter ? postgresFilterText(filter) ?? '' : ''];
        };
        for (const name of ['Committee Records', 'Motion Writes', 'Document Writes', 'Minute Writes', 'Comment Writes']) {
            for (const text of texts(name)) expect(text, name).toMatch(/sr\."?CanContribute"? = (1|TRUE)/);
        }
        for (const name of ['Membership Creates', 'Membership Updates']) {
            for (const text of texts(name)) {
                expect(text, name).toMatch(/sr\."?Code"? IN \(N?'owner', N?'admin'\)/);
                // An officer role is given, changed or ended only under an owner seat
                expect(text, name).toMatch(/cr\."?IsOfficer"? = (0|FALSE)\) OR "?TermID"? IN \(/);
                expect(text, name).toMatch(/sr\."?Code"? = N?'owner'/);
                expect(text, name).not.toMatch(/CanContribute/);
            }
        }
        // A member changes their own membership only while its term, person, role and status stay as stored
        for (const text of texts('Membership Updates')) {
            for (const column of ['TermID', 'PersonID', 'RoleID', 'Status']) {
                expect(text, column).toMatch(new RegExp(`st\\."?Stored${column}"? = "?${column}"?`));
            }
        }
        for (const text of texts('Membership Creates')) expect(text).not.toMatch(/Stored/);
    });

    it('ships Chief of Staff skill metadata and C4 governance instructions', () => {
        const skillPath = resolve(REPO_ROOT, 'metadata/chief-of-staff-skills/templates/committees-chief-of-staff.skill.md');
        expect(existsSync(skillPath)).toBe(true);
        const skillMd = readFileSync(skillPath, 'utf8');
        expect(skillMd).toContain('Committees: Meeting Governances');
        expect(skillMd).toContain('MJ_BizApps_Voting: Elections');
        expect(skillMd).toContain('MJ_BizApps_Tasks: Meetings');
    });

    it('enforces upgrade safety guard and clean C4 DDL in migration script', () => {
        const migrationSql = readFileSync(
            resolve(
                REPO_ROOT,
                'migrations/V202611281200__v6.3.x__Committees_On_Collaboration_Tasks_And_Voting.sql'
            ),
            'utf8'
        );
        expect(migrationSql).toContain('IF EXISTS (SELECT 1 FROM [${flyway:defaultSchema}].[Committee])');
        expect(migrationSql).toContain('RAISERROR');
        expect(migrationSql).not.toContain('spDeleteUnneededEntityFields');
    });
});
