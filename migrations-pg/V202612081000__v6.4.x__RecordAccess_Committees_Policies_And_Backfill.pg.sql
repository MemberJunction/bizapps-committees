-- @mj-pg-provenance: split-bake v1 source=V202612081000__v6.4.x__RecordAccess_Committees_Policies_And_Backfill.sql source-sha256=0ac9a20ca5779f1546972f3d8e8c95b6295e31a9605cd144652b1a4f870c9363 mode=baked
-- ============================================================================
-- MemberJunction PostgreSQL Migration — V202612081000__v6.4.x__RecordAccess_Committees_Policies_And_Backfill.sql
-- ============================================================================
-- BizApps Committees v6.4.x — Record Access Slice 6A: MaintainClosure,
-- Membership -> PrincipalGroupMember, Native RLS Filters (Zero Collab TVFs),
-- Atomic Backfill-Before-Flip (RecordAccessModel = 'RecordGrant')
-- Plan: plans/mj-core-record-access-framework.md (Sections 6.1, 6.4, 7 Slice 6)
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS __mj_bizappscommittees;
SET search_path TO __mj_bizappscommittees, __mj, public;
SET standard_conforming_strings = on;

-- -----------------------------------------------------------------------------
-- 1. Least-privilege SELECT grants for mj_rls_bypass on source tables
-- -----------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'mj_rls_bypass') THEN
        GRANT USAGE ON SCHEMA __mj_bizappscommittees TO mj_rls_bypass;
        GRANT SELECT ON __mj_bizappscommittees."Committee" TO mj_rls_bypass;
        GRANT SELECT ON __mj_bizappscommittees."Term" TO mj_rls_bypass;
        GRANT SELECT ON __mj_bizappscommittees."Membership" TO mj_rls_bypass;
        GRANT SELECT ON __mj_bizappscommittees."Role" TO mj_rls_bypass;
        GRANT SELECT ON __mj_bizappscommittees."Comment" TO mj_rls_bypass;
        GRANT USAGE ON SCHEMA __mj_bizappscollaboration TO mj_rls_bypass;
        GRANT SELECT ON __mj_bizappscollaboration."Space" TO mj_rls_bypass;
        GRANT USAGE ON SCHEMA __mj_bizappscommon TO mj_rls_bypass;
        GRANT SELECT ON __mj_bizappscommon."Person" TO mj_rls_bypass;
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2a. Trigger: Comment (ParentCommentID) -> RecordHierarchyClosure (Containment)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION __mj_bizappscommittees."trgComment_ParentCommentID_HierarchyClosure_func"()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, __mj, pg_temp
AS $fn$
DECLARE
    v_deleted_ids UUID[] := ARRAY[]::uuid[];
    v_inserted_ids UUID[] := ARRAY[]::uuid[];
    v_inserted_parents UUID[] := ARRAY[]::uuid[];
    v_moved_ids UUID[] := ARRAY[]::uuid[];
    v_moved_parents UUID[] := ARRAY[]::uuid[];
BEGIN
    IF TG_OP = 'DELETE' THEN
        SELECT COALESCE(array_agg(o."ID"), ARRAY[]::uuid[])
        INTO v_deleted_ids
        FROM old_tbl AS o;
    ELSIF TG_OP = 'INSERT' THEN
        SELECT
            COALESCE(array_agg(n."ID"), ARRAY[]::uuid[]),
            COALESCE(array_agg(n."ParentCommentID"), ARRAY[]::uuid[])
        INTO v_inserted_ids, v_inserted_parents
        FROM new_tbl AS n;
    ELSIF TG_OP = 'UPDATE' THEN
        SELECT
            COALESCE(array_agg(n."ID"), ARRAY[]::uuid[]),
            COALESCE(array_agg(n."ParentCommentID"), ARRAY[]::uuid[])
        INTO v_moved_ids, v_moved_parents
        FROM new_tbl AS n
        INNER JOIN old_tbl AS o ON o."ID" = n."ID"
        WHERE n."ParentCommentID" IS DISTINCT FROM o."ParentCommentID";
    END IF;

    IF COALESCE(array_length(v_deleted_ids, 1), 0) = 0
       AND COALESCE(array_length(v_inserted_ids, 1), 0) = 0
       AND COALESCE(array_length(v_moved_ids, 1), 0) = 0 THEN
        RETURN NULL;
    END IF;

    PERFORM "__mj"."fn_mj_rls_apply_hierarchy_closure_delta"(
        'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'::uuid,
        'Containment',
        32,
        'Committees: Comments (ParentCommentID)',
        v_deleted_ids,
        v_inserted_ids,
        v_inserted_parents,
        v_moved_ids,
        v_moved_parents
    );

    RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION __mj_bizappscommittees."trgComment_ParentCommentID_HierarchyClosure_func"() FROM PUBLIC;
DROP TRIGGER IF EXISTS "trgComment_ParentCommentID_HierarchyClosure_ins" ON __mj_bizappscommittees."Comment";
DROP TRIGGER IF EXISTS "trgComment_ParentCommentID_HierarchyClosure_upd" ON __mj_bizappscommittees."Comment";
DROP TRIGGER IF EXISTS "trgComment_ParentCommentID_HierarchyClosure_del" ON __mj_bizappscommittees."Comment";

CREATE TRIGGER "trgComment_ParentCommentID_HierarchyClosure_ins"
AFTER INSERT ON __mj_bizappscommittees."Comment"
REFERENCING NEW TABLE AS new_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommittees."trgComment_ParentCommentID_HierarchyClosure_func"();

CREATE TRIGGER "trgComment_ParentCommentID_HierarchyClosure_upd"
AFTER UPDATE ON __mj_bizappscommittees."Comment"
REFERENCING OLD TABLE AS old_tbl NEW TABLE AS new_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommittees."trgComment_ParentCommentID_HierarchyClosure_func"();

CREATE TRIGGER "trgComment_ParentCommentID_HierarchyClosure_del"
AFTER DELETE ON __mj_bizappscommittees."Comment"
REFERENCING OLD TABLE AS old_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommittees."trgComment_ParentCommentID_HierarchyClosure_func"();

-- -----------------------------------------------------------------------------
-- 2b. Trigger: Committee -> RecordHierarchyClosure (Containment & Membership)
--     + RecordAccessGrant (Committee & Space principals)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION __mj_bizappscommittees."trgCommittee_ProjectEntityAccessPolicy_func"()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, __mj, pg_temp
AS $fn$
DECLARE
    v_violations INT;
BEGIN
    PERFORM pg_advisory_xact_lock(
        hashtext('MJ_RHC'),
        hashtext('A5DA88A1-AA21-4A3F-B1C4-42652FB440CE:Containment')
    );

    CREATE TEMP TABLE _mj_committee_walk ON COMMIT DROP AS
    WITH RECURSIVE "CommitteeNodes" AS (
        SELECT c."ID", sp."ParentID"
        FROM __mj_bizappscommittees."Committee" AS c
        INNER JOIN __mj_bizappscollaboration."Space" AS sp ON sp."ID" = c."ID"
    ),
    "CWalk" AS (
        SELECT n."ID" AS "AncestorUUID", n."ID" AS "DescendantUUID", 0 AS "Depth",
               COALESCE(n."ParentID" = n."ID", FALSE) AS "IsCycle"
        FROM "CommitteeNodes" AS n
        UNION ALL
        SELECT w."AncestorUUID", ch."ID", w."Depth" + 1,
               COALESCE(ch."ID" = w."AncestorUUID", FALSE)
        FROM "CWalk" AS w
        INNER JOIN "CommitteeNodes" AS ch ON ch."ParentID" = w."DescendantUUID"
        WHERE w."Depth" < 33 AND NOT w."IsCycle"
    )
    SELECT "AncestorUUID", "DescendantUUID", "Depth", "IsCycle" FROM "CWalk";

    SELECT COUNT(*) INTO v_violations FROM _mj_committee_walk WHERE "IsCycle" OR "Depth" > 32;
    IF v_violations > 0 THEN
        RAISE EXCEPTION 'Hierarchy integrity violation in Committees: Committees (Space.ParentID): % cycle or depth > 32 edge(s) detected.', v_violations
            USING ERRCODE = 'check_violation';
    END IF;

    DELETE FROM "__mj"."RecordHierarchyClosure"
    WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid
      AND "InheritanceScope" IN ('Containment', 'Membership');

    INSERT INTO "__mj"."RecordHierarchyClosure"
        ("EntityID", "AncestorUUID", "DescendantUUID", "AncestorKey", "DescendantKey", "Depth", "InheritanceScope")
    SELECT
        'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid,
        w."AncestorUUID", w."DescendantUUID",
        lower(w."AncestorUUID"::text), lower(w."DescendantUUID"::text),
        w."Depth", sc.scope_name
    FROM _mj_committee_walk AS w
    CROSS JOIN (VALUES ('Containment'), ('Membership')) AS sc(scope_name)
    WHERE NOT w."IsCycle" AND w."Depth" <= 32;

    DROP TABLE IF EXISTS _mj_committee_walk;

    IF TG_OP = 'DELETE' THEN
        DELETE FROM "__mj"."RecordAccessGrant" AS rag
        WHERE rag."SourceEntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid
          AND rag."SourceKind" = 'Owner'
          AND rag."SourceRecordKey" IN (SELECT DISTINCT lower(o."ID"::text) FROM old_tbl AS o);
        RETURN NULL;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        DELETE FROM "__mj"."RecordAccessGrant" AS rag
        WHERE rag."SourceEntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid
          AND rag."SourceKind" = 'Owner'
          AND rag."SourceRecordKey" IN (
              SELECT lower(o."ID"::text) FROM old_tbl AS o
              UNION
              SELECT lower(n."ID"::text) FROM new_tbl AS n
          );
    ELSE
        DELETE FROM "__mj"."RecordAccessGrant" AS rag
        WHERE rag."SourceEntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid
          AND rag."SourceKind" = 'Owner'
          AND rag."SourceRecordKey" IN (SELECT DISTINCT lower(n."ID"::text) FROM new_tbl AS n);
    END IF;

    INSERT INTO "__mj"."RecordAccessGrant"
        ("EntityID", "RecordUUID", "RecordKey", "PrincipalType", "PrincipalID",
         "CanRead", "CanUpdate", "CanDelete", "CanShare",
         "MaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
         "SourceKind", "SourceEntityID", "SourceRecordKey", "ExpiresAt")
    SELECT
        'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid,
        i."ID", lower(i."ID"::text),
        'Committee'::varchar(50), i."ID",
        TRUE, TRUE, FALSE, FALSE,
        2::smallint, TRUE, TRUE,
        'Owner'::varchar(30),
        'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid,
        lower(i."ID"::text), NULL::timestamptz
    FROM new_tbl AS i

    UNION ALL

    SELECT
        'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid,
        i."ID", lower(i."ID"::text),
        'Space'::varchar(50), i."ID",
        TRUE, TRUE, FALSE, FALSE,
        2::smallint, TRUE, TRUE,
        'Owner'::varchar(30),
        'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid,
        lower(i."ID"::text), NULL::timestamptz
    FROM new_tbl AS i

    UNION ALL

    SELECT
        '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'::uuid,
        i."ID", lower(i."ID"::text),
        'Committee'::varchar(50), i."ID",
        TRUE, TRUE, FALSE, FALSE,
        2::smallint, TRUE, TRUE,
        'Owner'::varchar(30),
        'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid,
        lower(i."ID"::text), NULL::timestamptz
    FROM new_tbl AS i;

    RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION __mj_bizappscommittees."trgCommittee_ProjectEntityAccessPolicy_func"() FROM PUBLIC;
