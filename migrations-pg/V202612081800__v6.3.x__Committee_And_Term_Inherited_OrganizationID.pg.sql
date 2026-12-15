-- @mj-pg-provenance: split-bake v1 source=V202612081800__v6.3.x__Committee_And_Term_Inherited_OrganizationID.sql source-sha256=28722604b255fcd29257db7ef05c49c570f505372f42b1b3ef41df99d15454e1 mode=needs-hand-rebaked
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

CREATE INDEX IF NOT EXISTS "IDX_AUTO_MJ_FKEY_Committee_TypeID" ON __mj_BizAppsCommittees."Committee" ("TypeID");


-- ===================== Views =====================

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

DO $do$
DECLARE
  v_target_schema CONSTANT TEXT := '__mj_bizappscommittees';
  v_target_name CONSTANT TEXT := 'vwTerms';
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW __mj_BizAppsCommittees."vwTerms"
AS SELECT
    t.*,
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
    __mj_isa_p1."ImageURL"
FROM
    __mj_BizAppsCommittees."Term" AS t
INNER JOIN
    __mj_BizAppsCollaboration."Space" AS __mj_isa_p1
  ON
    t."ID" = __mj_isa_p1."ID"$vsql$;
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
    __mj_isa_p1."ImageURL",
    __mj_isa_p1."OrganizationID",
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

DO $do$
DECLARE
  v_target_schema CONSTANT TEXT := '__mj_bizappscommittees';
  v_target_name CONSTANT TEXT := 'vwTerms';
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW __mj_BizAppsCommittees."vwTerms"
AS SELECT
    t.*,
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
    __mj_isa_p1."OrganizationID"
FROM
    __mj_BizAppsCommittees."Term" AS t
INNER JOIN
    __mj_BizAppsCollaboration."Space" AS __mj_isa_p1
  ON
    t."ID" = __mj_isa_p1."ID"$vsql$;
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
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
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
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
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
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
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

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spCreateTerm'
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."spCreateTerm"(
    IN p_ID UUID DEFAULT NULL,
    IN p_Status VARCHAR(50) DEFAULT NULL
)
RETURNS SETOF __mj_BizAppsCommittees."vwTerms" AS
$$
DECLARE
    p_ActualID UUID := COALESCE(p_ID, gen_random_uuid());
BEGIN
INSERT INTO
    __mj_BizAppsCommittees."Term"
        (
            "Status",
                "ID"
        )
    VALUES
        (
            COALESCE(p_Status, 'Active'),
                p_ActualID
        );
    -- return the new record from the base view, which might have some calculated fields
    RETURN QUERY SELECT * FROM __mj_BizAppsCommittees."vwTerms" WHERE "ID" = p_ActualID;
END;
$$ LANGUAGE plpgsql;

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spUpdateTerm'
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."spUpdateTerm"(
    IN p_ID UUID,
    IN p_Status VARCHAR(50) DEFAULT NULL
)
RETURNS SETOF __mj_BizAppsCommittees."vwTerms" AS
$$
DECLARE
    _v_row_count INTEGER;
BEGIN
UPDATE
        __mj_BizAppsCommittees."Term"
    SET
        "Status" = COALESCE(p_Status, "Status"),
        "__mj_UpdatedAt" = NOW()
    WHERE
        "ID" = p_ID;

    GET DIAGNOSTICS _v_row_count = ROW_COUNT;

    IF _v_row_count = 0 THEN
        RETURN QUERY SELECT * FROM __mj_BizAppsCommittees."vwTerms" WHERE 1=0;
    ELSE
        RETURN QUERY SELECT * FROM __mj_BizAppsCommittees."vwTerms" WHERE "ID" = p_ID;
    END IF;
END;
$$ LANGUAGE plpgsql;

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spDeleteTerm'
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."spDeleteTerm"(
    IN p_ID UUID
)
RETURNS TABLE("_result_id" UUID) AS
$$
DECLARE
    _v_row_count INTEGER;
BEGIN
DELETE FROM
        __mj_BizAppsCommittees."Term"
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

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spCreateCommittee'
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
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
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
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
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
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

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spCreateTerm'
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."spCreateTerm"(
    IN p_ID UUID DEFAULT NULL,
    IN p_Status VARCHAR(50) DEFAULT NULL
)
RETURNS SETOF __mj_BizAppsCommittees."vwTerms" AS
$$
DECLARE
    p_ActualID UUID := COALESCE(p_ID, gen_random_uuid());
BEGIN
INSERT INTO
    __mj_BizAppsCommittees."Term"
        (
            "Status",
                "ID"
        )
    VALUES
        (
            COALESCE(p_Status, 'Active'),
                p_ActualID
        );
    -- return the new record from the base view, which might have some calculated fields
    RETURN QUERY SELECT * FROM __mj_BizAppsCommittees."vwTerms" WHERE "ID" = p_ActualID;
END;
$$ LANGUAGE plpgsql;

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spUpdateTerm'
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."spUpdateTerm"(
    IN p_ID UUID,
    IN p_Status VARCHAR(50) DEFAULT NULL
)
RETURNS SETOF __mj_BizAppsCommittees."vwTerms" AS
$$
DECLARE
    _v_row_count INTEGER;
BEGIN
UPDATE
        __mj_BizAppsCommittees."Term"
    SET
        "Status" = COALESCE(p_Status, "Status"),
        "__mj_UpdatedAt" = NOW()
    WHERE
        "ID" = p_ID;

    GET DIAGNOSTICS _v_row_count = ROW_COUNT;

    IF _v_row_count = 0 THEN
        RETURN QUERY SELECT * FROM __mj_BizAppsCommittees."vwTerms" WHERE 1=0;
    ELSE
        RETURN QUERY SELECT * FROM __mj_BizAppsCommittees."vwTerms" WHERE "ID" = p_ID;
    END IF;
END;
$$ LANGUAGE plpgsql;

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spDeleteTerm'
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."spDeleteTerm"(
    IN p_ID UUID
)
RETURNS TABLE("_result_id" UUID) AS
$$
DECLARE
    _v_row_count INTEGER;
BEGIN
DELETE FROM
        __mj_BizAppsCommittees."Term"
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

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spCreateArtifactType'
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."spCreateArtifactType"(
    IN p_ID UUID DEFAULT NULL,
    IN p_Name VARCHAR(100) DEFAULT NULL,
    IN p_Description_Clear BOOLEAN DEFAULT FALSE,
    IN p_Description TEXT DEFAULT NULL,
    IN p_ExtendedEntityID_Clear BOOLEAN DEFAULT FALSE,
    IN p_ExtendedEntityID UUID DEFAULT NULL,
    IN p_IconClass_Clear BOOLEAN DEFAULT FALSE,
    IN p_IconClass VARCHAR(100) DEFAULT NULL
)
RETURNS SETOF __mj_BizAppsCommittees."vwArtifactTypes" AS
$$
DECLARE
    p___mj_InsertedID UUID;
BEGIN
IF p_ID IS NOT NULL THEN
        -- User provided a value, use it
        INSERT INTO __mj_BizAppsCommittees."ArtifactType"
            (
                "ID",
                "Name",
                "Description",
                "ExtendedEntityID",
                "IconClass"
            )
        VALUES
            (
                p_ID,
                p_Name,
                CASE WHEN p_Description_Clear = TRUE THEN NULL ELSE COALESCE(p_Description, NULL) END,
                CASE WHEN p_ExtendedEntityID_Clear = TRUE THEN NULL ELSE COALESCE(p_ExtendedEntityID, NULL) END,
                CASE WHEN p_IconClass_Clear = TRUE THEN NULL ELSE COALESCE(p_IconClass, NULL) END
            )
        RETURNING "ID" INTO p___mj_InsertedID;
    ELSE
        -- No value provided, let database use its default (e.g., gen_random_uuid())
        INSERT INTO __mj_BizAppsCommittees."ArtifactType"
            (
                "Name",
                "Description",
                "ExtendedEntityID",
                "IconClass"
            )
        VALUES
            (
                p_Name,
                CASE WHEN p_Description_Clear = TRUE THEN NULL ELSE COALESCE(p_Description, NULL) END,
                CASE WHEN p_ExtendedEntityID_Clear = TRUE THEN NULL ELSE COALESCE(p_ExtendedEntityID, NULL) END,
                CASE WHEN p_IconClass_Clear = TRUE THEN NULL ELSE COALESCE(p_IconClass, NULL) END
            )
        RETURNING "ID" INTO p___mj_InsertedID;
    END IF;
    -- return the new record from the base view, which might have some calculated fields
    
    RETURN QUERY SELECT * FROM __mj_BizAppsCommittees."vwArtifactTypes" WHERE "ID" = p___mj_InsertedID;
END;
$$ LANGUAGE plpgsql;

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spCreateArtifact'
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."spCreateArtifact"(
    IN p_ID UUID DEFAULT NULL,
    IN p_CommitteeID_Clear BOOLEAN DEFAULT FALSE,
    IN p_CommitteeID UUID DEFAULT NULL,
    IN p_MeetingID_Clear BOOLEAN DEFAULT FALSE,
    IN p_MeetingID UUID DEFAULT NULL,
    IN p_AgendaItemID_Clear BOOLEAN DEFAULT FALSE,
    IN p_AgendaItemID UUID DEFAULT NULL,
    IN p_TaskID_Clear BOOLEAN DEFAULT FALSE,
    IN p_TaskID UUID DEFAULT NULL,
    IN p_Name VARCHAR(255) DEFAULT NULL,
    IN p_Description_Clear BOOLEAN DEFAULT FALSE,
    IN p_Description TEXT DEFAULT NULL,
    IN p_ArtifactTypeID UUID DEFAULT NULL,
    IN p_Provider VARCHAR(50) DEFAULT NULL,
    IN p_ExternalID_Clear BOOLEAN DEFAULT FALSE,
    IN p_ExternalID VARCHAR(500) DEFAULT NULL,
    IN p_URL VARCHAR(2000) DEFAULT NULL,
    IN p_MimeType_Clear BOOLEAN DEFAULT FALSE,
    IN p_MimeType VARCHAR(100) DEFAULT NULL,
    IN p_FileSize_Clear BOOLEAN DEFAULT FALSE,
    IN p_FileSize BIGINT DEFAULT NULL,
    IN p_UploadedByPersonID_Clear BOOLEAN DEFAULT FALSE,
    IN p_UploadedByPersonID UUID DEFAULT NULL,
    IN p_MJArtifactID_Clear BOOLEAN DEFAULT FALSE,
    IN p_MJArtifactID UUID DEFAULT NULL
)
RETURNS SETOF __mj_BizAppsCommittees."vwArtifacts" AS
$$
DECLARE
    p___mj_InsertedID UUID;
