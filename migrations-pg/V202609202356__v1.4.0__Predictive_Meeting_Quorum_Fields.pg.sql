-- @mj-pg-provenance: split-bake v1 source=V202609202356__v1.4.0__Predictive_Meeting_Quorum_Fields.sql source-sha256=086e33d0de51adfd84bcee37d83830857d49e5f3cd04a67539a94b112aa76ce9 mode=baked
-- =============================================================================
-- PostgreSQL counterpart of migrations/V202609202356__v1.4.0__Predictive_Meeting_Quorum_Fields.sql
-- BizAppsCommittees: Add Predictive Meeting Quorum Risk Fields & Layered Views
-- Materialized prediction write-back columns and engineered operational features
-- computed via layered vwMeetings wrapper for Predictive Studio quorum risk.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE SCHEMA IF NOT EXISTS __mj_bizappscommittees;
SET search_path TO __mj_bizappscommittees, public;
SET standard_conforming_strings = on;

---------------------------------------------------------------------------
-- 1. Meeting: Add materialized prediction fields
---------------------------------------------------------------------------
ALTER TABLE __mj_bizappscommittees."Meeting"
    ADD COLUMN IF NOT EXISTS "PredictedQuorumRiskProbability" DECIMAL(5, 4) NULL,
    ADD COLUMN IF NOT EXISTS "PredictedQuorumRiskBand" VARCHAR(20) NULL,
    ADD COLUMN IF NOT EXISTS "PredictedQuorumRiskScoredAt" TIMESTAMPTZ NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conname = 'CK_Meeting_PredictedQuorumRiskBand'
           AND connamespace = '__mj_bizappscommittees'::regnamespace
    ) THEN
        ALTER TABLE __mj_bizappscommittees."Meeting"
            ADD CONSTRAINT "CK_Meeting_PredictedQuorumRiskBand"
                CHECK ("PredictedQuorumRiskBand" IS NULL OR "PredictedQuorumRiskBand" IN ('Low', 'Medium', 'High', 'Critical'));
    END IF;
END $$;

COMMENT ON COLUMN __mj_bizappscommittees."Meeting"."PredictedQuorumRiskProbability"
    IS 'Predicted probability (0.0000 to 1.0000) that this committee meeting will fail to achieve a quorum of voting members.';
COMMENT ON COLUMN __mj_bizappscommittees."Meeting"."PredictedQuorumRiskBand"
    IS 'Operational quorum risk band classifying quorum risk: Low (<40%), Medium (40-70%), High (>70%), or Critical.';
COMMENT ON COLUMN __mj_bizappscommittees."Meeting"."PredictedQuorumRiskScoredAt"
    IS 'Timestamp when this meeting was last scored by the predictive quorum risk model.';

---------------------------------------------------------------------------
-- 2. Layered Views: vwMeetingsGenerated & vwMeetings
---------------------------------------------------------------------------
UPDATE ${mjSchema}."Entity"
   SET "BaseViewGenerated" = FALSE,
       "GeneratedBaseViewName" = 'vwMeetingsGenerated'
 WHERE "Name" = 'Committees: Meetings'
   AND ("BaseViewGenerated" <> FALSE
        OR "GeneratedBaseViewName" IS NULL
        OR "GeneratedBaseViewName" <> 'vwMeetingsGenerated');

-- spCreateMeeting and spUpdateMeeting return vwMeetings rows; CASCADE drops them so
-- the native PG CodeGen section below recreates them against the updated view.
DROP VIEW IF EXISTS __mj_bizappscommittees."vwMeetings" CASCADE;
DROP VIEW IF EXISTS __mj_bizappscommittees."vwMeetingsGenerated";

CREATE VIEW __mj_bizappscommittees."vwMeetingsGenerated"
AS
SELECT
    m.*,
    mjBizAppsCommitteesCommittee_CommitteeID."Name" AS "Committee",
    mjBizAppsCommitteesVideoProvider_VideoProviderID."Name" AS "VideoProvider_Virtual"
FROM
    __mj_bizappscommittees."Meeting" AS m
INNER JOIN
    __mj_bizappscommittees."Committee" AS mjBizAppsCommitteesCommittee_CommitteeID
  ON
    m."CommitteeID" = mjBizAppsCommitteesCommittee_CommitteeID."ID"
LEFT OUTER JOIN
    __mj_bizappscommittees."VideoProvider" AS mjBizAppsCommitteesVideoProvider_VideoProviderID
  ON
    m."VideoProviderID" = mjBizAppsCommitteesVideoProvider_VideoProviderID."ID";