DROP TRIGGER IF EXISTS "trgCommittee_ProjectEntityAccessPolicy_ins" ON __mj_bizappscommittees."Committee";
DROP TRIGGER IF EXISTS "trgCommittee_ProjectEntityAccessPolicy_upd" ON __mj_bizappscommittees."Committee";
DROP TRIGGER IF EXISTS "trgCommittee_ProjectEntityAccessPolicy_del" ON __mj_bizappscommittees."Committee";

CREATE TRIGGER "trgCommittee_ProjectEntityAccessPolicy_ins"
AFTER INSERT ON __mj_bizappscommittees."Committee"
REFERENCING NEW TABLE AS new_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommittees."trgCommittee_ProjectEntityAccessPolicy_func"();

CREATE TRIGGER "trgCommittee_ProjectEntityAccessPolicy_upd"
AFTER UPDATE ON __mj_bizappscommittees."Committee"
REFERENCING OLD TABLE AS old_tbl NEW TABLE AS new_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommittees."trgCommittee_ProjectEntityAccessPolicy_func"();

CREATE TRIGGER "trgCommittee_ProjectEntityAccessPolicy_del"
AFTER DELETE ON __mj_bizappscommittees."Committee"
REFERENCING OLD TABLE AS old_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommittees."trgCommittee_ProjectEntityAccessPolicy_func"();

-- -----------------------------------------------------------------------------
-- 2c. Trigger: Term -> RecordAccessGrant (Committee & Space principals)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION __mj_bizappscommittees."trgTerm_ProjectEntityAccessPolicy_func"()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, __mj, pg_temp
AS $fn$
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM "__mj"."RecordAccessGrant" AS rag
        WHERE rag."SourceEntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid
          AND rag."SourceKind" = 'Owner'
          AND rag."SourceRecordKey" IN (SELECT DISTINCT lower(o."ID"::text) FROM old_tbl AS o);
        RETURN NULL;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        DELETE FROM "__mj"."RecordAccessGrant" AS rag
        WHERE rag."SourceEntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid
          AND rag."SourceKind" = 'Owner'
          AND rag."SourceRecordKey" IN (
              SELECT lower(o."ID"::text) FROM old_tbl AS o
              UNION
              SELECT lower(n."ID"::text) FROM new_tbl AS n
          );
    ELSE
        DELETE FROM "__mj"."RecordAccessGrant" AS rag
        WHERE rag."SourceEntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid
          AND rag."SourceKind" = 'Owner'
          AND rag."SourceRecordKey" IN (SELECT DISTINCT lower(n."ID"::text) FROM new_tbl AS n);
    END IF;

    INSERT INTO "__mj"."RecordAccessGrant"
        ("EntityID", "RecordUUID", "RecordKey", "PrincipalType", "PrincipalID",
         "CanRead", "CanUpdate", "CanDelete", "CanShare",
         "MaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
         "SourceKind", "SourceEntityID", "SourceRecordKey", "ExpiresAt")
    SELECT
        u."EntityID", u."RecordUUID", u."RecordKey", u."PrincipalType", u."PrincipalID",
        BOOL_OR(u."CanRead"), BOOL_OR(u."CanUpdate"), BOOL_OR(u."CanDelete"), BOOL_OR(u."CanShare"),
        MAX(u."MaxVisibilityTier")::smallint,
        BOOL_OR(u."InheritUpHierarchy"), BOOL_OR(u."PropagatesToLinked"),
        u."SourceKind", u."SourceEntityID", u."SourceRecordKey", MAX(u."ExpiresAt")
    FROM (
        SELECT
            '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid AS "EntityID",
            i."ID" AS "RecordUUID", lower(i."ID"::text) AS "RecordKey",
            'Committee'::varchar(50) AS "PrincipalType", i."ID" AS "PrincipalID",
            TRUE AS "CanRead", TRUE AS "CanUpdate", FALSE AS "CanDelete", FALSE AS "CanShare",
            2::smallint AS "MaxVisibilityTier", TRUE AS "InheritUpHierarchy", TRUE AS "PropagatesToLinked",
            'Owner'::varchar(30) AS "SourceKind",
            '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid AS "SourceEntityID",
            lower(i."ID"::text) AS "SourceRecordKey", NULL::timestamptz AS "ExpiresAt"
        FROM new_tbl AS i

        UNION ALL

        SELECT
            '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
            i."ID", lower(i."ID"::text),
            'Space'::varchar(50), i."ID",
            TRUE, TRUE, FALSE, FALSE,
            2::smallint, TRUE, TRUE,
            'Owner'::varchar(30),
            '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
            lower(i."ID"::text), NULL::timestamptz
        FROM new_tbl AS i

        UNION ALL

        SELECT
            '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'::uuid,
            i."ID", lower(i."ID"::text),
            'Committee'::varchar(50), i."ID",
            TRUE, TRUE, FALSE, FALSE,
            2::smallint, TRUE, TRUE,
            'Owner'::varchar(30),
            '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
            lower(i."ID"::text), NULL::timestamptz
        FROM new_tbl AS i

        UNION ALL

        -- Owning parent Committee principal on Term (enables parent/ancestor Committee members to read child Terms)
        SELECT
            '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
            i."ID", lower(i."ID"::text),
            'Committee'::varchar(50), sp."ParentID",
            TRUE, TRUE, FALSE, FALSE,
            2::smallint, TRUE, TRUE,
            'Owner'::varchar(30),
            '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
            lower(i."ID"::text), NULL::timestamptz
        FROM new_tbl AS i
        INNER JOIN __mj_bizappscollaboration."Space" AS sp ON sp."ID" = i."ID"
        WHERE sp."ParentID" IS NOT NULL AND sp."ParentID" <> i."ID"

        UNION ALL

        -- Owning parent Committee principal mirrored on Space (IsA base entity for Collaboration: Visible Spaces)
        SELECT
            '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'::uuid,
            i."ID", lower(i."ID"::text),
            'Committee'::varchar(50), sp."ParentID",
            TRUE, TRUE, FALSE, FALSE,
            2::smallint, TRUE, TRUE,
            'Owner'::varchar(30),
            '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
            lower(i."ID"::text), NULL::timestamptz
        FROM new_tbl AS i
        INNER JOIN __mj_bizappscollaboration."Space" AS sp ON sp."ID" = i."ID"
        WHERE sp."ParentID" IS NOT NULL AND sp."ParentID" <> i."ID"
    ) AS u
    GROUP BY u."EntityID", u."RecordUUID", u."RecordKey", u."PrincipalType", u."PrincipalID", u."SourceKind", u."SourceEntityID", u."SourceRecordKey";

    RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION __mj_bizappscommittees."trgTerm_ProjectEntityAccessPolicy_func"() FROM PUBLIC;
