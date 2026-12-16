-- @mj-pg-provenance: split-bake v1 source=V202612161850__v6.3.x__Committee_Organization_From_Space.sql source-sha256=7db719ac7345037d0368870546be5670b422454163a970324499e36866c5c01f mode=needs-hand-rebaked
-- ============================================================================
-- MemberJunction PostgreSQL Migration
-- Converted from SQL Server using TypeScript conversion pipeline
-- ============================================================================

-- Extensions
-- None required: UUID defaults use the built-in gen_random_uuid() (PostgreSQL 13+).

-- Schema
--
-- The schema name is emitted UNQUOTED, so PostgreSQL folds it to lowercase. That is deliberate and
-- self-consistent: everything downstream in a converted migration refers to it unquoted too, so
-- both definition and lookup land on the same folded name.
--
-- DOWNSTREAM NOTE for the build engineer: a PostgreSQL database that was populated by an EARLIER
-- converter — one that emitted a quoted, case-preserved name — already holds that mixed-case
-- schema: for a target named MySchema_Name, the quoted "MySchema_Name". Re-converting against
-- that database creates a SECOND, empty schema myschema_name rather than reusing the existing
-- one, because IF NOT EXISTS compares the folded name and finds no match. The repo's own committed
-- migrations-pg files are unaffected (the only quoted CREATE SCHEMAs there are the four pg_dump
-- baselines, which this path does not produce), so this is an open-app / downstream concern, not
-- one for this repo's Flyway history.
CREATE SCHEMA IF NOT EXISTS __mj_BizAppsCommittees;
SET search_path TO __mj_BizAppsCommittees, public;

-- Ensure backslashes in string literals are treated literally (not as escape sequences)
SET standard_conforming_strings = on;

-- NOTE: Earlier converter versions made INTEGER to BOOLEAN cast implicit by
-- modifying the system catalog so SS-style INSERT INTO bool_col VALUES (1)
-- would work. That modification required pg_catalog write privileges, which
-- managed PG (RDS, Aurora, Cloud SQL, Azure) does not grant. As of v5.30 all
-- bulk INSERTs are emitted with native TRUE/FALSE values directly, so the
-- cast modification is no longer needed. Removed to support managed-PG
-- installs out of the box.


-- ===================== DDL: Tables, PKs, Indexes =====================

-- Hand-ported: stop with a clear message when BizApps Collaboration's Space."OrganizationID" (its migration
-- V202612161700) is not there yet. It is in no Collaboration release yet, and the manifest admits 7.0 and 7.1.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = '__mj_bizappscollaboration' AND table_name = 'Space' AND column_name = 'OrganizationID'
    ) THEN
        RAISE EXCEPTION 'bizapps-committees V202612161850 needs Space.OrganizationID from bizapps-collaboration (its migration V202612161700). Upgrade bizapps-collaboration first, then run this migration again.';
    END IF;
END
$$;

-- Hand-ported: the organization backfill runs first. It reads Committee."OrganizationID", which the DDL below drops.
-- 1. A committee that names an organization its space does not copies it onto the space.
-- 2. The committee's organization is copied down its tree through non-committee spaces that have none;
--    a sub-committee keeps its own value and is the root of its own walk.
UPDATE __mj_BizAppsCollaboration."Space" AS s
SET "OrganizationID" = c."OrganizationID"
FROM
	__mj_BizAppsCommittees."Committee" c
WHERE
	c."ID" = s."ID"
	AND s."OrganizationID" IS NULL
  AND c."OrganizationID" IS NOT NULL;

WITH RECURSIVE "NonCommitteeSpace" AS (
    SELECT s."ID", s."ParentID"
    FROM __mj_BizAppsCollaboration."Space" AS s
    WHERE NOT EXISTS (SELECT 1 FROM __mj_BizAppsCommittees."Committee" AS c WHERE c."ID" = s."ID")
),
"CommitteeTree" AS (
    SELECT s."ID", s."OrganizationID" AS "CommitteeOrganizationID"
    FROM __mj_BizAppsCollaboration."Space" AS s
    INNER JOIN __mj_BizAppsCommittees."Committee" AS c ON c."ID" = s."ID"
    WHERE s."OrganizationID" IS NOT NULL
    UNION ALL
    SELECT child."ID", parent."CommitteeOrganizationID"
    FROM "NonCommitteeSpace" AS child
    INNER JOIN "CommitteeTree" AS parent ON child."ParentID" = parent."ID"
)
UPDATE __mj_BizAppsCollaboration."Space" AS s
SET "OrganizationID" = t."CommitteeOrganizationID"
FROM
	"CommitteeTree" t
