---
"@mj-biz-apps/committees-core-entities-server": patch
---

Two subpath exports, so a host's server code and its unit tests can use Committees' operations without the package entry, which loads `@memberjunction/server` (the upload middleware) and with it MJServer's configuration validation: `@mj-biz-apps/committees-core-entities-server/access` exports only the access rule a host replaces (`CommitteeOrganizationAccess`, `COMMITTEE_ORGANIZATION_ACCESS_KEY`, `CommitteeAccessTarget`), and `@mj-biz-apps/committees-core-entities-server/operations` also exports the server operations (`CreateCommitteeServerOperation`, `SetCommitteeMemberServerOperation`), so naming them registers them wherever the host's code runs.
