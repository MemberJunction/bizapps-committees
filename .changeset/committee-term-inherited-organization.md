---
"@mj-biz-apps/committees-entities": minor
---

Migration `V202612081800__v6.3.x__Committee_And_Term_Inherited_OrganizationID.sql` makes `Committees: Committees.OrganizationID` and `Committees: Terms.OrganizationID` writable fields inherited from `Collaboration: Spaces`. `V202612071800` moved a committee's organization onto its Space, but a fresh install kept the old `Committees: Committees.OrganizationID` field metadata with `AllowUpdateAPI = 0`. CodeGen therefore did not treat it as a field inherited from the Space, so a committee created over GraphQL or from the client lost its organization without an error. Terms had no `OrganizationID` field at all. The migration updates the field metadata, adds the Terms field, and regenerates the Committee and Term views and create, update and delete procedures from CodeGen's output.