WHERE
	t."ID" = s."ID"
	AND s."OrganizationID" IS NULL;

-- Hand-ported: CodeGen's PostgreSQL output names this index "idx_auto_mj_fkey_committee_organization_id" (the
-- name V202611281200 created it under after it rebuilt the table); the T-SQL name exists only on a database a host
-- built some other way. Whichever is there goes, and neither being there is not an error.
DROP INDEX IF EXISTS __mj_BizAppsCommittees."idx_auto_mj_fkey_committee_organization_id";
DROP INDEX IF EXISTS __mj_BizAppsCommittees."IDX_AUTO_MJ_FKEY_Committee_OrganizationID";

ALTER TABLE __mj_BizAppsCommittees."Committee" DROP CONSTRAINT "FK_Committee_Organization";

ALTER TABLE __mj_BizAppsCommittees."Committee" DROP COLUMN "OrganizationID";

CREATE INDEX IF NOT EXISTS "IDX_AUTO_MJ_FKEY_Committee_TypeID" ON __mj_BizAppsCommittees."Committee" ("TypeID");


-- ===================== Views =====================

DROP VIEW IF EXISTS __mj_BizAppsCommittees."vwCommittees" CASCADE;
DO $do$
DECLARE
  v_target_schema CONSTANT TEXT := '__mj_bizappscommittees';
  v_target_name CONSTANT TEXT := 'vwCommittees';
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW __mj_BizAppsCommittees."vwCommittees"
AS SELECT
    c.*,
    __mj_isa_p1."SpaceTypeID",
    __mj_isa_p1."ParentID",
    __mj_isa_p1."Name",
    __mj_isa_p1."Description",
    __mj_isa_p1."OwnerID",
    __mj_isa_p1."InheritsMembership",
    __mj_isa_p1."AgentRetrieval",
    __mj_isa_p1."StartedAt",
    __mj_isa_p1."ClosedAt",
    __mj_isa_p1."AllowParentAssignees",
    __mj_isa_p1."PlannedCloseAt",
    __mj_isa_p1."IconClass",
    __mj_isa_p1."Color",
    __mj_isa_p1."BackgroundImageURL",
    __mj_isa_p1."Configuration",
    __mj_isa_p1."StatusID",
    __mj_isa_p1."ImageURL",
    __mj_isa_p1."OrganizationID",
    "mjBizAppsCommitteesType_TypeID"."Name" AS "Type",
    "mjBizAppsCommonOrganization_OrganizationID"."Name" AS "Organization"
FROM
    __mj_BizAppsCommittees."Committee" AS c
INNER JOIN
    __mj_BizAppsCollaboration."Space" AS __mj_isa_p1
  ON
    c."ID" = __mj_isa_p1."ID"
LEFT OUTER JOIN
    __mj_BizAppsCommittees."Type" AS "mjBizAppsCommitteesType_TypeID"
  ON
    c."TypeID" = "mjBizAppsCommitteesType_TypeID"."ID"
LEFT OUTER JOIN
    __mj_BizAppsCommon."Organization" AS "mjBizAppsCommonOrganization_OrganizationID"
  ON
    __mj_isa_p1."OrganizationID" = "mjBizAppsCommonOrganization_OrganizationID"."ID"$vsql$;
  v_target_oid OID;
  v_dep RECORD;
  v_captured JSONB[] := ARRAY[]::JSONB[];
  v_n INTEGER;
BEGIN
  EXECUTE vsql;