CREATE VIEW __mj_bizappscommittees."vwMeetings"
AS
SELECT
    g.*,
    CASE
        WHEN g."EndDateTime" IS NOT NULL
        THEN FLOOR(EXTRACT(EPOCH FROM (g."EndDateTime" - g."StartDateTime")) / 60)::INTEGER
        ELSE NULL
    END AS "MeetingDurationMinutes",
    ((g."StartDateTime" AT TIME ZONE 'UTC')::date - (NOW() AT TIME ZONE 'UTC')::date)::INTEGER AS "DaysUntilMeeting",
    CASE WHEN g."LocationType" = 'Virtual' THEN 1 ELSE 0 END AS "IsVirtualFlag",
    CASE WHEN g."LocationType" = 'Hybrid' THEN 1 ELSE 0 END AS "IsHybridFlag",
    CASE WHEN g."LocationType" = 'InPerson' THEN 1 ELSE 0 END AS "IsInPersonFlag",
    CASE WHEN g."VideoProviderID" IS NOT NULL OR g."VideoJoinURL" IS NOT NULL THEN 1 ELSE 0 END AS "HasVideoLink",
    COALESCE(ag."AgendaItemCount", 0) AS "AgendaItemCount",
    COALESCE(att."TotalAttendees", 0) AS "TotalAttendees",
    COALESCE(att."ExpectedAttendees", 0) AS "ExpectedAttendees",
    COALESCE(att."PresentAttendees", 0) AS "PresentAttendees",
    COALESCE(att."AbsentAttendees", 0) AS "AbsentAttendees",
    CASE
        WHEN g."Status" = 'Cancelled' THEN 1
        WHEN g."Status" = 'Completed' AND COALESCE(att."PresentAttendees", 0) < 3 THEN 1
        WHEN g."Status" = 'Completed' AND COALESCE(att."PresentAttendees", 0) >= 3 THEN 0
        ELSE NULL
    END AS "QuorumRiskOutcome"
FROM
    __mj_bizappscommittees."vwMeetingsGenerated" AS g
LEFT OUTER JOIN (
    SELECT "MeetingID", COUNT(*)::INTEGER AS "AgendaItemCount"
    FROM __mj_bizappscommittees."AgendaItem"
    GROUP BY "MeetingID"
) AS ag ON ag."MeetingID" = g."ID"
LEFT OUTER JOIN (
    SELECT "MeetingID",
           COUNT(*)::INTEGER AS "TotalAttendees",
           SUM(CASE WHEN "AttendanceStatus" = 'Expected' THEN 1 ELSE 0 END)::INTEGER AS "ExpectedAttendees",
           SUM(CASE WHEN "AttendanceStatus" = 'Present' THEN 1 ELSE 0 END)::INTEGER AS "PresentAttendees",
           SUM(CASE WHEN "AttendanceStatus" = 'Absent' THEN 1 ELSE 0 END)::INTEGER AS "AbsentAttendees"
    FROM __mj_bizappscommittees."Attendance"
    GROUP BY "MeetingID"
) AS att ON att."MeetingID" = g."ID";

GRANT SELECT ON __mj_bizappscommittees."vwMeetingsGenerated" TO "cdp_UI", "cdp_Developer", "cdp_Integration";
GRANT SELECT ON __mj_bizappscommittees."vwMeetings" TO "cdp_UI", "cdp_Developer", "cdp_Integration";

---------------------------------------------------------------------------
-- 3. EntityField metadata
---------------------------------------------------------------------------
DO $$
DECLARE
    v_meeting_entity_id UUID;
    v_next_seq INTEGER;
    v_rec RECORD;