DROP TRIGGER IF EXISTS "trgTerm_ProjectEntityAccessPolicy_ins" ON __mj_bizappscommittees."Term";
DROP TRIGGER IF EXISTS "trgTerm_ProjectEntityAccessPolicy_upd" ON __mj_bizappscommittees."Term";
DROP TRIGGER IF EXISTS "trgTerm_ProjectEntityAccessPolicy_del" ON __mj_bizappscommittees."Term";

CREATE TRIGGER "trgTerm_ProjectEntityAccessPolicy_ins"
AFTER INSERT ON __mj_bizappscommittees."Term"
REFERENCING NEW TABLE AS new_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommittees."trgTerm_ProjectEntityAccessPolicy_func"();

CREATE TRIGGER "trgTerm_ProjectEntityAccessPolicy_upd"
AFTER UPDATE ON __mj_bizappscommittees."Term"
REFERENCING OLD TABLE AS old_tbl NEW TABLE AS new_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommittees."trgTerm_ProjectEntityAccessPolicy_func"();

CREATE TRIGGER "trgTerm_ProjectEntityAccessPolicy_del"
AFTER DELETE ON __mj_bizappscommittees."Term"
REFERENCING OLD TABLE AS old_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommittees."trgTerm_ProjectEntityAccessPolicy_func"();

-- -----------------------------------------------------------------------------
-- 2d. Trigger: Membership -> PrincipalGroupMember (Committee & Term principals)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION __mj_bizappscommittees."trgMembership_ProjectPrincipalGroupMember_func"()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, __mj, pg_temp
AS $fn$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NOT EXISTS (
            SELECT 1
            FROM new_tbl AS n
            INNER JOIN old_tbl AS o ON o."ID" = n."ID"
            WHERE n."ID" IS DISTINCT FROM o."ID"
               OR n."PersonID" IS DISTINCT FROM o."PersonID"
               OR n."RoleID" IS DISTINCT FROM o."RoleID"
               OR n."TermID" IS DISTINCT FROM o."TermID"
               OR n."Status" IS DISTINCT FROM o."Status"
        ) THEN
            RETURN NULL;
        END IF;
    END IF;

    IF TG_OP = 'DELETE' THEN
        DELETE FROM "__mj"."PrincipalGroupMember" AS pgm
        WHERE pgm."SourceEntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6'::uuid
          AND pgm."PrincipalType" = 'Committee'
          AND pgm."SourceRecordKey" IN (SELECT DISTINCT lower(o."ID"::text) FROM old_tbl AS o);
        RETURN NULL;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        DELETE FROM "__mj"."PrincipalGroupMember" AS pgm
        WHERE pgm."SourceEntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6'::uuid
          AND pgm."PrincipalType" = 'Committee'
          AND pgm."SourceRecordKey" IN (
              SELECT lower(o."ID"::text) FROM old_tbl AS o
              UNION
              SELECT lower(n."ID"::text) FROM new_tbl AS n
          );
    ELSE
        DELETE FROM "__mj"."PrincipalGroupMember" AS pgm
        WHERE pgm."SourceEntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6'::uuid
          AND pgm."PrincipalType" = 'Committee'
          AND pgm."SourceRecordKey" IN (SELECT DISTINCT lower(n."ID"::text) FROM new_tbl AS n);
    END IF;

    INSERT INTO "__mj"."PrincipalGroupMember"
        ("PrincipalType", "PrincipalID", "PrincipalHierarchyEntityID", "PrincipalHierarchyScope",
         "MemberType", "MemberID", "TierLevel", "SourceEntityID", "SourceRecordKey", "IsActive", "ExpiresAt")
    SELECT
        u."PrincipalType", u."PrincipalID",
        (array_agg(u."PrincipalHierarchyEntityID"))[1],
        MAX(u."PrincipalHierarchyScope"),
        u."MemberType", u."MemberID",
        MIN(u."TierLevel")::smallint,
        u."SourceEntityID", u."SourceRecordKey",
        TRUE, NULL::timestamptz
    FROM (
        SELECT
            'Committee'::varchar(50) AS "PrincipalType",
            i."TermID" AS "PrincipalID",
            '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'::uuid AS "PrincipalHierarchyEntityID",
            'Membership'::varchar(30) AS "PrincipalHierarchyScope",
            'User'::varchar(20) AS "MemberType",
            p."LinkedUserID" AS "MemberID",
            (CASE WHEN r."IsOfficer" IS TRUE THEN 1 ELSE 2 END)::smallint AS "TierLevel",
            'F8FADBBE-A323-48FB-8395-3B543729F6E6'::uuid AS "SourceEntityID",
            lower(i."ID"::text) AS "SourceRecordKey"
        FROM new_tbl AS i
        INNER JOIN __mj_bizappscommon."Person" AS p ON p."ID" = i."PersonID"
        INNER JOIN __mj_bizappscommittees."Role" AS r ON r."ID" = i."RoleID"
        WHERE i."Status" = 'Active'
          AND p."LinkedUserID" IS NOT NULL
          AND p."LinkedUserID" <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'::uuid

        UNION ALL

        SELECT
            'Committee'::varchar(50),
            sp."ParentID",
            'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid,
            'Membership'::varchar(30),
            'User'::varchar(20),
            p."LinkedUserID",
            (CASE WHEN r."IsOfficer" IS TRUE THEN 1 ELSE 2 END)::smallint,
            'F8FADBBE-A323-48FB-8395-3B543729F6E6'::uuid,
            lower(i."ID"::text)
        FROM new_tbl AS i
        INNER JOIN __mj_bizappscommon."Person" AS p ON p."ID" = i."PersonID"
        INNER JOIN __mj_bizappscommittees."Role" AS r ON r."ID" = i."RoleID"
        INNER JOIN __mj_bizappscollaboration."Space" AS sp ON sp."ID" = i."TermID"
        WHERE i."Status" = 'Active'
          AND p."LinkedUserID" IS NOT NULL
          AND p."LinkedUserID" <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'::uuid
          AND sp."ParentID" IS NOT NULL
          AND sp."ParentID" <> i."TermID"
    ) AS u
    GROUP BY u."PrincipalType", u."PrincipalID", u."MemberType", u."MemberID", u."SourceEntityID", u."SourceRecordKey";

    RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION __mj_bizappscommittees."trgMembership_ProjectPrincipalGroupMember_func"() FROM PUBLIC;
DROP TRIGGER IF EXISTS "trgMembership_ProjectPrincipalGroupMember_ins" ON __mj_bizappscommittees."Membership";
DROP TRIGGER IF EXISTS "trgMembership_ProjectPrincipalGroupMember_upd" ON __mj_bizappscommittees."Membership";
DROP TRIGGER IF EXISTS "trgMembership_ProjectPrincipalGroupMember_del" ON __mj_bizappscommittees."Membership";

CREATE TRIGGER "trgMembership_ProjectPrincipalGroupMember_ins"
AFTER INSERT ON __mj_bizappscommittees."Membership"
REFERENCING NEW TABLE AS new_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommittees."trgMembership_ProjectPrincipalGroupMember_func"();

CREATE TRIGGER "trgMembership_ProjectPrincipalGroupMember_upd"
AFTER UPDATE ON __mj_bizappscommittees."Membership"
REFERENCING OLD TABLE AS old_tbl NEW TABLE AS new_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommittees."trgMembership_ProjectPrincipalGroupMember_func"();

CREATE TRIGGER "trgMembership_ProjectPrincipalGroupMember_del"
AFTER DELETE ON __mj_bizappscommittees."Membership"
REFERENCING OLD TABLE AS old_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommittees."trgMembership_ProjectPrincipalGroupMember_func"();

-- -----------------------------------------------------------------------------
-- 2e. Trigger: Space (ParentID reparent) -> Sync Committee Closure, Term Grants,
--     and affected Membership PrincipalGroupMember projections
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION __mj_bizappscommittees."trgSpace_ParentID_SyncCommitteeRecordAccess_func"()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, __mj, pg_temp
AS $fn$
DECLARE
    v_violations INT;
    v_changed_spaces UUID[];
    v_changed_terms UUID[];
    v_affected_memberships UUID[];
