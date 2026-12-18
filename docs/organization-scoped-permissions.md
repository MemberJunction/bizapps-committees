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
| `MembershipEntityServer` | Memberships | The person seated belongs to the committee's organization (`MaySeatPerson`). Giving, replacing or ending an officer role, by status or by delete, takes `CanAssignOfficerRoles`; so does moving an officer's membership to another person or term. |
| `CommitteeEntityServer` | Committees | For a new committee, or a changed name, organization or parent: the caller acts for the organization, the name is free among the organization's committees that are not Dissolved, and the parent is of the same organization. The save holds the organization's lock, as `Committees.CreateCommittee` does. |

They bind a caller who holds the role and is neither the system user nor Committees staff. Other callers are
decided by their own roles. A rule that cannot be read refuses the save.

What a save changes is decided against the row as stored, read past the cache as the system user, and not against the
values the entity object was loaded with. Server code can fill an entity object from any values before saving it
(`LoadFromData`), so the object's own record of what changed is not evidence of what the database holds. A saved
membership whose stored row cannot be read is refused.

## Using them from another app

Give the app's users one of the roles (and not `UI`). MJ combines the row filters of every role that grants a
permission with OR, so a user who also holds `UI` additionally sees the rows `UI`'s own filters admit, and one who also
holds `Space Participant` additionally writes the rows the seat-holder filters below admit. A role with an unfiltered
grant of an operation on an entity exempts its holder from every row filter for that operation on that entity, so no
role but the administrators' (`Committees Staff`, and MJ's `Developer` and `Integration`) is given an unfiltered
create, update or delete on a committee's records (memberships, meeting governance, motions, documents, minutes,
comments); a unit test holds the metadata to that.

Not covered: BizApps Common's People and Organizations are not filtered by these roles. A roster screen that picks
people from Common needs the host to limit that picker.

The integration bundle `organization-scope` (OS1–OS11) proves the reads and the refused writes against the database,
that a manager creates a committee through `Committees.CreateCommittee` for its own organization only, that no
motion, document or comment pairs the organization's meeting or committee with another organization's (OS9), that a
manager who also holds `UI` and `Space Participant` still writes nothing to another organization's committee they hold
no seat on (OS10), that a row handed over with values of the caller's choosing is judged against the stored row (OS11),
and that Collaboration accepts the committee and term space types.

## What a seat holder writes (`Space Participant`)

`Space Participant` is Collaboration's role for a person who works in spaces. On a committee's records its reads
follow the person's seats (Collaboration's Record Access filters), and its creates and updates follow them too:

| Filter | Attached to | Admits |
|---|---|---|
| `Committees: Seat Holder Committee Records` | Meeting Governances (create, update) | A committee the user holds an Active seat on whose seat role may contribute (`CanContribute`) |
| `Committees: Seat Holder Motion Writes` | Motions (create, update) | Names a committee or a meeting, and its committee, meeting, agenda item, mover and seconder are each of such a committee when set |
| `Committees: Seat Holder Document Writes` | Artifacts (create, update) | Names a committee, meeting or agenda item, and each one it names is of such a committee |
| `Committees: Seat Holder Minute Writes` | Minutes (create, update) | Names a meeting or a document, and its meeting, document and approving meeting are each of such a committee when set |
| `Committees: Seat Holder Comment Writes` | Comments (create, update) | Such a committee, and its meeting, agenda item, document and parent comment when set |
| `Committees: Seat Holder Membership Creates` | Memberships (create) | A term of a committee the user holds an Active **owner or admin** seat on. An officer role (`Committees: Roles.IsOfficer`) needs an **owner** seat |
| `Committees: Seat Holder Membership Updates` | Memberships (update) | The same, for the stored row and for the new values. Besides that, while a membership's term, person, role and status stay as stored: a person's own membership, and any membership of a committee the user holds an owner or admin seat on (so a member records their renewal intent or a note, an officer records them for anyone on the committee, and neither changes what decides a seat) |

`Committees Staff` administer every committee and are not seat holders. The role holds create and update on the same
six entities with no row filter (and no read or delete: staff read what their other roles read), so a staff member
writes these rows whether or not they sit on the committee. A host that makes another role staff (a role the
`Committee Management` application grants `CanAdmin`) gives that role the same grants; `Developer` and `Integration`
hold them by default.

A seat is the user's `MJ_BizApps_Collaboration: Space Members` row on the committee. The committee driver writes it
from the committee's memberships (a Chair or Co-Chair holds an owner seat, any other officer an admin seat, a member a
member seat), and Collaboration refuses a seat a user writes for themselves. A guest seat reads and does not
contribute, and a seat that is not Active counts for nothing. Only a seat on the committee itself counts: committees
do not inherit membership from a parent (`InheritsMembership` is off for them), and a host that turns it on for a
sub-committee gives the parent's members its reads and not these writes. The role holds no delete on these entities.

Create and update filters are checked against the new values, and an update against the stored row too, at the save
itself, so they hold for a row that was never loaded. As with the organization's `Writes` filters, `TaskID` and
`VotingElectionID` are not checked. Committees and Terms are spaces: `Space Participant`'s create and update on them
are decided by Collaboration's rules for the space, as before.

The integration bundle `seat-holder-writes` (SW1–SW8) proves this against the database for a user with no seat, a
member, an officer, a Chair, a guest, a former member and a staff member with no seat, including rows saved without
being loaded first.