BEGIN
    SELECT "ID" INTO v_meeting_entity_id
      FROM ${mjSchema}."Entity"
     WHERE "Name" = 'Committees: Meetings';

    IF v_meeting_entity_id IS NULL THEN
        RAISE EXCEPTION 'Entity not registered: Committees: Meetings';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityField" WHERE "ID" = 'c1a02e75-4c6e-49b0-96f3-79d1a8e26071' OR ("EntityID" = v_meeting_entity_id AND "Name" = 'PredictedQuorumRiskProbability')) THEN
        INSERT INTO ${mjSchema}."EntityField" (
            "ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale",
            "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed",
            "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView",
            "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt"
        ) VALUES (
            'c1a02e75-4c6e-49b0-96f3-79d1a8e26071', v_meeting_entity_id,
            (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM ${mjSchema}."EntityField" WHERE "EntityID" = v_meeting_entity_id),
            'PredictedQuorumRiskProbability', 'Predicted Quorum Risk Probability',
            'Predicted probability (0.0000 to 1.0000) that this committee meeting will fail to achieve a quorum of voting members.',
            'decimal', 5, 5, 4, TRUE, NULL, FALSE, TRUE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW()
        );
    END IF;

    IF NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityField" WHERE "ID" = 'c1a02e75-4c6e-49b0-96f3-79d1a8e26072' OR ("EntityID" = v_meeting_entity_id AND "Name" = 'PredictedQuorumRiskBand')) THEN
        INSERT INTO ${mjSchema}."EntityField" (
            "ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale",
            "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed",
            "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView",
            "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt"
        ) VALUES (
            'c1a02e75-4c6e-49b0-96f3-79d1a8e26072', v_meeting_entity_id,
            (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM ${mjSchema}."EntityField" WHERE "EntityID" = v_meeting_entity_id),
            'PredictedQuorumRiskBand', 'Predicted Quorum Risk Band',
            'Operational quorum risk band classifying quorum risk: Low (<40%), Medium (40-70%), High (>70%), or Critical.',
            'nvarchar', 40, 0, 0, TRUE, NULL, FALSE, TRUE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW()
        );
    END IF;

    IF NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityField" WHERE "ID" = 'c1a02e75-4c6e-49b0-96f3-79d1a8e26073' OR ("EntityID" = v_meeting_entity_id AND "Name" = 'PredictedQuorumRiskScoredAt')) THEN
        INSERT INTO ${mjSchema}."EntityField" (
            "ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale",
            "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed",
            "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView",
            "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt"
        ) VALUES (
            'c1a02e75-4c6e-49b0-96f3-79d1a8e26073', v_meeting_entity_id,
            (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM ${mjSchema}."EntityField" WHERE "EntityID" = v_meeting_entity_id),
            'PredictedQuorumRiskScoredAt', 'Predicted Quorum Risk Scored At',
            'Timestamp when this meeting was last scored by the predictive quorum risk model.',
            'datetimeoffset', 10, 34, 7, TRUE, NULL, FALSE, TRUE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW()
        );
    END IF;

    -- Virtual engineered features
    FOR v_rec IN
        SELECT * FROM (VALUES
            ('AbsentAttendees', 'Absent Attendees', 'int', 4, 10, 0, 'Count of participants marked absent from this meeting.'),
            ('AgendaItemCount', 'Agenda Item Count', 'int', 4, 10, 0, 'Total number of agenda items scheduled for this meeting.'),
            ('DaysUntilMeeting', 'Days Until Meeting', 'int', 4, 10, 0, 'Days remaining until scheduled meeting start date.'),
            ('ExpectedAttendees', 'Expected Attendees', 'int', 4, 10, 0, 'Count of participants expected to attend this meeting.'),
            ('HasVideoLink', 'Has Video Link', 'int', 4, 10, 0, 'Flag indicating whether meeting has video conferencing configured.'),
            ('IsHybridFlag', 'Is Hybrid Flag', 'int', 4, 10, 0, 'Flag indicating whether meeting location type is Hybrid.'),
            ('IsInPersonFlag', 'Is In-Person Flag', 'int', 4, 10, 0, 'Flag indicating whether meeting location type is InPerson.'),
            ('IsVirtualFlag', 'Is Virtual Flag', 'int', 4, 10, 0, 'Flag indicating whether meeting location type is Virtual.'),
            ('MeetingDurationMinutes', 'Meeting Duration Minutes', 'int', 4, 10, 0, 'Duration of scheduled meeting in minutes.'),
            ('PresentAttendees', 'Present Attendees', 'int', 4, 10, 0, 'Count of participants verified present at this meeting.'),
            ('QuorumRiskOutcome', 'Quorum Risk Outcome', 'int', 4, 10, 0, 'Binary outcome: 1 if meeting lacked quorum or was cancelled, 0 if quorum was achieved, NULL if upcoming/in-flight.'),
            ('TotalAttendees', 'Total Attendees', 'int', 4, 10, 0, 'Total participant records configured for this meeting.')
        ) AS t("Name", "DisplayName", "Type", "Length", "Precision", "Scale", "Description")
    LOOP
        IF NOT EXISTS (SELECT 1 FROM ${mjSchema}."EntityField" WHERE "EntityID" = v_meeting_entity_id AND "Name" = v_rec."Name") THEN
            SELECT COALESCE(MAX("Sequence"), 0) + 1 INTO v_next_seq
              FROM ${mjSchema}."EntityField"
             WHERE "EntityID" = v_meeting_entity_id;

            INSERT INTO ${mjSchema}."EntityField" (
                "ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale",
                "AllowsNull", "DefaultInView", "IsVirtual", "AllowUpdateAPI", "Status"
            ) VALUES (
                gen_random_uuid(), v_meeting_entity_id, v_next_seq,
                v_rec."Name", v_rec."DisplayName", v_rec."Description",
                v_rec."Type", v_rec."Length", v_rec."Precision", v_rec."Scale",
                TRUE, FALSE, TRUE, FALSE, 'Active'
            );
        END IF;
    END LOOP;
END $$;

-- ===================== CodeGen (native PG, baked) =====================

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Meetings
-- Item: Index for Foreign Keys
-- ============================================================
CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_meeting_committee_id"
    ON "__mj_bizappscommittees"."Meeting" ("CommitteeID");

CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_meeting_video_provider_id"
    ON "__mj_bizappscommittees"."Meeting" ("VideoProviderID");

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Meetings
-- Item: vwMeetingsGenerated
-- ============================================================

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Committees: Meetings
-----               SCHEMA:      __mj_bizappscommittees
-----               BASE TABLE:  Meeting
-----               PRIMARY KEY: ID
------------------------------------------------------------
DO $vw_regen$
DECLARE
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW "__mj_bizappscommittees"."vwMeetingsGenerated"
AS
SELECT
    m.*,
    mjBizAppsCommitteesCommittee_CommitteeID."Name" AS "Committee",
    mjBizAppsCommitteesVideoProvider_VideoProviderID."Name" AS "VideoProvider_Virtual"