BEGIN
    SELECT COALESCE(array_agg(n."ID"), ARRAY[]::uuid[])
    INTO v_changed_spaces
    FROM new_tbl AS n
    INNER JOIN old_tbl AS o ON o."ID" = n."ID"
    WHERE n."ParentID" IS DISTINCT FROM o."ParentID";

    IF COALESCE(array_length(v_changed_spaces, 1), 0) = 0 THEN
        RETURN NULL;
    END IF;

    -- Refresh Committee Containment & Membership closures when any reparented Space is a Committee
    IF EXISTS (
        SELECT 1
        FROM __mj_bizappscommittees."Committee" AS c
        WHERE c."ID" = ANY(v_changed_spaces)
    ) THEN
        PERFORM pg_advisory_xact_lock(
            hashtext('MJ_RHC'),
            hashtext('A5DA88A1-AA21-4A3F-B1C4-42652FB440CE:Containment')
        );

        CREATE TEMP TABLE _mj_sp_committee_walk ON COMMIT DROP AS
        WITH RECURSIVE "CommitteeNodes" AS (
            SELECT c."ID", sp."ParentID"
            FROM __mj_bizappscommittees."Committee" AS c
            INNER JOIN __mj_bizappscollaboration."Space" AS sp ON sp."ID" = c."ID"
        ),
        "CWalk" AS (
            SELECT n."ID" AS "AncestorUUID", n."ID" AS "DescendantUUID", 0 AS "Depth",
                   COALESCE(n."ParentID" = n."ID", FALSE) AS "IsCycle"
            FROM "CommitteeNodes" AS n
            UNION ALL
            SELECT w."AncestorUUID", ch."ID", w."Depth" + 1,
                   COALESCE(ch."ID" = w."AncestorUUID", FALSE)
            FROM "CWalk" AS w
            INNER JOIN "CommitteeNodes" AS ch ON ch."ParentID" = w."DescendantUUID"
            WHERE w."Depth" < 33 AND NOT w."IsCycle"
        )
        SELECT "AncestorUUID", "DescendantUUID", "Depth", "IsCycle" FROM "CWalk";

        SELECT COUNT(*) INTO v_violations FROM _mj_sp_committee_walk WHERE "IsCycle" OR "Depth" > 32;
        IF v_violations > 0 THEN
            RAISE EXCEPTION 'Hierarchy integrity violation in Committees: Committees (Space.ParentID): % cycle or depth > 32 edge(s) detected.', v_violations
                USING ERRCODE = 'check_violation';
        END IF;

        DELETE FROM "__mj"."RecordHierarchyClosure"
        WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid
          AND "InheritanceScope" IN ('Containment', 'Membership');

        INSERT INTO "__mj"."RecordHierarchyClosure"
            ("EntityID", "AncestorUUID", "DescendantUUID", "AncestorKey", "DescendantKey", "Depth", "InheritanceScope")
        SELECT
            'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid,
            w."AncestorUUID", w."DescendantUUID",
            lower(w."AncestorUUID"::text), lower(w."DescendantUUID"::text),
            w."Depth", sc.scope_name
        FROM _mj_sp_committee_walk AS w
        CROSS JOIN (VALUES ('Containment'), ('Membership')) AS sc(scope_name)
        WHERE NOT w."IsCycle" AND w."Depth" <= 32;

        DROP TABLE IF EXISTS _mj_sp_committee_walk;
    END IF;

    -- Refresh Term RecordAccessGrant & Membership PrincipalGroupMember when any reparented Space is a Term
    SELECT COALESCE(array_agg(t."ID"), ARRAY[]::uuid[])
    INTO v_changed_terms
    FROM __mj_bizappscommittees."Term" AS t
    WHERE t."ID" = ANY(v_changed_spaces);

    IF COALESCE(array_length(v_changed_terms, 1), 0) > 0 THEN
        DELETE FROM "__mj"."RecordAccessGrant" AS rag
        WHERE rag."SourceEntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid
          AND rag."SourceKind" = 'Owner'
          AND rag."SourceRecordKey" IN (
              SELECT lower(ct::text) FROM unnest(v_changed_terms) AS ct
          );

        INSERT INTO "__mj"."RecordAccessGrant"
            ("EntityID", "RecordUUID", "RecordKey", "PrincipalType", "PrincipalID",
             "CanRead", "CanUpdate", "CanDelete", "CanShare",
             "MaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
             "SourceKind", "SourceEntityID", "SourceRecordKey", "ExpiresAt")
        SELECT
            u."EntityID", u."RecordUUID", u."RecordKey", u."PrincipalType", u."PrincipalID",
            BOOL_OR(u."CanRead"), BOOL_OR(u."CanUpdate"), BOOL_OR(u."CanDelete"), BOOL_OR(u."CanShare"),
            MAX(u."MaxVisibilityTier")::smallint,
            BOOL_OR(u."InheritUpHierarchy"), BOOL_OR(u."PropagatesToLinked"),
            u."SourceKind", u."SourceEntityID", u."SourceRecordKey", MAX(u."ExpiresAt")
        FROM (
            SELECT
                '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid AS "EntityID",
                ct AS "RecordUUID", lower(ct::text) AS "RecordKey",
                'Committee'::varchar(50) AS "PrincipalType", ct AS "PrincipalID",
                TRUE AS "CanRead", TRUE AS "CanUpdate", FALSE AS "CanDelete", FALSE AS "CanShare",
                2::smallint AS "MaxVisibilityTier", TRUE AS "InheritUpHierarchy", TRUE AS "PropagatesToLinked",
                'Owner'::varchar(30) AS "SourceKind",
                '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid AS "SourceEntityID",
                lower(ct::text) AS "SourceRecordKey", NULL::timestamptz AS "ExpiresAt"
            FROM unnest(v_changed_terms) AS ct

            UNION ALL

            SELECT
                '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
                ct, lower(ct::text),
                'Space'::varchar(50), ct,
                TRUE, TRUE, FALSE, FALSE,
                2::smallint, TRUE, TRUE,
                'Owner'::varchar(30),
                '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
                lower(ct::text), NULL::timestamptz
            FROM unnest(v_changed_terms) AS ct

            UNION ALL

            SELECT
                '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'::uuid,
                ct, lower(ct::text),
                'Committee'::varchar(50), ct,
                TRUE, TRUE, FALSE, FALSE,
                2::smallint, TRUE, TRUE,
                'Owner'::varchar(30),
                '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
                lower(ct::text), NULL::timestamptz
            FROM unnest(v_changed_terms) AS ct

            UNION ALL

            SELECT
                '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
                ct, lower(ct::text),
                'Committee'::varchar(50), sp."ParentID",
                TRUE, TRUE, FALSE, FALSE,
                2::smallint, TRUE, TRUE,
                'Owner'::varchar(30),
                '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
                lower(ct::text), NULL::timestamptz
            FROM unnest(v_changed_terms) AS ct
            INNER JOIN __mj_bizappscollaboration."Space" AS sp ON sp."ID" = ct
            WHERE sp."ParentID" IS NOT NULL AND sp."ParentID" <> ct

            UNION ALL

            SELECT
                '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'::uuid,
                ct, lower(ct::text),
                'Committee'::varchar(50), sp."ParentID",
                TRUE, TRUE, FALSE, FALSE,
                2::smallint, TRUE, TRUE,
                'Owner'::varchar(30),
                '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
                lower(ct::text), NULL::timestamptz
            FROM unnest(v_changed_terms) AS ct
            INNER JOIN __mj_bizappscollaboration."Space" AS sp ON sp."ID" = ct
            WHERE sp."ParentID" IS NOT NULL AND sp."ParentID" <> ct
        ) AS u
        GROUP BY u."EntityID", u."RecordUUID", u."RecordKey", u."PrincipalType", u."PrincipalID", u."SourceKind", u."SourceEntityID", u."SourceRecordKey";

        SELECT COALESCE(array_agg(m."ID"), ARRAY[]::uuid[])
        INTO v_affected_memberships
        FROM __mj_bizappscommittees."Membership" AS m
        WHERE m."TermID" = ANY(v_changed_terms);

        IF COALESCE(array_length(v_affected_memberships, 1), 0) > 0 THEN
            DELETE FROM "__mj"."PrincipalGroupMember" AS pgm
            WHERE pgm."SourceEntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6'::uuid
              AND pgm."PrincipalType" = 'Committee'
              AND pgm."SourceRecordKey" IN (
                  SELECT lower(am::text) FROM unnest(v_affected_memberships) AS am
              );

            INSERT INTO "__mj"."PrincipalGroupMember"
                ("PrincipalType", "PrincipalID", "PrincipalHierarchyEntityID", "PrincipalHierarchyScope",
                 "MemberType", "MemberID", "TierLevel", "SourceEntityID", "SourceRecordKey", "IsActive", "ExpiresAt")
            SELECT
                u."PrincipalType", u."PrincipalID",
                (array_agg(u."PrincipalHierarchyEntityID"))[1],
                MAX(u."PrincipalHierarchyScope"),
                u."MemberType", u."MemberID",
                MIN(u."TierLevel")::smallint,
                u."SourceEntityID", u."SourceRecordKey",
                TRUE, NULL::timestamptz
            FROM (
                SELECT
                    'Committee'::varchar(50) AS "PrincipalType",
                    m."TermID" AS "PrincipalID",
                    '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'::uuid AS "PrincipalHierarchyEntityID",
                    'Membership'::varchar(30) AS "PrincipalHierarchyScope",
                    'User'::varchar(20) AS "MemberType",
                    p."LinkedUserID" AS "MemberID",
                    (CASE WHEN r."IsOfficer" IS TRUE THEN 1 ELSE 2 END)::smallint AS "TierLevel",
                    'F8FADBBE-A323-48FB-8395-3B543729F6E6'::uuid AS "SourceEntityID",
                    lower(m."ID"::text) AS "SourceRecordKey"
                FROM __mj_bizappscommittees."Membership" AS m
                INNER JOIN __mj_bizappscommon."Person" AS p ON p."ID" = m."PersonID"
                INNER JOIN __mj_bizappscommittees."Role" AS r ON r."ID" = m."RoleID"
                WHERE m."ID" = ANY(v_affected_memberships)
                  AND m."Status" = 'Active'
                  AND p."LinkedUserID" IS NOT NULL
                  AND p."LinkedUserID" <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'::uuid

                UNION ALL

                SELECT
                    'Committee'::varchar(50),
                    sp."ParentID",
                    'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid,
                    'Membership'::varchar(30),
                    'User'::varchar(20),
                    p."LinkedUserID",
                    (CASE WHEN r."IsOfficer" IS TRUE THEN 1 ELSE 2 END)::smallint,
                    'F8FADBBE-A323-48FB-8395-3B543729F6E6'::uuid,
                    lower(m."ID"::text)
                FROM __mj_bizappscommittees."Membership" AS m
                INNER JOIN __mj_bizappscommon."Person" AS p ON p."ID" = m."PersonID"
                INNER JOIN __mj_bizappscommittees."Role" AS r ON r."ID" = m."RoleID"
                INNER JOIN __mj_bizappscollaboration."Space" AS sp ON sp."ID" = m."TermID"
                WHERE m."ID" = ANY(v_affected_memberships)
                  AND m."Status" = 'Active'
                  AND p."LinkedUserID" IS NOT NULL
                  AND p."LinkedUserID" <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'::uuid
                  AND sp."ParentID" IS NOT NULL
                  AND sp."ParentID" <> m."TermID"
            ) AS u
            GROUP BY u."PrincipalType", u."PrincipalID", u."MemberType", u."MemberID", u."SourceEntityID", u."SourceRecordKey";
        END IF;
    END IF;

    RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION __mj_bizappscommittees."trgSpace_ParentID_SyncCommitteeRecordAccess_func"() FROM PUBLIC;
