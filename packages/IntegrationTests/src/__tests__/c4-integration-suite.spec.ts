import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
    process.env.DB_DATABASE = process.env.DB_DATABASE || 'vitest_unit_placeholder';
    process.env.DB_USERNAME = process.env.DB_USERNAME || 'vitest_unit_placeholder';
    process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'vitest_unit_placeholder';
});

vi.mock('@memberjunction/server', () => ({
    BaseServerMiddleware: class BaseServerMiddleware {},
    configInfo: {},
}));
vi.mock('@mj-biz-apps/tasks-server', () => ({
    LoadBizAppsTasksServer: (): void => {},
}));
vi.mock('@mj-biz-apps/collaboration-server', () => ({
    LoadBizAppsCollaborationServer: (): void => {},
}));
vi.mock('@mj-biz-apps/voting-server', () => ({
    LoadBizAppsVotingServer: (): void => {},
}));

import { BaseAction } from '@memberjunction/actions';
import { BaseEntity, type IMetadataProvider, type UserInfo } from '@memberjunction/core';
import { MJGlobal } from '@memberjunction/global';
import { IntegrationCheckRegistry, type IntegrationCheckContext } from '@memberjunction/testing-integration/registry';
import { BaseSpaceTypeServerDriver } from '@mj-biz-apps/collaboration-core-entities-server';
import {
    BootstrapIntegrationRuntime,
    C4CollaborationMeetingsChecks,
    CommitteeOperationsChecks,
    CommitteesWorldChecks,
    MinuteArtifactDualReadChecks,
    OrganizationScopeChecks,
    SeatHolderWritesChecks,
    PgParityAndBoundaryChecks,
    SetWorld,
    VotingMotionBallotsChecks,
} from '../index.js';

const INTEGRATION_SRC_DIR = resolve(__dirname, '..');
const HARNESS_FILE = resolve(__dirname, '../../../../test-harnesses/integration.mjs');

function walkFiles(dir: string, exts: Set<string>): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        const st = statSync(full);
        if (st.isDirectory()) {
            out.push(...walkFiles(full, exts));
        } else if (exts.has(extname(full))) {
            out.push(full);
        }
    }
    return out;
}