EXCEPTION WHEN invalid_table_definition THEN
  -- Column list changed; need CASCADE. Preserve dependent views first.
  SELECT c.oid INTO v_target_oid
  FROM pg_class c JOIN pg_namespace n ON c.relnamespace = n.oid
  WHERE n.nspname = v_target_schema AND c.relname = v_target_name AND c.relkind = 'v';
  IF v_target_oid IS NOT NULL THEN
    FOR v_dep IN
      WITH RECURSIVE deps AS (
        SELECT c.oid, c.relname AS name, n.nspname AS schema, 1 AS depth
        FROM pg_rewrite r
        JOIN pg_depend d ON d.objid = r.oid
        JOIN pg_class c ON c.oid = r.ev_class
        JOIN pg_namespace n ON c.relnamespace = n.oid
        WHERE d.refobjid = v_target_oid AND d.deptype = 'n'
          AND c.oid <> v_target_oid AND c.relkind = 'v'
        UNION
        SELECT c.oid, c.relname, n.nspname, p.depth + 1
        FROM deps p
        JOIN pg_rewrite r ON TRUE
        JOIN pg_depend d ON d.objid = r.oid AND d.refobjid = p.oid
        JOIN pg_class c ON c.oid = r.ev_class
        JOIN pg_namespace n ON c.relnamespace = n.oid
        WHERE c.relkind = 'v' AND c.oid <> p.oid
      )
      SELECT oid, name, schema, MAX(depth) AS max_depth,
             pg_catalog.pg_get_viewdef(oid, true) AS viewdef
      FROM deps GROUP BY oid, name, schema
      ORDER BY MAX(depth) ASC
    LOOP
      v_captured := v_captured || jsonb_build_object(
        'schema', v_dep.schema, 'name', v_dep.name, 'def', v_dep.viewdef);
    END LOOP;
  END IF;
  EXECUTE format('DROP VIEW IF EXISTS %I.%I CASCADE', v_target_schema, v_target_name);
  EXECUTE vsql;
  IF v_captured IS NOT NULL AND array_length(v_captured, 1) > 0 THEN
    FOR v_n IN 1..array_length(v_captured, 1) LOOP
      BEGIN
        EXECUTE format('CREATE VIEW %I.%I AS %s',
          v_captured[v_n]->>'schema', v_captured[v_n]->>'name', v_captured[v_n]->>'def');
      EXCEPTION WHEN others THEN
        RAISE WARNING 'Could not restore dependent view %.%: %',
          v_captured[v_n]->>'schema', v_captured[v_n]->>'name', SQLERRM;
      END;
    END LOOP;
  END IF;
END;
$do$;

DROP VIEW IF EXISTS __mj_BizAppsCommittees."vwCommitteesGenerated" CASCADE;
DO $do$
DECLARE
  v_target_schema CONSTANT TEXT := '__mj_bizappscommittees';
  v_target_name CONSTANT TEXT := 'vwCommitteesGenerated';
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW __mj_BizAppsCommittees."vwCommitteesGenerated"
AS SELECT
    c.*,
    __mj_isa_p1."SpaceTypeID",
    __mj_isa_p1."ParentID",
    __mj_isa_p1."Name",
    __mj_isa_p1."Description",
    __mj_isa_p1."OwnerID",
    __mj_isa_p1."InheritsMembership",
    __mj_isa_p1."AgentRetrieval",
    __mj_isa_p1."StartedAt",
    __mj_isa_p1."ClosedAt",
    __mj_isa_p1."AllowParentAssignees",
    __mj_isa_p1."PlannedCloseAt",
    __mj_isa_p1."IconClass",
    __mj_isa_p1."Color",
    __mj_isa_p1."BackgroundImageURL",
    __mj_isa_p1."Configuration",
    __mj_isa_p1."StatusID",
    __mj_isa_p1."OrganizationID",
    __mj_isa_p1."ImageURL",
    "mjBizAppsCommitteesType_TypeID"."Name" AS "Type"
FROM
    __mj_BizAppsCommittees."Committee" AS c
INNER JOIN
    __mj_BizAppsCollaboration."Space" AS __mj_isa_p1
  ON
    c."ID" = __mj_isa_p1."ID"
LEFT OUTER JOIN
    __mj_BizAppsCommittees."Type" AS "mjBizAppsCommitteesType_TypeID"
  ON
    c."TypeID" = "mjBizAppsCommitteesType_TypeID"."ID"$vsql$;
  v_target_oid OID;
  v_dep RECORD;
  v_captured JSONB[] := ARRAY[]::JSONB[];
  v_n INTEGER;
BEGIN
  EXECUTE vsql;