BEGIN
IF p_ID IS NOT NULL THEN
        -- User provided a value, use it
        INSERT INTO __mj_BizAppsCommittees."Artifact"
            (
                "ID",
                "CommitteeID",
                "MeetingID",
                "AgendaItemID",
                "TaskID",
                "Name",
                "Description",
                "ArtifactTypeID",
                "Provider",
                "ExternalID",
                "URL",
                "MimeType",
                "FileSize",
                "UploadedByPersonID",
                "MJArtifactID"
            )
        VALUES
            (
                p_ID,
                CASE WHEN p_CommitteeID_Clear = TRUE THEN NULL ELSE COALESCE(p_CommitteeID, NULL) END,
                CASE WHEN p_MeetingID_Clear = TRUE THEN NULL ELSE COALESCE(p_MeetingID, NULL) END,
                CASE WHEN p_AgendaItemID_Clear = TRUE THEN NULL ELSE COALESCE(p_AgendaItemID, NULL) END,
                CASE WHEN p_TaskID_Clear = TRUE THEN NULL ELSE COALESCE(p_TaskID, NULL) END,
                p_Name,
                CASE WHEN p_Description_Clear = TRUE THEN NULL ELSE COALESCE(p_Description, NULL) END,
                p_ArtifactTypeID,
                p_Provider,
                CASE WHEN p_ExternalID_Clear = TRUE THEN NULL ELSE COALESCE(p_ExternalID, NULL) END,
                p_URL,
                CASE WHEN p_MimeType_Clear = TRUE THEN NULL ELSE COALESCE(p_MimeType, NULL) END,
                CASE WHEN p_FileSize_Clear = TRUE THEN NULL ELSE COALESCE(p_FileSize, NULL) END,
                CASE WHEN p_UploadedByPersonID_Clear = TRUE THEN NULL ELSE COALESCE(p_UploadedByPersonID, NULL) END,
                CASE WHEN p_MJArtifactID_Clear = TRUE THEN NULL ELSE COALESCE(p_MJArtifactID, NULL) END
            )
        RETURNING "ID" INTO p___mj_InsertedID;
    ELSE
        -- No value provided, let database use its default (e.g., gen_random_uuid())
        INSERT INTO __mj_BizAppsCommittees."Artifact"
            (
                "CommitteeID",
                "MeetingID",
                "AgendaItemID",
                "TaskID",
                "Name",
                "Description",
                "ArtifactTypeID",
                "Provider",
                "ExternalID",
                "URL",
                "MimeType",
                "FileSize",
                "UploadedByPersonID",
                "MJArtifactID"
            )
        VALUES
            (
                CASE WHEN p_CommitteeID_Clear = TRUE THEN NULL ELSE COALESCE(p_CommitteeID, NULL) END,
                CASE WHEN p_MeetingID_Clear = TRUE THEN NULL ELSE COALESCE(p_MeetingID, NULL) END,
                CASE WHEN p_AgendaItemID_Clear = TRUE THEN NULL ELSE COALESCE(p_AgendaItemID, NULL) END,
                CASE WHEN p_TaskID_Clear = TRUE THEN NULL ELSE COALESCE(p_TaskID, NULL) END,
                p_Name,
                CASE WHEN p_Description_Clear = TRUE THEN NULL ELSE COALESCE(p_Description, NULL) END,
                p_ArtifactTypeID,
                p_Provider,
                CASE WHEN p_ExternalID_Clear = TRUE THEN NULL ELSE COALESCE(p_ExternalID, NULL) END,
                p_URL,
                CASE WHEN p_MimeType_Clear = TRUE THEN NULL ELSE COALESCE(p_MimeType, NULL) END,
                CASE WHEN p_FileSize_Clear = TRUE THEN NULL ELSE COALESCE(p_FileSize, NULL) END,
                CASE WHEN p_UploadedByPersonID_Clear = TRUE THEN NULL ELSE COALESCE(p_UploadedByPersonID, NULL) END,
                CASE WHEN p_MJArtifactID_Clear = TRUE THEN NULL ELSE COALESCE(p_MJArtifactID, NULL) END
            )
        RETURNING "ID" INTO p___mj_InsertedID;
    END IF;
    -- return the new record from the base view, which might have some calculated fields
    
    RETURN QUERY SELECT * FROM __mj_BizAppsCommittees."vwArtifacts" WHERE "ID" = p___mj_InsertedID;
END;
$$ LANGUAGE plpgsql;

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spCreateComment'
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."spCreateComment"(
    IN p_ID UUID DEFAULT NULL,
    IN p_CommitteeID UUID DEFAULT NULL,
    IN p_MeetingID_Clear BOOLEAN DEFAULT FALSE,
    IN p_MeetingID UUID DEFAULT NULL,
    IN p_AgendaItemID_Clear BOOLEAN DEFAULT FALSE,
    IN p_AgendaItemID UUID DEFAULT NULL,
    IN p_TaskID_Clear BOOLEAN DEFAULT FALSE,
    IN p_TaskID UUID DEFAULT NULL,
    IN p_ArtifactID_Clear BOOLEAN DEFAULT FALSE,
    IN p_ArtifactID UUID DEFAULT NULL,
    IN p_ParentCommentID_Clear BOOLEAN DEFAULT FALSE,
    IN p_ParentCommentID UUID DEFAULT NULL,
    IN p_PersonID UUID DEFAULT NULL,
    IN p_CommentText TEXT DEFAULT NULL,
    IN p_MentionedPersonIDs_Clear BOOLEAN DEFAULT FALSE,
    IN p_MentionedPersonIDs TEXT DEFAULT NULL,
    IN p_IsResolved BOOLEAN DEFAULT NULL
)
RETURNS SETOF __mj_BizAppsCommittees."vwComments" AS
$$
DECLARE
    p___mj_InsertedID UUID;
BEGIN
IF p_ID IS NOT NULL THEN
        -- User provided a value, use it
        INSERT INTO __mj_BizAppsCommittees."Comment"
            (
                "ID",
                "CommitteeID",
                "MeetingID",
                "AgendaItemID",
                "TaskID",
                "ArtifactID",
                "ParentCommentID",
                "PersonID",
                "CommentText",
                "MentionedPersonIDs",
                "IsResolved"
            )
        VALUES
            (
                p_ID,
                p_CommitteeID,
                CASE WHEN p_MeetingID_Clear = TRUE THEN NULL ELSE COALESCE(p_MeetingID, NULL) END,
                CASE WHEN p_AgendaItemID_Clear = TRUE THEN NULL ELSE COALESCE(p_AgendaItemID, NULL) END,
                CASE WHEN p_TaskID_Clear = TRUE THEN NULL ELSE COALESCE(p_TaskID, NULL) END,
                CASE WHEN p_ArtifactID_Clear = TRUE THEN NULL ELSE COALESCE(p_ArtifactID, NULL) END,
                CASE WHEN p_ParentCommentID_Clear = TRUE THEN NULL ELSE COALESCE(p_ParentCommentID, NULL) END,
                p_PersonID,
                p_CommentText,
                CASE WHEN p_MentionedPersonIDs_Clear = TRUE THEN NULL ELSE COALESCE(p_MentionedPersonIDs, NULL) END,
                COALESCE(p_IsResolved, FALSE)
            )
        RETURNING "ID" INTO p___mj_InsertedID;
    ELSE
        -- No value provided, let database use its default (e.g., gen_random_uuid())
        INSERT INTO __mj_BizAppsCommittees."Comment"
            (
                "CommitteeID",
                "MeetingID",
                "AgendaItemID",
                "TaskID",
                "ArtifactID",
                "ParentCommentID",
                "PersonID",
                "CommentText",
                "MentionedPersonIDs",
                "IsResolved"
            )
        VALUES
            (
                p_CommitteeID,
                CASE WHEN p_MeetingID_Clear = TRUE THEN NULL ELSE COALESCE(p_MeetingID, NULL) END,
                CASE WHEN p_AgendaItemID_Clear = TRUE THEN NULL ELSE COALESCE(p_AgendaItemID, NULL) END,
                CASE WHEN p_TaskID_Clear = TRUE THEN NULL ELSE COALESCE(p_TaskID, NULL) END,
                CASE WHEN p_ArtifactID_Clear = TRUE THEN NULL ELSE COALESCE(p_ArtifactID, NULL) END,
                CASE WHEN p_ParentCommentID_Clear = TRUE THEN NULL ELSE COALESCE(p_ParentCommentID, NULL) END,
                p_PersonID,
                p_CommentText,
                CASE WHEN p_MentionedPersonIDs_Clear = TRUE THEN NULL ELSE COALESCE(p_MentionedPersonIDs, NULL) END,
                COALESCE(p_IsResolved, FALSE)
            )
        RETURNING "ID" INTO p___mj_InsertedID;
    END IF;
    -- return the new record from the base view, which might have some calculated fields
    
    RETURN QUERY SELECT * FROM __mj_BizAppsCommittees."vwComments" WHERE "ID" = p___mj_InsertedID;