FROM
    "__mj_bizappscommittees"."Meeting" AS m
INNER JOIN
    "__mj_bizappscommittees"."Committee" AS mjBizAppsCommitteesCommittee_CommitteeID
  ON
    "m"."CommitteeID" = mjBizAppsCommitteesCommittee_CommitteeID."ID"
LEFT OUTER JOIN
    "__mj_bizappscommittees"."VideoProvider" AS mjBizAppsCommitteesVideoProvider_VideoProviderID
  ON
    "m"."VideoProviderID" = mjBizAppsCommitteesVideoProvider_VideoProviderID."ID"
$vsql$;
  rec RECORD;
BEGIN
  EXECUTE vsql;
EXCEPTION WHEN invalid_table_definition THEN
  -- 42P16: column rename/reorder/type change. CREATE OR REPLACE can't handle
  -- non-additive shape changes — must DROP CASCADE + recreate. CASCADE drops
  -- every dependent view (anything that JOINs this view in its body), so we
  -- capture each dependent's definition + grants BEFORE the drop and replay
  -- them afterward (best-effort). Without this, on a fresh-DB replay where
  -- one entity's wrapper triggers (e.g. vwAIModelTypes shape changed since
  -- baseline V202605021056), CASCADE wipes downstream views (vwAIModels)
  -- that the wrapper for this entity doesn't know how to recreate, and
  -- those views stay permanently missing.
  CREATE TEMP TABLE IF NOT EXISTS _vw_regen_deps (
    schema_name TEXT,
    view_name   TEXT,
    relkind     CHAR(1),
    definition  TEXT,
    grants_sql  TEXT,
    depth       INT
  ) ON COMMIT DROP;
  DELETE FROM _vw_regen_deps;

  -- Every view that DROP ... CASCADE removes: direct dependents AND theirs, transitively.
  -- Capturing only direct dependents restored vwTestRuns after a vwTestSuiteRuns regen but
  -- not vwConversations / vwConversationDetails, which select from vwTestRuns — they and their
  -- CRUD functions stayed permanently missing. depth is the LONGEST path from the target, so
  -- replaying in depth order always recreates a view after every view it reads.
  CREATE TEMP TABLE IF NOT EXISTS _vw_regen_dep_oids (
    view_oid OID,
    depth    INT
  ) ON COMMIT DROP;
  DELETE FROM _vw_regen_dep_oids;
  INSERT INTO _vw_regen_dep_oids (view_oid, depth)
  WITH RECURSIVE deps(view_oid, depth) AS (
      SELECT DISTINCT dc.oid, 1
      FROM pg_depend d
      JOIN pg_rewrite r ON r.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
      JOIN pg_class dc ON dc.oid = r.ev_class AND dc.relkind IN ('v', 'm')
      JOIN pg_class tc ON tc.oid = d.refobjid
      JOIN pg_namespace tn ON tn.oid = tc.relnamespace
      WHERE tn.nspname = '__mj_bizappscommittees'
        AND tc.relname = 'vwMeetingsGenerated'
        AND tc.relkind IN ('v', 'm')
        AND dc.oid <> tc.oid
    UNION
      SELECT dc.oid, deps.depth + 1
      FROM deps
      JOIN pg_depend d ON d.refobjid = deps.view_oid
      JOIN pg_rewrite r ON r.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
      JOIN pg_class dc ON dc.oid = r.ev_class AND dc.relkind IN ('v', 'm')
      WHERE dc.oid <> deps.view_oid
        AND deps.depth < 50
  )
  SELECT view_oid, MAX(depth) FROM deps GROUP BY view_oid;

  -- Capture dependent FUNCTIONS too. CASCADE drops every function with
  -- RETURNS SETOF <view> (the codegen-emitted spCreate/spUpdate/spDelete
  -- pattern) when the target view is dropped. Without restoring them,
  -- post-codegen CRUD validation reports those routines as missing —
  -- e.g. "MJ: Recommendation Items → missing create routine
  -- spCreateRecommendationItem" — even though the next codegen pass
  -- emits them. The restored definitions are pg_get_functiondef() output
  -- which is a complete CREATE OR REPLACE FUNCTION statement plus a
  -- trailing semicolon; replaying them verbatim recreates the function
  -- with its original body, parameter list, and return type.
  CREATE TEMP TABLE IF NOT EXISTS _vw_regen_fn_deps (
    schema_name TEXT,
    fn_name     TEXT,
    fn_oid      OID,
    definition  TEXT
  ) ON COMMIT DROP;
  DELETE FROM _vw_regen_fn_deps;

  -- Capture dependents. NOTES on the grants_sql build:
  --   - Resolve role name via pg_get_userbyid(oid) — returns the bare,
  --     unquoted role name (or 'unknown (OID=N)' if the oid no longer
  --     exists). pg_get_userbyid is a public catalog function available to
  --     every database user, including unprivileged accounts on managed
  --     PostgreSQL services (Amazon RDS, Azure Database for PostgreSQL,
  --     Cloud SQL) where pg_authid is restricted to the rds_superuser /
  --     azure_pg_admin / cloudsqlsuperuser group. Earlier revisions joined
  --     to pg_authid which works on self-hosted PG but fails with
  --     "permission denied for table pg_authid" on managed services.
  --   - The earlier (broken) approach cast (aclexplode).grantee::regrole::text
  --     which RETURNS the role name pre-quoted when it contains uppercase
  --     (e.g. cdp_Developer comes back already wrapped); calling quote_ident
  --     on the already-quoted string double-wrapped and the GRANT failed at
  --     replay with "role does not exist". Using
  --     pg_get_userbyid returns a bare name and lets quote_ident wrap it
  --     correctly exactly once.
  --   - PUBLIC is grantee oid 0; pg_get_userbyid(0) returns 'unknown
  --     (OID=0)' so handle the PUBLIC case explicitly and use it as the
  --     literal 'PUBLIC' rather than quote_ident on the synthetic name.
  INSERT INTO _vw_regen_deps (schema_name, view_name, relkind, definition, grants_sql, depth)
  SELECT
      dn.nspname,
      dc.relname,
      dc.relkind,
      pg_get_viewdef(dc.oid),
      (SELECT string_agg(
          'GRANT ' || g.privilege || ' ON ' || quote_ident(dn.nspname) || '.' || quote_ident(dc.relname) ||
          ' TO ' || (CASE WHEN g.grantee_oid = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee_oid)) END) || ';',
          E'
