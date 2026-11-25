---
"@mj-biz-apps/committees-core": minor
"@mj-biz-apps/committees-core-entities-server": minor
"@mj-biz-apps/committees-server": minor
"@mj-biz-apps/committees-integration-tests": minor
"@mj-biz-apps/committees-ng": minor
---

Who may call the Committees operations is tightened, and staff is decided by role.

- **Staff by role.** `CommitteeOrganizationAccess.IsCommitteesStaff`, and `CommitteeAuthorization.IsStaffUser` in the server mutations (minutes, ballot close/progress/remind, succession, video), no longer accept an `MJ: User Applications` row for `Committee Management`, which any UI user can create for themselves. Staff hold the new `Committees Staff` role (`metadata/security-roles`) or a role the `Committee Management` application grants `CanAdmin` (`Developer` by default).
- **Acting for an organization needs a write grant.** `CanActForOrganization` admits staff, or a holder of `Committees Organization Manager` whose person belongs to the organization; belonging alone (a Member, Employee, Board Member or Volunteer relationship) no longer lets a user create committees or manage members. A host's `CanActForOrganization` override (Credentialing's `CredentialingCommitteeAccess`) still decides first.
- **Officer roles.** `SetCommitteeMember` refuses an officer role (`Committees: Roles.IsOfficer`) unless the caller may assign officers (`CanAssignOfficerRoles`: whoever acts for the committee's organization, or staff for a committee with none), `FORBIDDEN`. A committee's own officers still manage its members but cannot seat officers.
- **The person must belong.** A person seated on an organization's committee must have a current membership-type relationship to that organization (`MaySeatPerson`, a hook a host overrides), else `REFUSED`.
- **A new `RoleID` for an existing member** changes their role, under the officer rule, instead of being silently ignored.
- **Duplicate names past 1,000 committees.** `CreateCommittee`'s duplicate-name read is narrowed in SQL to the names that can match (`CommitteeOperationRules.NameLikePattern`, escaped) and uncapped (`IgnoreMaxRows`), so it no longer stops at the default row limit.
- `CommitteeAuthorization` and `BallotReminderService` read through the request's provider (`CommitteeAuthorization.RequestProvider`; `new BallotReminderService(provider)`) instead of `Metadata.Provider`. `CommitteeAuthorization`'s public methods now take the provider as their last argument.

- **The Angular permission helper agrees with the server.** `CommitteePermissionHelper.IsStaffUser` decides staff by the same rule (`Committees Staff`, or a role Committee Management grants `CanAdmin`), from the user's `UserRoles` and `UserInfoEngine`'s application-role catalog, and no longer reads `MJ: User Applications`, so an installer no longer sees management controls the server refuses. A `Committees Organization Manager` who belongs to a committee's organization gets that committee's management permissions (`CanManageMembers`, `CanManageMeetings`, `CanEditCommittee`), not staff.

`committees-core-entities-server` and `committees-server` gain Vitest suites. The `committee-operations` integration bundle picks its staff user by role and a person who belongs to the organization.