END;
$$ LANGUAGE plpgsql;

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spCreateMeetingGovernance'
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."spCreateMeetingGovernance"(
    IN p_ID UUID DEFAULT NULL,
    IN p_MeetingID UUID DEFAULT NULL,
    IN p_CommitteeID UUID DEFAULT NULL,
    IN p_QuorumRequired_Clear BOOLEAN DEFAULT FALSE,
    IN p_QuorumRequired INTEGER DEFAULT NULL,
    IN p_QuorumMet_Clear BOOLEAN DEFAULT FALSE,
    IN p_QuorumMet BOOLEAN DEFAULT NULL,
    IN p_CallToOrderAt_Clear BOOLEAN DEFAULT FALSE,
    IN p_CallToOrderAt TIMESTAMPTZ DEFAULT NULL,
    IN p_AdjournedAt_Clear BOOLEAN DEFAULT FALSE,
    IN p_AdjournedAt TIMESTAMPTZ DEFAULT NULL,
    IN p_HasExecutiveSession BOOLEAN DEFAULT NULL,
    IN p_PredictedQuorumRiskProbability_Clear BOOLEAN DEFAULT FALSE,
    IN p_PredictedQuorumRiskProbability NUMERIC(5,4) DEFAULT NULL,
    IN p_PredictedQuorumRiskBand_Clear BOOLEAN DEFAULT FALSE,
    IN p_PredictedQuorumRiskBand VARCHAR(20) DEFAULT NULL,
    IN p_PredictedQuorumRiskScoredAt_Clear BOOLEAN DEFAULT FALSE,
    IN p_PredictedQuorumRiskScoredAt TIMESTAMPTZ DEFAULT NULL
)
RETURNS SETOF __mj_BizAppsCommittees."vwMeetingGovernances" AS
$$
DECLARE
    p___mj_InsertedID UUID;
BEGIN
IF p_ID IS NOT NULL THEN
        -- User provided a value, use it
        INSERT INTO __mj_BizAppsCommittees."MeetingGovernance"
            (
                "ID",
                "MeetingID",
                "CommitteeID",
                "QuorumRequired",
                "QuorumMet",
                "CallToOrderAt",
                "AdjournedAt",
                "HasExecutiveSession",
                "PredictedQuorumRiskProbability",
                "PredictedQuorumRiskBand",
                "PredictedQuorumRiskScoredAt"
            )
        VALUES
            (
                p_ID,
                p_MeetingID,
                p_CommitteeID,
                CASE WHEN p_QuorumRequired_Clear = TRUE THEN NULL ELSE COALESCE(p_QuorumRequired, NULL) END,
                CASE WHEN p_QuorumMet_Clear = TRUE THEN NULL ELSE COALESCE(p_QuorumMet, NULL) END,
                CASE WHEN p_CallToOrderAt_Clear = TRUE THEN NULL ELSE COALESCE(p_CallToOrderAt, NULL) END,
                CASE WHEN p_AdjournedAt_Clear = TRUE THEN NULL ELSE COALESCE(p_AdjournedAt, NULL) END,
                COALESCE(p_HasExecutiveSession, FALSE),
                CASE WHEN p_PredictedQuorumRiskProbability_Clear = TRUE THEN NULL ELSE COALESCE(p_PredictedQuorumRiskProbability, NULL) END,
                CASE WHEN p_PredictedQuorumRiskBand_Clear = TRUE THEN NULL ELSE COALESCE(p_PredictedQuorumRiskBand, NULL) END,
                CASE WHEN p_PredictedQuorumRiskScoredAt_Clear = TRUE THEN NULL ELSE COALESCE(p_PredictedQuorumRiskScoredAt, NULL) END
            )
        RETURNING "ID" INTO p___mj_InsertedID;
    ELSE
        -- No value provided, let database use its default (e.g., gen_random_uuid())
        INSERT INTO __mj_BizAppsCommittees."MeetingGovernance"
            (
                "MeetingID",
                "CommitteeID",
                "QuorumRequired",
                "QuorumMet",
                "CallToOrderAt",
                "AdjournedAt",
                "HasExecutiveSession",
                "PredictedQuorumRiskProbability",
                "PredictedQuorumRiskBand",
                "PredictedQuorumRiskScoredAt"
            )
        VALUES
            (
                p_MeetingID,
                p_CommitteeID,
                CASE WHEN p_QuorumRequired_Clear = TRUE THEN NULL ELSE COALESCE(p_QuorumRequired, NULL) END,
                CASE WHEN p_QuorumMet_Clear = TRUE THEN NULL ELSE COALESCE(p_QuorumMet, NULL) END,
                CASE WHEN p_CallToOrderAt_Clear = TRUE THEN NULL ELSE COALESCE(p_CallToOrderAt, NULL) END,
                CASE WHEN p_AdjournedAt_Clear = TRUE THEN NULL ELSE COALESCE(p_AdjournedAt, NULL) END,
                COALESCE(p_HasExecutiveSession, FALSE),
                CASE WHEN p_PredictedQuorumRiskProbability_Clear = TRUE THEN NULL ELSE COALESCE(p_PredictedQuorumRiskProbability, NULL) END,
                CASE WHEN p_PredictedQuorumRiskBand_Clear = TRUE THEN NULL ELSE COALESCE(p_PredictedQuorumRiskBand, NULL) END,
                CASE WHEN p_PredictedQuorumRiskScoredAt_Clear = TRUE THEN NULL ELSE COALESCE(p_PredictedQuorumRiskScoredAt, NULL) END
            )
        RETURNING "ID" INTO p___mj_InsertedID;
    END IF;
    -- return the new record from the base view, which might have some calculated fields
    
    RETURN QUERY SELECT * FROM __mj_BizAppsCommittees."vwMeetingGovernances" WHERE "ID" = p___mj_InsertedID;
END;
$$ LANGUAGE plpgsql;

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spCreateMembership'
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."spCreateMembership"(
    IN p_ID UUID DEFAULT NULL,
    IN p_PersonID UUID DEFAULT NULL,
    IN p_RoleID UUID DEFAULT NULL,
    IN p_TermID UUID DEFAULT NULL,
    IN p_StartDate DATE DEFAULT NULL,
    IN p_EndDate_Clear BOOLEAN DEFAULT FALSE,
    IN p_EndDate DATE DEFAULT NULL,
    IN p_Status VARCHAR(50) DEFAULT NULL,
    IN p_EndReason_Clear BOOLEAN DEFAULT FALSE,
    IN p_EndReason VARCHAR(100) DEFAULT NULL,
    IN p_Notes_Clear BOOLEAN DEFAULT FALSE,
    IN p_Notes TEXT DEFAULT NULL,
    IN p_RenewalIntent_Clear BOOLEAN DEFAULT FALSE,
    IN p_RenewalIntent VARCHAR(20) DEFAULT NULL
)
RETURNS SETOF __mj_BizAppsCommittees."vwMemberships" AS
$$
DECLARE
    p___mj_InsertedID UUID;
BEGIN
IF p_ID IS NOT NULL THEN
        -- User provided a value, use it
        INSERT INTO __mj_BizAppsCommittees."Membership"
            (
                "ID",
                "PersonID",
                "RoleID",
                "TermID",
                "StartDate",
                "EndDate",
                "Status",
                "EndReason",
                "Notes",
                "RenewalIntent"
            )
        VALUES
            (
                p_ID,
                p_PersonID,
                p_RoleID,
                p_TermID,
                p_StartDate,
                CASE WHEN p_EndDate_Clear = TRUE THEN NULL ELSE COALESCE(p_EndDate, NULL) END,
                COALESCE(p_Status, 'Active'),
                CASE WHEN p_EndReason_Clear = TRUE THEN NULL ELSE COALESCE(p_EndReason, NULL) END,
                CASE WHEN p_Notes_Clear = TRUE THEN NULL ELSE COALESCE(p_Notes, NULL) END,
                CASE WHEN p_RenewalIntent_Clear = TRUE THEN NULL ELSE COALESCE(p_RenewalIntent, NULL) END
            )
        RETURNING "ID" INTO p___mj_InsertedID;
    ELSE
        -- No value provided, let database use its default (e.g., gen_random_uuid())
        INSERT INTO __mj_BizAppsCommittees."Membership"
            (
                "PersonID",
                "RoleID",
                "TermID",
                "StartDate",
                "EndDate",
                "Status",
                "EndReason",
                "Notes",
                "RenewalIntent"
            )
        VALUES
            (
                p_PersonID,
                p_RoleID,
                p_TermID,
                p_StartDate,
                CASE WHEN p_EndDate_Clear = TRUE THEN NULL ELSE COALESCE(p_EndDate, NULL) END,
                COALESCE(p_Status, 'Active'),
                CASE WHEN p_EndReason_Clear = TRUE THEN NULL ELSE COALESCE(p_EndReason, NULL) END,
                CASE WHEN p_Notes_Clear = TRUE THEN NULL ELSE COALESCE(p_Notes, NULL) END,
                CASE WHEN p_RenewalIntent_Clear = TRUE THEN NULL ELSE COALESCE(p_RenewalIntent, NULL) END
            )
        RETURNING "ID" INTO p___mj_InsertedID;
    END IF;
    -- return the new record from the base view, which might have some calculated fields
    
    RETURN QUERY SELECT * FROM __mj_BizAppsCommittees."vwMemberships" WHERE "ID" = p___mj_InsertedID;
END;
$$ LANGUAGE plpgsql;

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spCreateMinute'
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."spCreateMinute"(
    IN p_ID UUID DEFAULT NULL,
    IN p_ArtifactID_Clear BOOLEAN DEFAULT FALSE,
    IN p_ArtifactID UUID DEFAULT NULL,
    IN p_MeetingID_Clear BOOLEAN DEFAULT FALSE,
    IN p_MeetingID UUID DEFAULT NULL,
    IN p_Content_Clear BOOLEAN DEFAULT FALSE,
    IN p_Content TEXT DEFAULT NULL,
    IN p_ApprovalStatus VARCHAR(50) DEFAULT NULL,
    IN p_ApprovedAt_Clear BOOLEAN DEFAULT FALSE,
    IN p_ApprovedAt TIMESTAMPTZ DEFAULT NULL,
    IN p_ApprovedByMeetingID_Clear BOOLEAN DEFAULT FALSE,
    IN p_ApprovedByMeetingID UUID DEFAULT NULL,
    IN p_Notes_Clear BOOLEAN DEFAULT FALSE,
    IN p_Notes TEXT DEFAULT NULL,
    IN p_MJArtifactID_Clear BOOLEAN DEFAULT FALSE,
    IN p_MJArtifactID UUID DEFAULT NULL,
    IN p_ApprovedArtifactVersionID_Clear BOOLEAN DEFAULT FALSE,
    IN p_ApprovedArtifactVersionID UUID DEFAULT NULL
)
RETURNS SETOF __mj_BizAppsCommittees."vwMinutes" AS
$$
DECLARE
    p___mj_InsertedID UUID;