function makeDualDbProvider(platform: 'sqlserver' | 'postgresql'): IMetadataProvider & {
    PlatformKey: string;
    ExecuteSQL: <T extends object>(query: string) => Promise<T[]>;
} {
    const c4Tables = [
        'Committee', 'Term', 'MeetingGovernance', 'Membership',
        'Motion', 'Minute', 'Artifact', 'Comment', 'Role', 'Type', 'ArtifactType',
    ];
    const columns = [
        { TableName: 'Committee', ColumnName: 'ID', IsNullable: 'NO' },
        { TableName: 'Term', ColumnName: 'ID', IsNullable: 'NO' },
        { TableName: 'MeetingGovernance', ColumnName: 'MeetingID', IsNullable: 'NO' },
        { TableName: 'MeetingGovernance', ColumnName: 'HasExecutiveSession', IsNullable: 'NO' },
        { TableName: 'MeetingGovernance', ColumnName: 'PredictedQuorumRiskBand', IsNullable: 'YES' },
        { TableName: 'Motion', ColumnName: 'CommitteeID', IsNullable: 'YES' },
        { TableName: 'Motion', ColumnName: 'VotingElectionID', IsNullable: 'YES' },
        { TableName: 'Motion', ColumnName: 'Notes', IsNullable: 'YES' },
        { TableName: 'Minute', ColumnName: 'MJArtifactID', IsNullable: 'YES' },
        { TableName: 'Minute', ColumnName: 'ApprovedArtifactVersionID', IsNullable: 'YES' },
        { TableName: 'Minute', ColumnName: 'Content', IsNullable: 'YES' },
        { TableName: 'Artifact', ColumnName: 'MJArtifactID', IsNullable: 'YES' },
        { TableName: 'vwCommittees', ColumnName: 'ParentID', IsNullable: 'YES' },
        { TableName: 'vwTerms', ColumnName: 'ParentID', IsNullable: 'YES' },
        { TableName: 'vwMinutes', ColumnName: 'MJArtifactID', IsNullable: 'YES' },
        { TableName: 'vwMinutes', ColumnName: 'ApprovedArtifactVersionID', IsNullable: 'YES' },
        { TableName: 'vwArtifacts', ColumnName: 'MJArtifactID', IsNullable: 'YES' },
    ];
    const fks = [
        { ConstraintName: 'FK_Committee_Space', TableName: 'Committee', DeleteRule: 'NO ACTION' },
        { ConstraintName: 'FK_Term_Space', TableName: 'Term', DeleteRule: 'NO ACTION' },
        { ConstraintName: 'FK_MeetingGovernance_Meeting', TableName: 'MeetingGovernance', DeleteRule: 'NO ACTION' },
        { ConstraintName: 'FK_MeetingGovernance_Committee', TableName: 'MeetingGovernance', DeleteRule: 'NO ACTION' },
        { ConstraintName: 'FK_Motion_VotingElection', TableName: 'Motion', DeleteRule: 'NO ACTION' },
        { ConstraintName: 'FK_Minute_MJArtifact', TableName: 'Minute', DeleteRule: 'NO ACTION' },
        { ConstraintName: 'FK_Minute_ApprovedArtifactVersion', TableName: 'Minute', DeleteRule: 'NO ACTION' },
        { ConstraintName: 'FK_Artifact_MJArtifact', TableName: 'Artifact', DeleteRule: 'NO ACTION' },
    ];
    const indexes = [
        { TableName: 'Minute', ColumnName: 'MJArtifactID' },
        { TableName: 'Minute', ColumnName: 'ApprovedArtifactVersionID' },
        { TableName: 'Artifact', ColumnName: 'MJArtifactID' },
    ];

    const provider = {
        Entities: [],
        PlatformKey: platform,
        ExecuteSQL: async <T extends object>(query: string): Promise<T[]> => {
            const lower = query.toLowerCase();
            if (lower.includes('information_schema.tables')) {
                return c4Tables.map((t) => ({ TableName: platform === 'postgresql' ? t.toLowerCase() : t })) as T[];
            }
            if (lower.includes('information_schema.columns')) {
                return columns as T[];
            }
            if (lower.includes('foreign_keys') || lower.includes('referential_constraints')) {
                return fks as T[];
            }
            return indexes as T[];
        },
        RunView: vi.fn(async () => ({ Success: true, Results: [], RowCount: 0, TotalRowCount: 0, ExecutionTime: 1, ErrorMessage: '' })),
        RunViews: vi.fn(async () => []),
        GetEntityObject: vi.fn(),
    } as Partial<IMetadataProvider> & {
        PlatformKey: string;
        ExecuteSQL: <T extends object>(query: string) => Promise<T[]>;
    };
    return provider as IMetadataProvider & {
        PlatformKey: string;
        ExecuteSQL: <T extends object>(query: string) => Promise<T[]>;
    };
}

