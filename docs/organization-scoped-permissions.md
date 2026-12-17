# Organization-scoped permissions

BizApps Committees ships two MJ roles for apps that isolate organizations from one another and therefore do not
give their users the `UI` role (whose reads follow a person's seats on committee spaces, through Collaboration's
Record Access filters, and not their organization). Every grant of these roles carries a row filter, so a user who
holds one of them, and not `UI`, sees only the committees of the organizations they belong to.

| Role | Grants |
|---|---|
| `Committees Organization Manager` | Read, create, update and delete committees, terms, memberships, meeting governance, motions, documents (artifacts), minutes and comments of their organizations' committees. |
| `Committees Organization Viewer` | Read the same rows. |

Both read the catalogs (`Committees: Types`, `Roles`, `Artifact Types`) unfiltered; they hold no organization's
data.

Committees and terms are Collaboration Spaces (a term's `ParentID` is its committee); meetings, agenda items and
attendance are BizApps Tasks rows, and a committee's meetings are the ones its `Committees: Meeting Governances`
rows name; ballots and votes are BizApps Voting elections. These roles filter only Committees' own entities: a
host that needs Tasks meetings or Voting elections scoped by organization grants those apps' permissions itself.

Because a committee or a term is a space, saving one writes its `MJ_BizApps_Collaboration: Spaces` row as the same
user, and Collaboration decides that write by its own rules (a seat as owner, or the `Administer Spaces`
authorization). These roles read Spaces and carry no right to create or change one, so a user who holds only
`Committees Organization Manager` creates a committee with `Committees.CreateCommittee` and seats its members with
`Committees.SetCommitteeMember` (see [committee-operations.md](committee-operations.md)); a direct save of a
committee or term is refused. The role's create, update and delete grants on Committees and Terms take effect for a
user whose other roles give them Collaboration's rights on the space. Memberships, meeting governance, motions,
documents, minutes and comments are not spaces, and a manager saves those directly.

## Who belongs to an organization

A user belongs to the BizApps Common organizations their person has an **Active relationship** to, of type
`Member`, `Employee`, `Board Member` or `Volunteer`, that has started (no start date, or one not after today) and has
not ended. The person is the user's own People link
(`User.LinkedEntityID` / `LinkedEntityRecordID`, to People or a subtype), or the person whose deprecated
`LinkedUserID` names the user. Committees of a sub-organization are not included: only a direct relationship counts.

The same rule decides who may call `Committees.CreateCommittee` for an organization (see
[committee-operations.md](committee-operations.md)).

## The row filters

| Filter | Attached to |
|---|---|
| `Committees: Organization Committee Spaces` | Read on Committees, Terms and `MJ_BizApps_Collaboration: Spaces`: the organization's committees and their terms, by `ID` |
| `Committees: Organization Committees` | Committees (create, update, delete) |
| `Committees: Organization Terms` | Terms (create, update, delete; `ParentID`) |
| `Committees: Organization Committee Records` | Comments (read, delete) and Meeting Governances (`CommitteeID`) |
| `Committees: Organization Comment Writes` | Comments (create, update): the organization's committee, and its meeting, agenda item, document and parent comment when set |
| `Committees: Organization Memberships` | Memberships (through the term) |
| `Committees: Organization Motions` | Motions (read, delete): of the organization's committee (`CommitteeID`) or of one of its meetings |
| `Committees: Organization Motion Writes` | Motions (create, update): names a committee or a meeting, and its committee, meeting, agenda item, mover and seconder are each the organization's when set. A motion that names no committee and no meeting belongs to no organization, so it is refused |
| `Committees: Organization Documents` | Artifacts (read, delete): a committee, meeting or meeting agenda item of the organization |
| `Committees: Organization Document Writes` | Artifacts (create, update): names a committee, meeting or agenda item, and each one it names is the organization's |
| `Committees: Organization Minutes` | Minutes (read, delete): a meeting, or a document, of the organization |
| `Committees: Organization Minute Writes` | Minutes (create, update): names a meeting or a document, and its meeting, document and approving meeting are each the organization's when set |

A read filter accepts a row when any one of its references is the organization's, which is right for finding a row and
wrong for writing one: a motion that pairs the organization's meeting with another organization's committee would pass.
The `Writes` filters therefore require each reference listed above that is set to be the organization's. Two references
are not checked: `TaskID` on a document or a comment, and `VotingElectionID` on a motion. A task and an election carry
no committee or organization of their own to compare, so a manager can point a row of their organization at a task or an
election they cannot read, and the view returns its name. Create and update filters
are checked against the new values, and an update against the stored row too, so a manager cannot create a row for
another organization's committee, file one there through a meeting of their own, or move one there.

Every filter carries PostgreSQL text beside its SQL Server text (`PlatformVariants`). The two are generated from one
definition, so they say the same thing in both dialects.

**Why one read filter covers three entities.** Committees and terms are Space subtypes, and Collaboration saves a
space type only when every role that reads its subtype also reads `MJ_BizApps_Collaboration: Spaces`, under the
same row filter. Both roles therefore hold a read on Spaces, and read Spaces, Committees and Terms under
`Committees: Organization Committee Spaces`. On Spaces that filter admits only the organization's committee and
term rows, which the role already reads through Committees and Terms; it admits no other space of the organization.
For the same reason `metadata/.mj-sync.json` pushes `space-types` after `row-level-security-filters` and
`entity-permissions`: on a fresh database the filters have to be in place before the space types are saved.

## Rows saved directly

A row filter cannot say who a person is or whether a name is taken, so two server-side entity classes in
`@mj-biz-apps/committees-core-entities-server` apply the operations' rules to a `Committees Organization Manager`
who saves a row directly (a GraphQL mutation, an Explorer form, the roster screens) instead of calling an
operation:

| Class | Entity | What it requires |
|---|---|---|
| `MembershipEntityServer` | Memberships | The person seated belongs to the committee's organization (`MaySeatPerson`). Giving, replacing or ending an officer role, by status or by delete, takes `CanAssignOfficerRoles`. |
| `CommitteeEntityServer` | Committees | For a new committee, or a changed name, organization or parent: the caller acts for the organization, the name is free among the organization's committees that are not Dissolved, and the parent is of the same organization. The save holds the organization's lock, as `Committees.CreateCommittee` does. |

They bind a caller who holds the role and is neither the system user nor Committees staff. Other callers are
decided by their own roles. A rule that cannot be read refuses the save.

## Using them from another app

Give the app's users one of the roles (and not `UI`). MJ combines the row filters of every role that grants a
permission with OR, so a user who also holds `UI` additionally sees the rows `UI`'s own filters admit. A role with
an unfiltered grant on an entity exempts its holder from every row filter on that entity.

Not covered: BizApps Common's People and Organizations are not filtered by these roles. A roster screen that picks
people from Common needs the host to limit that picker.

The integration bundle `organization-scope` (OS1–OS9) proves the reads and the refused writes against the database,
that a manager creates a committee through `Committees.CreateCommittee` for its own organization only, that no
motion, document or comment pairs the organization's meeting or committee with another organization's (OS9), and that
Collaboration accepts the committee and term space types.
