---
"@mj-biz-apps/committees-ng": patch
---

`committee-edit-dialog` can be embedded by a host application that confines its user to one organization. New inputs: `FixedOrganizationID` (sets the owning organization, hides the organization picker, limits parent committees to that organization, and refuses to edit another organization's committee), `AllowedTypeIDs` (limits the committee types offered), `DefaultTypeID` (preselects a type; the only offered type is preselected automatically), `Provider` (the data provider every load and save goes through, including the committee-type lookup engine) and `DefaultIsPublic` (the `IsPublic` of a new committee). New output `CommitteeCreated` emits the created committee's ID, and `CommitteeDialogResult` now carries `CommitteeID`. The dialog also requires a committee type before saving, and shows the save error the server returned.