')
       FROM (
           SELECT (aclexplode(dc.relacl)).grantee AS grantee_oid,
                  (aclexplode(dc.relacl)).privilege_type AS privilege
       ) g
       WHERE g.privilege IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER')),
      o.depth
  FROM _vw_regen_dep_oids o
  JOIN pg_class dc ON dc.oid = o.view_oid
  JOIN pg_namespace dn ON dn.oid = dc.relnamespace;

  -- Capture dependent functions. Two paths matter on PG:
  --   1. Functions whose RETURN type references the view (RETURNS SETOF
  --      <view>) — pg_depend records this as type=pg_type → pg_class.
  --   2. Functions whose body references the view (used by sql functions
  --      and by some plpgsql edge cases) — pg_depend records this as
  --      pg_proc → pg_class.
  -- pg_get_functiondef returns a complete CREATE OR REPLACE FUNCTION
  -- statement that we replay verbatim. We DO include RETURNS-only
  -- references because that's the dominant codegen pattern (sp* CRUD
  -- functions all RETURNS SETOF the matching vwX).
  -- The set is the target view plus every view captured above, because CASCADE drops the
  -- functions of each of them, not only the target's.
  INSERT INTO _vw_regen_fn_deps (schema_name, fn_name, fn_oid, definition)
  SELECT DISTINCT
      pn.nspname,
      pp.proname,
      pp.oid,
      pg_get_functiondef(pp.oid)
  FROM pg_proc pp
  JOIN pg_namespace pn ON pn.oid = pp.pronamespace
  WHERE pp.prokind IN ('f', 'p')
    AND EXISTS (
      SELECT 1
      FROM pg_class c
      WHERE (c.oid IN (SELECT view_oid FROM _vw_regen_dep_oids)
             OR c.oid = (SELECT tc.oid FROM pg_class tc
                         JOIN pg_namespace tn ON tn.oid = tc.relnamespace
                         WHERE tn.nspname = '__mj_bizappscommittees'
                           AND tc.relname = 'vwMeetingsGenerated'
                           AND tc.relkind IN ('v', 'm')))
        AND (pp.prorettype = c.reltype
             OR EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass
                          AND d.objid = pp.oid
                          AND d.refobjid = c.oid))
  );

  DROP VIEW IF EXISTS "__mj_bizappscommittees"."vwMeetingsGenerated" CASCADE;
  EXECUTE vsql;

  -- Replay captured dependents. Best-effort: log + continue on failure.
  -- IMPORTANT: the CREATE VIEW and the GRANTs run in SEPARATE inner BEGIN
  -- blocks. PL/pgSQL's BEGIN ... EXCEPTION creates an implicit savepoint
  -- and rolls back EVERY statement in the block on any exception. If we
  -- combined CREATE+GRANT in one block and a GRANT failed (e.g. role not
  -- present in target environment), the just-recreated VIEW would also
  -- get rolled back and stay missing — the exact failure mode this
  -- wrapper exists to prevent.
  FOR rec IN SELECT schema_name, view_name, relkind, definition, grants_sql FROM _vw_regen_deps ORDER BY depth, view_name LOOP
    BEGIN
      IF rec.relkind = 'm' THEN
        EXECUTE 'CREATE MATERIALIZED VIEW ' || quote_ident(rec.schema_name) || '.' || quote_ident(rec.view_name) || ' AS ' || rec.definition;
      ELSE
        EXECUTE 'CREATE VIEW ' || quote_ident(rec.schema_name) || '.' || quote_ident(rec.view_name) || ' AS ' || rec.definition;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'Best-effort restore skipped dependent %.%: %', rec.schema_name, rec.view_name, SQLERRM;
    END;

    IF rec.grants_sql IS NOT NULL THEN
      BEGIN
        EXECUTE rec.grants_sql;
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'Best-effort grant restore skipped %.%: %', rec.schema_name, rec.view_name, SQLERRM;
      END;
    END IF;
  END LOOP;

  -- Replay captured dependent functions AFTER all dependent views are
  -- restored — most codegen-emitted sp* functions reference both the
  -- target view AND the dependent views in their bodies/return types.
  -- Wrapped per-function in its own savepoint so a single failure
  -- doesn't poison subsequent restores or the just-recreated target.
  FOR rec IN SELECT schema_name, fn_name, definition FROM _vw_regen_fn_deps LOOP
    BEGIN
      EXECUTE rec.definition;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'Best-effort restore skipped dependent function %.%: %', rec.schema_name, rec.fn_name, SQLERRM;
    END;
  END LOOP;

  DROP TABLE _vw_regen_deps;
  DROP TABLE _vw_regen_dep_oids;
  DROP TABLE _vw_regen_fn_deps;