DROP TRIGGER IF EXISTS "trgSpace_ParentID_SyncCommitteeRecordAccess_upd" ON __mj_bizappscollaboration."Space";

CREATE TRIGGER "trgSpace_ParentID_SyncCommitteeRecordAccess_upd"
AFTER UPDATE ON __mj_bizappscollaboration."Space"
REFERENCING OLD TABLE AS old_tbl NEW TABLE AS new_tbl
FOR EACH STATEMENT EXECUTE FUNCTION __mj_bizappscommittees."trgSpace_ParentID_SyncCommitteeRecordAccess_func"();

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'mj_rls_bypass')
       AND pg_has_role(current_user, 'mj_rls_bypass', 'MEMBER') THEN
        ALTER FUNCTION __mj_bizappscommittees."trgComment_ParentCommentID_HierarchyClosure_func"() OWNER TO mj_rls_bypass;
        ALTER FUNCTION __mj_bizappscommittees."trgCommittee_ProjectEntityAccessPolicy_func"() OWNER TO mj_rls_bypass;
        ALTER FUNCTION __mj_bizappscommittees."trgTerm_ProjectEntityAccessPolicy_func"() OWNER TO mj_rls_bypass;
        ALTER FUNCTION __mj_bizappscommittees."trgMembership_ProjectPrincipalGroupMember_func"() OWNER TO mj_rls_bypass;
        ALTER FUNCTION __mj_bizappscommittees."trgSpace_ParentID_SyncCommitteeRecordAccess_func"() OWNER TO mj_rls_bypass;
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 3. Upsert MJ: Entity Access Policies & Native / Native RowLevelSecurityFilter
-- -----------------------------------------------------------------------------
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "DefaultMaxVisibilityTier", "InheritUpHierarchy",
     "PropagatesToLinked", "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('89464CCB-D565-4C0A-89CE-3E77A06FAEED'::uuid, 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid, 'Committees: Committee Principal Access', 'Grants Committee principal members (projected from active Memberships via PrincipalGroupMember) read/update access on the Committee and propagates to linked records.', 'Owner',
     'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid, 'ID', 'Committee',
     'ID', 2::smallint, TRUE,
     TRUE, TRUE, TRUE,
     FALSE, FALSE, NULL,
     NULL, TRUE, 10)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "DefaultMaxVisibilityTier", "InheritUpHierarchy",
     "PropagatesToLinked", "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('229DC6AC-CE5D-41A5-B59F-0922FDA974A8'::uuid, 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid, 'Committees: Committee Space Principal Access', 'Grants Collaboration Space principal members (Committee IsA Space) access on the Committee via Space.ID.', 'Owner',
     'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid, 'ID', 'Space',
     'ID', 2::smallint, TRUE,
     TRUE, TRUE, TRUE,
     FALSE, FALSE, NULL,
     NULL, TRUE, 20)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "DefaultMaxVisibilityTier", "InheritUpHierarchy",
     "PropagatesToLinked", "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('1E25F991-875B-442B-87E7-E84A6F0067DA'::uuid, '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid, 'Committees: Term Principal Access', 'Grants Committee principal members (projected from active Term Memberships) access on the Term and propagates to linked records.', 'Owner',
     '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid, 'ID', 'Committee',
     'ID', 2::smallint, TRUE,
     TRUE, TRUE, TRUE,
     FALSE, FALSE, NULL,
     NULL, TRUE, 10)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "DefaultMaxVisibilityTier", "InheritUpHierarchy",
     "PropagatesToLinked", "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('9FA285E4-EC09-429A-814C-F582E2E0E158'::uuid, '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid, 'Committees: Term Space Principal Access', 'Grants Collaboration Space principal members (Term IsA Space) access on the Term via Space.ID.', 'Owner',
     '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid, 'ID', 'Space',
     'ID', 2::smallint, TRUE,
     TRUE, TRUE, TRUE,
     FALSE, FALSE, NULL,
     NULL, TRUE, 20)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "DefaultMaxVisibilityTier", "InheritUpHierarchy",
     "PropagatesToLinked", "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('3E72AE42-9966-4236-98A9-F9DCA51283C4'::uuid, 'F8FADBBE-A323-48FB-8395-3B543729F6E6'::uuid, 'Committees: Memberships Inherit Term', 'Inherits record access on Membership rows from the parent Term via TermID.', 'ParentInherit',
     '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid, 'ID', NULL,
     NULL, 2::smallint, FALSE,
     FALSE, TRUE, TRUE,
     FALSE, FALSE, 'TermID',
     NULL, TRUE, 10)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "DefaultMaxVisibilityTier", "InheritUpHierarchy",
     "PropagatesToLinked", "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('3325D14E-3B51-4A77-B404-AC1C5E8C895D'::uuid, '51239E59-38B2-4229-B664-7374F464CF69'::uuid, 'Committees: Meeting Governance Inherit Committee', 'Inherits record access on MeetingGovernance rows from the owning Committee via CommitteeID.', 'ParentInherit',
     'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid, 'ID', NULL,
     NULL, 2::smallint, FALSE,
     FALSE, TRUE, TRUE,
     FALSE, FALSE, 'CommitteeID',
     NULL, TRUE, 10)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "DefaultMaxVisibilityTier", "InheritUpHierarchy",
     "PropagatesToLinked", "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('0597AAFE-404B-41E0-A2B9-A71DE486A523'::uuid, '51239E59-38B2-4229-B664-7374F464CF69'::uuid, 'Committees: Meeting Governance Inherit Meeting', 'Inherits record access on MeetingGovernance rows from the linked Tasks Meeting via MeetingID.', 'ParentInherit',
     'D8B37817-4EB1-414C-9273-5977AB80DB63'::uuid, 'ID', NULL,
     NULL, 2::smallint, FALSE,
     FALSE, TRUE, TRUE,
     FALSE, FALSE, 'MeetingID',
     NULL, TRUE, 20)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "DefaultMaxVisibilityTier", "InheritUpHierarchy",
     "PropagatesToLinked", "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('704E8C53-C046-4BB9-8497-D5A090D0B8AE'::uuid, 'AAAEE71B-D7CF-4628-BED0-59D43256E46A'::uuid, 'Committees: Motions Inherit Committee', 'Inherits record access on Motion rows from the parent Committee via CommitteeID.', 'ParentInherit',
     'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid, 'ID', NULL,
     NULL, 2::smallint, FALSE,
     FALSE, TRUE, TRUE,
     FALSE, FALSE, 'CommitteeID',
     NULL, TRUE, 10)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "DefaultMaxVisibilityTier", "InheritUpHierarchy",
     "PropagatesToLinked", "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('163D5C47-A80C-46C8-AB25-632945A5ED2F'::uuid, 'AAAEE71B-D7CF-4628-BED0-59D43256E46A'::uuid, 'Committees: Motions Inherit Meeting', 'Inherits record access on Motion rows from the linked Tasks Meeting via MeetingID.', 'ParentInherit',
     'D8B37817-4EB1-414C-9273-5977AB80DB63'::uuid, 'ID', NULL,
     NULL, 2::smallint, FALSE,
     FALSE, TRUE, TRUE,
     FALSE, FALSE, 'MeetingID',
     NULL, TRUE, 20)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "DefaultMaxVisibilityTier", "InheritUpHierarchy",
     "PropagatesToLinked", "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('F7CA438F-2FBD-49B2-A2A8-1CF65ED0F9BF'::uuid, '0EC944F9-F908-4662-87B2-E57077A873FF'::uuid, 'Committees: Minutes Inherit Meeting', 'Inherits record access on Minute rows from the linked Tasks Meeting via MeetingID.', 'ParentInherit',
     'D8B37817-4EB1-414C-9273-5977AB80DB63'::uuid, 'ID', NULL,
     NULL, 2::smallint, FALSE,
     FALSE, TRUE, TRUE,
     FALSE, FALSE, 'MeetingID',
     NULL, TRUE, 10)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "DefaultMaxVisibilityTier", "InheritUpHierarchy",
     "PropagatesToLinked", "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('E77A505C-ACD0-4E7E-89D3-7C3DB64B0671'::uuid, '272BEFB5-727A-4525-B235-775A56B7ACBB'::uuid, 'Committees: Artifacts Inherit Committee', 'Inherits record access on Committee Artifact rows from the owning Committee via CommitteeID.', 'ParentInherit',
     'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid, 'ID', NULL,
     NULL, 2::smallint, FALSE,
     FALSE, TRUE, TRUE,
     FALSE, FALSE, 'CommitteeID',
     NULL, TRUE, 10)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "DefaultMaxVisibilityTier", "InheritUpHierarchy",
     "PropagatesToLinked", "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('CF24343C-FA48-4F5F-BC14-D45454677310'::uuid, '272BEFB5-727A-4525-B235-775A56B7ACBB'::uuid, 'Committees: Artifacts Inherit Meeting', 'Inherits record access on Committee Artifact rows from the linked Tasks Meeting via MeetingID.', 'ParentInherit',
     'D8B37817-4EB1-414C-9273-5977AB80DB63'::uuid, 'ID', NULL,
     NULL, 2::smallint, FALSE,
     FALSE, TRUE, TRUE,
     FALSE, FALSE, 'MeetingID',
     NULL, TRUE, 20)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "DefaultMaxVisibilityTier", "InheritUpHierarchy",
     "PropagatesToLinked", "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('3D396E56-CF39-497E-8234-212D13B76A08'::uuid, 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'::uuid, 'Committees: Comments Inherit Committee', 'Inherits record access on Committee Comment rows from the owning Committee via CommitteeID.', 'ParentInherit',
     'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid, 'ID', NULL,
     NULL, 2::smallint, FALSE,
     FALSE, TRUE, TRUE,
     FALSE, FALSE, 'CommitteeID',
     NULL, TRUE, 10)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "DefaultMaxVisibilityTier", "InheritUpHierarchy",
     "PropagatesToLinked", "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('0B7AC218-D18A-4776-B7F3-B458DC0908DE'::uuid, 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'::uuid, 'Committees: Comments Inherit Meeting', 'Inherits record access on Committee Comment rows from the linked Tasks Meeting via MeetingID.', 'ParentInherit',
     'D8B37817-4EB1-414C-9273-5977AB80DB63'::uuid, 'ID', NULL,
     NULL, 2::smallint, FALSE,
     FALSE, TRUE, TRUE,
     FALSE, FALSE, 'MeetingID',
     NULL, TRUE, 20)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."EntityAccessPolicy"
    ("ID", "EntityID", "Name", "Description", "PolicyKind", "SourceEntityID", "TargetRecordField",
     "PrincipalSourceType", "PrincipalIDField", "DefaultMaxVisibilityTier", "InheritUpHierarchy",
     "PropagatesToLinked", "CanRead", "CanUpdate", "CanDelete", "CanShare",
     "ParentEntityField", "ConditionRulesJSON", "IsActive", "Sequence")
