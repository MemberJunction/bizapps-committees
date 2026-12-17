-- @mj-pg-provenance: split-bake v1 source=V202612170140__v7.1.x__Drop_Legacy_RootID_Functions.sql source-sha256=dea482e98d1716f8781d3eb4b4a1287ba51125b7f8b98df1f2843f6b7f4bfc0e mode=baked
-- ============================================================================
-- MemberJunction PostgreSQL Migration — V202612170140__v7.1.x__Drop_Legacy_RootID_Functions.sql
-- ============================================================================
-- BizApps Committees v7.1.x — Drop Dead Legacy GetRootID Functions
--
-- V202611281200__v6.3.x__Committees_On_Collaboration_Tasks_And_Voting.pg.sql
-- dropped __mj_bizappscommittees."AgendaItem" and "Committee"."ParentCommitteeID",
-- leaving behind two orphaned root-ID functions created in the v1.0/v6.3 baselines:
--   - __mj_bizappscommittees."fnAgendaItemParentAgendaItemID_GetRootID"(UUID, UUID)
--   - __mj_bizappscommittees."fnCommitteeParentCommitteeID_GetRootID"(UUID, UUID)
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS __mj_bizappscommittees;
SET search_path TO __mj_bizappscommittees, __mj, public;
SET standard_conforming_strings = on;

DROP FUNCTION IF EXISTS __mj_bizappscommittees."fnAgendaItemParentAgendaItemID_GetRootID"(UUID, UUID);
DROP FUNCTION IF EXISTS __mj_bizappscommittees."fnCommitteeParentCommitteeID_GetRootID"(UUID, UUID);