END $vw_regen$;

DO $if_view_exists$
BEGIN
  IF to_regclass('"__mj_bizappscommittees"."vwMeetings"') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT ON "__mj_bizappscommittees"."vwMeetings" TO "cdp_UI";
GRANT SELECT ON "__mj_bizappscommittees"."vwMeetings" TO "cdp_Developer";
GRANT SELECT ON "__mj_bizappscommittees"."vwMeetings" TO "cdp_Integration";';
  END IF;
END
$if_view_exists$;


DO $if_view_exists$
BEGIN
  IF to_regclass('"__mj_bizappscommittees"."vwMeetings"') IS NOT NULL THEN
    EXECUTE 'SELECT ${mjSchema}."spRebindLayeredOuterView"(''__mj_bizappscommittees'', ''vwMeetings'', ''vwMeetingsGenerated'');';
  END IF;
END
$if_view_exists$;


-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Meetings
-- Item: Permissions for vwMeetings
-- ============================================================
DO $if_view_exists$
BEGIN
  IF to_regclass('"__mj_bizappscommittees"."vwMeetings"') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT ON "__mj_bizappscommittees"."vwMeetings" TO "cdp_UI";
GRANT SELECT ON "__mj_bizappscommittees"."vwMeetings" TO "cdp_Developer";
GRANT SELECT ON "__mj_bizappscommittees"."vwMeetings" TO "cdp_Integration";';
  END IF;
END
$if_view_exists$;


-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Meetings
-- Item: spCreateMeeting
-- ============================================================

------------------------------------------------------------
----- CREATE FUNCTION FOR Meeting
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spCreateMeeting'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spCreateMeeting"(
    p_id UUID DEFAULT NULL,
    p_committeeid UUID DEFAULT NULL,
    p_name varchar(255) DEFAULT NULL,
    p_description_clear boolean DEFAULT false,
    p_description TEXT DEFAULT NULL,
    p_startdatetime TIMESTAMPTZ DEFAULT NULL,
    p_enddatetime_clear boolean DEFAULT false,
    p_enddatetime TIMESTAMPTZ DEFAULT NULL,
    p_timezone varchar(50) DEFAULT NULL,
    p_locationtype varchar(50) DEFAULT NULL,
    p_locationtext_clear boolean DEFAULT false,
    p_locationtext varchar(500) DEFAULT NULL,
    p_videoprovider_clear boolean DEFAULT false,
    p_videoprovider varchar(50) DEFAULT NULL,
    p_videoproviderid_clear boolean DEFAULT false,
    p_videoproviderid UUID DEFAULT NULL,
    p_videomeetingid_clear boolean DEFAULT false,
    p_videomeetingid varchar(255) DEFAULT NULL,
    p_videojoinurl_clear boolean DEFAULT false,
    p_videojoinurl varchar(1000) DEFAULT NULL,
    p_videorecordingurl_clear boolean DEFAULT false,
    p_videorecordingurl varchar(1000) DEFAULT NULL,
    p_transcripturl_clear boolean DEFAULT false,
    p_transcripturl varchar(1000) DEFAULT NULL,
    p_status varchar(50) DEFAULT NULL,
    p_calendareventid_clear boolean DEFAULT false,
    p_calendareventid varchar(255) DEFAULT NULL,
    p_predictedquorumriskprobability_clear boolean DEFAULT false,
    p_predictedquorumriskprobability decimal(5, 4) DEFAULT NULL,
    p_predictedquorumriskband_clear boolean DEFAULT false,
    p_predictedquorumriskband varchar(20) DEFAULT NULL,
    p_predictedquorumriskscoredat_clear boolean DEFAULT false,
    p_predictedquorumriskscoredat TIMESTAMPTZ DEFAULT NULL
) RETURNS SETOF "__mj_bizappscommittees"."vwMeetings" AS $$
DECLARE
    v_new_id UUID;
