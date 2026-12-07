-- =============================================================================
-- Migration: V202612071801__v6.3.x__Committee_Layered_Base_View.sql
--
-- Committees: Committees gets a LAYERED base view, so it keeps its Organization field.
--
-- V202612071800 moved a committee's organization to its space (Space.OrganizationID). An IS-A view carries the
-- parent's columns but not the name joins on them, so the generated view has OrganizationID and no Organization,
-- which the committee lists and the charter card show. The entity now names vwCommitteesGenerated as its generated
-- view (metadata/entities/.entities.json: BaseViewGenerated = false, GeneratedBaseViewName = vwCommitteesGenerated).
-- CodeGen keeps writing everything mechanical there (V202612071800's CodeGen section creates it), and this thin
-- wrapper is the entity's BaseView: every generated column plus the organization's name.
--
-- It is a separate, later file because a view cannot be created over a view that does not exist yet: the inner
-- view comes from the CodeGen output appended to V202612071800 (the same split as bizapps-common's
-- V202608132239 / V202608132240).
-- =============================================================================

CREATE OR ALTER VIEW [${flyway:defaultSchema}].[vwCommittees]
AS
SELECT
    g.*,
    mjBizAppsCommonOrganization_OrganizationID.[Name] AS [Organization]
FROM
    [${flyway:defaultSchema}].[vwCommitteesGenerated] AS g
LEFT OUTER JOIN
    [__mj_BizAppsCommon].[Organization] AS mjBizAppsCommonOrganization_OrganizationID
  ON
    g.[OrganizationID] = mjBizAppsCommonOrganization_OrganizationID.[ID];
GO

GRANT SELECT ON [${flyway:defaultSchema}].[vwCommittees] TO [cdp_UI], [cdp_Developer], [cdp_Integration];
GO
