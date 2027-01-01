# @mj-biz-apps/committees-integration-tests

## 7.4.0

### Patch Changes

- Updated dependencies [6fd5cdc]
- Updated dependencies [0d8b98e]
- Updated dependencies [911508c]
- Updated dependencies [f753082]
  - @mj-biz-apps/committees-entities@7.4.0
  - @mj-biz-apps/committees-core@7.4.0
  - @mj-biz-apps/committees-core-entities-server@7.4.0
  - @mj-biz-apps/committees-server@7.4.0
  - @mj-biz-apps/committees-actions@7.4.0

## 7.3.0

### Minor Changes

- 3c1e12c: Who may call the Committees operations is tightened, and staff is decided by role.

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
  - **An Organization Manager writes only rows that are wholly the organization's.** The read filters accept a row when any one reference is the organization's, so used for a write they let a manager file a motion or a document under another organization's committee by naming one of their own meetings. Creates and updates of motions, documents, minutes and comments now use `Committees: Organization Motion Writes` (the former `Committees: Organization New Motions`, same record), `... Document Writes`, `... Minute Writes` and `... Comment Writes`: every reference that is set must be the organization's, and a motion, document or minute must name at least one. A motion with no committee and no meeting belongs to no organization and is refused. Two references are not checked: `TaskID` on a document or a comment and `VotingElectionID` on a motion, because a task and an election carry no committee or organization of their own.
  - **Upgrade note: assign `Committees Staff`.** Staff used to be whoever had the Committee Management application in `MJ: User Applications`. Staff is now a holder of the `Committees Staff` role, or of a role the application grants `CanAdmin`. A user who was staff only through `MJ: User Applications` loses the management controls after the upgrade until they are given `Committees Staff`.
  - **`Committees Staff` holds Collaboration's `Administer Spaces of Every Organization`** (`metadata/authorization-roles`), so staff can create a committee for an organization they do not belong to; Collaboration otherwise allows that only to a member of the organization.
  - **A committee always has an owner its creator can act as.** Collaboration gives an owner seat in an organization's committee only to someone who belongs to the organization, unless the system user writes the seat. For a creator who may create for the organization without belonging to it, the committee's server-side save now has the system user create the committee and seat the creator as an owner, in one transaction, so the creator can add terms, members and sub-committees and edit or dissolve it. `Committees.CreateCommittee` seats a `Committees Staff` caller as an owner the same way; an organization's manager is still given no seat. The committee driver no longer ignores a refused owner seat: the committee's save is taken back with the reason. A sub-committee under a parent the system user does not own, and a save inside a transaction group, are refused with Collaboration's reason. A caller the organization rules bind (an organization's manager who is not staff) is not handed to the system user either: their direct save keeps its organization lock and name rule.
  - **Reactivating a membership follows the rules of a new one.** Setting an ended membership back to Active runs `MaySeatPerson` and, for an officer role, `CanAssignOfficerRoles`, as seating the person would.
  - **Two committees with one name in one transaction.** Saved in a single `TransactionGroup`, the second committee of an organization with the same name is refused; the name check used to see neither of them.
  - **Both operations and a manager's direct committee save work on PostgreSQL.** The organization lock is taken with `pg_advisory_xact_lock` after a `lock_timeout` set in its own statement (a busy lock answers the same reason as on SQL Server), and the officer check no longer compares a boolean with `1`.
  - **`CanEditCommittee` is false for an organization's manager** in `CommitteePermissionHelper`: a committee's own details are its Collaboration space's, which the manager cannot change. It was true, for an edit the server refuses.
  - **The organization-scoped row filters work on PostgreSQL.** All twelve carry PostgreSQL text (`PlatformVariants`); they had SQL Server text only, which failed every read and write of the two roles there.
  - `CommitteeAuthorization` reads through the request's provider (`CommitteeAuthorization.RequestProvider`) instead of `Metadata.Provider`. Its public methods take the provider as an optional last argument (`Metadata.Provider` when omitted, for callers outside a request).

  - **The Angular permission helper agrees with the server.** `CommitteePermissionHelper.IsStaffUser` decides staff by the same rule (`Committees Staff`, or a role Committee Management grants `CanAdmin`), from the user's `UserRoles` and `UserInfoEngine`'s application-role catalog, and no longer reads `MJ: User Applications`, so an installer no longer sees management controls the server refuses. A `Committees Organization Manager` who belongs to a committee's organization gets that committee's management permissions (`CanManageMembers`, `CanManageMeetings`, `CanEditCommittee`), not staff.

  `committees-core-entities-server` and `committees-server` gain Vitest suites. The `committee-operations` integration bundle picks its staff user by role and a person who belongs to the organization.