EXCEPTION WHEN invalid_table_definition THEN
  -- Column list changed; need CASCADE. Preserve dependent views first.
  SELECT c.oid INTO v_target_oid
  FROM pg_class c JOIN pg_namespace n ON c.relnamespace = n.oid
  WHERE n.nspname = v_target_schema AND c.relname = v_target_name AND c.relkind = 'v';
  IF v_target_oid IS NOT NULL THEN
    FOR v_dep IN
      WITH RECURSIVE deps AS (
        SELECT c.oid, c.relname AS name, n.nspname AS schema, 1 AS depth
        FROM pg_rewrite r
        JOIN pg_depend d ON d.objid = r.oid
        JOIN pg_class c ON c.oid = r.ev_class
        JOIN pg_namespace n ON c.relnamespace = n.oid
        WHERE d.refobjid = v_target_oid AND d.deptype = 'n'
          AND c.oid <> v_target_oid AND c.relkind = 'v'
        UNION
        SELECT c.oid, c.relname, n.nspname, p.depth + 1
        FROM deps p
        JOIN pg_rewrite r ON TRUE
        JOIN pg_depend d ON d.objid = r.oid AND d.refobjid = p.oid
        JOIN pg_class c ON c.oid = r.ev_class
        JOIN pg_namespace n ON c.relnamespace = n.oid
        WHERE c.relkind = 'v' AND c.oid <> p.oid
      )
      SELECT oid, name, schema, MAX(depth) AS max_depth,
             pg_catalog.pg_get_viewdef(oid, true) AS viewdef
      FROM deps GROUP BY oid, name, schema
      ORDER BY MAX(depth) ASC
    LOOP
      v_captured := v_captured || jsonb_build_object(
        'schema', v_dep.schema, 'name', v_dep.name, 'def', v_dep.viewdef);
    END LOOP;
  END IF;
  EXECUTE format('DROP VIEW IF EXISTS %I.%I CASCADE', v_target_schema, v_target_name);
  EXECUTE vsql;
  IF v_captured IS NOT NULL AND array_length(v_captured, 1) > 0 THEN
    FOR v_n IN 1..array_length(v_captured, 1) LOOP
      BEGIN
        EXECUTE format('CREATE VIEW %I.%I AS %s',
          v_captured[v_n]->>'schema', v_captured[v_n]->>'name', v_captured[v_n]->>'def');
      EXCEPTION WHEN others THEN
        RAISE WARNING 'Could not restore dependent view %.%: %',
          v_captured[v_n]->>'schema', v_captured[v_n]->>'name', SQLERRM;
      END;
    END LOOP;
  END IF;
END;
$do$;


-- ===================== Stored Procedures (sp*) =====================

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spCreateCommittee'
             AND pronamespace = '__mj_bizappscommittees'::regnamespace
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."spCreateCommittee"(
    IN p_ID UUID DEFAULT NULL,
    IN p_TypeID UUID DEFAULT NULL,
    IN p_CharterDocumentURL_Clear BOOLEAN DEFAULT FALSE,
    IN p_CharterDocumentURL VARCHAR(1000) DEFAULT NULL,
    IN p_MissionStatement_Clear BOOLEAN DEFAULT FALSE,
    IN p_MissionStatement TEXT DEFAULT NULL,
    IN p_Status VARCHAR(50) DEFAULT NULL,
    IN p_IsPublic BOOLEAN DEFAULT NULL
)
RETURNS SETOF __mj_BizAppsCommittees."vwCommittees" AS
$$
DECLARE
    p_ActualID UUID := COALESCE(p_ID, gen_random_uuid());
BEGIN
INSERT INTO
    __mj_BizAppsCommittees."Committee"
        (
            "TypeID",
                "CharterDocumentURL",
                "MissionStatement",
                "Status",
                "IsPublic",
                "ID"
        )
    VALUES
        (
            p_TypeID,
                CASE WHEN p_CharterDocumentURL_Clear = TRUE THEN NULL ELSE COALESCE(p_CharterDocumentURL, NULL) END,
                CASE WHEN p_MissionStatement_Clear = TRUE THEN NULL ELSE COALESCE(p_MissionStatement, NULL) END,
                COALESCE(p_Status, 'Active'),
                COALESCE(p_IsPublic, TRUE),
                p_ActualID
        );
    -- return the new record from the base view, which might have some calculated fields
    RETURN QUERY SELECT * FROM __mj_BizAppsCommittees."vwCommittees" WHERE "ID" = p_ActualID;
END;
$$ LANGUAGE plpgsql;

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spUpdateCommittee'
             AND pronamespace = '__mj_bizappscommittees'::regnamespace
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."spUpdateCommittee"(
    IN p_ID UUID,
    IN p_TypeID UUID DEFAULT NULL,
    IN p_CharterDocumentURL_Clear BOOLEAN DEFAULT FALSE,
    IN p_CharterDocumentURL VARCHAR(1000) DEFAULT NULL,
    IN p_MissionStatement_Clear BOOLEAN DEFAULT FALSE,
    IN p_MissionStatement TEXT DEFAULT NULL,
    IN p_Status VARCHAR(50) DEFAULT NULL,
    IN p_IsPublic BOOLEAN DEFAULT NULL
)
RETURNS SETOF __mj_BizAppsCommittees."vwCommittees" AS
$$
DECLARE
    _v_row_count INTEGER;
