# Committee operations for dependent apps

BizApps Committees provides two Remote Operations so that an app built on it (BizApps Credentialing, for one)
can create committees and manage their members without writing `Committees: Committees`, `Terms` and
`Memberships` itself. A Remote Operation is called the same way from the browser and the server:

```typescript
import { CreateCommitteeOperation, SetCommitteeMemberOperation } from '@mj-biz-apps/committees-core';

const created = await new CreateCommitteeOperation().Execute({ OrganizationID, Name, TypeID });
if (created.Success) { /* created.Output.CommitteeID */ }

const set = await new SetCommitteeMemberOperation().Execute({ CommitteeID, PersonID, Active: true });
```

On the server, pass the acting user: `Execute(input, { provider, user })`. A refusal never throws: read
`Success`, `ResultCode` and `ErrorMessage`.

`committee-edit-dialog` (`@mj-biz-apps/committees-ng`) uses `CreateCommittee` when a host fixes the organization
(`FixedOrganizationID`): a new committee is created through the operation on the dialog's `Provider`, so a user
who holds no Create permission on `Committees: Committees` can create one for an organization they may act for.
The dialog then hides Status and Charter Document URL on create: the operation creates the committee Active with no
charter URL. The system user creates the committee and owns it. A caller who is Committees staff is also seated as an
owner; an organization's manager is given no seat, and `CommitteePermissionHelper` answers `CanEditCommittee: false`
for them. A later edit of the committee's details is an edit of its Collaboration space, which Collaboration allows to a
holder of `Configure Spaces` with an owner seat. `Committees Staff` holds that authorization
(`metadata/authorization-roles`), so the staff member who created the committee can make the edit, including one that
changes only the committee's own columns (mission, charter URL, `IsPublic`, type, status), and another staff member
cannot until they are seated. An organization member who owns a committee and does not hold `Configure Spaces` can
rename it and change its description, and is refused a change to the committee's own columns alone.

### Who owns a committee

Collaboration requires an owner seat for almost everything done to a committee: adding a term or a sub-committee,
editing it, dissolving it. It gives that seat, which sees the Team band, only to someone who belongs to the committee's
organization, unless the system user writes the seat, and on a space nobody is seated on only its owner may write the
first seat.

- A creator who belongs to the organization (or a committee with no organization) owns the committee themself: the
  committee's driver seats them when the committee is saved. If that seat is refused, the save is taken back with the
  reason, so no committee is left without an owner.
- A creator who may create for the organization without belonging to it (`Committees Staff` hold Collaboration's
  `Administer Spaces of Every Organization`) cannot hold that seat by their own save. For them the committee's
  server-side save (`CommitteeEntityServer`, through `CommitteeOwnerSeats`) has the system user create the committee,
  as `CreateCommittee` does, and then seat the creator as an owner, in one transaction. The dialog and a direct save
  through the API both go this way. The creator needs Create on `Committees: Committees` as for any save.
- A sub-committee is created the same way under a parent the system user owns. Under a parent it does not own (one
  created before this release by someone outside its organization, for one), Collaboration refuses the save: "only
  an owner of the parent may create a space under it".