BEGIN
IF p_ID IS NOT NULL THEN
        -- User provided a value, use it
        INSERT INTO __mj_BizAppsCommittees."Minute"
            (
                "ID",
                "ArtifactID",
                "MeetingID",
                "Content",
                "ApprovalStatus",
                "ApprovedAt",
                "ApprovedByMeetingID",
                "Notes",
                "MJArtifactID",
                "ApprovedArtifactVersionID"
            )
        VALUES
            (
                p_ID,
                CASE WHEN p_ArtifactID_Clear = TRUE THEN NULL ELSE COALESCE(p_ArtifactID, NULL) END,
                CASE WHEN p_MeetingID_Clear = TRUE THEN NULL ELSE COALESCE(p_MeetingID, NULL) END,
                CASE WHEN p_Content_Clear = TRUE THEN NULL ELSE COALESCE(p_Content, NULL) END,
                COALESCE(p_ApprovalStatus, 'Draft'),
                CASE WHEN p_ApprovedAt_Clear = TRUE THEN NULL ELSE COALESCE(p_ApprovedAt, NULL) END,
                CASE WHEN p_ApprovedByMeetingID_Clear = TRUE THEN NULL ELSE COALESCE(p_ApprovedByMeetingID, NULL) END,
                CASE WHEN p_Notes_Clear = TRUE THEN NULL ELSE COALESCE(p_Notes, NULL) END,
                CASE WHEN p_MJArtifactID_Clear = TRUE THEN NULL ELSE COALESCE(p_MJArtifactID, NULL) END,
                CASE WHEN p_ApprovedArtifactVersionID_Clear = TRUE THEN NULL ELSE COALESCE(p_ApprovedArtifactVersionID, NULL) END
            )
        RETURNING "ID" INTO p___mj_InsertedID;
    ELSE
        -- No value provided, let database use its default (e.g., gen_random_uuid())
        INSERT INTO __mj_BizAppsCommittees."Minute"
            (
                "ArtifactID",
                "MeetingID",
                "Content",
                "ApprovalStatus",
                "ApprovedAt",
                "ApprovedByMeetingID",
                "Notes",
                "MJArtifactID",
                "ApprovedArtifactVersionID"
            )
        VALUES
            (
                CASE WHEN p_ArtifactID_Clear = TRUE THEN NULL ELSE COALESCE(p_ArtifactID, NULL) END,
                CASE WHEN p_MeetingID_Clear = TRUE THEN NULL ELSE COALESCE(p_MeetingID, NULL) END,
                CASE WHEN p_Content_Clear = TRUE THEN NULL ELSE COALESCE(p_Content, NULL) END,
                COALESCE(p_ApprovalStatus, 'Draft'),
                CASE WHEN p_ApprovedAt_Clear = TRUE THEN NULL ELSE COALESCE(p_ApprovedAt, NULL) END,
                CASE WHEN p_ApprovedByMeetingID_Clear = TRUE THEN NULL ELSE COALESCE(p_ApprovedByMeetingID, NULL) END,
                CASE WHEN p_Notes_Clear = TRUE THEN NULL ELSE COALESCE(p_Notes, NULL) END,
                CASE WHEN p_MJArtifactID_Clear = TRUE THEN NULL ELSE COALESCE(p_MJArtifactID, NULL) END,
                CASE WHEN p_ApprovedArtifactVersionID_Clear = TRUE THEN NULL ELSE COALESCE(p_ApprovedArtifactVersionID, NULL) END
            )
        RETURNING "ID" INTO p___mj_InsertedID;
    END IF;
    -- return the new record from the base view, which might have some calculated fields
    
    RETURN QUERY SELECT * FROM __mj_BizAppsCommittees."vwMinutes" WHERE "ID" = p___mj_InsertedID;
END;
$$ LANGUAGE plpgsql;

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spCreateMotion'
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."spCreateMotion"(
    IN p_ID UUID DEFAULT NULL,
    IN p_MeetingID_Clear BOOLEAN DEFAULT FALSE,
    IN p_MeetingID UUID DEFAULT NULL,
    IN p_AgendaItemID_Clear BOOLEAN DEFAULT FALSE,
    IN p_AgendaItemID UUID DEFAULT NULL,
    IN p_Sequence INTEGER DEFAULT NULL,
    IN p_Name VARCHAR(255) DEFAULT NULL,
    IN p_Description_Clear BOOLEAN DEFAULT FALSE,
    IN p_Description TEXT DEFAULT NULL,
    IN p_MovedByMembershipID_Clear BOOLEAN DEFAULT FALSE,
    IN p_MovedByMembershipID UUID DEFAULT NULL,
    IN p_SecondedByMembershipID_Clear BOOLEAN DEFAULT FALSE,
    IN p_SecondedByMembershipID UUID DEFAULT NULL,
    IN p_Result VARCHAR(50) DEFAULT NULL,
    IN p_ResultSummary_Clear BOOLEAN DEFAULT FALSE,
    IN p_ResultSummary VARCHAR(255) DEFAULT NULL,
    IN p_YesCount_Clear BOOLEAN DEFAULT FALSE,
    IN p_YesCount INTEGER DEFAULT NULL,
    IN p_NoCount_Clear BOOLEAN DEFAULT FALSE,
    IN p_NoCount INTEGER DEFAULT NULL,
    IN p_AbstainCount_Clear BOOLEAN DEFAULT FALSE,
    IN p_AbstainCount INTEGER DEFAULT NULL,
    IN p_Notes_Clear BOOLEAN DEFAULT FALSE,
    IN p_Notes TEXT DEFAULT NULL,
    IN p_CommitteeID_Clear BOOLEAN DEFAULT FALSE,
    IN p_CommitteeID UUID DEFAULT NULL,
    IN p_VotingElectionID_Clear BOOLEAN DEFAULT FALSE,
    IN p_VotingElectionID UUID DEFAULT NULL
)
RETURNS SETOF __mj_BizAppsCommittees."vwMotions" AS
$$
DECLARE
    p___mj_InsertedID UUID;
BEGIN
IF p_ID IS NOT NULL THEN
        -- User provided a value, use it
        INSERT INTO __mj_BizAppsCommittees."Motion"
            (
                "ID",
                "MeetingID",
                "AgendaItemID",
                "Sequence",
                "Name",
                "Description",
                "MovedByMembershipID",
                "SecondedByMembershipID",
                "Result",
                "ResultSummary",
                "YesCount",
                "NoCount",
                "AbstainCount",
                "Notes",
                "CommitteeID",
                "VotingElectionID"
            )
        VALUES
            (
                p_ID,
                CASE WHEN p_MeetingID_Clear = TRUE THEN NULL ELSE COALESCE(p_MeetingID, NULL) END,
                CASE WHEN p_AgendaItemID_Clear = TRUE THEN NULL ELSE COALESCE(p_AgendaItemID, NULL) END,
                COALESCE(p_Sequence, 1),
                p_Name,
                CASE WHEN p_Description_Clear = TRUE THEN NULL ELSE COALESCE(p_Description, NULL) END,
                CASE WHEN p_MovedByMembershipID_Clear = TRUE THEN NULL ELSE COALESCE(p_MovedByMembershipID, NULL) END,
                CASE WHEN p_SecondedByMembershipID_Clear = TRUE THEN NULL ELSE COALESCE(p_SecondedByMembershipID, NULL) END,
                COALESCE(p_Result, 'Pending'),
                CASE WHEN p_ResultSummary_Clear = TRUE THEN NULL ELSE COALESCE(p_ResultSummary, NULL) END,
                CASE WHEN p_YesCount_Clear = TRUE THEN NULL ELSE COALESCE(p_YesCount, NULL) END,
                CASE WHEN p_NoCount_Clear = TRUE THEN NULL ELSE COALESCE(p_NoCount, NULL) END,
                CASE WHEN p_AbstainCount_Clear = TRUE THEN NULL ELSE COALESCE(p_AbstainCount, NULL) END,
                CASE WHEN p_Notes_Clear = TRUE THEN NULL ELSE COALESCE(p_Notes, NULL) END,
                CASE WHEN p_CommitteeID_Clear = TRUE THEN NULL ELSE COALESCE(p_CommitteeID, NULL) END,
                CASE WHEN p_VotingElectionID_Clear = TRUE THEN NULL ELSE COALESCE(p_VotingElectionID, NULL) END
            )
        RETURNING "ID" INTO p___mj_InsertedID;
    ELSE
        -- No value provided, let database use its default (e.g., gen_random_uuid())
        INSERT INTO __mj_BizAppsCommittees."Motion"
            (
                "MeetingID",
                "AgendaItemID",
                "Sequence",
                "Name",
                "Description",
                "MovedByMembershipID",
                "SecondedByMembershipID",
                "Result",
                "ResultSummary",
                "YesCount",
                "NoCount",
                "AbstainCount",
                "Notes",
                "CommitteeID",
                "VotingElectionID"
            )
        VALUES
            (
                CASE WHEN p_MeetingID_Clear = TRUE THEN NULL ELSE COALESCE(p_MeetingID, NULL) END,
                CASE WHEN p_AgendaItemID_Clear = TRUE THEN NULL ELSE COALESCE(p_AgendaItemID, NULL) END,
                COALESCE(p_Sequence, 1),
                p_Name,
                CASE WHEN p_Description_Clear = TRUE THEN NULL ELSE COALESCE(p_Description, NULL) END,
                CASE WHEN p_MovedByMembershipID_Clear = TRUE THEN NULL ELSE COALESCE(p_MovedByMembershipID, NULL) END,
                CASE WHEN p_SecondedByMembershipID_Clear = TRUE THEN NULL ELSE COALESCE(p_SecondedByMembershipID, NULL) END,
                COALESCE(p_Result, 'Pending'),
                CASE WHEN p_ResultSummary_Clear = TRUE THEN NULL ELSE COALESCE(p_ResultSummary, NULL) END,
                CASE WHEN p_YesCount_Clear = TRUE THEN NULL ELSE COALESCE(p_YesCount, NULL) END,
                CASE WHEN p_NoCount_Clear = TRUE THEN NULL ELSE COALESCE(p_NoCount, NULL) END,
                CASE WHEN p_AbstainCount_Clear = TRUE THEN NULL ELSE COALESCE(p_AbstainCount, NULL) END,
                CASE WHEN p_Notes_Clear = TRUE THEN NULL ELSE COALESCE(p_Notes, NULL) END,
                CASE WHEN p_CommitteeID_Clear = TRUE THEN NULL ELSE COALESCE(p_CommitteeID, NULL) END,
                CASE WHEN p_VotingElectionID_Clear = TRUE THEN NULL ELSE COALESCE(p_VotingElectionID, NULL) END
            )
        RETURNING "ID" INTO p___mj_InsertedID;
    END IF;
    -- return the new record from the base view, which might have some calculated fields
    
    RETURN QUERY SELECT * FROM __mj_BizAppsCommittees."vwMotions" WHERE "ID" = p___mj_InsertedID;
