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
    };
}

function readJson<T>(relativePath: string): T {
    const raw = readFileSync(resolve(REPO_ROOT, relativePath), 'utf8');
    return JSON.parse(raw) as T;
}

describe('Slice 1: OpenApp Manifest, CodeGen Schema Info & Metadata Integrity', () => {
    it('declares Era 6.3 manifest ranges and all 4 upstream OpenApp dependencies', () => {
        const manifest = readJson<MjAppManifest>('mj-app.json');
        expect(manifest.version).toBe('6.3.0-edge.1');
        expect(manifest.mjVersionRange).toBe('>=6.3.0-edge.1 <7.0.0');

        for (const depName of [
            'mj-bizapps-common',
            'mj-bizapps-tasks',
            'mj-bizapps-collaboration',
            'mj-bizapps-voting',
        ]) {
            const dep = manifest.dependencies[depName];
            expect(dep).toBeDefined();
            expect(dep.version).toContain('<7.0.0');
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
        expect(syncConfig.directoryOrder).toContain('chief-of-staff-skills');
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

    it('replaces legacy Vote RLS filter with 8 Collaboration Data Reach RLS filters', () => {
        const filters = readJson<RLSFilterMetadataEntry[]>(
            'metadata/row-level-security-filters/.row-level-security-filters.json'
        );
        const names = filters.map((f) => f.fields.Name);
        expect(names).not.toContain('Committees: Visible Votes');
        // The 8 Collaboration Data Reach filters, beside the 8 organization-scoped role filters checked below
        expect(names.filter((n) => n.startsWith('Collaboration: Data Reach - '))).toHaveLength(8);
        expect(names.filter((n) => n.startsWith('Committees: Organization '))).toEqual([
            'Committees: Organization Committees',
            'Committees: Organization Committee Records',
            'Committees: Organization Memberships',
            'Committees: Organization Terms',
            'Committees: Organization Motions',
            'Committees: Organization New Motions',
            'Committees: Organization Documents',
            'Committees: Organization Minutes',
        ]);
        expect(names).toHaveLength(16);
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
        expect(
            existsSync(resolve(REPO_ROOT, '.changeset/committees-c4-clean-sheet-63.md'))
        ).toBe(true);
    });
});
