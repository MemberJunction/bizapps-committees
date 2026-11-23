/**
 * The committee access contract on its own: `CommitteeOrganizationAccess`, the rule a host replaces to say
 * who may create committees and set members, and the key it registers under.
 *
 * A host's server package imports this subpath (`@mj-biz-apps/committees-core-entities-server/access`)
 * rather than the package entry, which also loads `@memberjunction/server` (the upload middleware) and with
 * it MJServer's configuration — so a host's unit tests would need a database configured just to declare
 * an access rule.
 */
export { CommitteeOrganizationAccess, COMMITTEE_ORGANIZATION_ACCESS_KEY } from './operations/CommitteeOrganizationAccess.js';
export type { CommitteeAccessTarget } from './operations/CommitteeOrganizationAccess.js';