END;
$$ LANGUAGE plpgsql;

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spCreateRole'
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."spCreateRole"(
    IN p_ID UUID DEFAULT NULL,
    IN p_Name VARCHAR(100) DEFAULT NULL,
    IN p_Description_Clear BOOLEAN DEFAULT FALSE,
    IN p_Description TEXT DEFAULT NULL,
    IN p_IsOfficer BOOLEAN DEFAULT NULL,
    IN p_IsVotingRole BOOLEAN DEFAULT NULL,
    IN p_DefaultPermissionsJSON_Clear BOOLEAN DEFAULT FALSE,
    IN p_DefaultPermissionsJSON TEXT DEFAULT NULL,
    IN p_Sequence INTEGER DEFAULT NULL
)
RETURNS SETOF __mj_BizAppsCommittees."vwRoles" AS
$$
DECLARE
    p___mj_InsertedID UUID;
BEGIN
IF p_ID IS NOT NULL THEN
        -- User provided a value, use it
        INSERT INTO __mj_BizAppsCommittees."Role"
            (
                "ID",
                "Name",
                "Description",
                "IsOfficer",
                "IsVotingRole",
                "DefaultPermissionsJSON",
                "Sequence"
            )
        VALUES
            (
                p_ID,
                p_Name,
                CASE WHEN p_Description_Clear = TRUE THEN NULL ELSE COALESCE(p_Description, NULL) END,
                COALESCE(p_IsOfficer, FALSE),
                COALESCE(p_IsVotingRole, TRUE),
                CASE WHEN p_DefaultPermissionsJSON_Clear = TRUE THEN NULL ELSE COALESCE(p_DefaultPermissionsJSON, NULL) END,
                COALESCE(p_Sequence, 100)
            )
        RETURNING "ID" INTO p___mj_InsertedID;
    ELSE
        -- No value provided, let database use its default (e.g., gen_random_uuid())
        INSERT INTO __mj_BizAppsCommittees."Role"
            (
                "Name",
                "Description",
                "IsOfficer",
                "IsVotingRole",
                "DefaultPermissionsJSON",
                "Sequence"
            )
        VALUES
            (
                p_Name,
                CASE WHEN p_Description_Clear = TRUE THEN NULL ELSE COALESCE(p_Description, NULL) END,
                COALESCE(p_IsOfficer, FALSE),
                COALESCE(p_IsVotingRole, TRUE),
                CASE WHEN p_DefaultPermissionsJSON_Clear = TRUE THEN NULL ELSE COALESCE(p_DefaultPermissionsJSON, NULL) END,
                COALESCE(p_Sequence, 100)
            )
        RETURNING "ID" INTO p___mj_InsertedID;
    END IF;
    -- return the new record from the base view, which might have some calculated fields
    
    RETURN QUERY SELECT * FROM __mj_BizAppsCommittees."vwRoles" WHERE "ID" = p___mj_InsertedID;
END;
$$ LANGUAGE plpgsql;

DO $$ DECLARE r record;
BEGIN
  FOR r IN SELECT oid::regprocedure AS sig FROM pg_proc
           WHERE proname = 'spCreateType'
             AND pronamespace = '__mj_BizAppsCommittees'::regnamespace
  LOOP EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."spCreateType"(
    IN p_ID UUID DEFAULT NULL,
    IN p_Name VARCHAR(100) DEFAULT NULL,
    IN p_Description_Clear BOOLEAN DEFAULT FALSE,
    IN p_Description TEXT DEFAULT NULL,
    IN p_IsStandards BOOLEAN DEFAULT NULL,
    IN p_DefaultTermMonths_Clear BOOLEAN DEFAULT FALSE,
    IN p_DefaultTermMonths INTEGER DEFAULT NULL,
    IN p_IconClass_Clear BOOLEAN DEFAULT FALSE,
    IN p_IconClass VARCHAR(100) DEFAULT NULL
)
RETURNS SETOF __mj_BizAppsCommittees."vwTypes" AS
$$
DECLARE
    p___mj_InsertedID UUID;
BEGIN
IF p_ID IS NOT NULL THEN
        -- User provided a value, use it
        INSERT INTO __mj_BizAppsCommittees."Type"
            (
                "ID",
                "Name",
                "Description",
                "IsStandards",
                "DefaultTermMonths",
                "IconClass"
            )
        VALUES
            (
                p_ID,
                p_Name,
                CASE WHEN p_Description_Clear = TRUE THEN NULL ELSE COALESCE(p_Description, NULL) END,
                COALESCE(p_IsStandards, FALSE),
                CASE WHEN p_DefaultTermMonths_Clear = TRUE THEN NULL ELSE COALESCE(p_DefaultTermMonths, NULL) END,
                CASE WHEN p_IconClass_Clear = TRUE THEN NULL ELSE COALESCE(p_IconClass, NULL) END
            )
        RETURNING "ID" INTO p___mj_InsertedID;
    ELSE
        -- No value provided, let database use its default (e.g., gen_random_uuid())
        INSERT INTO __mj_BizAppsCommittees."Type"
            (
                "Name",
                "Description",
                "IsStandards",
                "DefaultTermMonths",
                "IconClass"
            )
        VALUES
            (
                p_Name,
                CASE WHEN p_Description_Clear = TRUE THEN NULL ELSE COALESCE(p_Description, NULL) END,
                COALESCE(p_IsStandards, FALSE),
                CASE WHEN p_DefaultTermMonths_Clear = TRUE THEN NULL ELSE COALESCE(p_DefaultTermMonths, NULL) END,
                CASE WHEN p_IconClass_Clear = TRUE THEN NULL ELSE COALESCE(p_IconClass, NULL) END
            )
        RETURNING "ID" INTO p___mj_InsertedID;
    END IF;
    -- return the new record from the base view, which might have some calculated fields
    
    RETURN QUERY SELECT * FROM __mj_BizAppsCommittees."vwTypes" WHERE "ID" = p___mj_InsertedID;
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

CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."trgUpdateTerm_func"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trgUpdateTerm" ON __mj_BizAppsCommittees."Term";
CREATE TRIGGER "trgUpdateTerm"
    BEFORE UPDATE ON __mj_BizAppsCommittees."Term"
    FOR EACH ROW
    EXECUTE FUNCTION __mj_BizAppsCommittees."trgUpdateTerm_func"();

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

CREATE OR REPLACE FUNCTION __mj_BizAppsCommittees."trgUpdateTerm_func"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trgUpdateTerm" ON __mj_BizAppsCommittees."Term";
CREATE TRIGGER "trgUpdateTerm"
    BEFORE UPDATE ON __mj_BizAppsCommittees."Term"
    FOR EACH ROW
    EXECUTE FUNCTION __mj_BizAppsCommittees."trgUpdateTerm_func"();


