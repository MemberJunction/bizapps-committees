/**
 * @mj-biz-apps/committees-integration-tests
 *
 * Importing this module registers all 8 integration check bundles on IntegrationCheckRegistry:
 *   committees-world            CW1-CW11  commit COM-WORLD (Spaces, Tasks Meetings, MeetingGovernance, Voting, MJ Docs)
 *   c4-collaboration-meetings   C4_1-C4_7 IsA Committee/Term Spaces, SyncCommitteeSeats, seat lock, max-1-open-term, Tasks/Governance
 *   voting-motion-ballots       VM1-VM5   CreateMotionVoteAction, open-election close refusal, CastBallot, SyncMotionResultsAction, secrecy
 *   minute-artifact-dual-read   DR1-DR7   MJ Docs dual-read, ApprovedArtifactVersionID pinning, opt-in bridging, MeetingNote handoff
 *   pg-parity-and-boundary      PB1-PB9   adversarial boundaries, Category C Notes, SQL/PG catalog parity, 2-user C0300001 RLS, AgentContext, CoS, Command Center gate
 *   committee-operations        OP1-OP11  Committees.CreateCommittee / Committees.SetCommitteeMember through the operation dispatch (no COM-WORLD)
 *   organization-scope          OS1-OS11  the Committees Organization Manager/Viewer roles and their row filters (no COM-WORLD)
 *   seat-holder-writes          SW1-SW8   what a Space Participant creates and changes on a committee, by the seat they hold (no COM-WORLD)
 */
import '@mj-biz-apps/common-entities';
import { LoadBizAppsTasksServer } from '@mj-biz-apps/tasks-server';
import { LoadBizAppsCollaborationServer } from '@mj-biz-apps/collaboration-server';
import { LoadBizAppsVotingServer } from '@mj-biz-apps/voting-server';
import {
    LoadCustomCommitteeEntity,
    LoadCustomMembershipEntity,
    LoadCustomMinuteEntity,
    LoadCustomTermEntity,
    LoadGeneratedEntities,
} from '@mj-biz-apps/committees-entities';
import { LoadCommitteesActions } from '@mj-biz-apps/committees-actions';
import { LoadCommitteesServer } from '@mj-biz-apps/committees-server';

let runtimeBootstrapped = false;

export function BootstrapIntegrationRuntime(): void {
    if (runtimeBootstrapped) {
        return;
    }
    LoadBizAppsTasksServer();
    LoadBizAppsCollaborationServer();
    LoadBizAppsVotingServer();
    LoadGeneratedEntities();
    LoadCustomCommitteeEntity();
    LoadCustomTermEntity();
    LoadCustomMembershipEntity();
    LoadCustomMinuteEntity();
    LoadCommitteesActions();
    LoadCommitteesServer();
    runtimeBootstrapped = true;
}

BootstrapIntegrationRuntime();

import './checks/world.checks.js';
import './checks/c4-collaboration-meetings.checks.js';
import './checks/voting-motion-ballots.checks.js';
import './checks/minute-artifact-dual-read.check.js';
import './checks/pg-parity-and-boundary.check.js';
import './checks/committee-operations.checks.js';
import './checks/organization-scope.checks.js';
import './checks/seat-holder-writes.checks.js';

export { CommitteesWorldChecks } from './checks/world.checks.js';
export { C4CollaborationMeetingsChecks } from './checks/c4-collaboration-meetings.checks.js';
export { VotingMotionBallotsChecks } from './checks/voting-motion-ballots.checks.js';
export { MinuteArtifactDualReadChecks } from './checks/minute-artifact-dual-read.check.js';
export { PgParityAndBoundaryChecks } from './checks/pg-parity-and-boundary.check.js';
export { CommitteeOperationsChecks } from './checks/committee-operations.checks.js';
export { OrganizationScopeChecks } from './checks/organization-scope.checks.js';
export { SeatHolderWritesChecks } from './checks/seat-holder-writes.checks.js';
export * from './fixture.js';
export * from './world/world.js';
export * from './world/load-world.js';
