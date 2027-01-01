/**
 * @mj-biz-apps/committees-core-entities-server
 *
 * Server-only business logic for the Committees OpenApp — Collaboration Space drivers
 * (`CommitteeSpaceServerDriver`, `TermSpaceServerDriver`), AI-backed bulk import and
 * minutes generation, notification & voting sync handlers, and upload-proxy middleware.
 * Kept out of the browser-safe `@mj-biz-apps/committees-core` package.
 */

// Collaboration Space Type drivers (self-register via @RegisterClass)
export {
    CommitteeSpaceServerDriver,
    COMMITTEE_MEMBERSHIP_SYNC_SOURCE,
} from './drivers/CommitteeSpaceServerDriver.js';
export { TermSpaceServerDriver } from './drivers/TermSpaceServerDriver.js';
export {
    COMMITTEES_ENTITY_ID,
    FindOpenLinkedElectionsForCommittee,
    ResolveEffectiveCommitteeReadOnlyState,
} from './drivers/committee-driver-helpers.js';

// AI-backed services (used by the GraphQL resolvers in committees-server)
export { BulkImportService } from './services/BulkImportService.js';
export type {
    ImportProblem,
    ImportCommitteeRow,
    ImportTermRow,
    ImportPersonRow,
    ImportMembershipRow,
    ImportPlan,
    AnalyzeResult,
    ImportRowError,
    ConfirmResult,
} from './services/BulkImportService.js';

export { MinutesService } from './services/MinutesService.js';
export { SuccessionSuggestionService } from './services/SuccessionSuggestionService.js';
export type { SuccessorSuggestion, SuggestSuccessorsResult } from './services/SuccessionSuggestionService.js';
export type { MinutesDraftResult, MinutesSaveResult } from './services/MinutesService.js';

// Express middleware — self-registers via @RegisterClass; contributes the /api/upload-proxy
// preflight through ConfigureExpressApp and the authenticated PUT/POST upload routes through
// GetPostAuthMiddleware (behind MJServer's unified auth).
export { UploadProxyMiddleware } from './middleware/UploadProxyMiddleware.js';

// Entity event handlers (committee notifications, seat sync, voting election tally sync)
export {
    InitCommitteeNotificationHandler,
    COMMITTEE_NOTIFICATION_TYPES,
    COMMITTEE_NOTIFICATION_TYPE_IDS,
} from './event-handlers/CommitteeNotificationHandler.js';
export type { Edge10SendNotificationParams } from './event-handlers/CommitteeNotificationHandler.js';

import { CommitteeSpaceServerDriver } from './drivers/CommitteeSpaceServerDriver.js';
import { TermSpaceServerDriver } from './drivers/TermSpaceServerDriver.js';
import { UploadProxyMiddleware } from './middleware/UploadProxyMiddleware.js';

/**
 * Tree-shake-safe bootstrap helper ensuring server drivers and middleware decorators are evaluated.
 */
export function LoadCommitteeSpaceDrivers(): readonly [
    typeof CommitteeSpaceServerDriver,
    typeof TermSpaceServerDriver,
    typeof UploadProxyMiddleware,
] {
    return [CommitteeSpaceServerDriver, TermSpaceServerDriver, UploadProxyMiddleware];
}

// Remote Operations: Committees.CreateCommittee and Committees.SetCommitteeMember (server bodies; the
// contracts are in @mj-biz-apps/committees-core), and the access rule they apply, which a host app can
// replace by registering a subclass under COMMITTEE_ORGANIZATION_ACCESS_KEY with a higher priority.
// Server-side rules for rows saved directly by a `Committees Organization Manager`. Importing this package
// registers both classes above the browser-safe ones in `@mj-biz-apps/committees-entities`.
export { CommitteeEntityServer, LoadCommitteeEntityServer } from './CommitteeEntityServer.js';
export { MembershipEntityServer, LoadMembershipEntityServer } from './MembershipEntityServer.js';
export { MeetingGovernanceEntityServer, LoadMeetingGovernanceEntityServer } from './MeetingGovernanceEntityServer.js';
export { MeetingGovernanceCorrelationService } from './services/MeetingGovernanceCorrelationService.js';
export type {
    EnsureMeetingGovernanceOptions,
    EnsureMeetingGovernanceResult,
} from './services/MeetingGovernanceCorrelationService.js';
export {
    AcquireMeetingTransactionLock,
    BuildMeetingLockResource,
    CollectStructuredErrorCodes,
    CollectStructuredErrorDiagnostics,
    IsPostgresLockTimeout,
    MEETING_LOCK_TIMEOUT_MS,
} from './services/MeetingLockSupport.js';
export type { MeetingLockAcquisitionResult } from './services/MeetingLockSupport.js';
export { ScopedManagerWrites } from './ScopedManagerWrites.js';
export { CreateCommitteeServerOperation } from './operations/CreateCommitteeServerOperation.js';
export { EnsureMeetingGovernanceServerOperation } from './operations/EnsureMeetingGovernanceServerOperation.js';
export { SetCommitteeMemberServerOperation } from './operations/SetCommitteeMemberServerOperation.js';
export { CommitteeOrganizationAccess, COMMITTEE_ORGANIZATION_ACCESS_KEY } from './operations/CommitteeOrganizationAccess.js';
export type { CommitteeAccessTarget } from './operations/CommitteeOrganizationAccess.js';
export { CommitteeOperationSupport, COMMITTEES_OPERATION_FORBIDDEN } from './operations/CommitteeOperationSupport.js';
export { CommitteeOwnerSeats } from './operations/CommitteeOwnerSeats.js';