-- ===================== Data (INSERT/UPDATE/DELETE) =====================

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '89504c6f-e399-4b97-b7a5-96a0f1ad89a0', '07BB0F44-EC35-4CAF-8C36-A766A545159D', 'IDX_AUTO_MJ_FKEY_ArtifactType_ExtendedEntityID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '07BB0F44-EC35-4CAF-8C36-A766A545159D' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_ArtifactType_ExtendedEntityID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'f4fc12a6-f787-4b4a-9313-8ef4df74ac5e', ei."ID", '5421629F-B7B1-47A0-B29F-0C8BE1F8D559', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '07BB0F44-EC35-4CAF-8C36-A766A545159D' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_ArtifactType_ExtendedEntityID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '16218a52-6df8-44a3-8cf6-396d4ef7ad03', '07BB0F44-EC35-4CAF-8C36-A766A545159D', 'PK_ArtifactType', 'BTree', 'CLUSTERED', TRUE, TRUE, TRUE, NULL, FALSE, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '07BB0F44-EC35-4CAF-8C36-A766A545159D' AND existing."Name" = 'PK_ArtifactType');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '6fc78a90-afc1-4c06-a455-c5690cc6a219', ei."ID", '6E7A9C12-E930-4A03-8713-D21AA478A44B', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '07BB0F44-EC35-4CAF-8C36-A766A545159D' AND ei."Name" = 'PK_ArtifactType' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '108092bd-7db5-41e2-8149-4a731607d02f', '07BB0F44-EC35-4CAF-8C36-A766A545159D', 'UQ_ArtifactType_Name', 'BTree', 'NONCLUSTERED', TRUE, FALSE, FALSE, NULL, FALSE, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '07BB0F44-EC35-4CAF-8C36-A766A545159D' AND existing."Name" = 'UQ_ArtifactType_Name');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'fa1c1554-0271-4085-b8e8-ad02f4c1b84a', ei."ID", 'FCBFD0F8-4D64-43E3-81A9-9DE2B11B2B87', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '07BB0F44-EC35-4CAF-8C36-A766A545159D' AND ei."Name" = 'UQ_ArtifactType_Name' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '88ea8138-5446-42e1-b182-a88c3840e4b0', '0EC944F9-F908-4662-87B2-E57077A873FF', 'IDX_AUTO_MJ_FKEY_Minute_ApprovedArtifactVersionID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Minute_ApprovedArtifactVersionID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '183c571b-8b77-4c52-9afd-b1e10e23059d', ei."ID", 'E52AEF7A-C9F8-4CDE-AB50-825E4304893A', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Minute_ApprovedArtifactVersionID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT 'edd1a653-d902-4bf9-a685-cfd1fb0021fa', '0EC944F9-F908-4662-87B2-E57077A873FF', 'IDX_AUTO_MJ_FKEY_Minute_ApprovedByMeetingID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Minute_ApprovedByMeetingID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '5cee4844-a862-4d8d-8be9-864338a92b16', ei."ID", 'FA2001CB-5F3B-41B2-A9C9-303C7A025BF4', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Minute_ApprovedByMeetingID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '65ad09b5-49da-4ced-8e29-a9c7f902db06', '0EC944F9-F908-4662-87B2-E57077A873FF', 'IDX_AUTO_MJ_FKEY_Minute_ArtifactID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Minute_ArtifactID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '163522b3-6cd0-44a3-bcb9-58c777d52fd4', ei."ID", '1E5CD98F-1514-45D0-AE5B-7A1067EF73B8', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Minute_ArtifactID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT 'ebd1b3b7-99e8-407f-b338-54c51dcde1fe', '0EC944F9-F908-4662-87B2-E57077A873FF', 'IDX_AUTO_MJ_FKEY_Minute_MeetingID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Minute_MeetingID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '5f941cb6-ff3d-4a3f-9553-1cfcd9411320', ei."ID", '182F76F8-27F2-4C37-9CF0-DD16F58CBA1C', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Minute_MeetingID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT 'c6b29268-c053-4645-bc9b-7ff9c1e15e57', '0EC944F9-F908-4662-87B2-E57077A873FF', 'IDX_AUTO_MJ_FKEY_Minute_MJArtifactID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Minute_MJArtifactID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '1c78e6b8-3250-4454-a868-a6aa6361441c', ei."ID", '94B85E5A-DE77-4B71-BC0D-0B7123794ED8', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Minute_MJArtifactID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '4862394a-0255-4ce0-914d-697fa14aa7bf', '0EC944F9-F908-4662-87B2-E57077A873FF', 'PK_Minute', 'BTree', 'CLUSTERED', TRUE, TRUE, TRUE, NULL, FALSE, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND existing."Name" = 'PK_Minute');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'e75f8203-9a68-4329-965b-38ce9ff34439', ei."ID", '0DF3891E-7CF4-486A-BB88-0D101F54C6E3', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND ei."Name" = 'PK_Minute' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT 'e4a4ac79-fe43-4683-ac74-3052cc12aff1', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'IDX_AUTO_MJ_FKEY_Artifact_AgendaItemID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Artifact_AgendaItemID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '7f804185-1d80-42da-b6aa-c3dde72e2c43', ei."ID", '2D95FF9C-71FB-4FAC-A742-DB537C15D7D8', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Artifact_AgendaItemID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '468ae2ac-6046-4d22-adc0-0ea7098a915d', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'IDX_AUTO_MJ_FKEY_Artifact_ArtifactTypeID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Artifact_ArtifactTypeID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '60fced97-94be-4211-b840-437b32c95d54', ei."ID", '536EEBAF-5B58-4634-8DFA-252BEA744994', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Artifact_ArtifactTypeID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT 'b5902cda-4a95-4ba8-8dd2-80ccb5eddc39', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'IDX_AUTO_MJ_FKEY_Artifact_CommitteeID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Artifact_CommitteeID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'a9897623-a74b-45cc-8be1-2f9a2b09ae30', ei."ID", '66B8C65F-5EAC-44C1-9A76-588836334E9F', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Artifact_CommitteeID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT 'b36fc189-0391-45e3-95f0-0f5d79731681', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'IDX_AUTO_MJ_FKEY_Artifact_MeetingID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Artifact_MeetingID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '3e988975-f410-47f1-b11f-b6ae8a36fc75', ei."ID", 'EC872EA4-88B1-4787-90A5-144E6AABDDAA', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Artifact_MeetingID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '3ca5ea84-2496-46b0-8bee-c179fb5368dc', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'IDX_AUTO_MJ_FKEY_Artifact_MJArtifactID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Artifact_MJArtifactID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'd279232f-9515-4f23-8da2-c049957fd22e', ei."ID", '85F11BA1-7826-422A-B8CB-A69B74192F25', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Artifact_MJArtifactID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '9f28f2db-f476-41d7-a551-372859818113', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'IDX_AUTO_MJ_FKEY_Artifact_TaskID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Artifact_TaskID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '319e96cb-8374-4bcf-be9b-86c32bd56eab', ei."ID", '529E01AD-5FF0-4848-B4D9-42DB7F4ADBD6', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Artifact_TaskID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT 'f46bc1d2-d106-4d87-b9fe-d1d04d9b3ebf', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'IDX_AUTO_MJ_FKEY_Artifact_UploadedByPersonID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Artifact_UploadedByPersonID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '23677a71-97e5-47dc-9733-316f2780163a', ei."ID", '8A56701E-8B90-4FAB-A477-39A2E489C13E', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Artifact_UploadedByPersonID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '4cee3ee2-5866-4af5-bf57-a580a466f7ac', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'PK_Artifact', 'BTree', 'CLUSTERED', TRUE, TRUE, TRUE, NULL, FALSE, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND existing."Name" = 'PK_Artifact');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '7fbb96ac-b705-4a87-9425-3bb7fc0f2bda', ei."ID", 'B0E41A0D-FC55-417E-9C25-2ABCFA49EFB5', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND ei."Name" = 'PK_Artifact' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT 'beb6e10c-5157-43d5-8887-d7ebdbd3f3d8', '51239E59-38B2-4229-B664-7374F464CF69', 'IDX_AUTO_MJ_FKEY_MeetingGovernance_CommitteeID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_MeetingGovernance_CommitteeID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '13d74d79-7a3d-472e-a45b-c384f43b8b61', ei."ID", 'B8FD6776-32A7-4591-BE2E-9A045A5765CF', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_MeetingGovernance_CommitteeID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '81444c5d-d732-4ab4-9145-4a823d77b191', '51239E59-38B2-4229-B664-7374F464CF69', 'PK_MeetingGovernance', 'BTree', 'CLUSTERED', TRUE, TRUE, TRUE, NULL, FALSE, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND existing."Name" = 'PK_MeetingGovernance');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'cd8bfc44-cde4-4ae7-bc4d-fd0cf93ab433', ei."ID", 'E8B42C2A-5736-4FBF-92D3-9FD7F74FADE4', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND ei."Name" = 'PK_MeetingGovernance' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT 'f971fed7-7855-400e-a2ec-946e7ad36aa0', '51239E59-38B2-4229-B664-7374F464CF69', 'UQ_MeetingGovernance_Meeting', 'BTree', 'NONCLUSTERED', TRUE, FALSE, FALSE, NULL, FALSE, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND existing."Name" = 'UQ_MeetingGovernance_Meeting');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '84dce0f7-867a-4158-9de1-738c131b10b8', ei."ID", 'A8BC5F76-E359-492E-86D1-3769F499AF81', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND ei."Name" = 'UQ_MeetingGovernance_Meeting' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '2b71198f-f76c-4359-b5a5-e2a875ae058d', '87BEDFA6-F149-4AF2-993C-81BD01169584', 'PK_Term', 'BTree', 'CLUSTERED', TRUE, TRUE, TRUE, NULL, FALSE, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND existing."Name" = 'PK_Term');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'c8fa7b6b-64de-478c-a8b6-584cab665732', ei."ID", 'E19536F8-37D2-44EB-ACCD-C824B1027B5E', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND ei."Name" = 'PK_Term' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT 'b27d743b-bd68-4569-b33b-55e0fdd7e267', '93C97937-A33B-41D2-9791-FC271E49F96F', 'PK_Type', 'BTree', 'CLUSTERED', TRUE, TRUE, TRUE, NULL, FALSE, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '93C97937-A33B-41D2-9791-FC271E49F96F' AND existing."Name" = 'PK_Type');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '110b2c56-37c8-4357-bd09-abbd208a2120', ei."ID", '4700115B-6EC6-4E51-A927-9361B44B70EB', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '93C97937-A33B-41D2-9791-FC271E49F96F' AND ei."Name" = 'PK_Type' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '469c95e4-ed66-434d-9e6a-34a5e8536d99', '93C97937-A33B-41D2-9791-FC271E49F96F', 'UQ_Type_Name', 'BTree', 'NONCLUSTERED', TRUE, FALSE, FALSE, NULL, FALSE, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '93C97937-A33B-41D2-9791-FC271E49F96F' AND existing."Name" = 'UQ_Type_Name');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'd52b2ab1-446a-4ac3-a22c-0cbb8859256c', ei."ID", 'C3C2A890-F56E-42F5-B7A2-364C153EABDC', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '93C97937-A33B-41D2-9791-FC271E49F96F' AND ei."Name" = 'UQ_Type_Name' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '8342f1b0-d114-4262-b782-eed24cbf364b', '9BEDCBE8-0EF8-4F86-AB72-2063CE41A138', 'PK_Role', 'BTree', 'CLUSTERED', TRUE, TRUE, TRUE, NULL, FALSE, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '9BEDCBE8-0EF8-4F86-AB72-2063CE41A138' AND existing."Name" = 'PK_Role');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'b2397f64-038d-43aa-8444-29b017c32ab6', ei."ID", 'EDF71D72-0FBF-431B-9CF7-F94203F56EE9', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '9BEDCBE8-0EF8-4F86-AB72-2063CE41A138' AND ei."Name" = 'PK_Role' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '38cd6285-1383-40f0-bf46-b7d483f23193', '9BEDCBE8-0EF8-4F86-AB72-2063CE41A138', 'UQ_Role_Name', 'BTree', 'NONCLUSTERED', TRUE, FALSE, FALSE, NULL, FALSE, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = '9BEDCBE8-0EF8-4F86-AB72-2063CE41A138' AND existing."Name" = 'UQ_Role_Name');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'e09fdfe2-ab0f-49b5-ad51-ef868423b32b', ei."ID", '05A46DD1-B38F-4F88-9FF3-19AE9E079909', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = '9BEDCBE8-0EF8-4F86-AB72-2063CE41A138' AND ei."Name" = 'UQ_Role_Name' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '753bdf26-20d5-4588-b908-b3343c95802a', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', 'IDX_AUTO_MJ_FKEY_Committee_TypeID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Committee_TypeID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'b43aa6f3-bcb5-4cdc-8abd-5dae28283849', ei."ID", '1575A61C-8D36-4BDB-B686-08DE0C9A9EA9', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Committee_TypeID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '25e078bc-01ee-4739-9345-0a1dea286f30', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', 'PK_Committee', 'BTree', 'CLUSTERED', TRUE, TRUE, TRUE, NULL, FALSE, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND existing."Name" = 'PK_Committee');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '7655d6df-6a9f-43a7-b046-c412401024b3', ei."ID", 'F78AB99A-8C46-47B1-96D2-6A8FBCCB1F54', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND ei."Name" = 'PK_Committee' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '254e80ca-a1dc-44c1-a9c0-9051c565bbdb', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', 'IDX_AUTO_MJ_FKEY_Motion_AgendaItemID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Motion_AgendaItemID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '9bebbf54-ec0f-473a-af4d-b56f626d4b2b', ei."ID", '00099C83-C202-489F-B975-8F97FB844E68', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Motion_AgendaItemID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT 'd91e263e-923b-4140-997d-3269381cc774', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', 'IDX_AUTO_MJ_FKEY_Motion_CommitteeID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Motion_CommitteeID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '837d34d3-1a2c-411e-9b9a-38bee12a82ea', ei."ID", '40A6BBE1-34AD-4F8D-B0A6-E81D255D2FB1', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Motion_CommitteeID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '02fd4d38-6572-4007-8ac6-1e72f2af166c', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', 'IDX_AUTO_MJ_FKEY_Motion_MeetingID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Motion_MeetingID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'fcd5ce40-817c-4d82-a5ae-7fc7ab406c1e', ei."ID", '18E4A1B6-F158-4EDA-87EF-1D12AF630BB6', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Motion_MeetingID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT 'c9fc3662-b679-4a8c-8b42-3229a8ade3dc', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', 'IDX_AUTO_MJ_FKEY_Motion_MovedByMembershipID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Motion_MovedByMembershipID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '8f58b493-ff0d-485d-8d80-275e6f13a3a5', ei."ID", '0D0A1C9C-E69A-4C4D-828B-6E2ED76AC569', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Motion_MovedByMembershipID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '6f10460b-5f6c-4bb3-90c4-b915276adea0', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', 'IDX_AUTO_MJ_FKEY_Motion_SecondedByMembershipID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Motion_SecondedByMembershipID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '777166e8-4f53-487f-ae34-c6d49c849ca6', ei."ID", '8887C47D-72DA-49DA-A8DE-24FA3B5B7B0A', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Motion_SecondedByMembershipID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT 'be395a27-53af-4a91-b0f7-c7ae16a608d2', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', 'IDX_AUTO_MJ_FKEY_Motion_VotingElectionID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Motion_VotingElectionID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '9b0786d6-e937-4e10-b13c-5a52b6e506ce', ei."ID", '0168952A-CCA7-4583-893A-06C480854B0F', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Motion_VotingElectionID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT 'b75211cf-c3b2-477b-af29-bcc1813cc716', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', 'PK_Motion', 'BTree', 'CLUSTERED', TRUE, TRUE, TRUE, NULL, FALSE, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND existing."Name" = 'PK_Motion');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '998c9d89-f9d7-4c99-b529-c7ed3b9f0e15', ei."ID", 'E54EFE89-A3E3-4B11-8A95-FAA48D134D21', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND ei."Name" = 'PK_Motion' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT 'ad48c33d-8bde-4c65-a975-afdafecdc61a', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'IDX_AUTO_MJ_FKEY_Comment_AgendaItemID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Comment_AgendaItemID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '600cf538-d2ad-461e-9b55-6a38287c24b0', ei."ID", 'DE3AE885-3E72-4625-8390-AFD515A116D1', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Comment_AgendaItemID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT 'f0f154af-2f79-4cd3-a290-e3687b3c5535', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'IDX_AUTO_MJ_FKEY_Comment_ArtifactID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Comment_ArtifactID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'abba8af9-1bb6-4d0e-8704-db9541a072aa', ei."ID", '29440BEF-5351-477E-A826-ECC0408CE365', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Comment_ArtifactID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '4dbfd8ae-b2c0-48ef-bb3d-68f4284b72c2', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'IDX_AUTO_MJ_FKEY_Comment_CommitteeID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Comment_CommitteeID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'a575d259-ea48-4590-80f8-d7793933e815', ei."ID", 'A67DD4B3-C305-4B0A-A7A2-B0184AD7FEE8', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Comment_CommitteeID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '839b5c1e-2730-4d72-93de-671b8548ef8a', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'IDX_AUTO_MJ_FKEY_Comment_MeetingID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Comment_MeetingID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '560179cc-6ace-4773-97eb-dd0bb75039bc', ei."ID", '51D7D037-B163-45DE-AAFA-673336E89905', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Comment_MeetingID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '4ac3d380-95a6-43a0-9aa8-fcaf13c64619', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'IDX_AUTO_MJ_FKEY_Comment_ParentCommentID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Comment_ParentCommentID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'a5ed18db-eb50-436b-b153-9cb7d1f88b91', ei."ID", '4D316764-A3C3-473B-BEF5-03B6CC27699F', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Comment_ParentCommentID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '9eb349c6-046c-4c4e-8c50-518019710cf0', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'IDX_AUTO_MJ_FKEY_Comment_PersonID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Comment_PersonID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'ea7000a1-ed33-4573-b4f4-b285ee729f1c', ei."ID", 'D3C9161B-B9FA-429C-A316-2BDAA149B19B', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Comment_PersonID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '449459b7-6aec-40ba-8a32-4947ceda5114', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'IDX_AUTO_MJ_FKEY_Comment_TaskID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Comment_TaskID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'b9d87d7f-3d6d-4a27-99a7-e1f191768641', ei."ID", '0462212D-0B87-4EC3-8BF4-6A79D1B492F0', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Comment_TaskID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '8a2f432f-2dc3-44c0-8914-5cf4b9885269', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'PK_Comment', 'BTree', 'CLUSTERED', TRUE, TRUE, TRUE, NULL, FALSE, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND existing."Name" = 'PK_Comment');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'c0c9ee1c-67b4-46f8-b462-b9cbe4aa0360', ei."ID", '1CE7D067-9CE0-4CE4-A0AC-97DE46A9D883', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND ei."Name" = 'PK_Comment' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT 'e9c23889-014e-4e7e-bc60-4504507939cb', 'F8FADBBE-A323-48FB-8395-3B543729F6E6', 'IDX_AUTO_MJ_FKEY_Membership_PersonID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Membership_PersonID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'fd5bf4c5-91e9-4e23-9455-cfb2e12d36ac', ei."ID", 'F60B8D57-F085-4766-A8A3-9E5E6CCBD660', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Membership_PersonID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '7616f25f-890a-4d7a-917f-c537527407e0', 'F8FADBBE-A323-48FB-8395-3B543729F6E6', 'IDX_AUTO_MJ_FKEY_Membership_RoleID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Membership_RoleID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '34c5da13-30a2-4f47-ab62-1a9421316873', ei."ID", '69965319-BAA4-4C27-9E09-6C7240987300', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Membership_RoleID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '78fb00b0-d8ea-4bc4-9284-57ca0b545f43', 'F8FADBBE-A323-48FB-8395-3B543729F6E6', 'IDX_AUTO_MJ_FKEY_Membership_TermID', 'BTree', 'NONCLUSTERED', FALSE, FALSE, FALSE, NULL, FALSE, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND existing."Name" = 'IDX_AUTO_MJ_FKEY_Membership_TermID');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT 'c73e777c-cad0-4c5c-b841-ecd72e73395b', ei."ID", '80F460C9-DB4A-4C4A-BB37-E2379CEC2418', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND ei."Name" = 'IDX_AUTO_MJ_FKEY_Membership_TermID' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

