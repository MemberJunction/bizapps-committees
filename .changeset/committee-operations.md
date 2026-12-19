---
"@mj-biz-apps/committees-core": patch
"@mj-biz-apps/committees-core-entities-server": patch
"@mj-biz-apps/committees-integration-tests": patch
"@mj-biz-apps/committees-ng": patch
---

Remote Operations for apps built on Committees, so they stop writing Committees' entities as the system user themselves:

- `Committees.CreateCommittee` (`CreateCommitteeOperation`): creates a committee for a BizApps Common organization. The name is unique among the organization's committees that are not Dissolved (trimmed, whitespace collapsed, ignoring case), checked under a lock on the organization; the type must exist; a parent must belong to the same organization; the committee is private unless the caller passes `IsPublic: true`.
- `Committees.SetCommitteeMember` (`SetCommitteeMemberOperation`): adds a person to the committee's Active term with the `Member` role (or a given role), or ends their Active memberships. A committee with no Active term gets one starting today, as long as its type's `DefaultTermMonths`, named for the years it spans (`2026-2027`).

The contracts and their pure rules (`CommitteeOperationRules`) are in `@mj-biz-apps/committees-core`; the server bodies, and the access rule they apply (`CommitteeOrganizationAccess`: Committees staff, a holder of `Committees Organization Manager` whose person belongs to the organization through a BizApps Common relationship, or an officer of the committee for its members), are in `@mj-biz-apps/committees-core-entities-server`. A host app replaces the access rule by registering a subclass under `COMMITTEE_ORGANIZATION_ACCESS_KEY` with a higher priority. The decisions are written up in `docs/committee-operations.md`. The integration suite gains a `committee-operations` bundle (OP1–OP9) that needs no COM-WORLD, and `test-harnesses/integration.mjs` now builds its pool from the data provider's own `mssql`. The `@mj-biz-apps/common-entities` floor is `^5.66.0` (for `ResolvePersonIDForUser`).
