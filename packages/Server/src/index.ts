/**
 * Committees Server Bootstrap
 * Import this package and call LoadCommitteesServer() to register
 * all Committees entity classes, Collaboration Space drivers, actions, and services with MJ.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Import generated and action packages to trigger @RegisterClass decorators
import '@mj-biz-apps/committees-entities';
import { LoadCommitteesActions } from '@mj-biz-apps/committees-actions';

// Import browser-safe core services to trigger any class registrations
import '@mj-biz-apps/committees-core';

// Import server-only business logic (Collaboration Space drivers, AI services,
// upload-proxy middleware, notification + voting sync handlers).
import {
    CommitteeSpaceServerDriver,
    COMMITTEE_MEMBERSHIP_SYNC_SOURCE,
    EnsureMeetingGovernanceServerOperation,
    InitCommitteeNotificationHandler,
    LoadCommitteeSpaceDrivers,
    LoadMeetingGovernanceEntityServer,
    TermSpaceServerDriver,
    UploadProxyMiddleware,
} from '@mj-biz-apps/committees-core-entities-server';

// Re-export Collaboration drivers, actions, and middleware so the class-registration
// manifest generator can reference them directly from @mj-biz-apps/committees-server.
export {
    CommitteeSpaceServerDriver,
    COMMITTEE_MEMBERSHIP_SYNC_SOURCE,
    TermSpaceServerDriver,
    UploadProxyMiddleware,
    LoadCommitteeSpaceDrivers,
    LoadCommitteesActions,
};

// The committee-scoped authorization the resolvers apply; the integration harness drives it the way the resolvers do.
export { CommitteeAuthorization } from './authorization/CommitteeAuthorization.js';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

/**
 * Resolver paths for TypeGraphQL schema building.
 * Includes both the CodeGen-generated entity resolvers and the hand-written
 * custom resolvers. Pass these to createMJServer({ resolverPaths }) along
 * with other resolver paths.
 */
export const RESOLVER_PATHS: string[] = [
    resolve(__dirname, 'generated/*.js'),
    resolve(__dirname, 'resolvers/*.js'),
];

/**
 * Bootstrap function — call this from MJAPI's index.ts to register
 * all Committees classes, Collaboration Space drivers, actions, and services.
 */
export function LoadCommitteesServer(): void {
    LoadCommitteeSpaceDrivers();
    LoadMeetingGovernanceEntityServer();
    void EnsureMeetingGovernanceServerOperation;
    LoadCommitteesActions();

    // Wire up entity event handlers for notifications, seat sync, and voting tally sync
    InitCommitteeNotificationHandler();

    console.log('[Committees] Server loaded');
}
