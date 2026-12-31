/**
 * The committee operations' server side on its own: `Committees.CreateCommittee`,
 * `Committees.SetCommitteeMember`, and `Committees.EnsureMeetingGovernance`
 * (loading this module registers them), and `CommitteeOrganizationAccess`, the rule a host replaces to say who may
 * call them.
 *
 * A host whose server code calls these operations in-process imports this subpath
 * (`@mj-biz-apps/committees-core-entities-server/operations`) and names the operation classes, so they are
 * registered wherever its code runs. The package entry would also do that, but it loads `@memberjunction/server`
 * (the upload middleware) and with it MJServer's configuration, which a host's unit tests do not have.
 */
export { CreateCommitteeServerOperation } from './operations/CreateCommitteeServerOperation.js';
export { EnsureMeetingGovernanceServerOperation } from './operations/EnsureMeetingGovernanceServerOperation.js';
export { MeetingGovernanceEntityServer, LoadMeetingGovernanceEntityServer } from './MeetingGovernanceEntityServer.js';
export { SetCommitteeMemberServerOperation } from './operations/SetCommitteeMemberServerOperation.js';
export { CommitteeOrganizationAccess, COMMITTEE_ORGANIZATION_ACCESS_KEY } from './operations/CommitteeOrganizationAccess.js';
export type { CommitteeAccessTarget } from './operations/CommitteeOrganizationAccess.js';
