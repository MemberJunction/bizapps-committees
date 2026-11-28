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

interface BallotRow {
  ID: string;
  CommitteeID: string;
  MotionID: string;
  Status: 'Open' | 'Closed' | 'Cancelled';
  IsSealed: boolean;
}

interface VoteRow {
  ID: string;
  MotionID: string;
  MembershipID: string;
  VoteValue: 'Yes' | 'No' | 'Abstain' | 'Absent';
}

interface CommitteesDataset {
  userPeople: UserPersonLink[];
  memberships: MembershipRow[];
  ballots: BallotRow[];
  votes: VoteRow[];
}

interface GovernanceVoteBriefing {
  userId: string;
  visibleVotes: VoteRow[];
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
 * Typed RunView harness modeling `Committees: Visible Votes` RLS predicate from
 * `metadata/row-level-security-filters/.row-level-security-filters.json`:
 *   1. A vote the caller cast (caller's Person holds MembershipID), OR
 *   2. A roll-call vote on a motion that has no ballot, OR
 *   3. A vote on a Closed or Cancelled ballot where IsSealed = false.
 * Sealed ballots and Open ballots NEVER expose another member's vote.
 */
class CommitteesRlsRunViewHarness {
  private readonly dataset: CommitteesDataset;

  constructor(dataset: CommitteesDataset) {
    this.dataset = dataset;
  }

  public async RunView<T>(params: RunViewParams, contextUser: UserInfo): Promise<RunViewResult<T>> {
    if (params.EntityName !== 'Committees: Votes') {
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
    const callerMemberships = new Set(
      this.dataset.memberships.filter((m) => callerPeople.has(m.PersonID)).map((m) => m.ID),
    );
    const ballotByMotion = new Map(this.dataset.ballots.map((b) => [b.MotionID, b]));

    const visibleVotes = this.dataset.votes.filter((vote) => {
      if (callerMemberships.has(vote.MembershipID)) return true;
      const ballot = ballotByMotion.get(vote.MotionID);
      if (!ballot) return true; // Roll-call motion with no ballot
      return (ballot.Status === 'Closed' || ballot.Status === 'Cancelled') && !ballot.IsSealed;
    });

    return {
      Success: true,
      Results: visibleVotes as T[],
      UserViewRunID: '',
      RowCount: visibleVotes.length,
      TotalRowCount: visibleVotes.length,
      ExecutionTime: 1,
      ErrorMessage: '',
    };
  }
}

async function queryGovernanceVotesBriefing(
  runView: CommitteesRlsRunViewHarness,
  contextUser: UserInfo,
): Promise<GovernanceVoteBriefing> {
  const votesRes = await runView.RunView<VoteRow>(
    { EntityName: 'Committees: Votes', ResultType: 'simple' },
    contextUser,
  );
  if (!votesRes.Success) {
    throw new Error('Committees Chief of Staff RunView read failed');
  }
  return { userId: contextUser.ID, visibleVotes: votesRes.Results };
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
    expect(markdown).toContain('Committees: Meetings');
    expect(markdown).toContain('Committees: Memberships');
    expect(markdown).toContain('Committees: Ballots');
    expect(markdown).toContain('Committees: Votes');
    expect(markdown).toContain('Committees: Minutes');
    expect(markdown).toContain('Committees: Visible Votes');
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

describe('Committees Chief of Staff skill — two-user ballot secrecy RLS isolation', () => {
  const dataset: CommitteesDataset = {
    userPeople: [
      { UserID: 'user-alice', PersonID: 'person-alice' },
      { UserID: 'user-bob', PersonID: 'person-bob' },
    ],
    memberships: [
      { ID: 'mem-alice', PersonID: 'person-alice', CommitteeID: 'comm-board', Status: 'Active' },
      { ID: 'mem-bob', PersonID: 'person-bob', CommitteeID: 'comm-board', Status: 'Active' },
    ],
    ballots: [
      { ID: 'ballot-open', CommitteeID: 'comm-board', MotionID: 'motion-open', Status: 'Open', IsSealed: false },
      { ID: 'ballot-sealed', CommitteeID: 'comm-board', MotionID: 'motion-sealed', Status: 'Closed', IsSealed: true },
      { ID: 'ballot-public-closed', CommitteeID: 'comm-board', MotionID: 'motion-closed', Status: 'Closed', IsSealed: false },
    ],
    votes: [
      // Open ballot — each member sees ONLY their own vote.
      { ID: 'vote-open-alice', MotionID: 'motion-open', MembershipID: 'mem-alice', VoteValue: 'Yes' },
      { ID: 'vote-open-bob', MotionID: 'motion-open', MembershipID: 'mem-bob', VoteValue: 'No' },
      // Sealed closed ballot — each member sees ONLY their own vote forever.
      { ID: 'vote-sealed-alice', MotionID: 'motion-sealed', MembershipID: 'mem-alice', VoteValue: 'No' },
      { ID: 'vote-sealed-bob', MotionID: 'motion-sealed', MembershipID: 'mem-bob', VoteValue: 'Yes' },
      // Unsealed closed ballot — both members see all votes.
      { ID: 'vote-closed-alice', MotionID: 'motion-closed', MembershipID: 'mem-alice', VoteValue: 'Yes' },
      { ID: 'vote-closed-bob', MotionID: 'motion-closed', MembershipID: 'mem-bob', VoteValue: 'Abstain' },
      // Roll-call motion (no ballot) — both members see all votes.
      { ID: 'vote-rollcall-alice', MotionID: 'motion-rollcall', MembershipID: 'mem-alice', VoteValue: 'Yes' },
      { ID: 'vote-rollcall-bob', MotionID: 'motion-rollcall', MembershipID: 'mem-bob', VoteValue: 'Yes' },
    ],
  };

  it('gives Member A and Member B distinct vote views while strictly enforcing Open and Sealed ballot secrecy', async () => {
    const harness = new CommitteesRlsRunViewHarness(dataset);
    const alice = makeUser('user-alice', 'alice@governance.example');
    const bob = makeUser('user-bob', 'bob@governance.example');

    const [briefAlice, briefBob] = await Promise.all([
      queryGovernanceVotesBriefing(harness, alice),
      queryGovernanceVotesBriefing(harness, bob),
    ]);

    const aliceVoteIds = briefAlice.visibleVotes.map((v) => v.ID);
    const bobVoteIds = briefBob.visibleVotes.map((v) => v.ID);

    // Alice sees her own open/sealed votes + unsealed closed + roll-call votes, NEVER Bob's open or sealed votes.
    expect(aliceVoteIds).toContain('vote-open-alice');
    expect(aliceVoteIds).toContain('vote-sealed-alice');
    expect(aliceVoteIds).toContain('vote-closed-bob');
    expect(aliceVoteIds).toContain('vote-rollcall-bob');
    expect(aliceVoteIds).not.toContain('vote-open-bob');
    expect(aliceVoteIds).not.toContain('vote-sealed-bob');

    // Bob sees his own open/sealed votes + unsealed closed + roll-call votes, NEVER Alice's open or sealed votes.
    expect(bobVoteIds).toContain('vote-open-bob');
    expect(bobVoteIds).toContain('vote-sealed-bob');
    expect(bobVoteIds).toContain('vote-closed-alice');
    expect(bobVoteIds).toContain('vote-rollcall-alice');
    expect(bobVoteIds).not.toContain('vote-open-alice');
    expect(bobVoteIds).not.toContain('vote-sealed-alice');

    expect(aliceVoteIds).not.toEqual(bobVoteIds);
  });
});
