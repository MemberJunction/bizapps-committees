-- @mj-pg-provenance: split-bake v1 source=V202612170341__v6.3.x__Committee_Layered_Base_View.sql source-sha256=3c23811e8dde24be03717bbb7477824ab746e530efaa989026483ea14aa62dd2 mode=needs-hand-rebaked
-- ============================================================================
-- MemberJunction PostgreSQL Migration — V202612170341__v6.3.x__Committee_Layered_Base_View.sql
-- Hand-written DDL transpiled (AST dialect) and hand-finished: the T-SQL header restored as line comments and the
-- BizApps Common schema written the way PostgreSQL stores it (the converter quoted it in mixed case, which does
-- not exist). The file has no CodeGen section.
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS __mj_bizappscommittees;
SET search_path TO __mj_bizappscommittees, public;
SET standard_conforming_strings = on;

-- =============================================================================
-- Migration: V202612170341__v6.3.x__Committee_Layered_Base_View.sql
--
-- Committees: Committees gets a LAYERED base view, so it keeps its Organization field.
--
-- V202612170340 moved a committee's organization to its space (Space.OrganizationID). An IS-A view carries the
-- parent's columns but not the name joins on them, so the generated view has OrganizationID and no Organization,
-- which the committee lists and the charter card show. The entity now names vwCommitteesGenerated as its generated
-- view (metadata/entities/.entities.json: BaseViewGenerated = false, GeneratedBaseViewName = vwCommitteesGenerated).
-- CodeGen keeps writing everything mechanical there (V202612170340's CodeGen section creates it), and this thin
-- wrapper is the entity's BaseView: every generated column plus the organization's name.
--
-- It is a separate, later file because a view cannot be created over a view that does not exist yet: the inner
-- view comes from the CodeGen output appended to V202612170340 (the same split as bizapps-common's
-- V202608132239 / V202608132240).
-- =============================================================================

-- CREATE OR REPLACE keeps the view V202612170340 left in place (the same columns in the same order), so nothing that
-- reads vwCommittees is dropped.
CREATE OR REPLACE VIEW __mj_bizappscommittees."vwCommittees" AS
SELECT
  "g".*,
  "mjBizAppsCommonOrganization_OrganizationID"."Name" AS "Organization"
FROM __mj_bizappscommittees."vwCommitteesGenerated" AS "g"
LEFT OUTER JOIN __mj_bizappscommon."Organization" AS "mjBizAppsCommonOrganization_OrganizationID"
  ON "g"."OrganizationID" = "mjBizAppsCommonOrganization_OrganizationID"."ID";

GRANT SELECT ON __mj_bizappscommittees."vwCommittees" TO "cdp_UI", "cdp_Developer", "cdp_Integration";
