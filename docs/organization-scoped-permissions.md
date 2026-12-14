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

## Who belongs to an organization

A user belongs to the BizApps Common organizations their person has an **Active, unended relationship** to, of type
`Member`, `Employee`, `Board Member` or `Volunteer`. The person is the user's own People link
(`User.LinkedEntityID` / `LinkedEntityRecordID`, to People or a subtype), or the person whose deprecated
`LinkedUserID` names the user. Committees of a sub-organization are not included: only a direct relationship counts.

The same rule decides who may call `Committees.CreateCommittee` for an organization (see
[committee-operations.md](committee-operations.md)).

## The row filters

| Filter | Attached to |
|---|---|
| `Committees: Organization Committees` | Committees (every operation) |
| `Committees: Organization Terms` | Terms (`ParentID`) |
| `Committees: Organization Committee Records` | Comments, Meeting Governances (`CommitteeID`) |
| `Committees: Organization Memberships` | Memberships (through the term) |
| `Committees: Organization Motions` | Motions (read, update, delete): of the organization's committee (`CommitteeID`) or of one of its meetings |
| `Committees: Organization New Motions` | Motions (create): as above. A motion that names no committee and no meeting belongs to no organization, so it is refused |
| `Committees: Organization Documents` | Artifacts (a committee, meeting or meeting agenda item of the organization) |
| `Committees: Organization Minutes` | Minutes (a meeting, or a document, of the organization) |

Create and update filters are checked against the new values, so a manager cannot create a row for another
organization's committee or move a committee to another organization.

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

The integration bundle `organization-scope` (OS1–OS5) proves the reads and the refused writes against the database.