BEGIN
UPDATE
        __mj_BizAppsCommittees."Committee"
    SET
        "TypeID" = COALESCE(p_TypeID, "TypeID"),
        "CharterDocumentURL" = CASE WHEN p_CharterDocumentURL_Clear = TRUE THEN NULL ELSE COALESCE(p_CharterDocumentURL, "CharterDocumentURL") END,
        "MissionStatement" = CASE WHEN p_MissionStatement_Clear = TRUE THEN NULL ELSE COALESCE(p_MissionStatement, "MissionStatement") END,
        "Status" = COALESCE(p_Status, "Status"),
        "IsPublic" = COALESCE(p_IsPublic, "IsPublic"),
        "__mj_UpdatedAt" = NOW()
    WHERE
        "ID" = p_ID;

    GET DIAGNOSTICS _v_row_count = ROW_COUNT;

    IF _v_row_count = 0 THEN
        RETURN QUERY SELECT * FROM __mj_BizAppsCommittees."vwCommittees" WHERE 1=0;
    ELSE
        RETURN QUERY SELECT * FROM __mj_BizAppsCommittees."vwCommittees" WHERE "ID" = p_ID;
    END IF;
END;
$$ LANGUAGE plpgsql;

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spDeleteCommittee'
             AND pronamespace = '__mj_bizappscommittees'::regnamespace
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."spDeleteCommittee"(
    IN p_ID UUID
)
RETURNS TABLE("_result_id" UUID) AS
$$
DECLARE
    _v_row_count INTEGER;
BEGIN
DELETE FROM
        __mj_BizAppsCommittees."Committee"
    WHERE
        "ID" = p_ID;

    GET DIAGNOSTICS _v_row_count = ROW_COUNT;

    IF _v_row_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "_result_id";
    ELSE
        RETURN QUERY SELECT p_ID::UUID AS "_result_id";
    END IF;
END;
$$ LANGUAGE plpgsql;


-- ===================== Triggers =====================

CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."trgUpdateCommittee_func"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trgUpdateCommittee" ON __mj_BizAppsCommittees."Committee";
CREATE TRIGGER "trgUpdateCommittee"
    BEFORE UPDATE ON __mj_BizAppsCommittees."Committee"
    FOR EACH ROW
    EXECUTE FUNCTION __mj_BizAppsCommittees."trgUpdateCommittee_func"();


-- ===================== Data (INSERT/UPDATE/DELETE) =====================

