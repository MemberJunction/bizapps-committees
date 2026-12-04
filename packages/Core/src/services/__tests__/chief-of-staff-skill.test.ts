import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RunViewParams, RunViewResult, UserInfo } from '@memberjunction/core';

interface MjAppManifest {
  name: string;
  metadata?: { directory?: string };
}

interface RootSyncConfig {
  directoryOrder?: string[];
}

interface SkillSyncConfig {
  entity?: string;
  filePattern?: string;
  pull?: {
    filter?: string;
    relatedEntities?: Record<string, { entity: string; foreignKey: string }>;
  };
}

interface AgentSkillRecord {
  fields: {
    AgentID: string;
    SkillID: string;
    Status: string;
  };
  primaryKey: { ID: string };
  sync?: Record<string, string>;
}

interface SkillRecord {
  fields: {
    Name: string;
    Description: string;
    Instructions: string;
    Status: string;
    ActivationMode: string;
    Category?: string;
    IconClass?: string;
    CreatedByUserID: string;
  };
  relatedEntities?: {
    'MJ: AI Agent Skills'?: AgentSkillRecord[];
  };
  primaryKey: { ID: string };
  sync?: Record<string, string>;
}

interface SimulatedAgent {
  ID: string;
  Name: string;
  BaseAgentID: string | null;
}

interface UserPersonLink {
  UserID: string;
  PersonID: string;
}

interface MembershipRow {
  ID: string;
  PersonID: string;
  CommitteeID: string;
  Status: 'Pending' | 'Active' | 'Suspended' | 'Ended';
}

interface CommitteeSpaceRow {
  ID: string;
  Name: string;
}

interface MotionBriefingRow {
  ID: string;
  CommitteeID: string;
  Name: string;
  VotingElectionID: string | null;
}

interface CommitteesDataset {
  userPeople: UserPersonLink[];
  committees: CommitteeSpaceRow[];
  memberships: MembershipRow[];
  motions: MotionBriefingRow[];
}

interface GovernanceBriefing {
  userId: string;
  visibleMotions: MotionBriefingRow[];
}

const UUID_V4_RE = /^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const SKILL_DIR = join(REPO_ROOT, 'metadata', 'chief-of-staff-skills');
const SKILL_FILE = join(SKILL_DIR, '.chief-of-staff-committees-skill.json');

function readJsonFile<T>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, 'utf8')) as T;
}

function makeUser(id: string, email: string): UserInfo {
  return { ID: id, Email: email, Name: email } as UserInfo;
}

function resolveEffectiveSkillNames(
  agent: SimulatedAgent,
  allAgents: SimulatedAgent[],
  skills: SkillRecord[],
): string[] {
  const lineage = new Set<string>([agent.Name]);
  let cursor: SimulatedAgent | undefined = agent;
  while (cursor?.BaseAgentID) {
    const parent = allAgents.find((a) => a.ID === cursor?.BaseAgentID);
    if (!parent || lineage.has(parent.Name)) break;
    lineage.add(parent.Name);
    cursor = parent;
  }

  return skills
    .filter((skill) => skill.fields.Status === 'Active')
    .filter((skill) =>
      (skill.relatedEntities?.['MJ: AI Agent Skills'] ?? []).some((grant) => {
        if (grant.fields.Status !== 'Active') return false;
        const prefix = '@lookup:MJ: AI Agents.Name=';
        return grant.fields.AgentID.startsWith(prefix) && lineage.has(grant.fields.AgentID.slice(prefix.length));
      }),
    )
    .map((skill) => skill.fields.Name);
}

/**
 * Typed RunView harness modeling C4 `fnCollaborationAccess` RLS isolation across
 * Committee Spaces (`Committees: Motions` scoped by active `Committees: Memberships`).
 */
class CommitteesRlsRunViewHarness {
  private readonly dataset: CommitteesDataset;

  constructor(dataset: CommitteesDataset) {
    this.dataset = dataset;
  }

  public async RunView<T>(params: RunViewParams, contextUser: UserInfo): Promise<RunViewResult<T>> {
    if (params.EntityName !== 'Committees: Motions') {
      return {
        Success: false,
        Results: [],
        UserViewRunID: '',
        RowCount: 0,
        TotalRowCount: 0,
        ExecutionTime: 0,
        ErrorMessage: `Unsupported entity in test harness: ${params.EntityName}`,
      };
    }

    const callerPeople = new Set(
      this.dataset.userPeople.filter((link) => link.UserID === contextUser.ID).map((link) => link.PersonID),
    );
    const accessibleCommittees = new Set(
      this.dataset.memberships
        .filter((m) => callerPeople.has(m.PersonID) && m.Status === 'Active')
        .map((m) => m.CommitteeID),
    );

    const visibleMotions = this.dataset.motions.filter((motion) =>
      accessibleCommittees.has(motion.CommitteeID),
    );

    return {
      Success: true,
      Results: visibleMotions as T[],
      UserViewRunID: '',
      RowCount: visibleMotions.length,
      TotalRowCount: visibleMotions.length,
      ExecutionTime: 1,
      ErrorMessage: '',
    };
  }
}

async function queryGovernanceMotionsBriefing(
  runView: CommitteesRlsRunViewHarness,
  contextUser: UserInfo,
): Promise<GovernanceBriefing> {
  const res = await runView.RunView<MotionBriefingRow>(
    { EntityName: 'Committees: Motions', ResultType: 'simple' },
    contextUser,
  );
  if (!res.Success) {
    throw new Error('Committees Chief of Staff RunView read failed');
  }
  return { userId: contextUser.ID, visibleMotions: res.Results };
}