VALUES
    ('42610BE6-6F87-4DBB-9984-360F81A9B698'::uuid, 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'::uuid, 'Committees: Comments Containment Thread', 'Resolves nested Comment thread access via same-entity Containment closure on ParentCommentID.', 'ParentInherit',
     'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'::uuid, 'ID', NULL,
     NULL, 2::smallint, FALSE,
     FALSE, TRUE, FALSE,
     FALSE, FALSE, 'ParentCommentID',
     NULL, TRUE, 30)
ON CONFLICT ("ID") DO UPDATE SET
    "EntityID" = EXCLUDED."EntityID",
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "PolicyKind" = EXCLUDED."PolicyKind",
    "SourceEntityID" = EXCLUDED."SourceEntityID",
    "TargetRecordField" = EXCLUDED."TargetRecordField",
    "PrincipalSourceType" = EXCLUDED."PrincipalSourceType",
    "PrincipalIDField" = EXCLUDED."PrincipalIDField",
    "DefaultMaxVisibilityTier" = EXCLUDED."DefaultMaxVisibilityTier",
    "InheritUpHierarchy" = EXCLUDED."InheritUpHierarchy",
    "PropagatesToLinked" = EXCLUDED."PropagatesToLinked",
    "CanRead" = EXCLUDED."CanRead",
    "CanUpdate" = EXCLUDED."CanUpdate",
    "CanDelete" = EXCLUDED."CanDelete",
    "CanShare" = EXCLUDED."CanShare",
    "ParentEntityField" = EXCLUDED."ParentEntityField",
    "ConditionRulesJSON" = EXCLUDED."ConditionRulesJSON",
    "IsActive" = EXCLUDED."IsActive",
    "Sequence" = EXCLUDED."Sequence";
INSERT INTO "__mj"."RowLevelSecurityFilter"
    ("ID", "Name", "Description", "FilterText", "PlatformVariants")
VALUES
    ('C0300001-0000-4000-8000-000000000001'::uuid, 'Collaboration: Data Reach - Committees: Committees', 'Native RecordAccessGrant RLS filter for Committees: Committees (direct Committee/Space grants and Containment hierarchy closure; zero Collaboration TVF coupling).', '([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR [ID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))', '{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR \"ID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}')
ON CONFLICT ("ID") DO UPDATE SET
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "FilterText" = EXCLUDED."FilterText",
    "PlatformVariants" = EXCLUDED."PlatformVariants";
INSERT INTO "__mj"."RowLevelSecurityFilter"
    ("ID", "Name", "Description", "FilterText", "PlatformVariants")
VALUES
    ('C0300001-0000-4000-8000-000000000002'::uuid, 'Collaboration: Data Reach - Committees: Terms', 'Native RecordAccessGrant RLS filter for Committees: Terms (direct Term/Space grants and parent Committee Containment hierarchy closure; zero Collaboration TVF coupling).', '([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR [ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR [ID] IN (SELECT [sp].[ID] FROM [__mj_BizAppsCollaboration].[Space] AS [sp] INNER JOIN [__mj].[RecordHierarchyClosure] AS [rhc_p] ON [rhc_p].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[DescendantUUID] = [sp].[ParentID] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [sp].[ParentID] IS NOT NULL AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())))', '{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR \"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR \"ID\" IN (SELECT sp.\"ID\" FROM __mj_bizappscollaboration.\"Space\" AS sp INNER JOIN \"__mj\".\"RecordHierarchyClosure\" AS rhc_p ON rhc_p.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"DescendantUUID\" = sp.\"ParentID\" INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE sp.\"ParentID\" IS NOT NULL AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}')
ON CONFLICT ("ID") DO UPDATE SET
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "FilterText" = EXCLUDED."FilterText",
    "PlatformVariants" = EXCLUDED."PlatformVariants";
INSERT INTO "__mj"."RowLevelSecurityFilter"
    ("ID", "Name", "Description", "FilterText", "PlatformVariants")
VALUES
    ('C0300001-0000-4000-8000-000000000003'::uuid, 'Collaboration: Data Reach - Committees: Memberships', 'Native RecordAccessGrant RLS filter for Committees: Memberships inheriting from parent Term via TermID (zero Collaboration TVF coupling).', '([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''F8FADBBE-A323-48FB-8395-3B543729F6E6'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''F8FADBBE-A323-48FB-8395-3B543729F6E6'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR ([TermID] IS NOT NULL AND [TermID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([TermID] IS NOT NULL AND [TermID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR ([TermID] IS NOT NULL AND [TermID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([TermID] IS NOT NULL AND [TermID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))', '{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''F8FADBBE-A323-48FB-8395-3B543729F6E6'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''F8FADBBE-A323-48FB-8395-3B543729F6E6'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR (\"TermID\" IS NOT NULL AND \"TermID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"TermID\" IS NOT NULL AND \"TermID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR (\"TermID\" IS NOT NULL AND \"TermID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"TermID\" IS NOT NULL AND \"TermID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}')
ON CONFLICT ("ID") DO UPDATE SET
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "FilterText" = EXCLUDED."FilterText",
    "PlatformVariants" = EXCLUDED."PlatformVariants";
INSERT INTO "__mj"."RowLevelSecurityFilter"
    ("ID", "Name", "Description", "FilterText", "PlatformVariants")
VALUES
    ('C0300001-0000-4000-8000-000000000005'::uuid, 'Collaboration: Data Reach - Committees: Motions', 'Native RecordAccessGrant RLS filter for Committees: Motions inheriting from parent Committee (CommitteeID), Meeting (MeetingID), or MovedByMembership Term (zero Collaboration TVF coupling).', '([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''AAAEE71B-D7CF-4628-BED0-59D43256E46A'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''AAAEE71B-D7CF-4628-BED0-59D43256E46A'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR ([MovedByMembershipID] IS NOT NULL AND [MovedByMembershipID] IN (SELECT [mb].[ID] FROM [__mj_BizAppsCommittees].[Membership] AS [mb] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND [rag].[RecordUUID] = [mb].[TermID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))))', '{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''AAAEE71B-D7CF-4628-BED0-59D43256E46A'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''AAAEE71B-D7CF-4628-BED0-59D43256E46A'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR (\"MovedByMembershipID\" IS NOT NULL AND \"MovedByMembershipID\" IN (SELECT mb.\"ID\" FROM __mj_bizappscommittees.\"Membership\" AS mb INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND rag.\"RecordUUID\" = mb.\"TermID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}')
ON CONFLICT ("ID") DO UPDATE SET
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "FilterText" = EXCLUDED."FilterText",
    "PlatformVariants" = EXCLUDED."PlatformVariants";