-- =============================================================================
-- Migration: V202612161850__v6.3.x__Committee_Organization_From_Space.sql
--
-- A committee's organization is its space's organization.
--
-- Committee is an IS-A child of MJ_BizApps_Collaboration: Spaces, and a space names the organization it belongs to in
-- Space.OrganizationID. Committee.OrganizationID said the same thing a second time, and the two columns cannot share
-- a name in the IS-A view (CodeGen refuses the collision and skips the committee's parent fields). The child column
-- goes; Committees: Committees keeps an OrganizationID field, now inherited from the space, so every reader and
-- writer of Committee.OrganizationID is unchanged.
--
-- A committee row that named an organization its space did not copies that organization onto the space first.
--
-- Then the committee's organization is copied down its tree. Collaboration keeps a tree inside one organization
-- and reads a space with no organization under a space with one as a boundary, so a term, working group or any
-- other space under an organization's committee must carry that organization or its committee's members stop
-- reaching it. The walk follows Space.ParentID from each committee, fills only spaces that have no organization,
-- and stops at a sub-committee: a sub-committee keeps its own value and is the root of its own walk.
-- =============================================================================

-- (Hand-ported: the two backfill statements run in the DDL section above, before Committee."OrganizationID" is
-- dropped. They read that column, so they cannot run here.)

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM ${mjSchema}."EntityField" WHERE "ID" = '45b058d4-9c4e-453a-a586-ddff42065746' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'Organization')
    ) THEN
        INSERT INTO ${mjSchema}."EntityField"
        (
        "ID",
        "EntityID",
        "Sequence",
        "Name",
        "DisplayName",
        "Description",
        "Type",
        "Length",
        "Precision",
        "Scale",
        "AllowsNull",
        "DefaultValue",
        "AutoIncrement",
        "AllowUpdateAPI",
        "IsVirtual",
        "IsComputed",
        "RelatedEntityID",
        "RelatedEntityFieldName",
        "IsNameField",
        "IncludeInUserSearchAPI",
        "IncludeRelatedEntityNameFieldInBaseView",
        "DefaultInView",
        "IsPrimaryKey",
        "IsUnique",
        "RelatedEntityDisplayType",
        "__mj_CreatedAt",
        "__mj_UpdatedAt"
        )
        VALUES
        (
        '45b058d4-9c4e-453a-a586-ddff42065746',
        'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', -- "Entity": "Committees": "Committees"
        (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM ${mjSchema}."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'),
        'Organization',
        'Organization',
        NULL,
        'nvarchar',
        510,
        0,
        0,
        TRUE,
        NULL,
        FALSE,
        FALSE,
        TRUE,
        FALSE,
        NULL,
        NULL,
        FALSE,
        FALSE,
        FALSE,
        FALSE,
        FALSE,
        FALSE,
        'Search',
        NOW(),
        NOW()
        );
    END IF;
END $$;


-- ===================== Grants =====================

DO $$ BEGIN GRANT SELECT ON __mj_BizAppsCommittees."vwCommittees" TO "cdp_UI", "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$
BEGIN
    IF to_regclass('__mj_BizAppsCommittees."vwCommittees"') IS NOT NULL THEN
        REVOKE SELECT ON __mj_BizAppsCommittees."vwCommittees" FROM "cdp_Developer"
DO $$ BEGIN REVOKE SELECT ON __mj_BizAppsCommittees."vwCommittees" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE SELECT ON __mj_BizAppsCommittees."vwCommittees" FROM "cdp_UI"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT SELECT ON __mj_BizAppsCommittees."vwCommittees" TO "cdp_UI", "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
    END IF;
END $$;

DO $$
BEGIN
    IF to_regclass('__mj_BizAppsCommittees."vwCommittees"') IS NOT NULL THEN
        REVOKE SELECT ON __mj_BizAppsCommittees."vwCommittees" FROM "cdp_Developer"
DO $$ BEGIN REVOKE SELECT ON __mj_BizAppsCommittees."vwCommittees" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE SELECT ON __mj_BizAppsCommittees."vwCommittees" FROM "cdp_UI"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT SELECT ON __mj_BizAppsCommittees."vwCommittees" TO "cdp_UI", "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
    END IF;
END $$;

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateCommittee" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateCommittee" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateCommittee" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate Permissions for Committees: Committees */

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateCommittee" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateCommittee" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateCommittee" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spUpdate SQL for Committees: Committees */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Committees
-- Item: spUpdateCommittee
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- UPDATE PROCEDURE FOR Committee
------------------------------------------------------------;

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spUpdateCommittee" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spUpdateCommittee" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spUpdateCommittee" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spUpdateCommittee" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spUpdateCommittee" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spUpdateCommittee" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spDelete SQL for Committees: Committees */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Committees
-- Item: spDeleteCommittee
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- DELETE PROCEDURE FOR Committee
------------------------------------------------------------;

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spDeleteCommittee" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spDeleteCommittee" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spDeleteCommittee" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spDelete Permissions for Committees: Committees */

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spDeleteCommittee" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spDeleteCommittee" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spDeleteCommittee" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* SQL text to update existing entity fields from schema (1 scoped entities) */


-- ===================== Other =====================

/*
 * ==== CODEGEN OUTPUT - DO NOT EDIT BELOW THIS LINE ====
 * Generated automatically by MemberJunction CodeGen (this repo's mj.config.cjs) after the DDL above, with
 * Committees: Committees set to a layered base view (vwCommitteesGenerated); see V202612161851.
 */

/* SQL text to update existing entities from schema */

-- WARNING: sp_refreshview '__mj_BizAppsCommittees.vwCommitteesGenerated' has no PostgreSQL equivalent; rebuild the view with CREATE OR REPLACE VIEW so it carries the new columns

/* Base View Permissions SQL for Committees: Committees */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Committees
-- Item: Permissions for vwCommittees
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

/* spUpdate Permissions for Committees: Committees */

-- WARNING: sp_refreshview '__mj_BizAppsCommittees.vwCommitteesGenerated' has no PostgreSQL equivalent; rebuild the view with CREATE OR REPLACE VIEW so it carries the new columns
