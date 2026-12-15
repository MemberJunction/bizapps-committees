---
"@mj-biz-apps/committees-core": minor
"@mj-biz-apps/committees-core-entities-server": minor
"@mj-biz-apps/committees-server": minor
"@mj-biz-apps/committees-integration-tests": minor
"@mj-biz-apps/committees-ng": minor
---

Who may call the Committees operations is tightened, and staff is decided by role.

- **Staff by role.** `CommitteeOrganizationAccess.IsCommitteesStaff`, and `CommitteeAuthorization.IsStaffUser` in the server mutations (minutes, succession), no longer accept an `MJ: User Applications` row for `Committee Management`, which any UI user can create for themselves. Staff hold the new `Committees Staff` role (`metadata/security-roles`) or a role the `Committee Management` application grants `CanAdmin` (`Developer` by default). A host that gives `Developer` to people who are not Committees staff sets `CanAdmin = 0` on that one `MJ: Application Roles` row; the baseline writes it once and nothing writes it back.
- **Acting for an organization needs a write grant.** `CanActForOrganization` admits staff, or a holder of `Committees Organization Manager` whose person belongs to the organization; belonging alone (a Member, Employee, Board Member or Volunteer relationship) no longer lets a user create committees or manage members. A host's `CanActForOrganization` override (Credentialing's `CredentialingCommitteeAccess`) still decides first.
- **Officer roles.** `SetCommitteeMember` refuses an officer role (`Committees: Roles.IsOfficer`) unless the caller may assign officers (`CanAssignOfficerRoles`: whoever acts for the committee's organization, or staff for a committee with none), `FORBIDDEN`. A committee's own officers still manage its plain members but cannot seat officers.
- **Ending an officer.** `SetCommitteeMember` with `Active: false` refuses to end the membership of a person who holds an officer role unless the caller may assign officers (the same `CanAssignOfficerRoles` rule), `FORBIDDEN` with `CommitteeOperationRules.OfficerRemovalReason`. A committee's secretary can no longer remove its chair.
- **The person must belong.** A person seated on an organization's committee must have a current membership-type relationship to that organization (`MaySeatPerson`, a hook a host overrides), else `REFUSED`.
- **A new `RoleID` for an existing member** changes their role, under the officer rule, instead of being silently ignored. Moving a member who holds an officer role to another role needs `CanAssignOfficerRoles` too (`FORBIDDEN` with `CommitteeOperationRules.OfficerRoleChangeReason`), so one officer cannot demote another; a direct save answers the same reason.
- **Duplicate names past 1,000 committees.** `CreateCommittee`'s duplicate-name read is narrowed in SQL to the names that can match (`CommitteeOperationRules.NameLikePattern`, escaped) and uncapped (`IgnoreMaxRows`), so it no longer stops at the default row limit.
- **Direct saves follow the operations' rules.** `Committees Organization Manager` holds filtered create, update and delete on `Committees: Committees` and `Committees: Memberships`, so a row saved directly (a GraphQL mutation, an Explorer form, the roster screens) used to skip what the operations check. Two server-side entity classes, registered by importing `@mj-biz-apps/committees-core-entities-server`, now apply them to a caller whose standing is that role (not the system user, not Committees staff; everyone else saves as before):
  - `MembershipEntityServer`: a new membership, or one moved to another person or term, needs `MaySeatPerson`; giving, replacing or ending (by status or by delete) an officer role needs `CanAssignOfficerRoles`.
  - `CommitteeEntityServer`: a new committee, or one whose name, organization or parent changed, is saved in one transaction under the organization's lock, with the name normalized; it needs `CanActForOrganization`, a name no other committee of the organization that is not Dissolved uses, and a parent of the same organization.
  - A rule that cannot be read refuses the save.
- **No organization-less motions for an Organization Manager.** The `Committees: Organization New Motions` row filter no longer admits a motion with no committee, meeting and agenda item, which belonged to no organization. It now equals `Committees: Organization Motions`.
- `CommitteeAuthorization` reads through the request's provider (`CommitteeAuthorization.RequestProvider`) instead of `Metadata.Provider`. Its public methods take the provider as an optional last argument (`Metadata.Provider` when omitted, for callers outside a request).

- **The Angular permission helper agrees with the server.** `CommitteePermissionHelper.IsStaffUser` decides staff by the same rule (`Committees Staff`, or a role Committee Management grants `CanAdmin`), from the user's `UserRoles` and `UserInfoEngine`'s application-role catalog, and no longer reads `MJ: User Applications`, so an installer no longer sees management controls the server refuses. A `Committees Organization Manager` who belongs to a committee's organization gets that committee's management permissions (`CanManageMembers`, `CanManageMeetings`, `CanEditCommittee`), not staff.

`committees-core-entities-server` and `committees-server` gain Vitest suites. The `committee-operations` integration bundle picks its staff user by role and a person who belongs to the organization.