INSERT INTO ${mjSchema}."EntityIndex" ("ID", "EntityID", "Name", "IndexType", "NativeType", "IsUnique", "IsPrimaryKey", "IsClustered", "FilterDefinition", "HasExpressions", "Source", "Status", "Description") SELECT '5289fcee-ad76-4a99-b74f-bdfe28ceb067', 'F8FADBBE-A323-48FB-8395-3B543729F6E6', 'PK_Membership', 'BTree', 'CLUSTERED', TRUE, TRUE, TRUE, NULL, FALSE, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndex" existing WHERE existing."EntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND existing."Name" = 'PK_Membership');

INSERT INTO ${mjSchema}."EntityIndexField" ("ID", "EntityIndexID", "EntityFieldID", "Expression", "Sequence", "Role", "SortDirection") SELECT '85c196b4-45b2-48c0-b35c-8e9b345d9a20', ei."ID", 'E69216E4-1F01-4B30-B7A9-B8634870EDD4', NULL, 1, 'Key', 'ASC' FROM ${mjSchema}."EntityIndex" ei WHERE ei."EntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND ei."Name" = 'PK_Membership' AND ei."Status" = 'Active' AND NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityIndexField" existingField WHERE existingField."EntityIndexID" = ei."ID" AND existingField."Sequence" = 1);

/* Update IS-A parent field OrganizationID on Committees: Committees */

UPDATE ${mjSchema}."EntityField"
                  SET "IsVirtual" = TRUE,
                      "Type"='uniqueidentifier',
                      "Length"=16,
                      "Precision"=0,
                      "Scale"=0,
                      "AllowsNull" = TRUE,
                      "AllowUpdateAPI" = TRUE,
                      "IncludeRelatedEntityNameFieldInBaseView" = FALSE,
                      "RelatedEntityID"='C70448F9-9792-41D7-A82C-784B66429D54',
                      "RelatedEntityFieldName"='ID',
                      "RelatedEntityDisplayType"='Search'
                  WHERE "ID"='D61B64BE-B5EA-46EF-A9ED-347166F8F36C';

/* Update entity timestamp for Committees: Committees after IS-A field sync */

UPDATE ${mjSchema}."Entity" SET "__mj_UpdatedAt"=NOW() WHERE "ID"='A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';