INSERT INTO "__mj"."RowLevelSecurityFilter"
    ("ID", "Name", "Description", "FilterText", "PlatformVariants")
VALUES
    ('C0300001-0000-4000-8000-000000000006'::uuid, 'Collaboration: Data Reach - Committees: Minutes', 'Native RecordAccessGrant RLS filter for Committees: Minutes inheriting from parent Tasks Meeting via MeetingID (zero Collaboration TVF coupling).', '([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''0EC944F9-F908-4662-87B2-E57077A873FF'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''0EC944F9-F908-4662-87B2-E57077A873FF'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))', '{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''0EC944F9-F908-4662-87B2-E57077A873FF'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''0EC944F9-F908-4662-87B2-E57077A873FF'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}')
ON CONFLICT ("ID") DO UPDATE SET
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "FilterText" = EXCLUDED."FilterText",
    "PlatformVariants" = EXCLUDED."PlatformVariants";
INSERT INTO "__mj"."RowLevelSecurityFilter"
    ("ID", "Name", "Description", "FilterText", "PlatformVariants")
VALUES
    ('C0300001-0000-4000-8000-000000000007'::uuid, 'Collaboration: Data Reach - Committees: Artifacts', 'Native RecordAccessGrant RLS filter for Committees: Artifacts inheriting from CommitteeID or MeetingID (zero Collaboration TVF coupling).', '([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''272BEFB5-727A-4525-B235-775A56B7ACBB'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''272BEFB5-727A-4525-B235-775A56B7ACBB'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))', '{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''272BEFB5-727A-4525-B235-775A56B7ACBB'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''272BEFB5-727A-4525-B235-775A56B7ACBB'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}')
ON CONFLICT ("ID") DO UPDATE SET
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "FilterText" = EXCLUDED."FilterText",
    "PlatformVariants" = EXCLUDED."PlatformVariants";
INSERT INTO "__mj"."RowLevelSecurityFilter"
    ("ID", "Name", "Description", "FilterText", "PlatformVariants")
