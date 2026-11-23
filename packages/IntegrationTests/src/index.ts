/**
 * @mj-biz-apps/committees-integration-tests
 *
 * Importing this module registers bundles on IntegrationCheckRegistry.
 *
 * BUNDLES
 *   committees-world   CW1–CW6   commit COM-WORLD (people, committees, terms, meetings, ballot, sign-in personas)
 *   ballot-sealing     BS1–BS8   the Votes row filter, CloseBallot/BallotProgress as the personas, the entity registrations
 *   committee-operations OP1–OP9 Committees.CreateCommittee / Committees.SetCommitteeMember through the operation dispatch (no COM-WORLD)
 *   organization-scope OS1–OS5   the Committees Organization Manager/Viewer roles and their row filters (no COM-WORLD)
 *   agenda-record-link RL1–RL3   AgendaItem.EntityID + RecordID (no COM-WORLD)
 *
 * COM-WORLD COMMITS. Re-run to refresh relative dates. ballot-sealing creates its own motions and ballots and removes them;
 * committee-operations creates its own committees, terms and memberships and removes them.
 */
import {
    LoadGeneratedEntities,
    LoadCustomMeetingEntity,
} from '@mj-biz-apps/committees-entities';
import { LoadCommitteesServer } from '@mj-biz-apps/committees-server';

LoadGeneratedEntities();
LoadCustomMeetingEntity();
LoadCommitteesServer();

import './checks/world.checks.js';
import './checks/ballot-sealing.checks.js';
import './checks/committee-operations.checks.js';
import './checks/organization-scope.checks.js';
import './checks/agenda-record-link.checks.js';

export { CommitteesWorldChecks } from './checks/world.checks.js';
export { BallotSealingChecks } from './checks/ballot-sealing.checks.js';
export { CommitteeOperationsChecks } from './checks/committee-operations.checks.js';
export { OrganizationScopeChecks } from './checks/organization-scope.checks.js';
export { AgendaRecordLinkChecks } from './checks/agenda-record-link.checks.js';
export * from './fixture.js';
export * from './world/world.js';
export * from './world/load-world.js';
