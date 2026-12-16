---
"@mj-biz-apps/committees-entities": minor
"@mj-biz-apps/committees-server": minor
"@mj-biz-apps/committees-ng": minor
---

`Committees: Committees.OrganizationID` and `Committees: Terms.OrganizationID` are writable fields inherited from `Collaboration: Spaces`. `V202612161850` moves a committee's organization onto its Space, and its CodeGen section (MemberJunction CodeGen 6.3.0-edge.4) turns the old `Committees: Committees.OrganizationID` field row into the inherited field (`IsVirtual = 1`, `AllowUpdateAPI = 1`) and adds the field to Terms, which is also a space. Without that, a committee created over GraphQL or from the client lost its organization without an error.

The same CodeGen run catches both entities up with BizApps Collaboration 7.0.0, which added seven fields to Spaces: `PriorityLevel`, `ObjectiveSummary`, `KpiTargetSummary`, `CalendarSyncProvider`, `CalendarSyncBindingID`, `AssistantIndexingPolicy` and `ContactPrivacyLevel`. Committees and Terms now carry them in their views, entity classes, GraphQL types and generated forms.

**GraphQL: the per-entity read operations are gone.** CodeGen 6.3.0-edge.4 no longer emits `Run<Entity>ViewByID`, `Run<Entity>ViewByName`, `Run<Entity>DynamicView`, the single-record `<Entity>(ID)` query or the `Run<Entity>ViewResult` types, so the regenerated resolver file drops them for all eleven Committees entities. Reads go through MemberJunction's generic `RunViewByID`, `RunViewByName`, `RunDynamicView`, `RunViews` and `GetEntityRecord` resolvers, which is what the MemberJunction 6.3 client already calls. The create, update and delete mutations are unchanged.