describe('Slice 4: C4 Integration Tests Suite & Hygiene', () => {
    it('registers all 8 bundles and lifecycles on IntegrationCheckRegistry', () => {
        BootstrapIntegrationRuntime();
        const registry = IntegrationCheckRegistry.Instance;
        const expectedBundles = [
            'committees-world',
            'c4-collaboration-meetings',
            'voting-motion-ballots',
            'minute-artifact-dual-read',
            'pg-parity-and-boundary',
            'committee-operations',
            'organization-scope',
            'seat-holder-writes',
        ];
        for (const bundle of expectedBundles) {
            expect(registry.GetBundle(bundle).length, `Bundle '${bundle}' must have checks`).toBeGreaterThan(0);
            expect(registry.GetLifecycle(bundle), `Bundle '${bundle}' must have lifecycle`).toBeDefined();
        }
        expect(CommitteesWorldChecks.length).toBe(11);
        expect(C4CollaborationMeetingsChecks.length).toBe(7);
        expect(VotingMotionBallotsChecks.length).toBe(5);
        expect(MinuteArtifactDualReadChecks.length).toBe(7);
        expect(PgParityAndBoundaryChecks.length).toBe(9);
        expect(CommitteeOperationsChecks.length).toBe(11);
        expect(OrganizationScopeChecks.length).toBe(11);
        expect(SeatHolderWritesChecks.length).toBe(8);
    });

    it('registers C4 custom entities, actions, and Space server drivers in ClassFactory', () => {
        BootstrapIntegrationRuntime();
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseEntity, 'Committees: Committees')).toBeDefined();
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseEntity, 'Committees: Terms')).toBeDefined();
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseEntity, 'Committees: Minutes')).toBeDefined();
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseEntity, 'Committees: Memberships')).toBeDefined();
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseAction, 'Committees.CreateMotionVote')).toBeDefined();
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseAction, 'Committees.SyncMotionResults')).toBeDefined();
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseAction, 'Committees.HandoffMeetingNoteToMinute')).toBeDefined();
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseSpaceTypeServerDriver, 'committee')).toBeDefined();
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseSpaceTypeServerDriver, 'committee-term')).toBeDefined();
    });

    it('executes PB5 catalog parity cleanly across both sqlserver and postgresql platforms', async () => {
        SetWorld({
            OrganizationID: '00000000-0000-4000-8000-000000000001',
            People: {},
            Users: {},
            Roles: {},
            Types: {},
            Committees: {},
            Terms: {},
            Meetings: {},
            MeetingGovernances: {},
            Motions: {},
            Elections: {},
            Minutes: {},
            Artifacts: {},
            MJArtifacts: {},
            MJArtifactVersions: {},
            MeetingNotes: {},
        });

        const pb5 = PgParityAndBoundaryChecks.find((c) => c.Id === 'pg-parity-and-boundary.PB5');
        expect(pb5).toBeDefined();

        for (const platform of ['sqlserver', 'postgresql'] as const) {
            const ctx: IntegrationCheckContext = {
                User: { ID: 'u-owner', Email: 'owner@test.local', Name: 'Owner' } as UserInfo,
                Provider: makeDualDbProvider(platform),
                Pool: undefined,
                Schema: '__mj',
                Storage: undefined,
            };
            await expect(pb5!.Fn(ctx)).resolves.toBeUndefined();
        }
    });

    it('contains zero dropped C3 entities, zero any/unknown casts, and zero BaseEntity .Get()/.Set() calls', () => {
        const droppedPattern = new RegExp(
            [
                'Committees:\\s*(Meetings|Attendances|Agenda Items|Video Providers|Ballots|Votes)',
                'mjBizAppsCommittees(Meeting|Attendance|AgendaItem|VideoProvider|Ballot|Vote)Entity',
                'BallotCloseService',
                'BallotService',
                'LoadCustomMeetingEntity',
                'ballot-sealing',
            ].join('|'),
        );
        const typeSafetyPattern = /\bany\b|as\s+unknown\b|\.(Get|Set)\(/;

        const files = walkFiles(INTEGRATION_SRC_DIR, new Set(['.ts'])).filter(
            (f) => !f.endsWith('c4-integration-suite.spec.ts'),
        );
        for (const file of files) {
            const content = readFileSync(file, 'utf8');
            const codeOnly = content.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
            const rel = relative(INTEGRATION_SRC_DIR, file);
            expect(content, `Legacy C3 reference in ${rel}`).not.toMatch(droppedPattern);
            expect(codeOnly, `Unsafe type/entity access in ${rel}`).not.toMatch(typeSafetyPattern);
        }

        const harnessContent = readFileSync(HARNESS_FILE, 'utf8');
        expect(harnessContent).not.toMatch(droppedPattern);
        expect(harnessContent).toContain('c4-collaboration-meetings');
        expect(harnessContent).toContain('voting-motion-ballots');
    });
});