BEGIN
    v_new_id := COALESCE(p_id, gen_random_uuid());
    INSERT INTO "__mj_bizappscommittees"."Meeting"
        (
            "ID",
            "CommitteeID",
                "Name",
                "Description",
                "StartDateTime",
                "EndDateTime",
                "TimeZone",
                "LocationType",
                "LocationText",
                "VideoProvider",
                "VideoProviderID",
                "VideoMeetingID",
                "VideoJoinURL",
                "VideoRecordingURL",
                "TranscriptURL",
                "Status",
                "CalendarEventID",
                "PredictedQuorumRiskProbability",
                "PredictedQuorumRiskBand",
                "PredictedQuorumRiskScoredAt"
        )
    VALUES
        (
            v_new_id,
            p_committeeid,
                p_name,
                CASE WHEN p_description_clear = true THEN NULL ELSE COALESCE(p_description, NULL) END,
                p_startdatetime,
                CASE WHEN p_enddatetime_clear = true THEN NULL ELSE COALESCE(p_enddatetime, NULL) END,
                COALESCE(p_timezone, 'America/New_York'),
                COALESCE(p_locationtype, 'Virtual'),
                CASE WHEN p_locationtext_clear = true THEN NULL ELSE COALESCE(p_locationtext, NULL) END,
                CASE WHEN p_videoprovider_clear = true THEN NULL ELSE COALESCE(p_videoprovider, NULL) END,
                CASE WHEN p_videoproviderid_clear = true THEN NULL ELSE COALESCE(p_videoproviderid, NULL) END,
                CASE WHEN p_videomeetingid_clear = true THEN NULL ELSE COALESCE(p_videomeetingid, NULL) END,
                CASE WHEN p_videojoinurl_clear = true THEN NULL ELSE COALESCE(p_videojoinurl, NULL) END,
                CASE WHEN p_videorecordingurl_clear = true THEN NULL ELSE COALESCE(p_videorecordingurl, NULL) END,
                CASE WHEN p_transcripturl_clear = true THEN NULL ELSE COALESCE(p_transcripturl, NULL) END,
                COALESCE(p_status, 'Scheduled'),
                CASE WHEN p_calendareventid_clear = true THEN NULL ELSE COALESCE(p_calendareventid, NULL) END,
                CASE WHEN p_predictedquorumriskprobability_clear = true THEN NULL ELSE COALESCE(p_predictedquorumriskprobability, NULL) END,
                CASE WHEN p_predictedquorumriskband_clear = true THEN NULL ELSE COALESCE(p_predictedquorumriskband, NULL) END,
                CASE WHEN p_predictedquorumriskscoredat_clear = true THEN NULL ELSE COALESCE(p_predictedquorumriskscoredat, NULL) END
        )
    ;

    RETURN QUERY
    SELECT * FROM "__mj_bizappscommittees"."vwMeetings"
    WHERE "ID" = v_new_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spCreateMeeting" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spCreateMeeting" TO "cdp_Integration";


-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Meetings
-- Item: spUpdateMeeting
-- ============================================================

------------------------------------------------------------
----- UPDATE FUNCTION FOR Meeting
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spUpdateMeeting'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spUpdateMeeting"(
    p_id UUID,
    p_committeeid UUID DEFAULT NULL,
    p_name varchar(255) DEFAULT NULL,
    p_description_clear boolean DEFAULT false,
    p_description TEXT DEFAULT NULL,
    p_startdatetime TIMESTAMPTZ DEFAULT NULL,
    p_enddatetime_clear boolean DEFAULT false,
    p_enddatetime TIMESTAMPTZ DEFAULT NULL,
    p_timezone varchar(50) DEFAULT NULL,
    p_locationtype varchar(50) DEFAULT NULL,
    p_locationtext_clear boolean DEFAULT false,
    p_locationtext varchar(500) DEFAULT NULL,
    p_videoprovider_clear boolean DEFAULT false,
    p_videoprovider varchar(50) DEFAULT NULL,
    p_videoproviderid_clear boolean DEFAULT false,
    p_videoproviderid UUID DEFAULT NULL,
    p_videomeetingid_clear boolean DEFAULT false,
    p_videomeetingid varchar(255) DEFAULT NULL,
    p_videojoinurl_clear boolean DEFAULT false,
    p_videojoinurl varchar(1000) DEFAULT NULL,
    p_videorecordingurl_clear boolean DEFAULT false,
    p_videorecordingurl varchar(1000) DEFAULT NULL,
    p_transcripturl_clear boolean DEFAULT false,
    p_transcripturl varchar(1000) DEFAULT NULL,
    p_status varchar(50) DEFAULT NULL,
    p_calendareventid_clear boolean DEFAULT false,
    p_calendareventid varchar(255) DEFAULT NULL,
    p_predictedquorumriskprobability_clear boolean DEFAULT false,
    p_predictedquorumriskprobability decimal(5, 4) DEFAULT NULL,
    p_predictedquorumriskband_clear boolean DEFAULT false,
    p_predictedquorumriskband varchar(20) DEFAULT NULL,
    p_predictedquorumriskscoredat_clear boolean DEFAULT false,
    p_predictedquorumriskscoredat TIMESTAMPTZ DEFAULT NULL
) RETURNS SETOF "__mj_bizappscommittees"."vwMeetings" AS $$
DECLARE
    v_updated_count INTEGER;
