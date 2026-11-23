/**
 * @mj-biz-apps/committees-core-entities-server
 *
 * Server-only business logic for the Committees OpenApp. Everything here
 * depends on server-only packages (AI engine/agents, credentials → AWS SDK,
 * Express middleware) and therefore MUST NOT be reachable from the browser
 * bundle — that is why it lives here rather than in the browser-safe
 * `@mj-biz-apps/committees-core` package.
 *
 * The Committees server bootstrap (`@mj-biz-apps/committees-server`) side-effect
 * imports this package so the video-provider @RegisterClass decorators and the
 * upload-proxy middleware registration fire at startup.
 */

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
export { BallotReminderService } from './services/BallotReminderService.js';
export { BallotCloseService } from './services/BallotCloseService.js';
export type { BallotCloseMode, BallotCloseOutcome, BallotCloseResult, BallotProgressResult, BallotVoterProgress } from './services/BallotCloseService.js';
export type { RemindResult } from './services/BallotReminderService.js';
export type { SuccessorSuggestion, SuggestSuccessorsResult } from './services/SuccessionSuggestionService.js';
export type { MinutesDraftResult, MinutesSaveResult } from './services/MinutesService.js';

// Video-conferencing contract + orchestration service
export { VideoProviderBase } from './drivers/VideoProviderBase.js';
export type {
    MeetingAttendee,
    VideoMeetingInput,
    VideoMeetingResult,
    VideoProviderCredentials,
} from './drivers/VideoProviderBase.js';
export { VideoProviderService } from './services/VideoProviderService.js';
export type { ProvisionVideoMeetingResult } from './services/VideoProviderService.js';

// Video-provider drivers — named exports so the class-registration manifest
// generator can import them; importing also fires their @RegisterClass decorators.
export { ZoomVideoProvider } from './drivers/ZoomVideoProvider.js';
export { TeamsVideoProvider } from './drivers/TeamsVideoProvider.js';
export { GoogleMeetVideoProvider } from './drivers/GoogleMeetVideoProvider.js';

// Express middleware — self-registers via @RegisterClass; contributes the /api/upload-proxy
// preflight through ConfigureExpressApp and the authenticated PUT/POST upload routes through
// GetPostAuthMiddleware (behind MJServer's unified auth).
export { UploadProxyMiddleware } from './middleware/UploadProxyMiddleware.js';

// Entity event handlers (committee notifications)
export { InitCommitteeNotificationHandler } from './event-handlers/CommitteeNotificationHandler.js';

// Remote Operations: Committees.CreateCommittee and Committees.SetCommitteeMember (server bodies; the
// contracts are in @mj-biz-apps/committees-core), and the access rule they apply, which a host app can
// replace by registering a subclass under COMMITTEE_ORGANIZATION_ACCESS_KEY with a higher priority.
export { CreateCommitteeServerOperation } from './operations/CreateCommitteeServerOperation.js';
export { SetCommitteeMemberServerOperation } from './operations/SetCommitteeMemberServerOperation.js';
export { CommitteeOrganizationAccess, COMMITTEE_ORGANIZATION_ACCESS_KEY } from './operations/CommitteeOrganizationAccess.js';
export type { CommitteeAccessTarget } from './operations/CommitteeOrganizationAccess.js';
export { CommitteeOperationSupport, COMMITTEES_OPERATION_FORBIDDEN } from './operations/CommitteeOperationSupport.js';