- e9636eb: `Committees.CreateCommittee` takes the parent committee as `ParentID`, the space's own parent column, instead of the dropped `ParentCommitteeID`. The committee dialog, the server operation, the integration checks and `docs/committee-operations.md` use the new name.
- 6468040: Organization-scoped roles for apps that isolate organizations and do not give their users `UI`: `Committees Organization Manager` (create, read, update, delete) and `Committees Organization Viewer` (read) on committees, terms, memberships, meeting governance, motions, documents, minutes and comments, every grant row-filtered to the committees of the BizApps Common organizations the user belongs to (an Active `Member`, `Employee`, `Board Member` or `Volunteer` relationship of their person that has started and has not ended, found through the user's own People link or the deprecated `LinkedUserID`). Terms are matched through their Space `ParentID`, a committee's meetings through `Committees: Meeting Governances`. Both roles read Committees, Terms and `MJ_BizApps_Collaboration: Spaces` under one filter, `Committees: Organization Committee Spaces` (the organization's committees and their terms, and no other space), because Collaboration saves a space type only when every reader of its subtype reads Spaces under the same filter; `space-types` is pushed after the row filters and entity permissions so a fresh database accepts them. Ships as metadata JSON (`metadata/security-roles`, nine `Committees: Organization …` row filters, entity permissions); see `docs/organization-scoped-permissions.md`. A committee or term is a Collaboration space, so a user who holds only the manager role creates a committee through `Committees.CreateCommittee`; a direct save of a committee or term also needs Collaboration's rights on the space. The integration suite gains an `organization-scope` bundle (OS1–OS7). COM-WORLD now carries what that bundle and `committee-operations` need on an otherwise empty database (a second organization, a person's relationship to the world's organization, a `Committees Staff` user), and the harness configures Record Access on its provider as MJAPI and `mj test` do, so the database's row policies decide its reads and writes.
- e026621: `Space Participant` writes a committee's records under row filters, by the seat the user holds on the committee.

  - **Creates and updates are row-filtered.** Seven new row filters (`Committees: Seat Holder …`, `metadata/row-level-security-filters`, with PostgreSQL text) are attached to `Space Participant`'s create and update grants on `Committees: Memberships`, `Meeting Governances`, `Motions`, `Minutes`, `Artifacts` and `Comments`:
    - **Motions, documents, minutes, comments, meeting governance:** the row belongs to a committee the user holds an Active seat on whose seat role may contribute (`CanContribute`), and every committee, meeting, agenda item, document, mover, seconder and parent comment it names is of such a committee. A guest seat, or a seat that has ended, writes nothing.
    - **Memberships:** adding or changing a member takes an Active owner or admin seat on the committee (the committee's officers). Giving, changing or ending an officer role takes an owner seat (its Chair or Co-Chair). While a membership's term, person, role and status stay as they are, a member still updates their own membership and an officer any membership of their committee, which is what recording a renewal intent or a note does. Only a seat on the committee itself counts, not one inherited from a parent space.
  - **No unfiltered write on a committee's records, except for staff.** Every create, update and delete grant on those six entities carries a row filter, except the staff grant below, so each role's filters hold whatever other roles the user has. A unit test holds the metadata to that.
  - **`Committees Staff` holds create and update on those six entities in its own right** (`metadata/entity-permissions`, no row filter, no read or delete). A staff member who holds no seat on a committee manages its roster, motions, minutes, documents and comments. A host that makes another role staff through `Committee Management`'s `CanAdmin` gives that role the same grants (`Developer` and `Integration` hold them by default).
  - **`Committees Staff` holds Collaboration's `Configure Spaces`** (`metadata/authorization-roles`). Without it Collaboration refused a staff owner a change to a committee's own columns alone (mission, charter URL, `IsPublic`, type, a status other than dissolving), which the docs said staff could make.
  - **Direct saves by an Organization Manager are judged against the stored row.** `MembershipEntityServer` and `CommitteeEntityServer` decided what a save changes from the entity object's own record of its loaded values. They now read the row as stored (past the cache, as the system user) and compare with that, so an object filled with other values before the save is judged the same as one loaded from the database. Moving an officer's membership to another person or term now needs `CanAssignOfficerRoles`, as giving the role does. A saved membership whose stored row cannot be read is refused.
  - **Behavior change for hosts.** `Space Participant` writes these rows by the seat: creating or changing one takes a seat on the committee that may contribute, and adding a member or changing a member's role or status takes an officer's seat. `Committees Staff`, `Developer`, `Integration` and `Committees Organization Manager` write as before, and so do the Committees operations, which write as the system user. A host integration that writes these rows as a plain participant needs a seat on the committee or one of those roles.

  The integration suite gains a `seat-holder-writes` bundle (SW1–SW8) and `organization-scope` gains OS10 and OS11. `committee-operations`, `organization-scope` and `seat-holder-writes` now remove the committees and terms they create when they finish. See `docs/organization-scoped-permissions.md`.

### Patch Changes

- 9ef5f7b: Remote Operations for apps built on Committees, so they stop writing Committees' entities as the system user themselves:

  - `Committees.CreateCommittee` (`CreateCommitteeOperation`): creates a committee for a BizApps Common organization. The name is unique among the organization's committees that are not Dissolved (trimmed, whitespace collapsed, ignoring case), checked under a lock on the organization; the type must exist; a parent must belong to the same organization; the committee is private unless the caller passes `IsPublic: true`.
  - `Committees.SetCommitteeMember` (`SetCommitteeMemberOperation`): adds a person to the committee's Active term with the `Member` role (or a given role), or ends their Active memberships. A committee with no Active term gets one starting today, as long as its type's `DefaultTermMonths`, named for the years it spans (`2026-2027`).

  The contracts and their pure rules (`CommitteeOperationRules`) are in `@mj-biz-apps/committees-core`; the server bodies, and the access rule they apply (`CommitteeOrganizationAccess`: Committees staff, a holder of `Committees Organization Manager` whose person belongs to the organization through a BizApps Common relationship, or an officer of the committee for its members), are in `@mj-biz-apps/committees-core-entities-server`. A host app replaces the access rule by registering a subclass under `COMMITTEE_ORGANIZATION_ACCESS_KEY` with a higher priority. The decisions are written up in `docs/committee-operations.md`. The integration suite gains a `committee-operations` bundle (OP1–OP9) that needs no COM-WORLD, and `test-harnesses/integration.mjs` now builds its pool from the data provider's own `mssql`. The `@mj-biz-apps/common-entities` floor is `^5.66.0` (for `ResolvePersonIDForUser`).

- Updated dependencies [3c1e12c]
- Updated dependencies [9ef5f7b]
- Updated dependencies [e9c17ea]
- Updated dependencies [bc5da09]
- Updated dependencies [7cec5af]
- Updated dependencies [b3ce81c]
- Updated dependencies [e9636eb]
- Updated dependencies [2d49785]
- Updated dependencies [6468040]
- Updated dependencies [17aeab5]
- Updated dependencies [e026621]
  - @mj-biz-apps/committees-core@7.3.0
  - @mj-biz-apps/committees-core-entities-server@7.3.0
  - @mj-biz-apps/committees-server@7.3.0
  - @mj-biz-apps/committees-entities@7.3.0
  - @mj-biz-apps/committees-actions@7.3.0

## 7.2.0

### Patch Changes

- Updated dependencies [1a23a0b]
  - @mj-biz-apps/committees-actions@7.2.0
  - @mj-biz-apps/committees-core@7.2.0
  - @mj-biz-apps/committees-core-entities-server@7.2.0
  - @mj-biz-apps/committees-entities@7.2.0
  - @mj-biz-apps/committees-server@7.2.0

## 7.1.0

### Patch Changes

- Updated dependencies [ea6c66f]
  - @mj-biz-apps/committees-actions@7.1.0
  - @mj-biz-apps/committees-core@7.1.0
  - @mj-biz-apps/committees-core-entities-server@7.1.0
  - @mj-biz-apps/committees-entities@7.1.0
  - @mj-biz-apps/committees-server@7.1.0

## 7.0.0

### Patch Changes

- Updated dependencies [57ed3cf]
- Updated dependencies [d91ca92]
- Updated dependencies [3984dca]
- Updated dependencies [7695c1f]
- Updated dependencies [f457bb0]
- Updated dependencies [d32ab81]
- Updated dependencies [3b18726]
- Updated dependencies [33bb016]
- Updated dependencies [0b269d6]
- Updated dependencies [6e51649]
- Updated dependencies [cda0eaa]
  - @mj-biz-apps/committees-core@7.0.0
  - @mj-biz-apps/committees-entities@7.0.0
  - @mj-biz-apps/committees-core-entities-server@7.0.0
  - @mj-biz-apps/committees-actions@7.0.0
  - @mj-biz-apps/committees-server@7.0.0

## 1.6.0

### Patch Changes

- Updated dependencies [3bc2c79]
  - @mj-biz-apps/committees-entities@1.6.0
  - @mj-biz-apps/committees-core-entities-server@1.6.0
  - @mj-biz-apps/committees-server@1.6.0

## 1.5.0

### Patch Changes

- 22be655: Ballot sealing is enforced on the server (C0). The UI role reads Votes through the new "Committees: Visible Votes" row filter: a member sees their own vote, roll-call votes on meeting motions, and every vote on a closed or cancelled ballot that is not sealed. Closing a ballot moves to the `CloseBallot` mutation, which tallies as the system user and stamps the motion; `BallotProgress` gives open ballots their participation counts. The custom Membership and Meeting entity classes now register under their entity names ("Committees: Memberships", "Committees: Meetings"), so their validation rules run.
- Updated dependencies [22be655]
- Updated dependencies [b8218d6]
- Updated dependencies [5296dc1]
- Updated dependencies [670f58a]
  - @mj-biz-apps/committees-core-entities-server@1.5.0
  - @mj-biz-apps/committees-server@1.5.0
  - @mj-biz-apps/committees-entities@1.5.0

## 1.4.0

### Patch Changes

- Updated dependencies [476e117]
  - @mj-biz-apps/committees-entities@1.4.0
  - @mj-biz-apps/committees-server@1.4.0

## 1.3.0

### Patch Changes

- Updated dependencies [dbb0270]
  - @mj-biz-apps/committees-entities@1.3.0
  - @mj-biz-apps/committees-server@1.3.0

## 1.2.0

### Patch Changes

- Updated dependencies [af1c6e6]
- Updated dependencies [39a6718]
- Updated dependencies [5ca3bf8]
- Updated dependencies [9b25f7f]
- Updated dependencies [0c121a3]
  - @mj-biz-apps/committees-entities@1.2.0
  - @mj-biz-apps/committees-server@1.2.0
