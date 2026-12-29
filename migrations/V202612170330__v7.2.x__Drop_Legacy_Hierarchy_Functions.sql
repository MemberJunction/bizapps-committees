-- =============================================================================
-- BizApps Committees v7.2.x — Drop Dead Legacy Hierarchy Functions
-- =============================================================================
-- V202611281200__v6.3.x__Committees_On_Collaboration_Tasks_And_Voting.sql
-- dropped [${flyway:defaultSchema}].[AgendaItem] and [Committee].[ParentCommitteeID],
-- leaving behind six orphaned hierarchy functions created in
-- V202611261400__v6.3.x__Minute_And_Artifact_MJArtifactID.sql:
--   - [${flyway:defaultSchema}].[fnAgendaItemParentAgendaItemID_GetHierarchyMeta]
--   - [${flyway:defaultSchema}].[fnAgendaItemParentAgendaItemID_GetDescendants]
--   - [${flyway:defaultSchema}].[fnAgendaItemParentAgendaItemID_GetAncestors]
--   - [${flyway:defaultSchema}].[fnCommitteeParentCommitteeID_GetHierarchyMeta]
--   - [${flyway:defaultSchema}].[fnCommitteeParentCommitteeID_GetDescendants]
--   - [${flyway:defaultSchema}].[fnCommitteeParentCommitteeID_GetAncestors]
--
-- None of these functions are referenced by any remaining view or object, and
-- all six fail dependency validation against the post-V202611281200 schema.
-- =============================================================================

SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

DROP FUNCTION IF EXISTS [${flyway:defaultSchema}].[fnAgendaItemParentAgendaItemID_GetHierarchyMeta];
GO

DROP FUNCTION IF EXISTS [${flyway:defaultSchema}].[fnAgendaItemParentAgendaItemID_GetDescendants];
GO

DROP FUNCTION IF EXISTS [${flyway:defaultSchema}].[fnAgendaItemParentAgendaItemID_GetAncestors];
GO

DROP FUNCTION IF EXISTS [${flyway:defaultSchema}].[fnCommitteeParentCommitteeID_GetHierarchyMeta];
GO

DROP FUNCTION IF EXISTS [${flyway:defaultSchema}].[fnCommitteeParentCommitteeID_GetDescendants];
GO

DROP FUNCTION IF EXISTS [${flyway:defaultSchema}].[fnCommitteeParentCommitteeID_GetAncestors];
GO