VALUES
    ('C0300001-0000-4000-8000-000000000008'::uuid, 'Collaboration: Data Reach - Committees: Comments', 'Native RecordAccessGrant RLS filter for Committees: Comments inheriting from CommitteeID, MeetingID, and Containment thread closure on ParentCommentID (zero Collaboration TVF coupling).', '([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''C1CEF804-AA80-47A0-9750-2A4C5227B6DF'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''C1CEF804-AA80-47A0-9750-2A4C5227B6DF'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR [ID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''C1CEF804-AA80-47A0-9750-2A4C5227B6DF'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))', '{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''C1CEF804-AA80-47A0-9750-2A4C5227B6DF'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''C1CEF804-AA80-47A0-9750-2A4C5227B6DF'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR \"ID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''C1CEF804-AA80-47A0-9750-2A4C5227B6DF'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}')
ON CONFLICT ("ID") DO UPDATE SET
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "FilterText" = EXCLUDED."FilterText",
    "PlatformVariants" = EXCLUDED."PlatformVariants";
INSERT INTO "__mj"."RowLevelSecurityFilter"
    ("ID", "Name", "Description", "FilterText", "PlatformVariants")
VALUES
    ('C0300001-0000-4000-8000-000000000009'::uuid, 'Collaboration: Data Reach - Committees: Meeting Governance', 'Native RecordAccessGrant RLS filter for Committees: Meeting Governances inheriting from CommitteeID or MeetingID (zero Collaboration TVF coupling).', '([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''51239E59-38B2-4229-B664-7374F464CF69'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''51239E59-38B2-4229-B664-7374F464CF69'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))', '{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''51239E59-38B2-4229-B664-7374F464CF69'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''51239E59-38B2-4229-B664-7374F464CF69'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}')
ON CONFLICT ("ID") DO UPDATE SET
    "Name" = EXCLUDED."Name",
    "Description" = EXCLUDED."Description",
    "FilterText" = EXCLUDED."FilterText",
    "PlatformVariants" = EXCLUDED."PlatformVariants";

-- -----------------------------------------------------------------------------
-- 4. Atomic Backfill-Before-Flip (Closures + PrincipalGroupMember + Grants -> RecordGrant)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    v_violations INT;
BEGIN
    -- 4a. Backfill Committees: Committees [Containment] & [Membership] closure via Space.ParentID
    CREATE TEMP TABLE _mj_bf_committee_walk ON COMMIT DROP AS
    WITH RECURSIVE "CommitteeNodes" AS (
        SELECT c."ID", sp."ParentID"
        FROM __mj_bizappscommittees."Committee" AS c
        INNER JOIN __mj_bizappscollaboration."Space" AS sp ON sp."ID" = c."ID"
    ),
    "CWalk" AS (
        SELECT n."ID" AS "AncestorUUID", n."ID" AS "DescendantUUID", 0 AS "Depth",
               COALESCE(n."ParentID" = n."ID", FALSE) AS "IsCycle"
        FROM "CommitteeNodes" AS n
        UNION ALL
        SELECT w."AncestorUUID", ch."ID", w."Depth" + 1,
               COALESCE(ch."ID" = w."AncestorUUID", FALSE)
        FROM "CWalk" AS w
        INNER JOIN "CommitteeNodes" AS ch ON ch."ParentID" = w."DescendantUUID"
        WHERE w."Depth" < 33 AND NOT w."IsCycle"
    )
    SELECT "AncestorUUID", "DescendantUUID", "Depth", "IsCycle" FROM "CWalk";

    SELECT COUNT(*) INTO v_violations FROM _mj_bf_committee_walk WHERE "IsCycle" OR "Depth" > 32;
    IF v_violations > 0 THEN
        RAISE EXCEPTION 'Hierarchy integrity violation in Committees: Committees backfill: % cycle or depth > 32 edge(s) detected.', v_violations
            USING ERRCODE = 'check_violation';
    END IF;

    DELETE FROM "__mj"."RecordHierarchyClosure"
    WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid
      AND "InheritanceScope" IN ('Containment', 'Membership');

    INSERT INTO "__mj"."RecordHierarchyClosure"
        ("EntityID", "AncestorUUID", "DescendantUUID", "AncestorKey", "DescendantKey", "Depth", "InheritanceScope")
    SELECT
        'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid,
        w."AncestorUUID", w."DescendantUUID",
        lower(w."AncestorUUID"::text), lower(w."DescendantUUID"::text),
        w."Depth", sc.scope_name
    FROM _mj_bf_committee_walk AS w
    CROSS JOIN (VALUES ('Containment'), ('Membership')) AS sc(scope_name)
    WHERE NOT w."IsCycle" AND w."Depth" <= 32;

    DROP TABLE IF EXISTS _mj_bf_committee_walk;

    -- 4b. Backfill Committees: Comments [Containment] closure
    CREATE TEMP TABLE _mj_bf_comment_walk ON COMMIT DROP AS
    WITH RECURSIVE "CommentWalk" AS (
        SELECT c."ID" AS "AncestorUUID", c."ID" AS "DescendantUUID", 0 AS "Depth",
               COALESCE(c."ParentCommentID" = c."ID", FALSE) AS "IsCycle"
        FROM __mj_bizappscommittees."Comment" AS c
        UNION ALL
        SELECT w."AncestorUUID", ch."ID", w."Depth" + 1,
               COALESCE(ch."ID" = w."AncestorUUID", FALSE)
        FROM "CommentWalk" AS w
        INNER JOIN __mj_bizappscommittees."Comment" AS ch ON ch."ParentCommentID" = w."DescendantUUID"
        WHERE w."Depth" < 33 AND NOT w."IsCycle"
    )
    SELECT "AncestorUUID", "DescendantUUID", "Depth", "IsCycle" FROM "CommentWalk";

    SELECT COUNT(*) INTO v_violations FROM _mj_bf_comment_walk WHERE "IsCycle" OR "Depth" > 32;
    IF v_violations > 0 THEN
        RAISE EXCEPTION 'Hierarchy integrity violation in Committees: Comments backfill: % cycle or depth > 32 edge(s) detected.', v_violations
            USING ERRCODE = 'check_violation';
    END IF;

    DELETE FROM "__mj"."RecordHierarchyClosure"
    WHERE "EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'::uuid
      AND "InheritanceScope" = 'Containment';

    INSERT INTO "__mj"."RecordHierarchyClosure"
        ("EntityID", "AncestorUUID", "DescendantUUID", "AncestorKey", "DescendantKey", "Depth", "InheritanceScope")
    SELECT
        'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'::uuid,
        w."AncestorUUID", w."DescendantUUID",
        lower(w."AncestorUUID"::text), lower(w."DescendantUUID"::text),
        w."Depth", 'Containment'
    FROM _mj_bf_comment_walk AS w
    WHERE NOT w."IsCycle" AND w."Depth" <= 32;

    DROP TABLE IF EXISTS _mj_bf_comment_walk;

    -- 4c. Backfill PrincipalGroupMember from active Memberships
    DELETE FROM "__mj"."PrincipalGroupMember"
    WHERE "SourceEntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6'::uuid
      AND "PrincipalType" = 'Committee';

    INSERT INTO "__mj"."PrincipalGroupMember"
        ("PrincipalType", "PrincipalID", "PrincipalHierarchyEntityID", "PrincipalHierarchyScope",
         "MemberType", "MemberID", "TierLevel", "SourceEntityID", "SourceRecordKey", "IsActive", "ExpiresAt")
    SELECT
        u."PrincipalType", u."PrincipalID",
        (array_agg(u."PrincipalHierarchyEntityID"))[1],
        MAX(u."PrincipalHierarchyScope"),
        u."MemberType", u."MemberID",
        MIN(u."TierLevel")::smallint,
        u."SourceEntityID", u."SourceRecordKey",
        TRUE, NULL::timestamptz
    FROM (
        SELECT
            'Committee'::varchar(50) AS "PrincipalType",
            m."TermID" AS "PrincipalID",
            '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'::uuid AS "PrincipalHierarchyEntityID",
            'Membership'::varchar(30) AS "PrincipalHierarchyScope",
            'User'::varchar(20) AS "MemberType",
            p."LinkedUserID" AS "MemberID",
            (CASE WHEN r."IsOfficer" IS TRUE THEN 1 ELSE 2 END)::smallint AS "TierLevel",
            'F8FADBBE-A323-48FB-8395-3B543729F6E6'::uuid AS "SourceEntityID",
            lower(m."ID"::text) AS "SourceRecordKey"
        FROM __mj_bizappscommittees."Membership" AS m
        INNER JOIN __mj_bizappscommon."Person" AS p ON p."ID" = m."PersonID"
        INNER JOIN __mj_bizappscommittees."Role" AS r ON r."ID" = m."RoleID"
        WHERE m."Status" = 'Active'
          AND p."LinkedUserID" IS NOT NULL
          AND p."LinkedUserID" <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'::uuid

        UNION ALL

        SELECT
            'Committee'::varchar(50),
            sp."ParentID",
            'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid,
            'Membership'::varchar(30),
            'User'::varchar(20),
            p."LinkedUserID",
            (CASE WHEN r."IsOfficer" IS TRUE THEN 1 ELSE 2 END)::smallint,
            'F8FADBBE-A323-48FB-8395-3B543729F6E6'::uuid,
            lower(m."ID"::text)
        FROM __mj_bizappscommittees."Membership" AS m
        INNER JOIN __mj_bizappscommon."Person" AS p ON p."ID" = m."PersonID"
        INNER JOIN __mj_bizappscommittees."Role" AS r ON r."ID" = m."RoleID"
        INNER JOIN __mj_bizappscollaboration."Space" AS sp ON sp."ID" = m."TermID"
        WHERE m."Status" = 'Active'
          AND p."LinkedUserID" IS NOT NULL
          AND p."LinkedUserID" <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'::uuid
          AND sp."ParentID" IS NOT NULL
          AND sp."ParentID" <> m."TermID"
    ) AS u
    GROUP BY u."PrincipalType", u."PrincipalID", u."MemberType", u."MemberID", u."SourceEntityID", u."SourceRecordKey";

    -- 4d. Backfill RecordAccessGrant for Committees & Terms
    DELETE FROM "__mj"."RecordAccessGrant"
    WHERE ("SourceEntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid AND "SourceKind" = 'Owner')
       OR ("SourceEntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid AND "SourceKind" = 'Owner');

    INSERT INTO "__mj"."RecordAccessGrant"
        ("EntityID", "RecordUUID", "RecordKey", "PrincipalType", "PrincipalID",
         "CanRead", "CanUpdate", "CanDelete", "CanShare",
         "MaxVisibilityTier", "InheritUpHierarchy", "PropagatesToLinked",
         "SourceKind", "SourceEntityID", "SourceRecordKey", "ExpiresAt")
    SELECT
        u."EntityID", u."RecordUUID", u."RecordKey", u."PrincipalType", u."PrincipalID",
        BOOL_OR(u."CanRead"), BOOL_OR(u."CanUpdate"), BOOL_OR(u."CanDelete"), BOOL_OR(u."CanShare"),
        MAX(u."MaxVisibilityTier")::smallint,
        BOOL_OR(u."InheritUpHierarchy"), BOOL_OR(u."PropagatesToLinked"),
        u."SourceKind", u."SourceEntityID", u."SourceRecordKey", MAX(u."ExpiresAt")
    FROM (
        SELECT
            'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid AS "EntityID",
            c."ID" AS "RecordUUID", lower(c."ID"::text) AS "RecordKey",
            'Committee'::varchar(50) AS "PrincipalType", c."ID" AS "PrincipalID",
            TRUE AS "CanRead", TRUE AS "CanUpdate", FALSE AS "CanDelete", FALSE AS "CanShare",
            2::smallint AS "MaxVisibilityTier", TRUE AS "InheritUpHierarchy", TRUE AS "PropagatesToLinked",
            'Owner'::varchar(30) AS "SourceKind",
            'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid AS "SourceEntityID",
            lower(c."ID"::text) AS "SourceRecordKey", NULL::timestamptz AS "ExpiresAt"
        FROM __mj_bizappscommittees."Committee" AS c

        UNION ALL

        SELECT
            'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid,
            c."ID", lower(c."ID"::text),
            'Space'::varchar(50), c."ID",
            TRUE, TRUE, FALSE, FALSE,
            2::smallint, TRUE, TRUE,
            'Owner'::varchar(30),
            'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid,
            lower(c."ID"::text), NULL::timestamptz
        FROM __mj_bizappscommittees."Committee" AS c

        UNION ALL

        SELECT
            '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'::uuid,
            c."ID", lower(c."ID"::text),
            'Committee'::varchar(50), c."ID",
            TRUE, TRUE, FALSE, FALSE,
            2::smallint, TRUE, TRUE,
            'Owner'::varchar(30),
            'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid,
            lower(c."ID"::text), NULL::timestamptz
        FROM __mj_bizappscommittees."Committee" AS c

        UNION ALL

        SELECT
            '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
            t."ID", lower(t."ID"::text),
            'Committee'::varchar(50), t."ID",
            TRUE, TRUE, FALSE, FALSE,
            2::smallint, TRUE, TRUE,
            'Owner'::varchar(30),
            '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
            lower(t."ID"::text), NULL::timestamptz
        FROM __mj_bizappscommittees."Term" AS t

        UNION ALL

        SELECT
            '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
            t."ID", lower(t."ID"::text),
            'Space'::varchar(50), t."ID",
            TRUE, TRUE, FALSE, FALSE,
            2::smallint, TRUE, TRUE,
            'Owner'::varchar(30),
            '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
            lower(t."ID"::text), NULL::timestamptz
        FROM __mj_bizappscommittees."Term" AS t

        UNION ALL

        SELECT
            '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'::uuid,
            t."ID", lower(t."ID"::text),
            'Committee'::varchar(50), t."ID",
            TRUE, TRUE, FALSE, FALSE,
            2::smallint, TRUE, TRUE,
            'Owner'::varchar(30),
            '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
            lower(t."ID"::text), NULL::timestamptz
        FROM __mj_bizappscommittees."Term" AS t

        UNION ALL

        SELECT
            '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
            t."ID", lower(t."ID"::text),
            'Committee'::varchar(50), sp."ParentID",
            TRUE, TRUE, FALSE, FALSE,
            2::smallint, TRUE, TRUE,
            'Owner'::varchar(30),
            '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
            lower(t."ID"::text), NULL::timestamptz
        FROM __mj_bizappscommittees."Term" AS t
        INNER JOIN __mj_bizappscollaboration."Space" AS sp ON sp."ID" = t."ID"
        WHERE sp."ParentID" IS NOT NULL AND sp."ParentID" <> t."ID"

        UNION ALL

        SELECT
            '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'::uuid,
            t."ID", lower(t."ID"::text),
            'Committee'::varchar(50), sp."ParentID",
            TRUE, TRUE, FALSE, FALSE,
            2::smallint, TRUE, TRUE,
            'Owner'::varchar(30),
            '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
            lower(t."ID"::text), NULL::timestamptz
        FROM __mj_bizappscommittees."Term" AS t
        INNER JOIN __mj_bizappscollaboration."Space" AS sp ON sp."ID" = t."ID"
        WHERE sp."ParentID" IS NOT NULL AND sp."ParentID" <> t."ID"
    ) AS u
    GROUP BY u."EntityID", u."RecordUUID", u."RecordKey", u."PrincipalType", u."PrincipalID", u."SourceKind", u."SourceEntityID", u."SourceRecordKey";

    -- 4e. Atomic model flip AFTER backfill completes
    UPDATE "__mj"."Entity"
       SET "HasContainmentClosure" = TRUE
     WHERE "ID" IN (
         'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid,
         'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'::uuid
     );

    UPDATE "__mj"."Entity"
       SET "RecordAccessModel" = 'RecordGrant'
     WHERE "ID" IN (
         'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'::uuid,
         '87BEDFA6-F149-4AF2-993C-81BD01169584'::uuid,
         'F8FADBBE-A323-48FB-8395-3B543729F6E6'::uuid,
         '51239E59-38B2-4229-B664-7374F464CF69'::uuid,
         'AAAEE71B-D7CF-4628-BED0-59D43256E46A'::uuid,
         '0EC944F9-F908-4662-87B2-E57077A873FF'::uuid,
         '272BEFB5-727A-4525-B235-775A56B7ACBB'::uuid,
         'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'::uuid
     );
END $$;
