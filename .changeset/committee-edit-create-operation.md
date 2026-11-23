---
"@mj-biz-apps/committees-ng": patch
---

`committee-edit-dialog` creates a new committee of a fixed organization (`FixedOrganizationID`) through the `Committees.CreateCommittee` operation instead of saving the entity as the signed-in user. A host's user confined to one organization usually holds no Create permission on `Committees: Committees`, so the direct save was refused for exactly the users the embeddable inputs were added for; the operation decides whether the user may act for the organization (`CommitteeOrganizationAccess`) and applies Committees' name rule. In that mode the Status and Charter Document URL fields are not shown on create (the operation creates an Active committee without a charter URL; both are set by editing it). Without a fixed organization, and when editing, the dialog saves the entity as before.
