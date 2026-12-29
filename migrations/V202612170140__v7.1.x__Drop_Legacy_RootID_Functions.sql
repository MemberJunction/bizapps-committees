-- =============================================================================
-- BizApps Committees v7.1.x — Drop Dead Legacy GetRootID Functions
-- =============================================================================
-- V202611281200__v6.3.x__Committees_On_Collaboration_Tasks_And_Voting.sql
-- dropped [${flyway:defaultSchema}].[AgendaItem] and [Committee].[ParentCommitteeID],
-- leaving behind two orphaned root-ID functions created in the v1.0/v6.3 baselines:
--   - [${flyway:defaultSchema}].[fnAgendaItemParentAgendaItemID_GetRootID]
--   - [${flyway:defaultSchema}].[fnCommitteeParentCommitteeID_GetRootID]
--
-- Neither function is referenced by any remaining view or object, and both fail
-- schema-binding / dependency validation against the post-V202611281200 schema.
-- =============================================================================

SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

DROP FUNCTION IF EXISTS [${flyway:defaultSchema}].[fnAgendaItemParentAgendaItemID_GetRootID];
GO

DROP FUNCTION IF EXISTS [${flyway:defaultSchema}].[fnCommitteeParentCommitteeID_GetRootID];
GO