describe('Committees Chief of Staff skill — metadata & auto-install integrity', () => {
  it('wires metadata/chief-of-staff-skills into mj-app.json and metadata/.mj-sync.json', () => {
    const appManifest = readJsonFile<MjAppManifest>(join(REPO_ROOT, 'mj-app.json'));
    expect(appManifest.metadata?.directory).toBe('metadata');

    const rootSync = readJsonFile<RootSyncConfig>(join(REPO_ROOT, 'metadata', '.mj-sync.json'));
    expect(rootSync.directoryOrder).toContain('chief-of-staff-skills');

    const skillSync = readJsonFile<SkillSyncConfig>(join(SKILL_DIR, '.mj-sync.json'));
    expect(skillSync.entity).toBe('MJ: AI Skills');
    expect(skillSync.pull?.relatedEntities?.['MJ: AI Agent Skills']?.foreignKey).toBe('SkillID');
  });

  it('declares a valid Chief of Staff skill with UUIDv4 keys, zero sync blocks, real Committees entities, and Pepper inheritance', () => {
    const records = readJsonFile<SkillRecord[]>(SKILL_FILE);
    expect(records).toHaveLength(1);

    const skill = records[0];
    expect(skill.sync).toBeUndefined();
    expect(skill.primaryKey.ID).toMatch(UUID_V4_RE);
    expect(skill.fields.Name).toBe('Committees & Governance');
    expect(skill.fields.Status).toBe('Active');
    expect(skill.fields.ActivationMode).toBe('Auto');
    expect(skill.fields.CreatedByUserID).toBe('@lookup:MJ: Users.Name=System');

    const grants = skill.relatedEntities?.['MJ: AI Agent Skills'] ?? [];
    expect(grants).toHaveLength(1);
    expect(grants[0].sync).toBeUndefined();
    expect(grants[0].primaryKey.ID).toMatch(UUID_V4_RE);
    expect(grants[0].fields.AgentID).toBe('@lookup:MJ: AI Agents.Name=Chief of Staff');
    expect(grants[0].fields.SkillID).toBe('@parent:ID');
    expect(grants[0].fields.Status).toBe('Active');

    expect(skill.fields.Instructions.startsWith('@file:')).toBe(true);
    const templatePath = join(SKILL_DIR, skill.fields.Instructions.slice('@file:'.length));
    expect(existsSync(templatePath)).toBe(true);

    const markdown = readFileSync(templatePath, 'utf8');
    expect(markdown).toContain('Committees: Committees');
    expect(markdown).toContain('Committees: Terms');
    expect(markdown).toContain('Committees: Memberships');
    expect(markdown).toContain('Committees: Meeting Governances');
    expect(markdown).toContain('MJ_BizApps_Tasks: Meetings');
    expect(markdown).toContain('Committees: Motions');
    expect(markdown).toContain('MJ_BizApps_Voting: Elections');
    expect(markdown).toContain('Committees: Minutes');
    expect(markdown).not.toContain('Committees: Meetings');
    expect(markdown).not.toContain('Committees: Ballots');
    expect(markdown).not.toContain('Committees: Votes');
    expect(markdown).toContain('RunView');
    expect(markdown).toMatch(/never execute raw SQL/i);

    const chiefTemplate: SimulatedAgent = {
      ID: '11111111-1111-4111-8111-111111111111',
      Name: 'Chief of Staff',
      BaseAgentID: null,
    };
    const pepper: SimulatedAgent = {
      ID: '22222222-2222-4222-8222-222222222222',
      Name: 'Pepper',
      BaseAgentID: chiefTemplate.ID,
    };
    expect(resolveEffectiveSkillNames(pepper, [chiefTemplate, pepper], records)).toEqual([
      'Committees & Governance',
    ]);
  });
});

describe('Committees Chief of Staff skill — two-user RLS space isolation', () => {
  const dataset: CommitteesDataset = {
    userPeople: [
      { UserID: 'user-alice', PersonID: 'person-alice' },
      { UserID: 'user-bob', PersonID: 'person-bob' },
    ],
    committees: [
      { ID: 'comm-board', Name: 'Board of Directors' },
      { ID: 'comm-audit', Name: 'Audit Committee' },
    ],
    memberships: [
      { ID: 'mem-alice-board', PersonID: 'person-alice', CommitteeID: 'comm-board', Status: 'Active' },
      { ID: 'mem-bob-audit', PersonID: 'person-bob', CommitteeID: 'comm-audit', Status: 'Active' },
    ],
    motions: [
      { ID: 'motion-board-1', CommitteeID: 'comm-board', Name: 'Approve Board Charter', VotingElectionID: 'el-1' },
      { ID: 'motion-audit-1', CommitteeID: 'comm-audit', Name: 'Approve Audit Plan', VotingElectionID: 'el-2' },
    ],
  };

  it('gives Member A and Member B distinct committee motion views strictly honoring Space RLS', async () => {
    const harness = new CommitteesRlsRunViewHarness(dataset);
    const alice = makeUser('user-alice', 'alice@governance.example');
    const bob = makeUser('user-bob', 'bob@governance.example');

    const [briefAlice, briefBob] = await Promise.all([
      queryGovernanceMotionsBriefing(harness, alice),
      queryGovernanceMotionsBriefing(harness, bob),
    ]);

    expect(briefAlice.visibleMotions.map((m) => m.ID)).toEqual(['motion-board-1']);
    expect(briefBob.visibleMotions.map((m) => m.ID)).toEqual(['motion-audit-1']);
  });
});
