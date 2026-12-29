-- @mj-pg-provenance: split-bake v1 source=V202612170330__v7.2.x__Drop_Legacy_Hierarchy_Functions.sql source-sha256=576411390d6d9fe36d13029e48a829e1eedcd37407d5c2875a6ac1a04e019023 mode=baked
-- ============================================================================
-- MemberJunction PostgreSQL Migration — V202612170330__v7.2.x__Drop_Legacy_Hierarchy_Functions.sql
-- ============================================================================
-- BizApps Committees v7.2.x — Drop Dead Legacy Hierarchy Functions
--
-- V202611281200__v6.3.x__Committees_On_Collaboration_Tasks_And_Voting.pg.sql
-- dropped __mj_bizappscommittees."AgendaItem" and "Committee"."ParentCommitteeID",
-- leaving behind orphaned snake_case hierarchy functions created in
-- V202611261400__v6.3.x__Minute_And_Artifact_MJArtifactID.pg.sql.
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS __mj_bizappscommittees;
SET search_path TO __mj_bizappscommittees, __mj, public;
SET standard_conforming_strings = on;

DROP FUNCTION IF EXISTS "__mj_bizappscommittees"."fn_agenda_item_parent_agenda_item_id_get_hierarchy_meta"(UUID, UUID);
DROP FUNCTION IF EXISTS "__mj_bizappscommittees"."fn_agenda_item_parent_agenda_item_id_get_descendants"(UUID, INTEGER);
DROP FUNCTION IF EXISTS "__mj_bizappscommittees"."fn_agenda_item_parent_agenda_item_id_get_ancestors"(UUID);
DROP FUNCTION IF EXISTS "__mj_bizappscommittees"."fn_agenda_item_parent_agenda_item_id_get_root_id"(UUID, UUID);

DROP FUNCTION IF EXISTS "__mj_bizappscommittees"."fn_committee_parent_committee_id_get_hierarchy_meta"(UUID, UUID);
DROP FUNCTION IF EXISTS "__mj_bizappscommittees"."fn_committee_parent_committee_id_get_descendants"(UUID, INTEGER);
DROP FUNCTION IF EXISTS "__mj_bizappscommittees"."fn_committee_parent_committee_id_get_ancestors"(UUID);
DROP FUNCTION IF EXISTS "__mj_bizappscommittees"."fn_committee_parent_committee_id_get_root_id"(UUID, UUID);