BEGIN
    UPDATE "__mj_bizappscommittees"."Meeting"
    SET
        "CommitteeID" = COALESCE(p_committeeid, "CommitteeID"),
        "Name" = COALESCE(p_name, "Name"),
        "Description" = CASE WHEN p_description_clear = true THEN NULL ELSE COALESCE(p_description, "Description") END,
        "StartDateTime" = COALESCE(p_startdatetime, "StartDateTime"),
        "EndDateTime" = CASE WHEN p_enddatetime_clear = true THEN NULL ELSE COALESCE(p_enddatetime, "EndDateTime") END,
        "TimeZone" = COALESCE(p_timezone, "TimeZone"),
        "LocationType" = COALESCE(p_locationtype, "LocationType"),
        "LocationText" = CASE WHEN p_locationtext_clear = true THEN NULL ELSE COALESCE(p_locationtext, "LocationText") END,
        "VideoProvider" = CASE WHEN p_videoprovider_clear = true THEN NULL ELSE COALESCE(p_videoprovider, "VideoProvider") END,
        "VideoProviderID" = CASE WHEN p_videoproviderid_clear = true THEN NULL ELSE COALESCE(p_videoproviderid, "VideoProviderID") END,
        "VideoMeetingID" = CASE WHEN p_videomeetingid_clear = true THEN NULL ELSE COALESCE(p_videomeetingid, "VideoMeetingID") END,
        "VideoJoinURL" = CASE WHEN p_videojoinurl_clear = true THEN NULL ELSE COALESCE(p_videojoinurl, "VideoJoinURL") END,
        "VideoRecordingURL" = CASE WHEN p_videorecordingurl_clear = true THEN NULL ELSE COALESCE(p_videorecordingurl, "VideoRecordingURL") END,
        "TranscriptURL" = CASE WHEN p_transcripturl_clear = true THEN NULL ELSE COALESCE(p_transcripturl, "TranscriptURL") END,
        "Status" = COALESCE(p_status, "Status"),
        "CalendarEventID" = CASE WHEN p_calendareventid_clear = true THEN NULL ELSE COALESCE(p_calendareventid, "CalendarEventID") END,
        "PredictedQuorumRiskProbability" = CASE WHEN p_predictedquorumriskprobability_clear = true THEN NULL ELSE COALESCE(p_predictedquorumriskprobability, "PredictedQuorumRiskProbability") END,
        "PredictedQuorumRiskBand" = CASE WHEN p_predictedquorumriskband_clear = true THEN NULL ELSE COALESCE(p_predictedquorumriskband, "PredictedQuorumRiskBand") END,
        "PredictedQuorumRiskScoredAt" = CASE WHEN p_predictedquorumriskscoredat_clear = true THEN NULL ELSE COALESCE(p_predictedquorumriskscoredat, "PredictedQuorumRiskScoredAt") END
    WHERE
        "ID" = p_id;

    GET DIAGNOSTICS v_updated_count = ROW_COUNT;

    IF v_updated_count = 0 THEN
        -- Nothing was updated, return empty result set
        RETURN;
    END IF;

    -- Return the updated record from the base view
    RETURN QUERY
    SELECT * FROM "__mj_bizappscommittees"."vwMeetings"
    WHERE "ID" = p_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spUpdateMeeting" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spUpdateMeeting" TO "cdp_Integration";


------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the Meeting table
------------------------------------------------------------
CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."fn_trg_update_meeting"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" := NOW() AT TIME ZONE 'UTC';
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_update_meeting" ON "__mj_bizappscommittees"."Meeting";

CREATE TRIGGER "trg_update_meeting"
BEFORE UPDATE ON "__mj_bizappscommittees"."Meeting"
FOR EACH ROW
EXECUTE FUNCTION "__mj_bizappscommittees"."fn_trg_update_meeting"();



-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Meetings
-- Item: spDeleteMeeting
-- ============================================================

------------------------------------------------------------
----- DELETE FUNCTION FOR Meeting
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spDeleteMeeting'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spDeleteMeeting"(
    p_id UUID
) RETURNS TABLE("ID" UUID) AS $$
#variable_conflict use_column
DECLARE
    v_affected_count INTEGER;
BEGIN

    DELETE FROM "__mj_bizappscommittees"."Meeting"
    WHERE "ID" = p_id;

    GET DIAGNOSTICS v_affected_count = ROW_COUNT;

    IF v_affected_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "ID";
    ELSE
        RETURN QUERY SELECT p_id AS "ID";
    END IF;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spDeleteMeeting" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spDeleteMeeting" TO "cdp_Integration";