- A save inside a transaction group is not handed to the system user; it is refused with Collaboration's reason.
- Neither is the save of a caller the organization rules bind (an organization's manager who is not staff): it stays
  the ordinary save, under the organization lock and the name rule. Such a caller creates for an organization they
  do not belong to through `Committees.CreateCommittee`.

The organization picker is offered on a new committee only. A committee's organization is its space's, set when the
space is created and fixed afterwards, so the picker is read-only on a saved committee.

## `Committees.CreateCommittee`

| Input | |
|---|---|
| `OrganizationID` | The BizApps Common organization that owns the committee. Required. |
| `Name` | Required, at most 255 characters. Stored trimmed with inner whitespace collapsed. |
| `TypeID` | A `Committees: Types` record. Required. |
| `Description`, `MissionStatement` | Optional. |
| `ParentID` | Optional; must be a committee of the same organization. |
| `IsPublic` | Optional; **false** when omitted. |

Output: `{ CommitteeID, Name }` (the name as stored).

## `Committees.SetCommitteeMember`

| Input | |
|---|---|
| `CommitteeID` | The committee. |
| `PersonID` | A BizApps Common person. An app that starts from a user or an email finds or creates the person first (`ResolvePersonIDForUser` in `@mj-biz-apps/common-entities`). |
| `Active` | `true` adds the person (or keeps an existing Active membership); `false` ends the person's Active memberships on the committee. |
| `RoleID` | Optional `Committees: Roles` record; `Member` for a new membership when omitted. Named for a person who already is an Active member, it changes their role. An officer role needs a caller who may assign officers. |

Output: `{ TermID, TermCreated, MembershipID, MembershipCreated, EndedCount }`.

## Result codes

| `ResultCode` | Meaning |
|---|---|
| `SUCCESS` | Done. |
| `REFUSED` | A rule refused the request; `ErrorMessage` is a sentence for a person (duplicate name, no type, dissolved committee, "Record not found." for a committee the caller may not manage). |
| `FORBIDDEN` | The caller may not create committees for that organization, or may not give a member an officer role or end an officer's membership. |
| `EXECUTION_ERROR` | Something failed that the caller cannot fix (a failed read, a lock that could not be taken). |

## Who may call them

The rule is `CommitteeOrganizationAccess` in `@mj-biz-apps/committees-core-entities-server`:

- **Committees staff** act for every organization: users who hold the `Committees Staff` role, or a role the
  `Committee Management` application grants `CanAdmin` (`Developer` by default). Installing the application for
  oneself (`MJ: User Applications`) does not make a user staff: any UI user can do that.
  - The `Developer` grant is one row, written once by the baseline: the `Committee Management` application's
    `MJ: Application Roles` row for `Developer`, with `CanAdmin = 1`. A host that gives `Developer` to people who
    are not Committees staff sets `CanAdmin = 0` on that row (or deletes it). Staff are then the holders of
    `Committees Staff` only. No later migration or metadata push writes the row back.
  - A host with its own notion of staff overrides `CommitteeOrganizationAccess.IsCommitteesStaff`.
- A user **acts for an organization** when they hold the `Committees Organization Manager` role **and** their
  BizApps Common person belongs to the organization: an Active person-to-organization `Relationship`, started and not
  ended, of type `Member`, `Employee`, `Board Member` or `Volunteer` (`MembershipRelationshipTypes`). The person is found
  with Common's `ResolvePersonIDForUser`. Belonging alone grants nothing.
- An Active **officer** of a committee may also manage that committee's members, but may not give anyone an
  officer role (a `Committees: Roles` row with `IsOfficer`): only staff and those who act for the committee's
  organization may (`CanAssignOfficerRoles`). That rule also covers changing the role of a member who holds
  an officer role (`FORBIDDEN`, "…can change an officer's role."), so one officer cannot demote another, and
  ending the membership of a person who holds an officer role.
- A person seated on an organization's committee must **belong to that organization** (`MaySeatPerson`, the same
  relationship test as above, applied to the person); `REFUSED` with "This person does not belong to the
  committee's organization." otherwise.

An app with its own notion of organization membership replaces the rule by registering a subclass with a higher
priority, in a package its server loads. It overrides `CanActForOrganization` (who acts for an organization; this
also decides who may seat officers) and, when the people it seats are not BizApps Common members of the
organization, `MaySeatPerson`:

```typescript
import { RegisterClass } from '@memberjunction/global';
import { CommitteeOrganizationAccess, COMMITTEE_ORGANIZATION_ACCESS_KEY } from '@mj-biz-apps/committees-core-entities-server';

@RegisterClass(CommitteeOrganizationAccess, COMMITTEE_ORGANIZATION_ACCESS_KEY, 10)
export class CredentialingCommitteeAccess extends CommitteeOrganizationAccess {
    public override async CanActForOrganization(organizationID: string, user: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        return (await super.CanActForOrganization(organizationID, user, provider))
            || (await isStaffOfAccreditingOrganizationOwning(organizationID, user, provider));
    }
}
```

## Decisions

These are the questions BizApps Credentialing asked Committees to decide.

**Name uniqueness.** A committee's name is unique among the committees of its organization that are not
`Dissolved`, compared trimmed, with inner whitespace collapsed, ignoring case. A dissolved committee's name can
be used again, and two organizations can each have a committee of the same name. The check and the insert run
under a lock on the organization, so two simultaneous requests for one name create one committee. The database
has no unique constraint (it cannot express "not Dissolved"); the rule is applied by the operation.

**`IsPublic`.** A public committee is open to every Committees user; a private one is open only to Committees
staff and its own members (the Command Center shows it locked to anyone else). The column defaults to 1 for
committees created in the Committees app. A committee created through `CreateCommittee` is **private unless the
caller passes `IsPublic: true`**, because an app that creates committees for an organization usually isolates
organizations from one another. Credentialing's choice (`IsPublic = 0`) is the right one; it can now omit the
field.

**The term created when none is Active.** `SetCommitteeMember` adds a member to the committee's Active term (the
earliest-starting one when several are Active). When the committee has no Active term it creates one that:
starts today (UTC); ends the day before the same date `Type.DefaultTermMonths` later, or is open-ended when the
type sets no length; is named for the years it spans (`2026-2027`, or `2026` when it starts and ends in one year
or has no end), following the Committees term editor's `YYYY-YYYY` names, with ` (2)`, ` (3)` added when the
committee already has a term of that name. This replaces Credentialing's `Current`. Two members added at once
create one term: the operation holds a lock on the committee.

**Who created or updated the records.** The operations decide whether the caller may act, then write as the
**system user**, because the caller of a dependent app usually holds no permission on Committees' entities. MJ's
Record Changes therefore name the system user. Each call logs the calling user and the records it wrote to the
server log (`[Committees] Committees.CreateCommittee: user … created committee …`). Naming the calling user in
Record Changes needs an "on behalf of" change context in MemberJunction (today `RecordChange.ChangeContext` is
written only for clones and syncs); that is an upstream request, not something Committees can do alone.
