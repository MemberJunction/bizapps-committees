# Organization-scoped permissions

BizApps Committees ships two MJ roles for apps that isolate organizations from one another and therefore do not
give their users the `UI` role (which reads every Committees row unfiltered). Every grant of these roles carries a
row filter, so a user who holds one of them, and not `UI`, sees only the committees of the organizations they
belong to.

| Role | Grants |
|---|---|
| `Committees Organization Manager` | Read, create, update and delete committees, terms, memberships, meetings, agenda items, attendance, motions, ballots, votes, documents (artifacts), minutes and comments of their organizations' committees. |
| `Committees Organization Viewer` | Read the same rows. |

Both read the catalogs (`Committees: Types`, `Roles`, `Artifact Types`, `Video Providers`) unfiltered; they hold
no organization's data.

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
| `Committees: Organization Committee Records` | Terms, Meetings, Ballots, Comments (`CommitteeID`) |
| `Committees: Organization Memberships` | Memberships (through the term) |
| `Committees: Organization Meeting Records` | Agenda Items, Attendances (`MeetingID`) |
| `Committees: Organization Motions` | Motions (read, update, delete): in a meeting or on an agenda item of the organization's committee, or put to one of its e-ballots |
| `Committees: Organization New Motions` | Motions (create): as above, or with neither a meeting nor an agenda item (an e-ballot motion, readable once its ballot names it) |
| `Committees: Organization Documents` | Artifacts (a committee, meeting or agenda item of the organization) |
| `Committees: Organization Minutes` | Minutes (a meeting, or a document, of the organization) |
| `Committees: Organization Votes` | Votes (create, update) |
| `Committees: Organization Visible Votes` | Votes (read): the organization's votes that `Committees: Visible Votes` lets the user see, so a sealed ballot stays sealed |

Create and update filters are checked against the new values, so a manager cannot create a row for another
organization's committee or move a committee to another organization.

## Using them from another app

Give the app's users one of the roles (and not `UI`). A user who also holds `UI` keeps `UI`'s unfiltered read: one
unfiltered grant exempts its holder from every row filter on that entity.

Not covered: BizApps Common's People and Organizations are not filtered by these roles. A roster screen that picks
people from Common needs the host to limit that picker.

The integration bundle `organization-scope` (OS1–OS5) proves the reads and the refused writes against the database.