/* Create IS-A parent field OrganizationID on Committees: Terms */

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM ${mjSchema}."EntityField" WHERE "ID" = 'f3d633eb-272f-478f-8463-c7872d2a6d6f' OR ("EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" = 'OrganizationID')
    ) THEN
        INSERT INTO ${mjSchema}."EntityField" (
        "ID", "EntityID", "Name", "Type", "AllowsNull",
        "Length", "Precision", "Scale",
        "Sequence", "IsVirtual", "AllowUpdateAPI",
        "IsPrimaryKey", "IsUnique",
        "RelatedEntityID", "RelatedEntityFieldName", "RelatedEntityDisplayType",
        "IncludeRelatedEntityNameFieldInBaseView",
        "__mj_CreatedAt", "__mj_UpdatedAt")
        VALUES (
        'f3d633eb-272f-478f-8463-c7872d2a6d6f', '87BEDFA6-F149-4AF2-993C-81BD01169584', 'OrganizationID',
        'UUID', TRUE,
        16, 0, 0,
        (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM ${mjSchema}."EntityField" WHERE "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'), TRUE, TRUE, FALSE, FALSE,
        'C70448F9-9792-41D7-A82C-784B66429D54', 'ID', 'Search',
        FALSE,
        NOW(), NOW());
    END IF;
END $$;

UPDATE ${mjSchema}."Entity" SET "__mj_UpdatedAt"=NOW() WHERE "ID"='87BEDFA6-F149-4AF2-993C-81BD01169584';

/* SQL text to set default column width where needed */

UPDATE ${mjSchema}."EntityField" SET "__mj_UpdatedAt"=NOW(), "DisplayName" = 'Organization' WHERE "ID" = 'F3D633EB-272F-478F-8463-C7872D2A6D6F';

/* SQL text to sync schema info from database schemas */


-- ===================== Grants =====================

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
/* Index for Foreign Keys for Term */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Terms
-- Item: Index for Foreign Keys
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------;

/* Base View SQL for Committees: Terms */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Terms
-- Item: vwTerms
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Committees: Terms
-----               SCHEMA:      __mj_BizAppsCommittees
-----               BASE TABLE:  Term
-----               PRIMARY KEY: ID
------------------------------------------------------------;

DO $$ BEGIN REVOKE SELECT ON __mj_BizAppsCommittees."vwTerms" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE SELECT ON __mj_BizAppsCommittees."vwTerms" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE SELECT ON __mj_BizAppsCommittees."vwTerms" FROM "cdp_UI"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT SELECT ON __mj_BizAppsCommittees."vwTerms" TO "cdp_UI", "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* Base View Permissions SQL for Committees: Terms */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Terms
-- Item: Permissions for vwTerms
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------;

DO $$ BEGIN REVOKE SELECT ON __mj_BizAppsCommittees."vwTerms" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE SELECT ON __mj_BizAppsCommittees."vwTerms" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE SELECT ON __mj_BizAppsCommittees."vwTerms" FROM "cdp_UI"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT SELECT ON __mj_BizAppsCommittees."vwTerms" TO "cdp_UI", "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate SQL for Committees: Terms */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Terms
-- Item: spCreateTerm
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR Term
------------------------------------------------------------;

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateTerm" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateTerm" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateTerm" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate Permissions for Committees: Terms */

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateTerm" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateTerm" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateTerm" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spUpdate SQL for Committees: Terms */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Terms
-- Item: spUpdateTerm
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- UPDATE PROCEDURE FOR Term
------------------------------------------------------------;

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spUpdateTerm" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spUpdateTerm" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spUpdateTerm" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spUpdateTerm" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spUpdateTerm" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spUpdateTerm" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spDelete SQL for Committees: Terms */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Terms
-- Item: spDeleteTerm
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- DELETE PROCEDURE FOR Term
------------------------------------------------------------;

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spDeleteTerm" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spDeleteTerm" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spDeleteTerm" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spDelete Permissions for Committees: Terms */

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spDeleteTerm" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spDeleteTerm" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spDeleteTerm" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* SQL text to update existing entity fields from schema (2 scoped entities) */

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
/* Base View SQL for Committees: Terms */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Terms
-- Item: vwTerms
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Committees: Terms
-----               SCHEMA:      __mj_BizAppsCommittees
-----               BASE TABLE:  Term
-----               PRIMARY KEY: ID
------------------------------------------------------------;

DO $$ BEGIN REVOKE SELECT ON __mj_BizAppsCommittees."vwTerms" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE SELECT ON __mj_BizAppsCommittees."vwTerms" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE SELECT ON __mj_BizAppsCommittees."vwTerms" FROM "cdp_UI"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT SELECT ON __mj_BizAppsCommittees."vwTerms" TO "cdp_UI", "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* Base View Permissions SQL for Committees: Terms */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Terms
-- Item: Permissions for vwTerms
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------;

DO $$ BEGIN REVOKE SELECT ON __mj_BizAppsCommittees."vwTerms" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE SELECT ON __mj_BizAppsCommittees."vwTerms" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE SELECT ON __mj_BizAppsCommittees."vwTerms" FROM "cdp_UI"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT SELECT ON __mj_BizAppsCommittees."vwTerms" TO "cdp_UI", "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate SQL for Committees: Terms */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Terms
-- Item: spCreateTerm
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR Term
------------------------------------------------------------;

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateTerm" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateTerm" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateTerm" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate Permissions for Committees: Terms */

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateTerm" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateTerm" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateTerm" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spUpdate SQL for Committees: Terms */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Terms
-- Item: spUpdateTerm
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- UPDATE PROCEDURE FOR Term
------------------------------------------------------------;

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spUpdateTerm" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spUpdateTerm" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spUpdateTerm" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spUpdateTerm" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spUpdateTerm" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spUpdateTerm" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spDelete SQL for Committees: Terms */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Terms
-- Item: spDeleteTerm
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- DELETE PROCEDURE FOR Term
------------------------------------------------------------;

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spDeleteTerm" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spDeleteTerm" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spDeleteTerm" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spDelete Permissions for Committees: Terms */

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spDeleteTerm" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spDeleteTerm" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spDeleteTerm" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* SQL text to update existing entity fields from schema (1 scoped entities) */

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateArtifactType" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateArtifactType" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateArtifactType" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate Permissions for Committees: Artifact Types */

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateArtifactType" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateArtifactType" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateArtifactType" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate SQL for Committees: Artifacts */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Artifacts
-- Item: spCreateArtifact
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR Artifact
------------------------------------------------------------;

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateArtifact" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateArtifact" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateArtifact" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate Permissions for Committees: Artifacts */

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateArtifact" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateArtifact" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateArtifact" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate SQL for Committees: Comments */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Comments
-- Item: spCreateComment
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR Comment
------------------------------------------------------------;

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateComment" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateComment" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateComment" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate Permissions for Committees: Comments */

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateComment" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateComment" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateComment" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate SQL for Committees: Meeting Governances */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Meeting Governances
-- Item: spCreateMeetingGovernance
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR MeetingGovernance
------------------------------------------------------------;

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMeetingGovernance" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMeetingGovernance" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMeetingGovernance" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate Permissions for Committees: Meeting Governances */

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMeetingGovernance" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMeetingGovernance" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMeetingGovernance" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate SQL for Committees: Memberships */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Memberships
-- Item: spCreateMembership
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR Membership
------------------------------------------------------------;

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMembership" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMembership" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMembership" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate Permissions for Committees: Memberships */

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMembership" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMembership" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMembership" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate SQL for Committees: Minutes */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Minutes
-- Item: spCreateMinute
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR Minute
------------------------------------------------------------;

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMinute" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMinute" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMinute" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate Permissions for Committees: Minutes */

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMinute" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMinute" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMinute" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate SQL for Committees: Motions */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Motions
-- Item: spCreateMotion
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR Motion
------------------------------------------------------------;

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMotion" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMotion" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMotion" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate Permissions for Committees: Motions */

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMotion" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMotion" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateMotion" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate SQL for Committees: Roles */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Roles
-- Item: spCreateRole
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR Role
------------------------------------------------------------;

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateRole" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateRole" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateRole" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate Permissions for Committees: Roles */

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateRole" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateRole" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateRole" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate SQL for Committees: Types */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Types
-- Item: spCreateType
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR Type
------------------------------------------------------------;

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateType" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateType" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateType" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
/* spCreate Permissions for Committees: Types */

DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateType" FROM "cdp_Developer"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN REVOKE EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateType" FROM "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN GRANT EXECUTE ON FUNCTION __mj_BizAppsCommittees."spCreateType" TO "cdp_Developer", "cdp_Integration"; EXCEPTION WHEN others THEN NULL; END $$;
-- ===================== Other =====================

-- =============================================================================
-- Migration: V202612081800__v6.3.x__Committee_And_Term_Inherited_OrganizationID.sql
--
-- The CodeGen pass V202612081150 needed on a fresh install. No hand-written DDL.
--
-- V202612081150 dropped Committee.OrganizationID in favour of the OrganizationID a committee inherits from its
-- space. Committees: Committees kept its original OrganizationID EntityField row, and on a fresh install the schema
-- sync marks that row virtual with AllowUpdateAPI = 0. A field CodeGen does not treat as an IS-A parent field
-- (IsVirtual AND AllowUpdateAPI on a child entity) is never written to the parent: a committee created or edited
-- through the API (GraphQL, the browser) silently lost its organization, so staff of that organization could not
-- read it and SetCommitteeMember refused it as not found. Committees: Terms, also a space, had no inherited
-- OrganizationID field at all.
--
-- The CodeGen run below converts the Committee row into the inherited field, adds the Term field, regenerates both
-- entities' views and procedures over them, and syncs the schema's index metadata. It was captured from a database
-- built fresh from every migration through V202612081151.
-- =============================================================================


/*
 * ==== CODEGEN OUTPUT - DO NOT EDIT BELOW THIS LINE ====
 * Generated automatically by MemberJunction CodeGen (this repo's mj.config.cjs) on a fresh install through
 * V202612081151, with Committees: Committees set to a layered base view (vwCommitteesGenerated).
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

/* spUpdate Permissions for Committees: Terms */

-- WARNING: sp_refreshview '__mj_BizAppsCommittees.vwCommitteesGenerated' has no PostgreSQL equivalent; rebuild the view with CREATE OR REPLACE VIEW so it carries the new columns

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

/* spUpdate Permissions for Committees: Terms */
