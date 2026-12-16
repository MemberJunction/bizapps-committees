-- @mj-pg-provenance: split-bake v1 source=V202611281200__v6.3.x__Committees_On_Collaboration_Tasks_And_Voting.sql source-sha256=58e8e0d72371cf35432e9ef8058d7b310c8e65fab99f72d84d9ee66af2438551 mode=needs-hand-rebaked
-- ============================================================================
-- MemberJunction PostgreSQL Migration — V202611281200__v6.3.x__Committees_On_Collaboration_Tasks_And_Voting.sql
-- Split-and-regenerate with INLINE NATIVE CodeGen baking: hand-written DDL transpiled
-- (AST dialect), metadata DML inline, and CodeGen objects (views/sprocs/triggers/grants)
-- baked natively from `mj codegen`. Applies standalone via `mj migrate` — no deploy codegen.
-- ============================================================================

-- None required: UUID defaults use the built-in gen_random_uuid() (PostgreSQL 13+).
CREATE SCHEMA IF NOT EXISTS __mj_BizAppsCommittees;
SET search_path TO __mj_BizAppsCommittees, public;
SET standard_conforming_strings = on;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM __mj_BizAppsCommittees."Committee") THEN
    RAISE EXCEPTION 'Committees 6.3 C4 migration requires an empty Committee table because Committee and Term become IS-A subtypes of Collaboration Space. Back up and clear existing Committee rows before applying this migration.';
  END IF;
END $$;

DELETE FROM __mj_BizAppsCommittees."Vote";
DELETE FROM __mj_BizAppsCommittees."Ballot";
DELETE FROM __mj_BizAppsCommittees."Motion";
DELETE FROM __mj_BizAppsCommittees."Minute";
DELETE FROM __mj_BizAppsCommittees."Comment";
DELETE FROM __mj_BizAppsCommittees."Artifact";
DELETE FROM __mj_BizAppsCommittees."Attendance";
DELETE FROM __mj_BizAppsCommittees."AgendaItem";
DELETE FROM __mj_BizAppsCommittees."Meeting";
DELETE FROM __mj_BizAppsCommittees."Membership";
DELETE FROM __mj_BizAppsCommittees."Term";
DELETE FROM __mj_BizAppsCommittees."Committee";
DELETE FROM __mj_BizAppsCommittees."VideoProvider";

ALTER TABLE __mj_BizAppsCommittees."Artifact"
DROP CONSTRAINT IF EXISTS "FK_Artifact_Committee" /* ----------------------------------------------------------------------------- */ /* 2. Drop foreign keys referencing Committee, Term, Meeting, AgendaItem, */ /*    Attendance, VideoProvider, Ballot, and Vote */ /* ----------------------------------------------------------------------------- */;
ALTER TABLE __mj_BizAppsCommittees."Artifact"
DROP CONSTRAINT IF EXISTS "FK_Artifact_Meeting";
ALTER TABLE __mj_BizAppsCommittees."Artifact"
DROP CONSTRAINT IF EXISTS "FK_Artifact_AgendaItem";
ALTER TABLE __mj_BizAppsCommittees."Vote"
DROP CONSTRAINT IF EXISTS "FK_Vote_Motion";
ALTER TABLE __mj_BizAppsCommittees."Vote"
DROP CONSTRAINT IF EXISTS "FK_Vote_Membership";
ALTER TABLE __mj_BizAppsCommittees."Ballot"
DROP CONSTRAINT IF EXISTS "FK_Ballot_Committee";
ALTER TABLE __mj_BizAppsCommittees."Ballot"
DROP CONSTRAINT IF EXISTS "FK_Ballot_Motion";
ALTER TABLE __mj_BizAppsCommittees."Ballot"
DROP CONSTRAINT IF EXISTS "FK_Ballot_CreatedBy";
ALTER TABLE __mj_BizAppsCommittees."Comment"
DROP CONSTRAINT IF EXISTS "FK_Comment_Committee";
ALTER TABLE __mj_BizAppsCommittees."Comment"
DROP CONSTRAINT IF EXISTS "FK_Comment_Meeting";
ALTER TABLE __mj_BizAppsCommittees."Comment"
DROP CONSTRAINT IF EXISTS "FK_Comment_AgendaItem";
ALTER TABLE __mj_BizAppsCommittees."Minute"
DROP CONSTRAINT IF EXISTS "FK_Minute_Meeting";
ALTER TABLE __mj_BizAppsCommittees."Minute"
DROP CONSTRAINT IF EXISTS "FK_Minute_ApprovedByMeeting";
ALTER TABLE __mj_BizAppsCommittees."Motion"
DROP CONSTRAINT IF EXISTS "FK_Motion_Meeting";
ALTER TABLE __mj_BizAppsCommittees."Motion"
DROP CONSTRAINT IF EXISTS "FK_Motion_AgendaItem";
ALTER TABLE __mj_BizAppsCommittees."Membership"
DROP CONSTRAINT IF EXISTS "FK_Membership_Term";

/* ----------------------------------------------------------------------------- */
/* 3. Drop legacy Attendance, AgendaItem, Meeting, VideoProvider, Vote, Ballot */
/* ----------------------------------------------------------------------------- */
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure::text AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE LOWER(n.nspname) = '__mj_bizappscommittees'
      AND p.proname IN (
        'spCreateAttendance','spUpdateAttendance','spDeleteAttendance',
        'spCreateAgendaItem','spUpdateAgendaItem','spDeleteAgendaItem',
        'spCreateMeeting','spUpdateMeeting','spDeleteMeeting',
        'spCreateVideoProvider','spUpdateVideoProvider','spDeleteVideoProvider',
        'spCreateVote','spUpdateVote','spDeleteVote',
        'spCreateBallot','spUpdateBallot','spDeleteBallot',
        'spCreateTerm','spUpdateTerm','spDeleteTerm',
        'spCreateCommittee','spUpdateCommittee','spDeleteCommittee'
      )
  LOOP
    EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
END $$;

DROP VIEW IF EXISTS __mj_BizAppsCommittees."vwAttendances" CASCADE;
DROP TABLE IF EXISTS __mj_BizAppsCommittees."Attendance" CASCADE;
DROP VIEW IF EXISTS __mj_BizAppsCommittees."vwAgendaItems" CASCADE;
DROP TABLE IF EXISTS __mj_BizAppsCommittees."AgendaItem" CASCADE;
DROP VIEW IF EXISTS __mj_BizAppsCommittees."vwMeetings" CASCADE;
DROP VIEW IF EXISTS __mj_BizAppsCommittees."vwMeetingsGenerated" CASCADE;
DROP TABLE IF EXISTS __mj_BizAppsCommittees."Meeting" CASCADE;
DROP VIEW IF EXISTS __mj_BizAppsCommittees."vwVideoProviders" CASCADE;
DROP TABLE IF EXISTS __mj_BizAppsCommittees."VideoProvider" CASCADE;
DROP VIEW IF EXISTS __mj_BizAppsCommittees."vwVotes" CASCADE;
DROP TABLE IF EXISTS __mj_BizAppsCommittees."Vote" CASCADE;
DROP VIEW IF EXISTS __mj_BizAppsCommittees."vwBallots" CASCADE;
DROP TABLE IF EXISTS __mj_BizAppsCommittees."Ballot" CASCADE;

/* ----------------------------------------------------------------------------- */
/* 4. Remove MJ Entity metadata for all 6 dropped tables, legacy RLS filter, */
/*    and legacy Predictive Studio ML rows */
/* ----------------------------------------------------------------------------- */
UPDATE __mj_BizAppsCommittees."ArtifactType" SET "ExtendedEntityID" = NULL
WHERE
  "ExtendedEntityID" IN (
    'E7D9813E-3C34-4233-AFCC-4CB76CFE081C', /* Committees: Attendances */
    'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8', /* Committees: Agenda Items */
    'F7DEBA2D-4E28-4C6E-971B-6099217FAB29', /* Committees: Meetings */
    'F11B4DC5-9850-4782-B3A1-7D2277A19837', /* Committees: Video Providers */
    '194B3496-2829-4806-BC42-CF0724A1DD26', /* Committees: Ballots */
    '94A59079-7436-4178-A31B-9B42DDA822C1' /* Committees: Votes */
  );
UPDATE "__mj"."EntityField" SET "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL
WHERE
  "RelatedEntityID" IN (
    'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
    'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
    'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
    'F11B4DC5-9850-4782-B3A1-7D2277A19837',
    '194B3496-2829-4806-BC42-CF0724A1DD26',
    '94A59079-7436-4178-A31B-9B42DDA822C1'
  )
  AND NOT "EntityID" IN (
    'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
    'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
    'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
    'F11B4DC5-9850-4782-B3A1-7D2277A19837',
    '194B3496-2829-4806-BC42-CF0724A1DD26',
    '94A59079-7436-4178-A31B-9B42DDA822C1'
  );
DELETE FROM "__mj"."EntityFieldValue"
WHERE
  "EntityFieldID" IN (
    SELECT
      "ID"
    FROM "__mj"."EntityField"
    WHERE
      "EntityID" IN (
        'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
        'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
        'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
        'F11B4DC5-9850-4782-B3A1-7D2277A19837',
        '194B3496-2829-4806-BC42-CF0724A1DD26',
        '94A59079-7436-4178-A31B-9B42DDA822C1'
      )
  );
DELETE FROM "__mj"."EntityFieldPermission"
WHERE
  "EntityFieldID" IN (
    SELECT
      "ID"
    FROM "__mj"."EntityField"
    WHERE
      "EntityID" IN (
        'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
        'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
        'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
        'F11B4DC5-9850-4782-B3A1-7D2277A19837',
        '194B3496-2829-4806-BC42-CF0724A1DD26',
        '94A59079-7436-4178-A31B-9B42DDA822C1'
      )
  );
DELETE FROM "__mj"."EntityField"
WHERE
  "EntityID" IN (
    'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
    'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
    'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
    'F11B4DC5-9850-4782-B3A1-7D2277A19837',
    '194B3496-2829-4806-BC42-CF0724A1DD26',
    '94A59079-7436-4178-A31B-9B42DDA822C1'
  );
DELETE FROM "__mj"."EntityRelationship"
WHERE
  "EntityID" IN (
    'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
    'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
    'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
    'F11B4DC5-9850-4782-B3A1-7D2277A19837',
    '194B3496-2829-4806-BC42-CF0724A1DD26',
    '94A59079-7436-4178-A31B-9B42DDA822C1'
  )
  OR "RelatedEntityID" IN (
    'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
    'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
    'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
    'F11B4DC5-9850-4782-B3A1-7D2277A19837',
    '194B3496-2829-4806-BC42-CF0724A1DD26',
    '94A59079-7436-4178-A31B-9B42DDA822C1'
  );
DELETE FROM "__mj"."EntityPermission"
WHERE
  "EntityID" IN (
    'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
    'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
    'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
    'F11B4DC5-9850-4782-B3A1-7D2277A19837',
    '194B3496-2829-4806-BC42-CF0724A1DD26',
    '94A59079-7436-4178-A31B-9B42DDA822C1'
  );
UPDATE "__mj"."EntityPermission" SET "ReadRLSFilterID" = NULL
WHERE
  "ReadRLSFilterID" = '6C0B4F2A-9D3E-4B7A-8E51-2F7D9A1C3B64';
UPDATE "__mj"."EntityPermission" SET "CreateRLSFilterID" = NULL
WHERE
  "CreateRLSFilterID" = '6C0B4F2A-9D3E-4B7A-8E51-2F7D9A1C3B64';
UPDATE "__mj"."EntityPermission" SET "UpdateRLSFilterID" = NULL
WHERE
  "UpdateRLSFilterID" = '6C0B4F2A-9D3E-4B7A-8E51-2F7D9A1C3B64';
UPDATE "__mj"."EntityPermission" SET "DeleteRLSFilterID" = NULL
WHERE
  "DeleteRLSFilterID" = '6C0B4F2A-9D3E-4B7A-8E51-2F7D9A1C3B64';
DELETE FROM "__mj"."RowLevelSecurityFilter"
WHERE
  "ID" = '6C0B4F2A-9D3E-4B7A-8E51-2F7D9A1C3B64';
DELETE FROM "__mj"."RecordChange"
WHERE
  "EntityID" IN (
    'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
    'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
    'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
    'F11B4DC5-9850-4782-B3A1-7D2277A19837',
    '194B3496-2829-4806-BC42-CF0724A1DD26',
    '94A59079-7436-4178-A31B-9B42DDA822C1'
  );
DELETE FROM "__mj"."UserApplicationEntity"
WHERE
  "EntityID" IN (
    'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
    'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
    'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
    'F11B4DC5-9850-4782-B3A1-7D2277A19837',
    '194B3496-2829-4806-BC42-CF0724A1DD26',
    '94A59079-7436-4178-A31B-9B42DDA822C1'
  );
DELETE FROM "__mj"."ApplicationEntity"
WHERE
  "EntityID" IN (
    'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
    'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
    'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
    'F11B4DC5-9850-4782-B3A1-7D2277A19837',
    '194B3496-2829-4806-BC42-CF0724A1DD26',
    '94A59079-7436-4178-A31B-9B42DDA822C1'
  );
DELETE FROM "__mj"."MLModelScoringBinding"
WHERE
  "ID" = 'C1A02E75-4C6E-49B0-96F3-79D1A8E26060'
  OR "TargetEntityID" IN (
    'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
    'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
    'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
    'F11B4DC5-9850-4782-B3A1-7D2277A19837',
    '194B3496-2829-4806-BC42-CF0724A1DD26',
    '94A59079-7436-4178-A31B-9B42DDA822C1'
  );
DELETE FROM "__mj"."MLModel"
WHERE
  "ID" IN (
    'C1A02E75-4C6E-49B0-96F3-79D1A8E26011',
    'C1A02E75-4C6E-49B0-96F3-79D1A8E26012',
    'C1A02E75-4C6E-49B0-96F3-79D1A8E26013'
  )
  OR "PipelineID" IN (
    SELECT
      "ID"
    FROM "__mj"."MLTrainingPipeline"
    WHERE
      "ID" = 'C1A02E75-4C6E-49B0-96F3-79D1A8E26001'
      OR "TargetEntityID" IN (
        'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
        'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
        'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
        'F11B4DC5-9850-4782-B3A1-7D2277A19837',
        '194B3496-2829-4806-BC42-CF0724A1DD26',
        '94A59079-7436-4178-A31B-9B42DDA822C1'
      )
  );
DELETE FROM "__mj"."MLTrainingPipeline"
WHERE
  "ID" = 'C1A02E75-4C6E-49B0-96F3-79D1A8E26001'
  OR "TargetEntityID" IN (
    'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
    'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
    'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
    'F11B4DC5-9850-4782-B3A1-7D2277A19837',
    '194B3496-2829-4806-BC42-CF0724A1DD26',
    '94A59079-7436-4178-A31B-9B42DDA822C1'
  );
DELETE FROM "__mj"."RecordProcess"
WHERE
  "ID" = 'C1A02E75-4C6E-49B0-96F3-79D1A8E26050'
  OR "EntityID" IN (
    'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
    'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
    'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
    'F11B4DC5-9850-4782-B3A1-7D2277A19837',
    '194B3496-2829-4806-BC42-CF0724A1DD26',
    '94A59079-7436-4178-A31B-9B42DDA822C1'
  );
DELETE FROM "__mj"."EntityUniqueKey"
WHERE
  "EntityID" IN (
    'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
    'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
    'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
    'F11B4DC5-9850-4782-B3A1-7D2277A19837',
    '194B3496-2829-4806-BC42-CF0724A1DD26',
    '94A59079-7436-4178-A31B-9B42DDA822C1'
  );
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = '__mj' AND table_name = 'EntityIndexField'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = '__mj' AND table_name = 'EntityIndex'
  ) THEN
    DELETE FROM "__mj"."EntityIndexField"
    WHERE
      "EntityIndexID" IN (
        SELECT
          "ID"
        FROM "__mj"."EntityIndex"
        WHERE
          "EntityID" IN (
            'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
            'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
            'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
            'F11B4DC5-9850-4782-B3A1-7D2277A19837',
            '194B3496-2829-4806-BC42-CF0724A1DD26',
            '94A59079-7436-4178-A31B-9B42DDA822C1'
          )
      );
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = '__mj' AND table_name = 'EntityIndex'
  ) THEN
    DELETE FROM "__mj"."EntityIndex"
    WHERE
      "EntityID" IN (
        'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
        'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
        'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
        'F11B4DC5-9850-4782-B3A1-7D2277A19837',
        '194B3496-2829-4806-BC42-CF0724A1DD26',
        '94A59079-7436-4178-A31B-9B42DDA822C1'
      );
  END IF;
END $$;
DELETE FROM "__mj"."Entity"
WHERE
  "ID" IN (
    'E7D9813E-3C34-4233-AFCC-4CB76CFE081C',
    'D7F80482-E5EE-4DD9-ABAC-1F357D8A76E8',
    'F7DEBA2D-4E28-4C6E-971B-6099217FAB29',
    'F11B4DC5-9850-4782-B3A1-7D2277A19837',
    '194B3496-2829-4806-BC42-CF0724A1DD26',
    '94A59079-7436-4178-A31B-9B42DDA822C1'
  );

/* ----------------------------------------------------------------------------- */
/* 5. Recreate Committee and Term as IsA subtypes of __mj_BizAppsCollaboration.Space */
/* ----------------------------------------------------------------------------- */
DROP VIEW IF EXISTS __mj_BizAppsCommittees."vwTerms" CASCADE;
DROP TABLE IF EXISTS __mj_BizAppsCommittees."Term" CASCADE;
DROP VIEW IF EXISTS __mj_BizAppsCommittees."vwCommittees" CASCADE;
DROP TABLE IF EXISTS __mj_BizAppsCommittees."Committee" CASCADE;

CREATE TABLE __mj_BizAppsCommittees."Committee" (
  "ID" UUID NOT NULL,
  "TypeID" UUID NOT NULL,
  "OrganizationID" UUID NULL,
  "CharterDocumentURL" VARCHAR(1000) NULL,
  "MissionStatement" TEXT NULL,
  "Status" VARCHAR(50) NOT NULL DEFAULT (
    'Active'
  ),
  "IsPublic" BOOLEAN NOT NULL DEFAULT TRUE,
  "__mj_CreatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT (
    NOW()
  ),
  "__mj_UpdatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT (
    NOW()
  ),
  CONSTRAINT "PK_Committee" PRIMARY KEY ("ID"),
  CONSTRAINT "FK_Committee_Space" FOREIGN KEY ("ID") REFERENCES "__mj_bizappscollaboration"."Space" (
    "ID"
  ),
  CONSTRAINT "FK_Committee_Type" FOREIGN KEY ("TypeID") REFERENCES __mj_BizAppsCommittees."Type" (
    "ID"
  ),
  CONSTRAINT "FK_Committee_Organization" FOREIGN KEY ("OrganizationID") REFERENCES "__mj_bizappscommon"."Organization" (
    "ID"
  ),
  CONSTRAINT "CK_Committee_Status" CHECK ("Status" IN ('Active', 'Inactive', 'Pending', 'Dissolved'))
);

CREATE TABLE __mj_BizAppsCommittees."Term" (
  "ID" UUID NOT NULL,
  "Status" VARCHAR(50) NOT NULL DEFAULT (
    'Active'
  ),
  "__mj_CreatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT (
    NOW()
  ),
  "__mj_UpdatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT (
    NOW()
  ),
  CONSTRAINT "PK_Term" PRIMARY KEY ("ID"),
  CONSTRAINT "FK_Term_Space" FOREIGN KEY ("ID") REFERENCES "__mj_bizappscollaboration"."Space" (
    "ID"
  ),
  CONSTRAINT "CK_Term_Status" CHECK ("Status" IN ('Active', 'Upcoming', 'Completed'))
);

COMMENT ON TABLE __mj_BizAppsCommittees."Committee" IS 'Core committee governance record: an IsA subtype of __mj_BizAppsCollaboration.Space sharing Space.ID.';

COMMENT ON COLUMN __mj_BizAppsCommittees."Committee"."ID" IS 'The Collaboration Space this committee specializes (same value as Space.ID).';

COMMENT ON COLUMN __mj_BizAppsCommittees."Committee"."TypeID" IS 'Foreign key to committee type classification.';

COMMENT ON COLUMN __mj_BizAppsCommittees."Committee"."OrganizationID" IS 'Foreign key to the sponsoring organization in BizAppsCommon.';

COMMENT ON COLUMN __mj_BizAppsCommittees."Committee"."CharterDocumentURL" IS 'URL to the committee charter document.';

COMMENT ON COLUMN __mj_BizAppsCommittees."Committee"."MissionStatement" IS 'Formal mission statement of the committee.';

COMMENT ON COLUMN __mj_BizAppsCommittees."Committee"."Status" IS 'Lifecycle status: Active, Inactive, Pending, Dissolved.';

COMMENT ON COLUMN __mj_BizAppsCommittees."Committee"."IsPublic" IS 'Whether the committee is publicly visible (maps to Space.Discoverability Listed vs Hidden).';

COMMENT ON TABLE __mj_BizAppsCommittees."Term" IS 'Committee term cycle: an IsA subtype of __mj_BizAppsCollaboration.Space sharing Space.ID, parented under the Committee Space via Space.ParentID.';

COMMENT ON COLUMN __mj_BizAppsCommittees."Term"."ID" IS 'The Collaboration Space this term specializes (same value as Space.ID).';

COMMENT ON COLUMN __mj_BizAppsCommittees."Term"."Status" IS 'Term status: Active, Upcoming, Completed.';

/* ----------------------------------------------------------------------------- */
/* 6. Create lean 1:1 MeetingGovernance table for Tasks Meetings */
/* ----------------------------------------------------------------------------- */
CREATE TABLE __mj_BizAppsCommittees."MeetingGovernance" (
  "ID" UUID NOT NULL DEFAULT (
    GEN_RANDOM_UUID()
  ),
  "MeetingID" UUID NOT NULL,
  "CommitteeID" UUID NOT NULL,
  "QuorumRequired" INT NULL,
  "QuorumMet" BOOLEAN NULL,
  "CallToOrderAt" TIMESTAMPTZ(6) NULL,
  "AdjournedAt" TIMESTAMPTZ(6) NULL,
  "HasExecutiveSession" BOOLEAN NOT NULL DEFAULT FALSE,
  "PredictedQuorumRiskProbability" DECIMAL(5, 4) NULL,
  "PredictedQuorumRiskBand" VARCHAR(20) NULL,
  "PredictedQuorumRiskScoredAt" TIMESTAMPTZ(6) NULL,
  "__mj_CreatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT (
    NOW()
  ),
  "__mj_UpdatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT (
    NOW()
  ),
  CONSTRAINT "PK_MeetingGovernance" PRIMARY KEY ("ID"),
  CONSTRAINT "UQ_MeetingGovernance_Meeting" UNIQUE NULLS NOT DISTINCT (
    "MeetingID"
  ),
  CONSTRAINT "FK_MeetingGovernance_Meeting" FOREIGN KEY ("MeetingID") REFERENCES "__mj_bizappstasks"."Meeting" (
    "ID"
  ),
  CONSTRAINT "FK_MeetingGovernance_Committee" FOREIGN KEY ("CommitteeID") REFERENCES __mj_BizAppsCommittees."Committee" (
    "ID"
  ),
  CONSTRAINT "CK_MeetingGovernance_PredictedQuorumRiskBand" CHECK ("PredictedQuorumRiskBand" IS NULL
  OR "PredictedQuorumRiskBand" IN ('Low', 'Medium', 'High', 'Critical'))
);

COMMENT ON TABLE __mj_BizAppsCommittees."MeetingGovernance" IS 'Lean 1:1 committee parliamentary governance metadata for a __mj_BizAppsTasks.Meeting (quorum, gavel timestamps, executive session flag, and materialized quorum risk scoring).';

COMMENT ON COLUMN __mj_BizAppsCommittees."MeetingGovernance"."ID" IS 'Primary key for the MeetingGovernance record.';

COMMENT ON COLUMN __mj_BizAppsCommittees."MeetingGovernance"."MeetingID" IS 'Unique 1:1 foreign key to __mj_BizAppsTasks.Meeting(ID).';

COMMENT ON COLUMN __mj_BizAppsCommittees."MeetingGovernance"."CommitteeID" IS 'Foreign key to Committees.Committee(ID) owning governance for this meeting.';

COMMENT ON COLUMN __mj_BizAppsCommittees."MeetingGovernance"."QuorumRequired" IS 'Minimum number of voting members required to establish quorum.';

COMMENT ON COLUMN __mj_BizAppsCommittees."MeetingGovernance"."QuorumMet" IS 'Whether parliamentary quorum was verified as met for this meeting.';

COMMENT ON COLUMN __mj_BizAppsCommittees."MeetingGovernance"."CallToOrderAt" IS 'Timestamp when the chair formally called the meeting to order.';

COMMENT ON COLUMN __mj_BizAppsCommittees."MeetingGovernance"."AdjournedAt" IS 'Timestamp when the meeting was formally adjourned.';

COMMENT ON COLUMN __mj_BizAppsCommittees."MeetingGovernance"."HasExecutiveSession" IS 'Whether the meeting includes a closed executive session.';

COMMENT ON COLUMN __mj_BizAppsCommittees."MeetingGovernance"."PredictedQuorumRiskProbability" IS 'Materialized probability (0.0000 to 1.0000) that this meeting will fail to achieve quorum.';

COMMENT ON COLUMN __mj_BizAppsCommittees."MeetingGovernance"."PredictedQuorumRiskBand" IS 'Materialized operational quorum risk band: Low, Medium, High, or Critical.';

COMMENT ON COLUMN __mj_BizAppsCommittees."MeetingGovernance"."PredictedQuorumRiskScoredAt" IS 'Timestamp when quorum risk was last scored.';

ALTER TABLE __mj_BizAppsCommittees."Motion"
ADD COLUMN "CommitteeID" UUID NULL, ADD COLUMN "VotingElectionID" UUID NULL /* ----------------------------------------------------------------------------- */ /* 7. Update Motion with CommitteeID & VotingElectionID and re-bind Foreign Keys */ /*    (preserving #104 Minute.MJArtifactID, Minute.ApprovedArtifactVersionID, */ /*     and Artifact.MJArtifactID intact) */ /* ----------------------------------------------------------------------------- */;

COMMENT ON COLUMN __mj_BizAppsCommittees."Motion"."CommitteeID" IS 'Optional foreign key to Committees.Committee(ID) for direct committee scope (including between-meeting e-ballot motions).';

COMMENT ON COLUMN __mj_BizAppsCommittees."Motion"."VotingElectionID" IS 'Optional foreign key to __mj_BizAppsVoting.Election(ID) backing electronic voting for this motion.';

ALTER TABLE __mj_BizAppsCommittees."Membership"
  ADD CONSTRAINT "FK_Membership_Term" FOREIGN KEY ("TermID") REFERENCES __mj_BizAppsCommittees."Term" (
    "ID"
  );
ALTER TABLE __mj_BizAppsCommittees."Artifact"
  ADD CONSTRAINT "FK_Artifact_Committee" FOREIGN KEY ("CommitteeID") REFERENCES __mj_BizAppsCommittees."Committee" (
    "ID"
  ),
  ADD CONSTRAINT "FK_Artifact_Meeting" FOREIGN KEY ("MeetingID") REFERENCES "__mj_bizappstasks"."Meeting" (
    "ID"
  ),
  ADD CONSTRAINT "FK_Artifact_AgendaItem" FOREIGN KEY ("AgendaItemID") REFERENCES "__mj_bizappstasks"."MeetingAgendaItem" (
    "ID"
  );
ALTER TABLE __mj_BizAppsCommittees."Minute"
  ADD CONSTRAINT "FK_Minute_Meeting" FOREIGN KEY ("MeetingID") REFERENCES "__mj_bizappstasks"."Meeting" (
    "ID"
  ),
  ADD CONSTRAINT "FK_Minute_ApprovedByMeeting" FOREIGN KEY ("ApprovedByMeetingID") REFERENCES "__mj_bizappstasks"."Meeting" (
    "ID"
  );
ALTER TABLE __mj_BizAppsCommittees."Motion"
  ADD CONSTRAINT "FK_Motion_Meeting" FOREIGN KEY ("MeetingID") REFERENCES "__mj_bizappstasks"."Meeting" (
    "ID"
  ),
  ADD CONSTRAINT "FK_Motion_AgendaItem" FOREIGN KEY ("AgendaItemID") REFERENCES "__mj_bizappstasks"."MeetingAgendaItem" (
    "ID"
  ),
  ADD CONSTRAINT "FK_Motion_Committee" FOREIGN KEY ("CommitteeID") REFERENCES __mj_BizAppsCommittees."Committee" (
    "ID"
  ),
  ADD CONSTRAINT "FK_Motion_VotingElection" FOREIGN KEY ("VotingElectionID") REFERENCES "__mj_bizappsvoting"."Election" (
    "ID"
  );
ALTER TABLE __mj_BizAppsCommittees."Comment"
  ADD CONSTRAINT "FK_Comment_Committee" FOREIGN KEY ("CommitteeID") REFERENCES __mj_BizAppsCommittees."Committee" (
    "ID"
  ),
  ADD CONSTRAINT "FK_Comment_Meeting" FOREIGN KEY ("MeetingID") REFERENCES "__mj_bizappstasks"."Meeting" (
    "ID"
  ),
  ADD CONSTRAINT "FK_Comment_AgendaItem" FOREIGN KEY ("AgendaItemID") REFERENCES "__mj_bizappstasks"."MeetingAgendaItem" (
    "ID"
  );

/* ----------------------------------------------------------------------------- */
/* 8. Prepare MJ Entity metadata for IsA ParentID and clean up dropped fields */
/*    before CodeGen section */
/* ----------------------------------------------------------------------------- */
UPDATE "__mj"."Entity" SET "ParentID" = '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'
WHERE
  "ID" IN ('A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', '87BEDFA6-F149-4AF2-993C-81BD01169584');
DELETE FROM "__mj"."EntityFieldValue"
WHERE
  "EntityFieldID" IN (
    SELECT
      "ID"
    FROM "__mj"."EntityField"
    WHERE
      (
        "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'
        AND "Name" IN ('ParentCommitteeID', 'FormationDate', 'DissolutionDate', 'ParentCommittee', 'RootParentCommitteeID', 'ParentCommitteeIDDepth', 'ParentCommitteeIDPath', 'ParentCommitteeIDIsLeaf', 'ParentCommitteeIDChildCount')
      )
      OR (
        "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'
        AND "Name" IN ('CommitteeID', 'StartDate', 'EndDate', 'Committee')
      )
  );
DELETE FROM "__mj"."EntityField"
WHERE
  (
    "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'
    AND "Name" IN ('ParentCommitteeID', 'FormationDate', 'DissolutionDate', 'ParentCommittee', 'RootParentCommitteeID', 'ParentCommitteeIDDepth', 'ParentCommitteeIDPath', 'ParentCommitteeIDIsLeaf', 'ParentCommitteeIDChildCount')
  )
  OR (
    "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'
    AND "Name" IN ('CommitteeID', 'StartDate', 'EndDate', 'Committee')
  );
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE
WHERE
  (
    "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'
    AND "Name" IN ('Name', 'Description')
  )
  OR (
    "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" IN ('Name')
  );
DELETE FROM "__mj"."EntityRelationship"
WHERE
  (
    "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'
    AND "RelatedEntityJoinField" IN ('ParentCommitteeID', 'CommitteeID')
  )
  OR (
    "RelatedEntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'
    AND "RelatedEntityJoinField" IN ('ParentCommitteeID', 'CommitteeID')
  );
UPDATE "__mj"."EntityField" SET "Sequence" = "Sequence" + 1000
WHERE
  "EntityID" IN (
    'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', /* Committees: Committees */
    '87BEDFA6-F149-4AF2-993C-81BD01169584', /* Committees: Terms */
    '0EC944F9-F908-4662-87B2-E57077A873FF', /* Committees: Minutes */
    'AAAEE71B-D7CF-4628-BED0-59D43256E46A', /* Committees: Motions */
    '272BEFB5-727A-4525-B235-775A56B7ACBB', /* Committees: Artifacts */
    'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' /* Committees: Comments */
  )
  AND "IsVirtual" = TRUE;

DROP VIEW IF EXISTS __mj_BizAppsCommittees."vwArtifacts" CASCADE;
DROP VIEW IF EXISTS __mj_BizAppsCommittees."vwComments" CASCADE;
DROP VIEW IF EXISTS __mj_BizAppsCommittees."vwMemberships" CASCADE;
DROP VIEW IF EXISTS __mj_BizAppsCommittees."vwMinutes" CASCADE;
DROP VIEW IF EXISTS __mj_BizAppsCommittees."vwMotions" CASCADE;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj_bizappscollaboration"."SpaceType" WHERE "ID" = '5FABEBE3-0207-4DB2-8B4C-8DAF0178A3C6') THEN
    INSERT INTO "__mj_bizappscollaboration"."SpaceType" ("ID", "Code", "Name", "Description", "Vocabulary", "Discoverability", "JoinMode", "MessagingPanel", "LibraryPanel", "WorkPanel", "DefaultAgentRetrieval", "DefaultBand", "InviteApproval", "MemberCap", "DisplayRank", "IsActive", "DefaultAllowParentAssignees", "IconClass", "Color", "ServerDriverClass", "UIDriverClass", "SpaceExtensionEntity", "TargetApplicationID", "Configuration") VALUES ('5FABEBE3-0207-4DB2-8B4C-8DAF0178A3C6', 'committee', 'Committee', 'Governance committee space with terms, rosters, meetings, motions, and voting elections.', 'Committee', 'Listed', 'InviteOnly', TRUE, TRUE, TRUE, 'Included', 'Team', 'Approve', NULL, 10, TRUE, TRUE, 'fa-solid fa-users-rectangle', '#1e40af', 'CommitteeSpaceServerDriver', 'CommitteeSpaceUIDriver', 'Committees: Committees', 'B5D2C7A4-3E61-4E8B-9F2A-6C815D9E4A01', '{"Seats":{"Audience":"StaffAndParticipants"},"Children":{"AllowedTypeCodes":["committee","committee-term"]},"Chats":{"AgentReplyMode":"MentionOnly"},"Labels":{"Tabs":{"library":"Documents","work":"Action Items"}},"SpaceOverridable":["Chats.WhoCanStart","Chats.WhoCanWrite","Chats.AgentReplyMode","Agents.ListMode","PromptParts"],"PromptParts":[{"Name":"Committee Parliamentary Procedure","Role":"System","Text":"Follow parliamentary procedure (Robert''s Rules of Order) when summarizing committee meetings, motions, seconds, quorum status, and formal minutes approvals.","Sort":10,"MergeBehavior":"Append","Status":"Active","Band":"Shared"},{"Name":"Executive Session & Ballot Secrecy Redaction","Role":"System","Text":"Never disclose confidential executive session deliberations or individual votes on sealed/open BizApps Voting elections to unauthorized participants; report only aggregate tallies and formal resolutions.","Sort":20,"MergeBehavior":"Append","Status":"Active","Band":"Shared"}]}');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj_bizappscollaboration"."SpaceType" WHERE "ID" = 'B7CA4E22-91F3-4E04-A812-3C9F08D42E11') THEN
    INSERT INTO "__mj_bizappscollaboration"."SpaceType" ("ID", "Code", "Name", "Description", "Vocabulary", "Discoverability", "JoinMode", "MessagingPanel", "LibraryPanel", "WorkPanel", "DefaultAgentRetrieval", "DefaultBand", "InviteApproval", "MemberCap", "DisplayRank", "IsActive", "DefaultAllowParentAssignees", "IconClass", "Color", "ServerDriverClass", "UIDriverClass", "SpaceExtensionEntity", "TargetApplicationID", "Configuration") VALUES ('B7CA4E22-91F3-4E04-A812-3C9F08D42E11', 'committee-term', 'Committee Term', 'Term cycle space under a Committee space; seats SyncSeats from active Memberships.', 'Term', 'Hidden', 'InviteOnly', TRUE, TRUE, TRUE, 'Included', 'Team', 'Approve', NULL, 20, TRUE, TRUE, 'fa-solid fa-calendar-days', '#3730a3', 'TermSpaceServerDriver', 'TermSpaceUIDriver', 'Committees: Terms', 'B5D2C7A4-3E61-4E8B-9F2A-6C815D9E4A01', '{"Seats":{"Audience":"StaffAndParticipants"},"Children":{"AllowedTypeCodes":[],"MaxOpen":0},"Chats":{"AgentReplyMode":"MentionOnly"},"Labels":{"Tabs":{"library":"Documents","work":"Action Items"}},"SpaceOverridable":["Chats.WhoCanStart","Chats.WhoCanWrite","Chats.AgentReplyMode","Agents.ListMode","PromptParts"],"PromptParts":[{"Name":"Term Roster & Renewal Guidance","Role":"System","Text":"Track term-scoped member seats, officer roles, and renewal intent strictly within the active term cycle while preserving parent committee secrecy and executive session redaction rules.","Sort":10,"MergeBehavior":"Append","Status":"Active","Band":"Shared"}]}');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj_bizappstasks"."MeetingAgendaItemType" WHERE "ID" = 'C0200001-0000-4000-8000-000000000001') THEN
    INSERT INTO "__mj_bizappstasks"."MeetingAgendaItemType" ("ID", "Name", "Code", "Description", "IconClass", "DefaultDurationMinutes", "IsActive", "Sequence") VALUES ('C0200001-0000-4000-8000-000000000001', 'Vote', 'VOTE', 'Motion or ballot vote agenda item', 'fa-solid fa-check-to-slot', 10, TRUE, 350);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj_bizappstasks"."MeetingAgendaItemType" WHERE "ID" = 'C0200001-0000-4000-8000-000000000002') THEN
    INSERT INTO "__mj_bizappstasks"."MeetingAgendaItemType" ("ID", "Name", "Code", "Description", "IconClass", "DefaultDurationMinutes", "IsActive", "Sequence") VALUES ('C0200001-0000-4000-8000-000000000002', 'Action Item', 'ACTION_ITEM', 'Committee action item review or assignment', 'fa-solid fa-list-check', 10, TRUE, 650);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj_bizappstasks"."MeetingAgendaItemType" WHERE "ID" = 'C0200001-0000-4000-8000-000000000003') THEN
    INSERT INTO "__mj_bizappstasks"."MeetingAgendaItemType" ("ID", "Name", "Code", "Description", "IconClass", "DefaultDurationMinutes", "IsActive", "Sequence") VALUES ('C0200001-0000-4000-8000-000000000003', 'Other', 'OTHER', 'General or procedural agenda item', 'fa-solid fa-ellipsis', 5, TRUE, 800);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj_bizappstasks"."MeetingAgendaItemType" WHERE "ID" = 'C0200001-0000-4000-8000-000000000004') THEN
    INSERT INTO "__mj_bizappstasks"."MeetingAgendaItemType" ("ID", "Name", "Code", "Description", "IconClass", "DefaultDurationMinutes", "IsActive", "Sequence") VALUES ('C0200001-0000-4000-8000-000000000004', 'Call to Order', 'CALL_TO_ORDER', 'Opening of a parliamentary committee meeting', 'fa-solid fa-gavel', 2, TRUE, 10);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj_bizappstasks"."MeetingAgendaItemType" WHERE "ID" = 'C0200001-0000-4000-8000-000000000005') THEN
    INSERT INTO "__mj_bizappstasks"."MeetingAgendaItemType" ("ID", "Name", "Code", "Description", "IconClass", "DefaultDurationMinutes", "IsActive", "Sequence") VALUES ('C0200001-0000-4000-8000-000000000005', 'Roll Call', 'ROLL_CALL', 'Attendance and quorum verification', 'fa-solid fa-clipboard-user', 5, TRUE, 20);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj_bizappstasks"."MeetingAgendaItemType" WHERE "ID" = 'C0200001-0000-4000-8000-000000000006') THEN
    INSERT INTO "__mj_bizappstasks"."MeetingAgendaItemType" ("ID", "Name", "Code", "Description", "IconClass", "DefaultDurationMinutes", "IsActive", "Sequence") VALUES ('C0200001-0000-4000-8000-000000000006', 'Approval of Minutes', 'APPROVAL_OF_MINUTES', 'Review and approval of prior meeting minutes', 'fa-solid fa-file-signature', 5, TRUE, 30);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj_bizappstasks"."MeetingAgendaItemType" WHERE "ID" = 'C0200001-0000-4000-8000-000000000007') THEN
    INSERT INTO "__mj_bizappstasks"."MeetingAgendaItemType" ("ID", "Name", "Code", "Description", "IconClass", "DefaultDurationMinutes", "IsActive", "Sequence") VALUES ('C0200001-0000-4000-8000-000000000007', 'Motion', 'MOTION', 'Formal parliamentary motion for deliberation and vote', 'fa-solid fa-scale-balanced', 15, TRUE, 360);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj_bizappstasks"."MeetingAgendaItemType" WHERE "ID" = 'C0200001-0000-4000-8000-000000000008') THEN
    INSERT INTO "__mj_bizappstasks"."MeetingAgendaItemType" ("ID", "Name", "Code", "Description", "IconClass", "DefaultDurationMinutes", "IsActive", "Sequence") VALUES ('C0200001-0000-4000-8000-000000000008', 'Executive Session', 'EXECUTIVE_SESSION', 'Closed session restricted to eligible committee members', 'fa-solid fa-user-shield', 20, TRUE, 750);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj_bizappstasks"."MeetingAgendaItemType" WHERE "ID" = 'C0200001-0000-4000-8000-000000000009') THEN
    INSERT INTO "__mj_bizappstasks"."MeetingAgendaItemType" ("ID", "Name", "Code", "Description", "IconClass", "DefaultDurationMinutes", "IsActive", "Sequence") VALUES ('C0200001-0000-4000-8000-000000000009', 'Adjournment', 'ADJOURNMENT', 'Formal closing of the committee meeting', 'fa-solid fa-door-closed', 2, TRUE, 900);
  END IF;
END $$;

/* Sync IsA subtype ReadRLSFilterID with MJ_BizApps_Collaboration: Spaces per role */
UPDATE "__mj"."EntityPermission" SET "ReadRLSFilterID" = (
  SELECT
    "spaceEp"."ReadRLSFilterID"
  FROM "__mj"."EntityPermission" AS "spaceEp"
  WHERE
    "spaceEp"."EntityID" = '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'
    AND "spaceEp"."RoleID" = "__mj"."EntityPermission"."RoleID"
  LIMIT 1
)
WHERE
  "EntityID" IN ('A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', '87BEDFA6-F149-4AF2-993C-81BD01169584')
  AND EXISTS(
    SELECT
      1
    FROM "__mj"."EntityPermission" AS "spaceEp"
    WHERE
      "spaceEp"."EntityID" = '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'
      AND "spaceEp"."RoleID" = "__mj"."EntityPermission"."RoleID"
  );

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."RowLevelSecurityFilter" WHERE "ID" = 'C0300001-0000-4000-8000-000000000001') THEN
    INSERT INTO "__mj"."RowLevelSecurityFilter" ("ID", "Name", "Description", "FilterText") VALUES ('C0300001-0000-4000-8000-000000000001', 'Collaboration: Data Reach - Committees: Committees', 'Committees whose Space is in the caller''s Collaboration reach.', '("ID" IN (SELECT SpaceID FROM __mj_bizappscollaboration."fnCollaborationAccess"(__mj_bizappscollaboration."fnTryParseUuid"(''{{UserID}}''))))');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."RowLevelSecurityFilter" WHERE "ID" = 'C0300001-0000-4000-8000-000000000002') THEN
    INSERT INTO "__mj"."RowLevelSecurityFilter" ("ID", "Name", "Description", "FilterText") VALUES ('C0300001-0000-4000-8000-000000000002', 'Collaboration: Data Reach - Committees: Terms', 'Terms whose Space is in the caller''s Collaboration reach.', '("ID" IN (SELECT SpaceID FROM __mj_bizappscollaboration."fnCollaborationAccess"(__mj_bizappscollaboration."fnTryParseUuid"(''{{UserID}}''))))');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."RowLevelSecurityFilter" WHERE "ID" = 'C0300001-0000-4000-8000-000000000003') THEN
    INSERT INTO "__mj"."RowLevelSecurityFilter" ("ID", "Name", "Description", "FilterText") VALUES ('C0300001-0000-4000-8000-000000000003', 'Collaboration: Data Reach - Committees: Memberships', 'Memberships on a Term Space in the caller''s Collaboration reach.', '("TermID" IN (SELECT SpaceID FROM __mj_bizappscollaboration."fnCollaborationAccess"(__mj_bizappscollaboration."fnTryParseUuid"(''{{UserID}}''))))');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."RowLevelSecurityFilter" WHERE "ID" = 'C0300001-0000-4000-8000-000000000005') THEN
    INSERT INTO "__mj"."RowLevelSecurityFilter" ("ID", "Name", "Description", "FilterText") VALUES ('C0300001-0000-4000-8000-000000000005', 'Collaboration: Data Reach - Committees: Motions', 'Motions on a Meeting or Committee Space in the caller''s Collaboration reach.', '("MeetingID" IN (SELECT MeetingID FROM __mj_bizappscollaboration."fnCollaborationMeetingAccess"(__mj_bizappscollaboration."fnTryParseUuid"(''{{UserID}}'')) WHERE "MeetingID" IS NOT NULL) OR "CommitteeID" IN (SELECT SpaceID FROM __mj_bizappscollaboration."fnCollaborationAccess"(__mj_bizappscollaboration."fnTryParseUuid"(''{{UserID}}''))) OR MovedByMembershipID IN (SELECT mb."ID" FROM __mj_bizappscommittees."vwMemberships" mb WHERE mb."TermID" IN (SELECT SpaceID FROM __mj_bizappscollaboration."fnCollaborationAccess"(__mj_bizappscollaboration."fnTryParseUuid"(''{{UserID}}'')))))');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."RowLevelSecurityFilter" WHERE "ID" = 'C0300001-0000-4000-8000-000000000006') THEN
    INSERT INTO "__mj"."RowLevelSecurityFilter" ("ID", "Name", "Description", "FilterText") VALUES ('C0300001-0000-4000-8000-000000000006', 'Collaboration: Data Reach - Committees: Minutes', 'Minutes on a Meeting in the caller''s Collaboration reach.', '("MeetingID" IN (SELECT MeetingID FROM __mj_bizappscollaboration."fnCollaborationMeetingAccess"(__mj_bizappscollaboration."fnTryParseUuid"(''{{UserID}}'')) WHERE "MeetingID" IS NOT NULL))');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."RowLevelSecurityFilter" WHERE "ID" = 'C0300001-0000-4000-8000-000000000007') THEN
    INSERT INTO "__mj"."RowLevelSecurityFilter" ("ID", "Name", "Description", "FilterText") VALUES ('C0300001-0000-4000-8000-000000000007', 'Collaboration: Data Reach - Committees: Artifacts', 'Artifacts on a Committee Space or Meeting in the caller''s Collaboration reach.', '("CommitteeID" IN (SELECT SpaceID FROM __mj_bizappscollaboration."fnCollaborationAccess"(__mj_bizappscollaboration."fnTryParseUuid"(''{{UserID}}''))) OR "MeetingID" IN (SELECT MeetingID FROM __mj_bizappscollaboration."fnCollaborationMeetingAccess"(__mj_bizappscollaboration."fnTryParseUuid"(''{{UserID}}'')) WHERE "MeetingID" IS NOT NULL))');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."RowLevelSecurityFilter" WHERE "ID" = 'C0300001-0000-4000-8000-000000000008') THEN
    INSERT INTO "__mj"."RowLevelSecurityFilter" ("ID", "Name", "Description", "FilterText") VALUES ('C0300001-0000-4000-8000-000000000008', 'Collaboration: Data Reach - Committees: Comments', 'Comments on a Committee Space or Meeting in the caller''s Collaboration reach.', '("CommitteeID" IN (SELECT SpaceID FROM __mj_bizappscollaboration."fnCollaborationAccess"(__mj_bizappscollaboration."fnTryParseUuid"(''{{UserID}}''))) OR "MeetingID" IN (SELECT MeetingID FROM __mj_bizappscollaboration."fnCollaborationMeetingAccess"(__mj_bizappscollaboration."fnTryParseUuid"(''{{UserID}}'')) WHERE "MeetingID" IS NOT NULL))');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."RowLevelSecurityFilter" WHERE "ID" = 'C0300001-0000-4000-8000-000000000009') THEN
    INSERT INTO "__mj"."RowLevelSecurityFilter" ("ID", "Name", "Description", "FilterText") VALUES ('C0300001-0000-4000-8000-000000000009', 'Collaboration: Data Reach - Committees: Meeting Governance', 'Meeting governance rows on a Committee Space or Meeting in the caller''s Collaboration reach.', '("CommitteeID" IN (SELECT SpaceID FROM __mj_bizappscollaboration."fnCollaborationAccess"(__mj_bizappscollaboration."fnTryParseUuid"(''{{UserID}}''))) OR "MeetingID" IN (SELECT MeetingID FROM __mj_bizappscollaboration."fnCollaborationMeetingAccess"(__mj_bizappscollaboration."fnTryParseUuid"(''{{UserID}}'')) WHERE "MeetingID" IS NOT NULL))');
  END IF;
END $$;

/*
 * ============================================================================
 * ==== CODEGEN OUTPUT - DO NOT EDIT BELOW THIS LINE ====
 * Generated automatically by MemberJunction CodeGen against MJ_Committees_C4_CodeGen_Scratch
 * with additionalSchemaInfo: ./codegen-schema-info.json
 * ============================================================================
 */
/* SQL generated to create new entity Committees: Meeting Governances */
INSERT INTO "__mj"."Entity" (
  "ID",
  "Name",
  "DisplayName",
  "Description",
  "NameSuffix",
  "BaseTable",
  "BaseView",
  "SchemaName",
  "IncludeInAPI",
  "AllowUserSearchAPI",
  "AllowCaching",
  "TrackRecordChanges",
  "AuditRecordAccess",
  "AuditViewRuns",
  "AllowAllRowsAPI",
  "AllowCreateAPI",
  "AllowUpdateAPI",
  "AllowDeleteAPI",
  "UserViewMaxRows",
  "__mj_CreatedAt",
  "__mj_UpdatedAt"
)
VALUES
  (
    '51239e59-38b2-4229-b664-7374f464cf69',
    'Committees: Meeting Governances',
    'Meeting Governances',
    'Lean 1:1 committee parliamentary governance metadata for a __mj_BizAppsTasks.Meeting (quorum, gavel timestamps, executive session flag, and materialized quorum risk scoring).',
    NULL,
    'MeetingGovernance',
    'vwMeetingGovernances',
    '__mj_bizappscommittees',
    TRUE,
    TRUE,
    FALSE,
    TRUE,
    FALSE,
    FALSE,
    FALSE,
    TRUE,
    TRUE,
    TRUE,
    1000,
    NOW(),
    NOW()
  );
/* SQL generated to add entity Committees: Meeting Governances to application ID: 'B5D2C7A4-3E61-4E8B-9F2A-6C815D9E4A01' */
INSERT INTO "__mj"."ApplicationEntity" (
  "ApplicationID",
  "EntityID",
  "Sequence",
  "__mj_CreatedAt",
  "__mj_UpdatedAt"
)
VALUES
  (
    'B5D2C7A4-3E61-4E8B-9F2A-6C815D9E4A01',
    '51239e59-38b2-4229-b664-7374f464cf69',
    (
      SELECT
        COALESCE(MAX("Sequence"), 0) + 1
      FROM "__mj"."ApplicationEntity"
      WHERE
        "ApplicationID" = 'B5D2C7A4-3E61-4E8B-9F2A-6C815D9E4A01'
    ),
    NOW(),
    NOW()
  );
/* SQL generated to add entity Committees: Meeting Governances to application ID: 'B5D2C7A4-3E61-4E8B-9F2A-6C815D9E4A02' */
INSERT INTO "__mj"."ApplicationEntity" (
  "ApplicationID",
  "EntityID",
  "Sequence",
  "__mj_CreatedAt",
  "__mj_UpdatedAt"
)
VALUES
  (
    'B5D2C7A4-3E61-4E8B-9F2A-6C815D9E4A02',
    '51239e59-38b2-4229-b664-7374f464cf69',
    (
      SELECT
        COALESCE(MAX("Sequence"), 0) + 1
      FROM "__mj"."ApplicationEntity"
      WHERE
        "ApplicationID" = 'B5D2C7A4-3E61-4E8B-9F2A-6C815D9E4A02'
    ),
    NOW(),
    NOW()
  );
/* SQL generated to add new permission for entity Committees: Meeting Governances for role UI */
INSERT INTO "__mj"."EntityPermission" (
  "EntityID",
  "RoleID",
  "Type",
  "CanRead",
  "CanCreate",
  "CanUpdate",
  "CanDelete",
  "__mj_CreatedAt",
  "__mj_UpdatedAt"
)
SELECT
  CAST('51239e59-38b2-4229-b664-7374f464cf69' AS UUID),
  CAST('E0AFCCEC-6A37-EF11-86D4-000D3A4E707E' AS UUID),
  'Allow',
  TRUE,
  FALSE,
  FALSE,
  FALSE,
  NOW(),
  NOW()
WHERE
  NOT EXISTS(
    SELECT
      1
    FROM "__mj"."EntityPermission"
    WHERE
      "EntityID" = CAST('51239e59-38b2-4229-b664-7374f464cf69' AS UUID)
      AND "RoleID" = CAST('E0AFCCEC-6A37-EF11-86D4-000D3A4E707E' AS UUID)
      AND "Type" = 'Allow'
  );
/* SQL generated to add new permission for entity Committees: Meeting Governances for role Developer */
INSERT INTO "__mj"."EntityPermission" (
  "EntityID",
  "RoleID",
  "Type",
  "CanRead",
  "CanCreate",
  "CanUpdate",
  "CanDelete",
  "__mj_CreatedAt",
  "__mj_UpdatedAt"
)
SELECT
  CAST('51239e59-38b2-4229-b664-7374f464cf69' AS UUID),
  CAST('DEAFCCEC-6A37-EF11-86D4-000D3A4E707E' AS UUID),
  'Allow',
  TRUE,
  TRUE,
  TRUE,
  TRUE,
  NOW(),
  NOW()
WHERE
  NOT EXISTS(
    SELECT
      1
    FROM "__mj"."EntityPermission"
    WHERE
      "EntityID" = CAST('51239e59-38b2-4229-b664-7374f464cf69' AS UUID)
      AND "RoleID" = CAST('DEAFCCEC-6A37-EF11-86D4-000D3A4E707E' AS UUID)
      AND "Type" = 'Allow'
  );
/* SQL generated to add new permission for entity Committees: Meeting Governances for role Integration */
INSERT INTO "__mj"."EntityPermission" (
  "EntityID",
  "RoleID",
  "Type",
  "CanRead",
  "CanCreate",
  "CanUpdate",
  "CanDelete",
  "__mj_CreatedAt",
  "__mj_UpdatedAt"
)
SELECT
  CAST('51239e59-38b2-4229-b664-7374f464cf69' AS UUID),
  CAST('DFAFCCEC-6A37-EF11-86D4-000D3A4E707E' AS UUID),
  'Allow',
  TRUE,
  TRUE,
  TRUE,
  TRUE,
  NOW(),
  NOW()
WHERE
  NOT EXISTS(
    SELECT
      1
    FROM "__mj"."EntityPermission"
    WHERE
      "EntityID" = CAST('51239e59-38b2-4229-b664-7374f464cf69' AS UUID)
      AND "RoleID" = CAST('DFAFCCEC-6A37-EF11-86D4-000D3A4E707E' AS UUID)
      AND "Type" = 'Allow'
  );
/* SQL text to insert 76 new entity field(s) */;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '67afd05e-56d5-4401-ae14-f495ad39b0b2' OR ("EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND "Name" = 'Meeting')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('67afd05e-56d5-4401-ae14-f495ad39b0b2', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' /* Entity: Committees: Comments */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'), 'Meeting', 'Meeting', NULL, 'nvarchar', 510, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '1e226fdc-c35e-40cb-851e-5421c18a4e4b' OR ("EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND "Name" = 'AgendaItem')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('1e226fdc-c35e-40cb-851e-5421c18a4e4b', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' /* Entity: Committees: Comments */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'), 'AgendaItem', 'Agenda Item', NULL, 'nvarchar', 1000, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'ca583155-613f-4746-a027-f9479802d816' OR ("EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND "Name" = 'Task')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('ca583155-613f-4746-a027-f9479802d816', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' /* Entity: Committees: Comments */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'), 'Task', 'Task', NULL, 'nvarchar', 510, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '4af74330-9153-41af-8258-51792f89d3dc' OR ("EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND "Name" = 'Artifact')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('4af74330-9153-41af-8258-51792f89d3dc', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' /* Entity: Committees: Comments */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'), 'Artifact', 'Artifact', NULL, 'nvarchar', 510, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '39c252dc-eeac-4d1d-9c79-0a1537713769' OR ("EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND "Name" = 'Person')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('39c252dc-eeac-4d1d-9c79-0a1537713769', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' /* Entity: Committees: Comments */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'), 'Person', 'Person', NULL, 'nvarchar', 500, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '44202ff1-3e95-44a8-af9f-984dd5592f54' OR ("EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND "Name" = 'RootParentCommentID')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('44202ff1-3e95-44a8-af9f-984dd5592f54', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' /* Entity: Committees: Comments */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'), 'RootParentCommentID', 'Root Parent Comment ID', NULL, 'uniqueidentifier', 16, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '48a077b1-5af6-4f6b-8a45-e6db84707d05' OR ("EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND "Name" = 'ParentCommentIDDepth')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('48a077b1-5af6-4f6b-8a45-e6db84707d05', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' /* Entity: Committees: Comments */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'), 'ParentCommentIDDepth', 'Parent Comment ID Depth', NULL, 'int', 4, 10, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'f5c9cafa-8c68-4096-bf46-13c0df9954d4' OR ("EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND "Name" = 'ParentCommentIDPath')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('f5c9cafa-8c68-4096-bf46-13c0df9954d4', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' /* Entity: Committees: Comments */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'), 'ParentCommentIDPath', 'Parent Comment ID Path', NULL, 'nvarchar', -1, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '831b6340-4ef9-4cfc-901c-bb515610d990' OR ("EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND "Name" = 'ParentCommentIDIsLeaf')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('831b6340-4ef9-4cfc-901c-bb515610d990', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' /* Entity: Committees: Comments */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'), 'ParentCommentIDIsLeaf', 'Parent Comment ID Is Leaf', NULL, 'bit', 1, 1, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '27624ee6-b601-411a-b227-b406d02c1733' OR ("EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND "Name" = 'ParentCommentIDChildCount')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('27624ee6-b601-411a-b227-b406d02c1733', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' /* Entity: Committees: Comments */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'), 'ParentCommentIDChildCount', 'Parent Comment ID Child Count', NULL, 'int', 4, 10, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '7a69724e-95ef-435d-8055-07650fce9a1b' OR ("EntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND "Name" = 'Person')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('7a69724e-95ef-435d-8055-07650fce9a1b', 'F8FADBBE-A323-48FB-8395-3B543729F6E6' /* Entity: Committees: Memberships */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6'), 'Person', 'Person', NULL, 'nvarchar', 500, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'b187ff6a-7136-4722-95ab-c10a04ac9516' OR ("EntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND "Name" = 'Role')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('b187ff6a-7136-4722-95ab-c10a04ac9516', 'F8FADBBE-A323-48FB-8395-3B543729F6E6' /* Entity: Committees: Memberships */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6'), 'Role', 'Role', NULL, 'nvarchar', 200, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '4f09227c-e70f-4cb6-bfc2-63ba97c5d6f0' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'SpaceTypeID')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('4f09227c-e70f-4cb6-bfc2-63ba97c5d6f0', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'SpaceTypeID', 'Space Type ID', NULL, 'uniqueidentifier', 16, 0, 0, FALSE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'ce9baf1b-8d45-496a-8f2a-d140ba3bf1bc' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'ParentID')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('ce9baf1b-8d45-496a-8f2a-d140ba3bf1bc', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'ParentID', 'Parent ID', NULL, 'uniqueidentifier', 16, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'fe10769a-9707-4032-b288-834c1838db5d' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'Name')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('fe10769a-9707-4032-b288-834c1838db5d', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'Name', 'Name', NULL, 'nvarchar', 400, 0, 0, FALSE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, TRUE, TRUE, FALSE, TRUE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'e10cb50d-e8ec-4364-bb13-f6ad1191bc9c' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'Description')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('e10cb50d-e8ec-4364-bb13-f6ad1191bc9c', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'Description', 'Description', NULL, 'nvarchar', -1, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'eeec573d-736e-43c9-bb0f-662f0fb144fc' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'OwnerID')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('eeec573d-736e-43c9-bb0f-662f0fb144fc', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'OwnerID', 'Owner ID', NULL, 'uniqueidentifier', 16, 0, 0, FALSE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'ff9e3573-57db-48c5-a10a-df17483f08ed' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'InheritsMembership')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('ff9e3573-57db-48c5-a10a-df17483f08ed', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'InheritsMembership', 'Inherits Membership', NULL, 'bit', 1, 1, 0, FALSE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'cb8e173d-2ef0-48af-85d8-899424e9864b' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'AgentRetrieval')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('cb8e173d-2ef0-48af-85d8-899424e9864b', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'AgentRetrieval', 'Agent Retrieval', NULL, 'nvarchar', 60, 0, 0, FALSE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '06282140-6bca-497f-b075-7eb79f522ce8' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'StartedAt')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('06282140-6bca-497f-b075-7eb79f522ce8', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'StartedAt', 'Started At', NULL, 'datetimeoffset', 10, 34, 7, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '2a944a7c-c69e-4dfa-b0ac-0eedf1c1649f' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'ClosedAt')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('2a944a7c-c69e-4dfa-b0ac-0eedf1c1649f', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'ClosedAt', 'Closed At', NULL, 'datetimeoffset', 10, 34, 7, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '564e957e-d3f6-42f0-a5c7-a5c1578f4ffd' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'AllowParentAssignees')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('564e957e-d3f6-42f0-a5c7-a5c1578f4ffd', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'AllowParentAssignees', 'Allow Parent Assignees', NULL, 'bit', 1, 1, 0, FALSE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'a0a6881e-7c28-44b1-a9bc-6bb760588339' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'PlannedCloseAt')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('a0a6881e-7c28-44b1-a9bc-6bb760588339', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'PlannedCloseAt', 'Planned Close At', NULL, 'datetimeoffset', 10, 34, 7, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'd43c7bc8-ad3e-4168-b80b-ab80ba50d5ee' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'IconClass')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('d43c7bc8-ad3e-4168-b80b-ab80ba50d5ee', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'IconClass', 'Icon Class', NULL, 'nvarchar', 200, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '4d055fad-182d-42c0-ba33-0a613cb61c30' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'Color')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('4d055fad-182d-42c0-ba33-0a613cb61c30', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'Color', 'Color', NULL, 'nvarchar', 100, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'e8433d58-5033-49fe-a3c9-2f0f3038abd1' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'BackgroundImageURL')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('e8433d58-5033-49fe-a3c9-2f0f3038abd1', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'BackgroundImageURL', 'Background Image URL', NULL, 'nvarchar', 2000, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '6dfd372b-5fdb-4be0-a371-e67ec878c4e2' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'Configuration')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('6dfd372b-5fdb-4be0-a371-e67ec878c4e2', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'Configuration', 'Configuration', NULL, 'nvarchar', -1, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '24eed046-592a-4a7b-969f-1cf674881571' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'StatusID')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('24eed046-592a-4a7b-969f-1cf674881571', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'StatusID', 'Status ID', NULL, 'uniqueidentifier', 16, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '2b6b54ba-f13d-4b93-906f-b340579a8ecf' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'ImageURL')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('2b6b54ba-f13d-4b93-906f-b340579a8ecf', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'ImageURL', 'Image URL', NULL, 'nvarchar', -1, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'adc39bd1-9a9f-4212-b243-88484470d353' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'Type')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('adc39bd1-9a9f-4212-b243-88484470d353', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'Type', 'Type', NULL, 'nvarchar', 200, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '7045bcd4-313e-4a31-99ae-271d9b10043e' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "Name" = 'Organization')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('7045bcd4-313e-4a31-99ae-271d9b10043e', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' /* Entity: Committees: Committees */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'), 'Organization', 'Organization', NULL, 'nvarchar', 510, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '40a6bbe1-34ad-4f8d-b0a6-e81d255d2fb1' OR ("EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND "Name" = 'CommitteeID')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('40a6bbe1-34ad-4f8d-b0a6-e81d255d2fb1', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' /* Entity: Committees: Motions */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A'), 'CommitteeID', 'Committee ID', 'Optional foreign key to Committees.Committee(ID) for direct committee scope (including between-meeting e-ballot motions).', 'uniqueidentifier', 16, 0, 0, TRUE, NULL, FALSE, TRUE, FALSE, FALSE, 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', 'ID', FALSE, FALSE, TRUE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '0168952a-cca7-4583-893a-06c480854b0f' OR ("EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND "Name" = 'VotingElectionID')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('0168952a-cca7-4583-893a-06c480854b0f', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' /* Entity: Committees: Motions */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A'), 'VotingElectionID', 'Voting Election ID', 'Optional foreign key to __mj_BizAppsVoting.Election(ID) backing electronic voting for this motion.', 'uniqueidentifier', 16, 0, 0, TRUE, NULL, FALSE, TRUE, FALSE, FALSE, '1CDB21F9-F6B6-4E5D-ABA8-5ED6231813FE', 'ID', FALSE, FALSE, TRUE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '140935b0-b9bb-4efc-92da-8ff16e22946a' OR ("EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND "Name" = 'Meeting')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('140935b0-b9bb-4efc-92da-8ff16e22946a', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' /* Entity: Committees: Motions */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A'), 'Meeting', 'Meeting', NULL, 'nvarchar', 510, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '20cf1df1-8071-463d-b844-5edba8c59a33' OR ("EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND "Name" = 'AgendaItem')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('20cf1df1-8071-463d-b844-5edba8c59a33', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' /* Entity: Committees: Motions */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A'), 'AgendaItem', 'Agenda Item', NULL, 'nvarchar', 1000, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'e8b42c2a-5736-4fbf-92d3-9fd7f74fade4' OR ("EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND "Name" = 'ID')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('e8b42c2a-5736-4fbf-92d3-9fd7f74fade4', '51239E59-38B2-4229-B664-7374F464CF69' /* Entity: Committees: Meeting Governances */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '51239E59-38B2-4229-B664-7374F464CF69'), 'ID', 'ID', 'Primary key for the MeetingGovernance record.', 'uniqueidentifier', 16, 0, 0, FALSE, 'newsequentialid()', FALSE, FALSE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, TRUE, TRUE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'a8bc5f76-e359-492e-86d1-3769f499af81' OR ("EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND "Name" = 'MeetingID')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('a8bc5f76-e359-492e-86d1-3769f499af81', '51239E59-38B2-4229-B664-7374F464CF69' /* Entity: Committees: Meeting Governances */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '51239E59-38B2-4229-B664-7374F464CF69'), 'MeetingID', 'Meeting ID', 'Unique 1:1 foreign key to __mj_BizAppsTasks.Meeting(ID).', 'uniqueidentifier', 16, 0, 0, FALSE, NULL, FALSE, TRUE, FALSE, FALSE, 'D8B37817-4EB1-414C-9273-5977AB80DB63', 'ID', FALSE, FALSE, TRUE, FALSE, FALSE, TRUE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'b8fd6776-32a7-4591-be2e-9a045a5765cf' OR ("EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND "Name" = 'CommitteeID')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('b8fd6776-32a7-4591-be2e-9a045a5765cf', '51239E59-38B2-4229-B664-7374F464CF69' /* Entity: Committees: Meeting Governances */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '51239E59-38B2-4229-B664-7374F464CF69'), 'CommitteeID', 'Committee ID', 'Foreign key to Committees.Committee(ID) owning governance for this meeting.', 'uniqueidentifier', 16, 0, 0, FALSE, NULL, FALSE, TRUE, FALSE, FALSE, 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', 'ID', FALSE, FALSE, TRUE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '05780968-aa2e-433b-984e-5ec47634ba8e' OR ("EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND "Name" = 'QuorumRequired')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('05780968-aa2e-433b-984e-5ec47634ba8e', '51239E59-38B2-4229-B664-7374F464CF69' /* Entity: Committees: Meeting Governances */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '51239E59-38B2-4229-B664-7374F464CF69'), 'QuorumRequired', 'Quorum Required', 'Minimum number of voting members required to establish quorum.', 'int', 4, 10, 0, TRUE, NULL, FALSE, TRUE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, TRUE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '670ede13-2e6a-485c-b72a-c548a3e5d7a8' OR ("EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND "Name" = 'QuorumMet')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('670ede13-2e6a-485c-b72a-c548a3e5d7a8', '51239E59-38B2-4229-B664-7374F464CF69' /* Entity: Committees: Meeting Governances */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '51239E59-38B2-4229-B664-7374F464CF69'), 'QuorumMet', 'Quorum Met', 'Whether parliamentary quorum was verified as met for this meeting.', 'bit', 1, 1, 0, TRUE, NULL, FALSE, TRUE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, TRUE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'df412205-5d82-47e9-8f74-3a0d1f04ced2' OR ("EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND "Name" = 'CallToOrderAt')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('df412205-5d82-47e9-8f74-3a0d1f04ced2', '51239E59-38B2-4229-B664-7374F464CF69' /* Entity: Committees: Meeting Governances */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '51239E59-38B2-4229-B664-7374F464CF69'), 'CallToOrderAt', 'Call To Order At', 'Timestamp when the chair formally called the meeting to order.', 'datetimeoffset', 10, 34, 7, TRUE, NULL, FALSE, TRUE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '615e17db-c270-42d1-aa55-99f3ac7df63c' OR ("EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND "Name" = 'AdjournedAt')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('615e17db-c270-42d1-aa55-99f3ac7df63c', '51239E59-38B2-4229-B664-7374F464CF69' /* Entity: Committees: Meeting Governances */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '51239E59-38B2-4229-B664-7374F464CF69'), 'AdjournedAt', 'Adjourned At', 'Timestamp when the meeting was formally adjourned.', 'datetimeoffset', 10, 34, 7, TRUE, NULL, FALSE, TRUE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '6f5e7b3c-6466-42b2-9ad1-25422ec5ecb9' OR ("EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND "Name" = 'HasExecutiveSession')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('6f5e7b3c-6466-42b2-9ad1-25422ec5ecb9', '51239E59-38B2-4229-B664-7374F464CF69' /* Entity: Committees: Meeting Governances */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '51239E59-38B2-4229-B664-7374F464CF69'), 'HasExecutiveSession', 'Has Executive Session', 'Whether the meeting includes a closed executive session.', 'bit', 1, 1, 0, FALSE, '(0)', FALSE, TRUE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '12390759-7fdf-4b50-a708-b66a475cb57d' OR ("EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND "Name" = 'PredictedQuorumRiskProbability')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('12390759-7fdf-4b50-a708-b66a475cb57d', '51239E59-38B2-4229-B664-7374F464CF69' /* Entity: Committees: Meeting Governances */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '51239E59-38B2-4229-B664-7374F464CF69'), 'PredictedQuorumRiskProbability', 'Predicted Quorum Risk Probability', 'Materialized probability (0.0000 to 1.0000) that this meeting will fail to achieve quorum.', 'decimal', 5, 5, 4, TRUE, NULL, FALSE, TRUE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '351d6158-57a9-4a4f-b5aa-443b36799806' OR ("EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND "Name" = 'PredictedQuorumRiskBand')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('351d6158-57a9-4a4f-b5aa-443b36799806', '51239E59-38B2-4229-B664-7374F464CF69' /* Entity: Committees: Meeting Governances */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '51239E59-38B2-4229-B664-7374F464CF69'), 'PredictedQuorumRiskBand', 'Predicted Quorum Risk Band', 'Materialized operational quorum risk band: Low, Medium, High, or Critical.', 'nvarchar', 40, 0, 0, TRUE, NULL, FALSE, TRUE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '31eb9005-9b01-4f0a-b0e0-756673416374' OR ("EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND "Name" = 'PredictedQuorumRiskScoredAt')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('31eb9005-9b01-4f0a-b0e0-756673416374', '51239E59-38B2-4229-B664-7374F464CF69' /* Entity: Committees: Meeting Governances */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '51239E59-38B2-4229-B664-7374F464CF69'), 'PredictedQuorumRiskScoredAt', 'Predicted Quorum Risk Scored At', 'Timestamp when quorum risk was last scored.', 'datetimeoffset', 10, 34, 7, TRUE, NULL, FALSE, TRUE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '2f6aaf8e-1806-43ca-8626-a67e8edec23f' OR ("EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND "Name" = '__mj_CreatedAt')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('2f6aaf8e-1806-43ca-8626-a67e8edec23f', '51239E59-38B2-4229-B664-7374F464CF69' /* Entity: Committees: Meeting Governances */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '51239E59-38B2-4229-B664-7374F464CF69'), '__mj_CreatedAt', 'Created At', NULL, 'datetimeoffset', 10, 34, 7, FALSE, 'getutcdate()', FALSE, FALSE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'd5d3bef8-88ab-49f3-a244-da3402e799c7' OR ("EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND "Name" = '__mj_UpdatedAt')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('d5d3bef8-88ab-49f3-a244-da3402e799c7', '51239E59-38B2-4229-B664-7374F464CF69' /* Entity: Committees: Meeting Governances */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '51239E59-38B2-4229-B664-7374F464CF69'), '__mj_UpdatedAt', 'Updated At', NULL, 'datetimeoffset', 10, 34, 7, FALSE, 'getutcdate()', FALSE, FALSE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'a0c5b4a5-895f-49c0-8da2-28f749a7081e' OR ("EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND "Name" = 'Meeting')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('a0c5b4a5-895f-49c0-8da2-28f749a7081e', '272BEFB5-727A-4525-B235-775A56B7ACBB' /* Entity: Committees: Artifacts */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB'), 'Meeting', 'Meeting', NULL, 'nvarchar', 510, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'a97aeb4b-b575-41ad-9ce4-c27224295567' OR ("EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND "Name" = 'AgendaItem')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('a97aeb4b-b575-41ad-9ce4-c27224295567', '272BEFB5-727A-4525-B235-775A56B7ACBB' /* Entity: Committees: Artifacts */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB'), 'AgendaItem', 'Agenda Item', NULL, 'nvarchar', 1000, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '103ce20a-91a7-429d-bb40-7968fe0751c0' OR ("EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND "Name" = 'Task')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('103ce20a-91a7-429d-bb40-7968fe0751c0', '272BEFB5-727A-4525-B235-775A56B7ACBB' /* Entity: Committees: Artifacts */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB'), 'Task', 'Task', NULL, 'nvarchar', 510, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '61f9a61f-4124-4894-a2f2-7bb01aec2d02' OR ("EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND "Name" = 'ArtifactType')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('61f9a61f-4124-4894-a2f2-7bb01aec2d02', '272BEFB5-727A-4525-B235-775A56B7ACBB' /* Entity: Committees: Artifacts */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB'), 'ArtifactType', 'Artifact Type', NULL, 'nvarchar', 200, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '66517bfc-8922-41b6-a332-4e7643a7c6c5' OR ("EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND "Name" = 'UploadedByPerson')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('66517bfc-8922-41b6-a332-4e7643a7c6c5', '272BEFB5-727A-4525-B235-775A56B7ACBB' /* Entity: Committees: Artifacts */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB'), 'UploadedByPerson', 'Uploaded By Person', NULL, 'nvarchar', 500, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'cef66c21-e860-425c-a802-07931aff8927' OR ("EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND "Name" = 'MJArtifact')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('cef66c21-e860-425c-a802-07931aff8927', '272BEFB5-727A-4525-B235-775A56B7ACBB' /* Entity: Committees: Artifacts */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB'), 'MJArtifact', 'MJ Artifact', NULL, 'nvarchar', 510, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '5d99daa3-9d82-4b8c-b779-0c89557962fa' OR ("EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" = 'SpaceTypeID')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('5d99daa3-9d82-4b8c-b779-0c89557962fa', '87BEDFA6-F149-4AF2-993C-81BD01169584' /* Entity: Committees: Terms */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 'SpaceTypeID', 'Space Type ID', NULL, 'uniqueidentifier', 16, 0, 0, FALSE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, TRUE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '0f109e4b-6d0a-45a1-acec-9d09660b6138' OR ("EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" = 'ParentID')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('0f109e4b-6d0a-45a1-acec-9d09660b6138', '87BEDFA6-F149-4AF2-993C-81BD01169584' /* Entity: Committees: Terms */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 'ParentID', 'Parent ID', NULL, 'uniqueidentifier', 16, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'd082f98a-fd38-44a3-926a-fa34af8ada5a' OR ("EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" = 'Name')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('d082f98a-fd38-44a3-926a-fa34af8ada5a', '87BEDFA6-F149-4AF2-993C-81BD01169584' /* Entity: Committees: Terms */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 'Name', 'Name', NULL, 'nvarchar', 400, 0, 0, FALSE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, TRUE, TRUE, FALSE, TRUE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'c1cbd707-bac1-4f7e-aee7-5e109f4eb9ad' OR ("EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" = 'Description')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('c1cbd707-bac1-4f7e-aee7-5e109f4eb9ad', '87BEDFA6-F149-4AF2-993C-81BD01169584' /* Entity: Committees: Terms */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 'Description', 'Description', NULL, 'nvarchar', -1, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'a0e772b1-80ac-46b8-9182-fabffc283ff9' OR ("EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" = 'OwnerID')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('a0e772b1-80ac-46b8-9182-fabffc283ff9', '87BEDFA6-F149-4AF2-993C-81BD01169584' /* Entity: Committees: Terms */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 'OwnerID', 'Owner ID', NULL, 'uniqueidentifier', 16, 0, 0, FALSE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '85a747ec-a9f5-42f0-962f-91da5c9e8c73' OR ("EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" = 'InheritsMembership')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('85a747ec-a9f5-42f0-962f-91da5c9e8c73', '87BEDFA6-F149-4AF2-993C-81BD01169584' /* Entity: Committees: Terms */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 'InheritsMembership', 'Inherits Membership', NULL, 'bit', 1, 1, 0, FALSE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'fc72a250-28d6-4fd2-bd75-7c91274979c5' OR ("EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" = 'AgentRetrieval')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('fc72a250-28d6-4fd2-bd75-7c91274979c5', '87BEDFA6-F149-4AF2-993C-81BD01169584' /* Entity: Committees: Terms */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 'AgentRetrieval', 'Agent Retrieval', NULL, 'nvarchar', 60, 0, 0, FALSE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '7e67dc9a-b3ca-4467-9044-7265e0a78aa3' OR ("EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" = 'StartedAt')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('7e67dc9a-b3ca-4467-9044-7265e0a78aa3', '87BEDFA6-F149-4AF2-993C-81BD01169584' /* Entity: Committees: Terms */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 'StartedAt', 'Started At', NULL, 'datetimeoffset', 10, 34, 7, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '36ed235f-b422-4a07-ab42-5ca2e6eb342f' OR ("EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" = 'ClosedAt')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('36ed235f-b422-4a07-ab42-5ca2e6eb342f', '87BEDFA6-F149-4AF2-993C-81BD01169584' /* Entity: Committees: Terms */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 'ClosedAt', 'Closed At', NULL, 'datetimeoffset', 10, 34, 7, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '831be316-369f-4195-a5b1-3d6a01b36228' OR ("EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" = 'AllowParentAssignees')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('831be316-369f-4195-a5b1-3d6a01b36228', '87BEDFA6-F149-4AF2-993C-81BD01169584' /* Entity: Committees: Terms */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 'AllowParentAssignees', 'Allow Parent Assignees', NULL, 'bit', 1, 1, 0, FALSE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'b8d8bcd9-7f9e-4dfe-bc06-4b28c105e086' OR ("EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" = 'PlannedCloseAt')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('b8d8bcd9-7f9e-4dfe-bc06-4b28c105e086', '87BEDFA6-F149-4AF2-993C-81BD01169584' /* Entity: Committees: Terms */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 'PlannedCloseAt', 'Planned Close At', NULL, 'datetimeoffset', 10, 34, 7, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'bc97dc06-986d-4aa9-9a10-8368cda9fadf' OR ("EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" = 'IconClass')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('bc97dc06-986d-4aa9-9a10-8368cda9fadf', '87BEDFA6-F149-4AF2-993C-81BD01169584' /* Entity: Committees: Terms */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 'IconClass', 'Icon Class', NULL, 'nvarchar', 200, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '8a532ce3-a50e-4636-8d93-b5f75689fd9a' OR ("EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" = 'Color')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('8a532ce3-a50e-4636-8d93-b5f75689fd9a', '87BEDFA6-F149-4AF2-993C-81BD01169584' /* Entity: Committees: Terms */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 'Color', 'Color', NULL, 'nvarchar', 100, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'deec4931-efa3-41d8-b6d5-0646672976dd' OR ("EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" = 'BackgroundImageURL')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('deec4931-efa3-41d8-b6d5-0646672976dd', '87BEDFA6-F149-4AF2-993C-81BD01169584' /* Entity: Committees: Terms */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 'BackgroundImageURL', 'Background Image URL', NULL, 'nvarchar', 2000, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'e3bbd37b-9be3-41be-b142-f081c471ce46' OR ("EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" = 'Configuration')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('e3bbd37b-9be3-41be-b142-f081c471ce46', '87BEDFA6-F149-4AF2-993C-81BD01169584' /* Entity: Committees: Terms */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 'Configuration', 'Configuration', NULL, 'nvarchar', -1, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '8c44f1ff-749b-45f8-b9ee-0fecc6bc06ca' OR ("EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" = 'StatusID')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('8c44f1ff-749b-45f8-b9ee-0fecc6bc06ca', '87BEDFA6-F149-4AF2-993C-81BD01169584' /* Entity: Committees: Terms */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 'StatusID', 'Status ID', NULL, 'uniqueidentifier', 16, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '1b40fc1a-264e-4e25-aa72-d516c3ae21ef' OR ("EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "Name" = 'ImageURL')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('1b40fc1a-264e-4e25-aa72-d516c3ae21ef', '87BEDFA6-F149-4AF2-993C-81BD01169584' /* Entity: Committees: Terms */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 'ImageURL', 'Image URL', NULL, 'nvarchar', -1, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'a3fd2da9-05da-46be-8303-6939d31f9bd9' OR ("EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND "Name" = 'Artifact')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('a3fd2da9-05da-46be-8303-6939d31f9bd9', '0EC944F9-F908-4662-87B2-E57077A873FF' /* Entity: Committees: Minutes */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF'), 'Artifact', 'Artifact', NULL, 'nvarchar', 510, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '636204df-588c-4fcf-9fd9-5eb52eb7b525' OR ("EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND "Name" = 'Meeting')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('636204df-588c-4fcf-9fd9-5eb52eb7b525', '0EC944F9-F908-4662-87B2-E57077A873FF' /* Entity: Committees: Minutes */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF'), 'Meeting', 'Meeting', NULL, 'nvarchar', 510, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'ba6dc065-46c0-4979-820b-de45e57a703b' OR ("EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND "Name" = 'ApprovedByMeeting')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('ba6dc065-46c0-4979-820b-de45e57a703b', '0EC944F9-F908-4662-87B2-E57077A873FF' /* Entity: Committees: Minutes */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF'), 'ApprovedByMeeting', 'Approved By Meeting', NULL, 'nvarchar', 510, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '4ace6d1c-51ac-4d4f-8536-b18fc93181a8' OR ("EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND "Name" = 'MJArtifact')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('4ace6d1c-51ac-4d4f-8536-b18fc93181a8', '0EC944F9-F908-4662-87B2-E57077A873FF' /* Entity: Committees: Minutes */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF'), 'MJArtifact', 'MJ Artifact', NULL, 'nvarchar', 510, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '93063529-b2da-4b9a-b4bf-69d8c302b6a9' OR ("EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND "Name" = 'ApprovedArtifactVersion')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('93063529-b2da-4b9a-b4bf-69d8c302b6a9', '0EC944F9-F908-4662-87B2-E57077A873FF' /* Entity: Committees: Minutes */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF'), 'ApprovedArtifactVersion', 'Approved Artifact Version', NULL, 'nvarchar', 510, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

/* SQL text to sync entity unique keys (1 added, 0 updated, 0 removed) */
INSERT INTO "__mj"."EntityUniqueKey" (
  "ID",
  "EntityID",
  "Name",
  "FieldNames",
  "FilterDefinition"
)
VALUES
  (
    '2e0cacf9-1673-43fe-9559-01120ad4a5ce',
    '51239E59-38B2-4229-B664-7374F464CF69',
    'UQ_MeetingGovernance_Meeting',
    'MeetingID',
    NULL
  );
/* Update IS-A parent field SpaceTypeID on Committees: Committees */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'uniqueidentifier', "Length" = 16, "Precision" = 0, "Scale" = 0, "AllowsNull" = FALSE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = '01596359-EC4B-449C-BA16-316DE4B92A4E', "RelatedEntityFieldName" = 'ID', "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = '4F09227C-E70F-4CB6-BFC2-63BA97C5D6F0';
/* Update IS-A parent field ParentID on Committees: Committees */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'uniqueidentifier', "Length" = 16, "Precision" = 0, "Scale" = 0, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB', "RelatedEntityFieldName" = 'ID', "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = 'CE9BAF1B-8D45-496A-8F2A-D140BA3BF1BC';
/* Update IS-A parent field Name on Committees: Committees */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'nvarchar', "Length" = 400, "Precision" = 0, "Scale" = 0, "AllowsNull" = FALSE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = 'FE10769A-9707-4032-B288-834C1838DB5D';
/* Update IS-A parent field Description on Committees: Committees */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'nvarchar', "Length" = -1, "Precision" = 0, "Scale" = 0, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = 'E10CB50D-E8EC-4364-BB13-F6AD1191BC9C';
/* Update IS-A parent field OwnerID on Committees: Committees */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'uniqueidentifier', "Length" = 16, "Precision" = 0, "Scale" = 0, "AllowsNull" = FALSE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = 'E1238F34-2837-EF11-86D4-6045BDEE16E6', "RelatedEntityFieldName" = 'ID', "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = 'EEEC573D-736E-43C9-BB0F-662F0FB144FC';
/* Update IS-A parent field InheritsMembership on Committees: Committees */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'bit', "Length" = 1, "Precision" = 1, "Scale" = 0, "AllowsNull" = FALSE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = 'FF9E3573-57DB-48C5-A10A-DF17483F08ED';
/* Update IS-A parent field AgentRetrieval on Committees: Committees */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'nvarchar', "Length" = 60, "Precision" = 0, "Scale" = 0, "AllowsNull" = FALSE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = 'CB8E173D-2EF0-48AF-85D8-899424E9864B';
/* Update IS-A parent field StartedAt on Committees: Committees */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'datetimeoffset', "Length" = 10, "Precision" = 34, "Scale" = 7, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = '06282140-6BCA-497F-B075-7EB79F522CE8';
/* Update IS-A parent field ClosedAt on Committees: Committees */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'datetimeoffset', "Length" = 10, "Precision" = 34, "Scale" = 7, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = '2A944A7C-C69E-4DFA-B0AC-0EEDF1C1649F';
/* Update IS-A parent field AllowParentAssignees on Committees: Committees */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'bit', "Length" = 1, "Precision" = 1, "Scale" = 0, "AllowsNull" = FALSE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = '564E957E-D3F6-42F0-A5C7-A5C1578F4FFD';
/* Update IS-A parent field PlannedCloseAt on Committees: Committees */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'datetimeoffset', "Length" = 10, "Precision" = 34, "Scale" = 7, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = 'A0A6881E-7C28-44B1-A9BC-6BB760588339';
/* Update IS-A parent field IconClass on Committees: Committees */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'nvarchar', "Length" = 200, "Precision" = 0, "Scale" = 0, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = 'D43C7BC8-AD3E-4168-B80B-AB80BA50D5EE';
/* Update IS-A parent field Color on Committees: Committees */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'nvarchar', "Length" = 100, "Precision" = 0, "Scale" = 0, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = '4D055FAD-182D-42C0-BA33-0A613CB61C30';
/* Update IS-A parent field BackgroundImageURL on Committees: Committees */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'nvarchar', "Length" = 2000, "Precision" = 0, "Scale" = 0, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = 'E8433D58-5033-49FE-A3C9-2F0F3038ABD1';
/* Update IS-A parent field Configuration on Committees: Committees */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'nvarchar', "Length" = -1, "Precision" = 0, "Scale" = 0, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = '6DFD372B-5FDB-4BE0-A371-E67EC878C4E2';
/* Update IS-A parent field StatusID on Committees: Committees */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'uniqueidentifier', "Length" = 16, "Precision" = 0, "Scale" = 0, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = '106DF2B5-DF08-48EE-A0E1-26C329DC0343', "RelatedEntityFieldName" = 'ID', "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = '24EED046-592A-4A7B-969F-1CF674881571';
/* Update IS-A parent field ImageURL on Committees: Committees */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'nvarchar', "Length" = -1, "Precision" = 0, "Scale" = 0, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = '2B6B54BA-F13D-4B93-906F-B340579A8ECF';
/* Update entity timestamp for Committees: Committees after IS-A field sync */
UPDATE "__mj"."Entity" SET "__mj_UpdatedAt" = NOW()
WHERE
  "ID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';
/* Update IS-A parent field SpaceTypeID on Committees: Terms */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'uniqueidentifier', "Length" = 16, "Precision" = 0, "Scale" = 0, "AllowsNull" = FALSE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = '01596359-EC4B-449C-BA16-316DE4B92A4E', "RelatedEntityFieldName" = 'ID', "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = '5D99DAA3-9D82-4B8C-B779-0C89557962FA';
/* Update IS-A parent field ParentID on Committees: Terms */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'uniqueidentifier', "Length" = 16, "Precision" = 0, "Scale" = 0, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB', "RelatedEntityFieldName" = 'ID', "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = '0F109E4B-6D0A-45A1-ACEC-9D09660B6138';
/* Update IS-A parent field Name on Committees: Terms */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'nvarchar', "Length" = 400, "Precision" = 0, "Scale" = 0, "AllowsNull" = FALSE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = 'D082F98A-FD38-44A3-926A-FA34AF8ADA5A';
/* Update IS-A parent field Description on Committees: Terms */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'nvarchar', "Length" = -1, "Precision" = 0, "Scale" = 0, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = 'C1CBD707-BAC1-4F7E-AEE7-5E109F4EB9AD';
/* Update IS-A parent field OwnerID on Committees: Terms */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'uniqueidentifier', "Length" = 16, "Precision" = 0, "Scale" = 0, "AllowsNull" = FALSE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = 'E1238F34-2837-EF11-86D4-6045BDEE16E6', "RelatedEntityFieldName" = 'ID', "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = 'A0E772B1-80AC-46B8-9182-FABFFC283FF9';
/* Update IS-A parent field InheritsMembership on Committees: Terms */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'bit', "Length" = 1, "Precision" = 1, "Scale" = 0, "AllowsNull" = FALSE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = '85A747EC-A9F5-42F0-962F-91DA5C9E8C73';
/* Update IS-A parent field AgentRetrieval on Committees: Terms */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'nvarchar', "Length" = 60, "Precision" = 0, "Scale" = 0, "AllowsNull" = FALSE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = 'FC72A250-28D6-4FD2-BD75-7C91274979C5';
/* Update IS-A parent field StartedAt on Committees: Terms */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'datetimeoffset', "Length" = 10, "Precision" = 34, "Scale" = 7, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = '7E67DC9A-B3CA-4467-9044-7265E0A78AA3';
/* Update IS-A parent field ClosedAt on Committees: Terms */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'datetimeoffset', "Length" = 10, "Precision" = 34, "Scale" = 7, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = '36ED235F-B422-4A07-AB42-5CA2E6EB342F';
/* Update IS-A parent field AllowParentAssignees on Committees: Terms */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'bit', "Length" = 1, "Precision" = 1, "Scale" = 0, "AllowsNull" = FALSE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = '831BE316-369F-4195-A5B1-3D6A01B36228';
/* Update IS-A parent field PlannedCloseAt on Committees: Terms */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'datetimeoffset', "Length" = 10, "Precision" = 34, "Scale" = 7, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = 'B8D8BCD9-7F9E-4DFE-BC06-4B28C105E086';
/* Update IS-A parent field IconClass on Committees: Terms */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'nvarchar', "Length" = 200, "Precision" = 0, "Scale" = 0, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = 'BC97DC06-986D-4AA9-9A10-8368CDA9FADF';
/* Update IS-A parent field Color on Committees: Terms */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'nvarchar', "Length" = 100, "Precision" = 0, "Scale" = 0, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = '8A532CE3-A50E-4636-8D93-B5F75689FD9A';
/* Update IS-A parent field BackgroundImageURL on Committees: Terms */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'nvarchar', "Length" = 2000, "Precision" = 0, "Scale" = 0, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = 'DEEC4931-EFA3-41D8-B6D5-0646672976DD';
/* Update IS-A parent field Configuration on Committees: Terms */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'nvarchar', "Length" = -1, "Precision" = 0, "Scale" = 0, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = 'E3BBD37B-9BE3-41BE-B142-F081C471CE46';
/* Update IS-A parent field StatusID on Committees: Terms */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'uniqueidentifier', "Length" = 16, "Precision" = 0, "Scale" = 0, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = '106DF2B5-DF08-48EE-A0E1-26C329DC0343', "RelatedEntityFieldName" = 'ID', "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = '8C44F1FF-749B-45F8-B9EE-0FECC6BC06CA';
/* Update IS-A parent field ImageURL on Committees: Terms */
UPDATE "__mj"."EntityField" SET "IsVirtual" = TRUE, "Type" = 'nvarchar', "Length" = -1, "Precision" = 0, "Scale" = 0, "AllowsNull" = TRUE, "AllowUpdateAPI" = TRUE, "IncludeRelatedEntityNameFieldInBaseView" = FALSE, "RelatedEntityID" = NULL, "RelatedEntityFieldName" = NULL, "RelatedEntityDisplayType" = 'Search'
WHERE
  "ID" = '1B40FC1A-264E-4E25-AA72-D516C3AE21EF';
/* Update entity timestamp for Committees: Terms after IS-A field sync */
UPDATE "__mj"."Entity" SET "__mj_UpdatedAt" = NOW()
WHERE
  "ID" = '87BEDFA6-F149-4AF2-993C-81BD01169584';
/* SQL text to sync 4 entity field value row(s) for entity field ID 351D6158-57A9-4A4F-B5AA-443B36799806 */
INSERT INTO "__mj"."EntityFieldValue" (
  "ID",
  "EntityFieldID",
  "Sequence",
  "Value",
  "Code",
  "Source",
  "__mj_CreatedAt",
  "__mj_UpdatedAt"
)
VALUES
  (
    'c7a8abef-64d3-439a-b83e-78957b2c05f1',
    '351D6158-57A9-4A4F-B5AA-443B36799806',
    1,
    'Critical',
    'Critical',
    'Check',
    NOW(),
    NOW()
  );
INSERT INTO "__mj"."EntityFieldValue" (
  "ID",
  "EntityFieldID",
  "Sequence",
  "Value",
  "Code",
  "Source",
  "__mj_CreatedAt",
  "__mj_UpdatedAt"
)
VALUES
  (
    'bd2b2907-9050-4f9f-9b66-d67ea9488132',
    '351D6158-57A9-4A4F-B5AA-443B36799806',
    2,
    'High',
    'High',
    'Check',
    NOW(),
    NOW()
  );
INSERT INTO "__mj"."EntityFieldValue" (
  "ID",
  "EntityFieldID",
  "Sequence",
  "Value",
  "Code",
  "Source",
  "__mj_CreatedAt",
  "__mj_UpdatedAt"
)
VALUES
  (
    'a7ff6d48-df0c-4a07-94cb-c7a5308abbb1',
    '351D6158-57A9-4A4F-B5AA-443B36799806',
    3,
    'Low',
    'Low',
    'Check',
    NOW(),
    NOW()
  );
INSERT INTO "__mj"."EntityFieldValue" (
  "ID",
  "EntityFieldID",
  "Sequence",
  "Value",
  "Code",
  "Source",
  "__mj_CreatedAt",
  "__mj_UpdatedAt"
)
VALUES
  (
    '03df4beb-55e3-4315-afba-93804a241b53',
    '351D6158-57A9-4A4F-B5AA-443B36799806',
    4,
    'Medium',
    'Medium',
    'Check',
    NOW(),
    NOW()
  );
/* SQL text to update ValueListType for entity field ID 351D6158-57A9-4A4F-B5AA-443B36799806 */
UPDATE "__mj"."EntityField" SET "ValueListType" = 'List'
WHERE
  "ID" = '351D6158-57A9-4A4F-B5AA-443B36799806';
/* Deterministic search-flag hygiene — clear AllowUserSearchAPI */
UPDATE "__mj"."Entity" SET "AllowUserSearchAPI" = FALSE
WHERE
  "ID" IN (
    SELECT
      "e"."ID"
    FROM "__mj"."Entity" AS "e"
    WHERE
      "e"."AllowUserSearchAPI" = TRUE
      AND "e"."AutoUpdateAllowUserSearchAPI" = TRUE
      AND "e"."VirtualEntity" = FALSE
      AND COALESCE("e"."FullTextSearchEnabled", FALSE) = FALSE
      AND "e"."SchemaName" IN ('__mj_BizAppsCommittees')
      AND NOT EXISTS(
        SELECT
          1
        FROM "__mj"."EntityField" AS "f2"
        WHERE
          "f2"."EntityID" = "e"."ID" AND "f2"."IncludeInUserSearchAPI" = TRUE
      )
  );
/* Create Entity Relationship: MJ_BizApps_Tasks: Meeting Agenda Items -> Committees: Comments (One To Many via AgendaItemID) */;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityRelationship" WHERE "ID" = 'e4c53f28-bc0d-4971-94cf-a5d3f6193c67' OR ("EntityID" = '9C171F1D-86F9-4630-8548-1DC6163272CA' AND "RelatedEntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND "RelatedEntityJoinField" = 'AgendaItemID')) THEN
    INSERT INTO "__mj"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('e4c53f28-bc0d-4971-94cf-a5d3f6193c67', '9C171F1D-86F9-4630-8548-1DC6163272CA', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'AgendaItemID', 'One To Many', TRUE, TRUE, 3, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityRelationship" WHERE "ID" = 'b3875127-9ebe-4ee5-9c21-bc5a0660d1f9' OR ("EntityID" = '9C171F1D-86F9-4630-8548-1DC6163272CA' AND "RelatedEntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND "RelatedEntityJoinField" = 'AgendaItemID')) THEN
    INSERT INTO "__mj"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('b3875127-9ebe-4ee5-9c21-bc5a0660d1f9', '9C171F1D-86F9-4630-8548-1DC6163272CA', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', 'AgendaItemID', 'One To Many', TRUE, TRUE, 4, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityRelationship" WHERE "ID" = '7e4d6155-1109-4cd8-80cb-14c05c09c5c3' OR ("EntityID" = '9C171F1D-86F9-4630-8548-1DC6163272CA' AND "RelatedEntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND "RelatedEntityJoinField" = 'AgendaItemID')) THEN
    INSERT INTO "__mj"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('7e4d6155-1109-4cd8-80cb-14c05c09c5c3', '9C171F1D-86F9-4630-8548-1DC6163272CA', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'AgendaItemID', 'One To Many', TRUE, TRUE, 5, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityRelationship" WHERE "ID" = 'f62f2ab4-b3bf-4b33-909e-5a7aa7161415' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "RelatedEntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND "RelatedEntityJoinField" = 'CommitteeID')) THEN
    INSERT INTO "__mj"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('f62f2ab4-b3bf-4b33-909e-5a7aa7161415', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'CommitteeID', 'One To Many', TRUE, TRUE, 1, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityRelationship" WHERE "ID" = 'fb59af58-14c4-4c65-b0d9-2556bd896bbb' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "RelatedEntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND "RelatedEntityJoinField" = 'CommitteeID')) THEN
    INSERT INTO "__mj"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('fb59af58-14c4-4c65-b0d9-2556bd896bbb', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', 'CommitteeID', 'One To Many', TRUE, TRUE, 2, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityRelationship" WHERE "ID" = '08808600-1f45-4c8e-beee-b073f333a3cc' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "RelatedEntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND "RelatedEntityJoinField" = 'CommitteeID')) THEN
    INSERT INTO "__mj"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('08808600-1f45-4c8e-beee-b073f333a3cc', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', '51239E59-38B2-4229-B664-7374F464CF69', 'CommitteeID', 'One To Many', TRUE, TRUE, 3, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityRelationship" WHERE "ID" = 'b7b538dd-257e-4dc2-84fc-70851025ff2a' OR ("EntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "RelatedEntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND "RelatedEntityJoinField" = 'CommitteeID')) THEN
    INSERT INTO "__mj"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('b7b538dd-257e-4dc2-84fc-70851025ff2a', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'CommitteeID', 'One To Many', TRUE, TRUE, 4, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityRelationship" WHERE "ID" = 'a336cdfd-e90a-466c-a9d3-939b7cfb44f9' OR ("EntityID" = 'D8B37817-4EB1-414C-9273-5977AB80DB63' AND "RelatedEntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND "RelatedEntityJoinField" = 'MeetingID')) THEN
    INSERT INTO "__mj"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('a336cdfd-e90a-466c-a9d3-939b7cfb44f9', 'D8B37817-4EB1-414C-9273-5977AB80DB63', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'MeetingID', 'One To Many', TRUE, TRUE, 6, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityRelationship" WHERE "ID" = 'ca93d299-854a-4455-8e8d-686e4c6143b1' OR ("EntityID" = 'D8B37817-4EB1-414C-9273-5977AB80DB63' AND "RelatedEntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND "RelatedEntityJoinField" = 'MeetingID')) THEN
    INSERT INTO "__mj"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('ca93d299-854a-4455-8e8d-686e4c6143b1', 'D8B37817-4EB1-414C-9273-5977AB80DB63', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', 'MeetingID', 'One To Many', TRUE, TRUE, 7, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityRelationship" WHERE "ID" = '8fa42ae6-da84-459a-8af5-541bdf71e4da' OR ("EntityID" = 'D8B37817-4EB1-414C-9273-5977AB80DB63' AND "RelatedEntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND "RelatedEntityJoinField" = 'MeetingID')) THEN
    INSERT INTO "__mj"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('8fa42ae6-da84-459a-8af5-541bdf71e4da', 'D8B37817-4EB1-414C-9273-5977AB80DB63', '51239E59-38B2-4229-B664-7374F464CF69', 'MeetingID', 'One To Many', TRUE, TRUE, 8, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityRelationship" WHERE "ID" = '064ad52a-d9c7-419b-bc4e-f5231c2c228b' OR ("EntityID" = 'D8B37817-4EB1-414C-9273-5977AB80DB63' AND "RelatedEntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND "RelatedEntityJoinField" = 'MeetingID')) THEN
    INSERT INTO "__mj"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('064ad52a-d9c7-419b-bc4e-f5231c2c228b', 'D8B37817-4EB1-414C-9273-5977AB80DB63', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'MeetingID', 'One To Many', TRUE, TRUE, 9, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityRelationship" WHERE "ID" = 'bafb1f8e-a1a0-44f6-90c6-e96bbf61cab7' OR ("EntityID" = 'D8B37817-4EB1-414C-9273-5977AB80DB63' AND "RelatedEntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND "RelatedEntityJoinField" = 'MeetingID')) THEN
    INSERT INTO "__mj"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('bafb1f8e-a1a0-44f6-90c6-e96bbf61cab7', 'D8B37817-4EB1-414C-9273-5977AB80DB63', '0EC944F9-F908-4662-87B2-E57077A873FF', 'MeetingID', 'One To Many', TRUE, TRUE, 10, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityRelationship" WHERE "ID" = 'df567828-40ba-47c1-a599-9829eadb3c86' OR ("EntityID" = 'D8B37817-4EB1-414C-9273-5977AB80DB63' AND "RelatedEntityID" = '0EC944F9-F908-4662-87B2-E57077A873FF' AND "RelatedEntityJoinField" = 'ApprovedByMeetingID')) THEN
    INSERT INTO "__mj"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('df567828-40ba-47c1-a599-9829eadb3c86', 'D8B37817-4EB1-414C-9273-5977AB80DB63', '0EC944F9-F908-4662-87B2-E57077A873FF', 'ApprovedByMeetingID', 'One To Many', TRUE, TRUE, 11, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityRelationship" WHERE "ID" = '7820549f-3e26-4b33-a57f-136ec55fe30e' OR ("EntityID" = '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB' AND "RelatedEntityID" = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND "RelatedEntityJoinField" = 'ID')) THEN
    INSERT INTO "__mj"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('7820549f-3e26-4b33-a57f-136ec55fe30e', '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', 'ID', 'One To Many', TRUE, TRUE, 15, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityRelationship" WHERE "ID" = 'd3707d5d-01ca-421a-ae51-bcfb80edd67d' OR ("EntityID" = '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB' AND "RelatedEntityID" = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND "RelatedEntityJoinField" = 'ID')) THEN
    INSERT INTO "__mj"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('d3707d5d-01ca-421a-ae51-bcfb80edd67d', '3648DC35-1DC4-4ED6-A1A6-5D87271A54DB', '87BEDFA6-F149-4AF2-993C-81BD01169584', 'ID', 'One To Many', TRUE, TRUE, 16, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityRelationship" WHERE "ID" = '8d5f8697-50a3-4130-a7cd-1e41cc3b7348' OR ("EntityID" = '1CDB21F9-F6B6-4E5D-ABA8-5ED6231813FE' AND "RelatedEntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND "RelatedEntityJoinField" = 'VotingElectionID')) THEN
    INSERT INTO "__mj"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('8d5f8697-50a3-4130-a7cd-1e41cc3b7348', '1CDB21F9-F6B6-4E5D-ABA8-5ED6231813FE', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', 'VotingElectionID', 'One To Many', TRUE, TRUE, 14, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '95d98c42-5edd-47fd-8f08-a6efb09feb00' OR ("EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND "Name" = 'Committee')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('95d98c42-5edd-47fd-8f08-a6efb09feb00', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' /* Entity: Committees: Comments */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'), 'Committee', 'Committee', NULL, 'nvarchar', 400, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = 'e779ad7e-8974-43c2-9c36-21bb9a99655b' OR ("EntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND "Name" = 'Term')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('e779ad7e-8974-43c2-9c36-21bb9a99655b', 'F8FADBBE-A323-48FB-8395-3B543729F6E6' /* Entity: Committees: Memberships */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'F8FADBBE-A323-48FB-8395-3B543729F6E6'), 'Term', 'Term', NULL, 'nvarchar', 400, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '9bbe1650-6968-4a7e-8a0d-61481628ac5c' OR ("EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND "Name" = 'Committee')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('9bbe1650-6968-4a7e-8a0d-61481628ac5c', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' /* Entity: Committees: Motions */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A'), 'Committee', 'Committee', NULL, 'nvarchar', 400, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '667dbbd9-4dc1-47fd-812e-f582354139d1' OR ("EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND "Name" = 'VotingElection')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('667dbbd9-4dc1-47fd-812e-f582354139d1', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' /* Entity: Committees: Motions */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A'), 'VotingElection', 'Voting Election', NULL, 'nvarchar', 510, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '082581d3-8442-4742-9aee-f7df9c7bc39f' OR ("EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND "Name" = 'Meeting')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('082581d3-8442-4742-9aee-f7df9c7bc39f', '51239E59-38B2-4229-B664-7374F464CF69' /* Entity: Committees: Meeting Governances */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '51239E59-38B2-4229-B664-7374F464CF69'), 'Meeting', 'Meeting', NULL, 'nvarchar', 510, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '6dc1f0dd-5c17-4934-8ac8-2584efd68f8a' OR ("EntityID" = '51239E59-38B2-4229-B664-7374F464CF69' AND "Name" = 'Committee')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('6dc1f0dd-5c17-4934-8ac8-2584efd68f8a', '51239E59-38B2-4229-B664-7374F464CF69' /* Entity: Committees: Meeting Governances */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '51239E59-38B2-4229-B664-7374F464CF69'), 'Committee', 'Committee', NULL, 'nvarchar', 400, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "__mj"."EntityField" WHERE "ID" = '058e28fb-41c1-47d0-a73b-c4a0865c7cff' OR ("EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND "Name" = 'Committee')) THEN
    INSERT INTO "__mj"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('058e28fb-41c1-47d0-a73b-c4a0865c7cff', '272BEFB5-727A-4525-B235-775A56B7ACBB' /* Entity: Committees: Artifacts */, (SELECT COALESCE(MAX("Sequence"), 0) + 1 FROM "__mj"."EntityField" WHERE "EntityID" = '272BEFB5-727A-4525-B235-775A56B7ACBB'), 'Committee', 'Committee', NULL, 'nvarchar', 400, 0, 0, TRUE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

/* Translated spUpdateEntityFieldRelatedEntityNameFieldMap calls */
SELECT "__mj"."spUpdateEntityFieldRelatedEntityNameFieldMap"('A8BC5F76-E359-492E-86D1-3769F499AF81'::uuid, 'Meeting');
SELECT "__mj"."spUpdateEntityFieldRelatedEntityNameFieldMap"('40A6BBE1-34AD-4F8D-B0A6-E81D255D2FB1'::uuid, 'Committee');
SELECT "__mj"."spUpdateEntityFieldRelatedEntityNameFieldMap"('B8FD6776-32A7-4591-BE2E-9A045A5765CF'::uuid, 'Committee');
SELECT "__mj"."spUpdateEntityFieldRelatedEntityNameFieldMap"('0168952A-CCA7-4583-893A-06C480854B0F'::uuid, 'VotingElection');

-- Restore FK RelatedEntityID + RelatedEntityFieldName metadata for IsA Spaces and Tasks Meeting/AgendaItem FKs
UPDATE "__mj"."EntityField"
SET "RelatedEntityID" = '3648dc35-1dc4-4ed6-a1a6-5d87271a54db'::uuid,
    "RelatedEntityFieldName" = 'ID',
    "__mj_UpdatedAt" = NOW()
WHERE "EntityID" IN (
  'a5da88a1-aa21-4a3f-b1c4-42652fb440ce'::uuid, -- Committees: Committees
  '87bedfa6-f149-4af2-993c-81bd01169584'::uuid  -- Committees: Terms
) AND "Name" = 'ID';

UPDATE "__mj"."EntityField"
SET "RelatedEntityID" = 'd8b37817-4eb1-414c-9273-5977ab80db63'::uuid, -- MJ_BizApps_Tasks: Meetings
    "RelatedEntityFieldName" = 'ID',
    "__mj_UpdatedAt" = NOW()
WHERE (
  "EntityID" IN (
    '272befb5-727a-4525-b235-775a56b7acbb'::uuid, -- Committees: Artifacts
    'c1cef804-aa80-47a0-9750-2a4c5227b6df'::uuid, -- Committees: Comments
    '0ec944f9-f908-4662-87b2-e57077a873ff'::uuid, -- Committees: Minutes
    'aaaee71b-d7cf-4628-bed0-59d43256e46a'::uuid  -- Committees: Motions
  ) AND "Name" = 'MeetingID'
) OR (
  "EntityID" = '0ec944f9-f908-4662-87b2-e57077a873ff'::uuid AND "Name" = 'ApprovedByMeetingID'
);

UPDATE "__mj"."EntityField"
SET "RelatedEntityID" = '9c171f1d-86f9-4630-8548-1dc6163272ca'::uuid, -- MJ_BizApps_Tasks: Meeting Agenda Items
    "RelatedEntityFieldName" = 'ID',
    "__mj_UpdatedAt" = NOW()
WHERE "EntityID" IN (
  '272befb5-727a-4525-b235-775a56b7acbb'::uuid, -- Committees: Artifacts
  'c1cef804-aa80-47a0-9750-2a4c5227b6df'::uuid, -- Committees: Comments
  'aaaee71b-d7cf-4628-bed0-59d43256e46a'::uuid  -- Committees: Motions
) AND "Name" = 'AgendaItemID';

-- ===================== CodeGen (native PG, baked) =====================

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Committees
-- Item: Index for Foreign Keys
-- ============================================================
-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Committee'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'TypeID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_committee_type_id"
            ON "__mj_bizappscommittees"."Committee" ("TypeID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Committee'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'OrganizationID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_committee_organization_id"
            ON "__mj_bizappscommittees"."Committee" ("OrganizationID");
    END IF;
END
$$;

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Committees
-- Item: vwCommittees
-- ============================================================

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Committees: Committees
-----               SCHEMA:      __mj_bizappscommittees
-----               BASE TABLE:  Committee
-----               PRIMARY KEY: ID
------------------------------------------------------------
DO $vw_regen$
DECLARE
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW "__mj_bizappscommittees"."vwCommittees"
AS
SELECT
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
    mjBizAppsCommitteesType_TypeID."Name" AS "Type",
    mjbizappscommonOrganization_OrganizationID."Name" AS "Organization"
FROM
    "__mj_bizappscommittees"."Committee" AS c
INNER JOIN
    "__mj_bizappscollaboration"."Space" AS __mj_isa_p1
  ON
    "c"."ID" = __mj_isa_p1."ID"
LEFT OUTER JOIN
    "__mj_bizappscommittees"."Type" AS mjBizAppsCommitteesType_TypeID
  ON
    "c"."TypeID" = mjBizAppsCommitteesType_TypeID."ID"
LEFT OUTER JOIN
    "__mj_bizappscommon"."Organization" AS mjbizappscommonOrganization_OrganizationID
  ON
    "c"."OrganizationID" = mjbizappscommonOrganization_OrganizationID."ID"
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
        AND tc.relname = 'vwCommittees'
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
                           AND tc.relname = 'vwCommittees'
                           AND tc.relkind IN ('v', 'm')))
        AND (pp.prorettype = c.reltype
             OR EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass
                          AND d.objid = pp.oid
                          AND d.refobjid = c.oid))
  );

  DROP VIEW IF EXISTS "__mj_bizappscommittees"."vwCommittees" CASCADE;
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
GRANT SELECT ON "__mj_bizappscommittees"."vwCommittees" TO "cdp_UI";
GRANT SELECT ON "__mj_bizappscommittees"."vwCommittees" TO "cdp_Developer";
GRANT SELECT ON "__mj_bizappscommittees"."vwCommittees" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Committees
-- Item: spCreateCommittee
-- ============================================================

------------------------------------------------------------
----- CREATE FUNCTION FOR Committee
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spCreateCommittee'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spCreateCommittee"(
    p_id UUID DEFAULT NULL,
    p_typeid UUID DEFAULT NULL,
    p_organizationid_clear boolean DEFAULT false,
    p_organizationid UUID DEFAULT NULL,
    p_charterdocumenturl_clear boolean DEFAULT false,
    p_charterdocumenturl varchar(1000) DEFAULT NULL,
    p_missionstatement_clear boolean DEFAULT false,
    p_missionstatement TEXT DEFAULT NULL,
    p_status varchar(50) DEFAULT NULL,
    p_ispublic BOOLEAN DEFAULT NULL
) RETURNS SETOF "__mj_bizappscommittees"."vwCommittees" AS $$
DECLARE
    v_new_id UUID;
BEGIN
    v_new_id := COALESCE(p_id, gen_random_uuid());
    INSERT INTO "__mj_bizappscommittees"."Committee"
        (
            "ID",
            "TypeID",
                "OrganizationID",
                "CharterDocumentURL",
                "MissionStatement",
                "Status",
                "IsPublic"
        )
    VALUES
        (
            v_new_id,
            p_typeid,
                CASE WHEN p_organizationid_clear = true THEN NULL ELSE COALESCE(p_organizationid, NULL) END,
                CASE WHEN p_charterdocumenturl_clear = true THEN NULL ELSE COALESCE(p_charterdocumenturl, NULL) END,
                CASE WHEN p_missionstatement_clear = true THEN NULL ELSE COALESCE(p_missionstatement, NULL) END,
                COALESCE(p_status, 'Active'),
                COALESCE(p_ispublic, TRUE)
        )
    ;

    RETURN QUERY
    SELECT * FROM "__mj_bizappscommittees"."vwCommittees"
    WHERE "ID" = v_new_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spCreateCommittee" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spCreateCommittee" TO "cdp_Integration";


-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Committees
-- Item: spUpdateCommittee
-- ============================================================

------------------------------------------------------------
----- UPDATE FUNCTION FOR Committee
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spUpdateCommittee'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spUpdateCommittee"(
    p_id UUID,
    p_typeid UUID DEFAULT NULL,
    p_organizationid_clear boolean DEFAULT false,
    p_organizationid UUID DEFAULT NULL,
    p_charterdocumenturl_clear boolean DEFAULT false,
    p_charterdocumenturl varchar(1000) DEFAULT NULL,
    p_missionstatement_clear boolean DEFAULT false,
    p_missionstatement TEXT DEFAULT NULL,
    p_status varchar(50) DEFAULT NULL,
    p_ispublic BOOLEAN DEFAULT NULL
) RETURNS SETOF "__mj_bizappscommittees"."vwCommittees" AS $$
DECLARE
    v_updated_count INTEGER;
BEGIN
    UPDATE "__mj_bizappscommittees"."Committee"
    SET
        "TypeID" = COALESCE(p_typeid, "TypeID"),
        "OrganizationID" = CASE WHEN p_organizationid_clear = true THEN NULL ELSE COALESCE(p_organizationid, "OrganizationID") END,
        "CharterDocumentURL" = CASE WHEN p_charterdocumenturl_clear = true THEN NULL ELSE COALESCE(p_charterdocumenturl, "CharterDocumentURL") END,
        "MissionStatement" = CASE WHEN p_missionstatement_clear = true THEN NULL ELSE COALESCE(p_missionstatement, "MissionStatement") END,
        "Status" = COALESCE(p_status, "Status"),
        "IsPublic" = COALESCE(p_ispublic, "IsPublic"),
        "__mj_UpdatedAt" = (NOW() AT TIME ZONE 'UTC')
    WHERE
        "ID" = p_id;

    GET DIAGNOSTICS v_updated_count = ROW_COUNT;

    IF v_updated_count = 0 THEN
        -- Nothing was updated, return empty result set
        RETURN;
    END IF;

    -- Return the updated record from the base view
    RETURN QUERY
    SELECT * FROM "__mj_bizappscommittees"."vwCommittees"
    WHERE "ID" = p_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spUpdateCommittee" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spUpdateCommittee" TO "cdp_Integration";


------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the Committee table
------------------------------------------------------------
CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."fn_trg_update_committee"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" := NOW() AT TIME ZONE 'UTC';
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_update_committee" ON "__mj_bizappscommittees"."Committee";

CREATE TRIGGER "trg_update_committee"
BEFORE UPDATE ON "__mj_bizappscommittees"."Committee"
FOR EACH ROW
EXECUTE FUNCTION "__mj_bizappscommittees"."fn_trg_update_committee"();



-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Committees
-- Item: spDeleteCommittee
-- ============================================================

------------------------------------------------------------
----- DELETE FUNCTION FOR Committee
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spDeleteCommittee'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spDeleteCommittee"(
    p_id UUID
) RETURNS TABLE("ID" UUID) AS $$
#variable_conflict use_column
DECLARE
    v_affected_count INTEGER;
BEGIN

    DELETE FROM "__mj_bizappscommittees"."Committee"
    WHERE "ID" = p_id;

    GET DIAGNOSTICS v_affected_count = ROW_COUNT;

    IF v_affected_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "ID";
    ELSE
        RETURN QUERY SELECT p_id AS "ID";
    END IF;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spDeleteCommittee" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spDeleteCommittee" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Terms
-- Item: Index for Foreign Keys
-- ============================================================


-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Terms
-- Item: vwTerms
-- ============================================================

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Committees: Terms
-----               SCHEMA:      __mj_bizappscommittees
-----               BASE TABLE:  Term
-----               PRIMARY KEY: ID
------------------------------------------------------------
DO $vw_regen$
DECLARE
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW "__mj_bizappscommittees"."vwTerms"
AS
SELECT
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
    __mj_isa_p1."ImageURL"
FROM
    "__mj_bizappscommittees"."Term" AS t
INNER JOIN
    "__mj_bizappscollaboration"."Space" AS __mj_isa_p1
  ON
    "t"."ID" = __mj_isa_p1."ID"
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
        AND tc.relname = 'vwTerms'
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
                           AND tc.relname = 'vwTerms'
                           AND tc.relkind IN ('v', 'm')))
        AND (pp.prorettype = c.reltype
             OR EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass
                          AND d.objid = pp.oid
                          AND d.refobjid = c.oid))
  );

  DROP VIEW IF EXISTS "__mj_bizappscommittees"."vwTerms" CASCADE;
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
GRANT SELECT ON "__mj_bizappscommittees"."vwTerms" TO "cdp_UI";
GRANT SELECT ON "__mj_bizappscommittees"."vwTerms" TO "cdp_Developer";
GRANT SELECT ON "__mj_bizappscommittees"."vwTerms" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Terms
-- Item: spCreateTerm
-- ============================================================

------------------------------------------------------------
----- CREATE FUNCTION FOR Term
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spCreateTerm'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spCreateTerm"(
    p_id UUID DEFAULT NULL,
    p_status varchar(50) DEFAULT NULL
) RETURNS SETOF "__mj_bizappscommittees"."vwTerms" AS $$
DECLARE
    v_new_id UUID;
BEGIN
    v_new_id := COALESCE(p_id, gen_random_uuid());
    INSERT INTO "__mj_bizappscommittees"."Term"
        (
            "ID",
            "Status"
        )
    VALUES
        (
            v_new_id,
            COALESCE(p_status, 'Active')
        )
    ;

    RETURN QUERY
    SELECT * FROM "__mj_bizappscommittees"."vwTerms"
    WHERE "ID" = v_new_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spCreateTerm" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spCreateTerm" TO "cdp_Integration";


-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Terms
-- Item: spUpdateTerm
-- ============================================================

------------------------------------------------------------
----- UPDATE FUNCTION FOR Term
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spUpdateTerm'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spUpdateTerm"(
    p_id UUID,
    p_status varchar(50) DEFAULT NULL
) RETURNS SETOF "__mj_bizappscommittees"."vwTerms" AS $$
DECLARE
    v_updated_count INTEGER;
BEGIN
    UPDATE "__mj_bizappscommittees"."Term"
    SET
        "Status" = COALESCE(p_status, "Status"),
        "__mj_UpdatedAt" = (NOW() AT TIME ZONE 'UTC')
    WHERE
        "ID" = p_id;

    GET DIAGNOSTICS v_updated_count = ROW_COUNT;

    IF v_updated_count = 0 THEN
        -- Nothing was updated, return empty result set
        RETURN;
    END IF;

    -- Return the updated record from the base view
    RETURN QUERY
    SELECT * FROM "__mj_bizappscommittees"."vwTerms"
    WHERE "ID" = p_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spUpdateTerm" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spUpdateTerm" TO "cdp_Integration";


------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the Term table
------------------------------------------------------------
CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."fn_trg_update_term"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" := NOW() AT TIME ZONE 'UTC';
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_update_term" ON "__mj_bizappscommittees"."Term";

CREATE TRIGGER "trg_update_term"
BEFORE UPDATE ON "__mj_bizappscommittees"."Term"
FOR EACH ROW
EXECUTE FUNCTION "__mj_bizappscommittees"."fn_trg_update_term"();



-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Terms
-- Item: spDeleteTerm
-- ============================================================

------------------------------------------------------------
----- DELETE FUNCTION FOR Term
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spDeleteTerm'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spDeleteTerm"(
    p_id UUID
) RETURNS TABLE("ID" UUID) AS $$
#variable_conflict use_column
DECLARE
    v_affected_count INTEGER;
BEGIN

    DELETE FROM "__mj_bizappscommittees"."Term"
    WHERE "ID" = p_id;

    GET DIAGNOSTICS v_affected_count = ROW_COUNT;

    IF v_affected_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "ID";
    ELSE
        RETURN QUERY SELECT p_id AS "ID";
    END IF;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spDeleteTerm" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spDeleteTerm" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Artifacts
-- Item: Index for Foreign Keys
-- ============================================================
-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Artifact'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'CommitteeID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_artifact_committee_id"
            ON "__mj_bizappscommittees"."Artifact" ("CommitteeID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Artifact'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'MeetingID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_artifact_meeting_id"
            ON "__mj_bizappscommittees"."Artifact" ("MeetingID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Artifact'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'AgendaItemID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_artifact_agenda_item_id"
            ON "__mj_bizappscommittees"."Artifact" ("AgendaItemID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Artifact'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'TaskID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_artifact_task_id"
            ON "__mj_bizappscommittees"."Artifact" ("TaskID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Artifact'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'ArtifactTypeID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_artifact_artifact_type_id"
            ON "__mj_bizappscommittees"."Artifact" ("ArtifactTypeID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Artifact'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'UploadedByPersonID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_artifact_uploaded_by_person_id"
            ON "__mj_bizappscommittees"."Artifact" ("UploadedByPersonID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Artifact'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'MJArtifactID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_artifact_mj_artifact_id"
            ON "__mj_bizappscommittees"."Artifact" ("MJArtifactID");
    END IF;
END
$$;

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Artifacts
-- Item: vwArtifacts
-- ============================================================

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Committees: Artifacts
-----               SCHEMA:      __mj_bizappscommittees
-----               BASE TABLE:  Artifact
-----               PRIMARY KEY: ID
------------------------------------------------------------
DO $vw_regen$
DECLARE
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW "__mj_bizappscommittees"."vwArtifacts"
AS
SELECT
    a.*,
    mjBizAppsCommitteesCommittee_CommitteeID."Name" AS "Committee",
    mjBizAppsTasksMeeting_MeetingID."Name" AS "Meeting",
    mjBizAppsTasksMeetingAgendaItem_AgendaItemID."Name" AS "AgendaItem",
    mjBizAppsTasksTask_TaskID."Name" AS "Task",
    mjBizAppsCommitteesArtifactType_ArtifactTypeID."Name" AS "ArtifactType",
    mjbizappscommonPerson_UploadedByPersonID."DisplayName" AS "UploadedByPerson",
    MJArtifact_MJArtifactID."Name" AS "MJArtifact"
FROM
    "__mj_bizappscommittees"."Artifact" AS a
LEFT OUTER JOIN
    "__mj_bizappscommittees"."vwCommittees" AS mjBizAppsCommitteesCommittee_CommitteeID
  ON
    "a"."CommitteeID" = mjBizAppsCommitteesCommittee_CommitteeID."ID"
LEFT OUTER JOIN
    "__mj_bizappstasks"."Meeting" AS mjBizAppsTasksMeeting_MeetingID
  ON
    "a"."MeetingID" = mjBizAppsTasksMeeting_MeetingID."ID"
LEFT OUTER JOIN
    "__mj_bizappstasks"."MeetingAgendaItem" AS mjBizAppsTasksMeetingAgendaItem_AgendaItemID
  ON
    "a"."AgendaItemID" = mjBizAppsTasksMeetingAgendaItem_AgendaItemID."ID"
LEFT OUTER JOIN
    "__mj_bizappstasks"."Task" AS mjBizAppsTasksTask_TaskID
  ON
    "a"."TaskID" = mjBizAppsTasksTask_TaskID."ID"
LEFT OUTER JOIN
    "__mj_bizappscommittees"."ArtifactType" AS mjBizAppsCommitteesArtifactType_ArtifactTypeID
  ON
    "a"."ArtifactTypeID" = mjBizAppsCommitteesArtifactType_ArtifactTypeID."ID"
LEFT OUTER JOIN
    "__mj_bizappscommon"."vwPeople" AS mjbizappscommonPerson_UploadedByPersonID
  ON
    "a"."UploadedByPersonID" = mjbizappscommonPerson_UploadedByPersonID."ID"
LEFT OUTER JOIN
    "__mj"."Artifact" AS MJArtifact_MJArtifactID
  ON
    "a"."MJArtifactID" = MJArtifact_MJArtifactID."ID"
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
        AND tc.relname = 'vwArtifacts'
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
                           AND tc.relname = 'vwArtifacts'
                           AND tc.relkind IN ('v', 'm')))
        AND (pp.prorettype = c.reltype
             OR EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass
                          AND d.objid = pp.oid
                          AND d.refobjid = c.oid))
  );

  DROP VIEW IF EXISTS "__mj_bizappscommittees"."vwArtifacts" CASCADE;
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
GRANT SELECT ON "__mj_bizappscommittees"."vwArtifacts" TO "cdp_UI";
GRANT SELECT ON "__mj_bizappscommittees"."vwArtifacts" TO "cdp_Developer";
GRANT SELECT ON "__mj_bizappscommittees"."vwArtifacts" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Artifacts
-- Item: spCreateArtifact
-- ============================================================

------------------------------------------------------------
----- CREATE FUNCTION FOR Artifact
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spCreateArtifact'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spCreateArtifact"(
    p_id UUID DEFAULT NULL,
    p_committeeid_clear boolean DEFAULT false,
    p_committeeid UUID DEFAULT NULL,
    p_meetingid_clear boolean DEFAULT false,
    p_meetingid UUID DEFAULT NULL,
    p_agendaitemid_clear boolean DEFAULT false,
    p_agendaitemid UUID DEFAULT NULL,
    p_taskid_clear boolean DEFAULT false,
    p_taskid UUID DEFAULT NULL,
    p_name varchar(255) DEFAULT NULL,
    p_description_clear boolean DEFAULT false,
    p_description TEXT DEFAULT NULL,
    p_artifacttypeid UUID DEFAULT NULL,
    p_provider varchar(50) DEFAULT NULL,
    p_externalid_clear boolean DEFAULT false,
    p_externalid varchar(500) DEFAULT NULL,
    p_url varchar(2000) DEFAULT NULL,
    p_mimetype_clear boolean DEFAULT false,
    p_mimetype varchar(100) DEFAULT NULL,
    p_filesize_clear boolean DEFAULT false,
    p_filesize bigint DEFAULT NULL,
    p_uploadedbypersonid_clear boolean DEFAULT false,
    p_uploadedbypersonid UUID DEFAULT NULL,
    p_mjartifactid_clear boolean DEFAULT false,
    p_mjartifactid UUID DEFAULT NULL
) RETURNS SETOF "__mj_bizappscommittees"."vwArtifacts" AS $$
DECLARE
    v_new_id UUID;
BEGIN
    v_new_id := COALESCE(p_id, gen_random_uuid());
    INSERT INTO "__mj_bizappscommittees"."Artifact"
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
            v_new_id,
            CASE WHEN p_committeeid_clear = true THEN NULL ELSE COALESCE(p_committeeid, NULL) END,
                CASE WHEN p_meetingid_clear = true THEN NULL ELSE COALESCE(p_meetingid, NULL) END,
                CASE WHEN p_agendaitemid_clear = true THEN NULL ELSE COALESCE(p_agendaitemid, NULL) END,
                CASE WHEN p_taskid_clear = true THEN NULL ELSE COALESCE(p_taskid, NULL) END,
                p_name,
                CASE WHEN p_description_clear = true THEN NULL ELSE COALESCE(p_description, NULL) END,
                p_artifacttypeid,
                p_provider,
                CASE WHEN p_externalid_clear = true THEN NULL ELSE COALESCE(p_externalid, NULL) END,
                p_url,
                CASE WHEN p_mimetype_clear = true THEN NULL ELSE COALESCE(p_mimetype, NULL) END,
                CASE WHEN p_filesize_clear = true THEN NULL ELSE COALESCE(p_filesize, NULL) END,
                CASE WHEN p_uploadedbypersonid_clear = true THEN NULL ELSE COALESCE(p_uploadedbypersonid, NULL) END,
                CASE WHEN p_mjartifactid_clear = true THEN NULL ELSE COALESCE(p_mjartifactid, NULL) END
        )
    ;

    RETURN QUERY
    SELECT * FROM "__mj_bizappscommittees"."vwArtifacts"
    WHERE "ID" = v_new_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spCreateArtifact" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spCreateArtifact" TO "cdp_Integration";


-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Artifacts
-- Item: spUpdateArtifact
-- ============================================================

------------------------------------------------------------
----- UPDATE FUNCTION FOR Artifact
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spUpdateArtifact'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spUpdateArtifact"(
    p_id UUID,
    p_committeeid_clear boolean DEFAULT false,
    p_committeeid UUID DEFAULT NULL,
    p_meetingid_clear boolean DEFAULT false,
    p_meetingid UUID DEFAULT NULL,
    p_agendaitemid_clear boolean DEFAULT false,
    p_agendaitemid UUID DEFAULT NULL,
    p_taskid_clear boolean DEFAULT false,
    p_taskid UUID DEFAULT NULL,
    p_name varchar(255) DEFAULT NULL,
    p_description_clear boolean DEFAULT false,
    p_description TEXT DEFAULT NULL,
    p_artifacttypeid UUID DEFAULT NULL,
    p_provider varchar(50) DEFAULT NULL,
    p_externalid_clear boolean DEFAULT false,
    p_externalid varchar(500) DEFAULT NULL,
    p_url varchar(2000) DEFAULT NULL,
    p_mimetype_clear boolean DEFAULT false,
    p_mimetype varchar(100) DEFAULT NULL,
    p_filesize_clear boolean DEFAULT false,
    p_filesize bigint DEFAULT NULL,
    p_uploadedbypersonid_clear boolean DEFAULT false,
    p_uploadedbypersonid UUID DEFAULT NULL,
    p_mjartifactid_clear boolean DEFAULT false,
    p_mjartifactid UUID DEFAULT NULL
) RETURNS SETOF "__mj_bizappscommittees"."vwArtifacts" AS $$
DECLARE
    v_updated_count INTEGER;
BEGIN
    UPDATE "__mj_bizappscommittees"."Artifact"
    SET
        "CommitteeID" = CASE WHEN p_committeeid_clear = true THEN NULL ELSE COALESCE(p_committeeid, "CommitteeID") END,
        "MeetingID" = CASE WHEN p_meetingid_clear = true THEN NULL ELSE COALESCE(p_meetingid, "MeetingID") END,
        "AgendaItemID" = CASE WHEN p_agendaitemid_clear = true THEN NULL ELSE COALESCE(p_agendaitemid, "AgendaItemID") END,
        "TaskID" = CASE WHEN p_taskid_clear = true THEN NULL ELSE COALESCE(p_taskid, "TaskID") END,
        "Name" = COALESCE(p_name, "Name"),
        "Description" = CASE WHEN p_description_clear = true THEN NULL ELSE COALESCE(p_description, "Description") END,
        "ArtifactTypeID" = COALESCE(p_artifacttypeid, "ArtifactTypeID"),
        "Provider" = COALESCE(p_provider, "Provider"),
        "ExternalID" = CASE WHEN p_externalid_clear = true THEN NULL ELSE COALESCE(p_externalid, "ExternalID") END,
        "URL" = COALESCE(p_url, "URL"),
        "MimeType" = CASE WHEN p_mimetype_clear = true THEN NULL ELSE COALESCE(p_mimetype, "MimeType") END,
        "FileSize" = CASE WHEN p_filesize_clear = true THEN NULL ELSE COALESCE(p_filesize, "FileSize") END,
        "UploadedByPersonID" = CASE WHEN p_uploadedbypersonid_clear = true THEN NULL ELSE COALESCE(p_uploadedbypersonid, "UploadedByPersonID") END,
        "MJArtifactID" = CASE WHEN p_mjartifactid_clear = true THEN NULL ELSE COALESCE(p_mjartifactid, "MJArtifactID") END,
        "__mj_UpdatedAt" = (NOW() AT TIME ZONE 'UTC')
    WHERE
        "ID" = p_id;

    GET DIAGNOSTICS v_updated_count = ROW_COUNT;

    IF v_updated_count = 0 THEN
        -- Nothing was updated, return empty result set
        RETURN;
    END IF;

    -- Return the updated record from the base view
    RETURN QUERY
    SELECT * FROM "__mj_bizappscommittees"."vwArtifacts"
    WHERE "ID" = p_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spUpdateArtifact" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spUpdateArtifact" TO "cdp_Integration";


------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the Artifact table
------------------------------------------------------------
CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."fn_trg_update_artifact"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" := NOW() AT TIME ZONE 'UTC';
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_update_artifact" ON "__mj_bizappscommittees"."Artifact";

CREATE TRIGGER "trg_update_artifact"
BEFORE UPDATE ON "__mj_bizappscommittees"."Artifact"
FOR EACH ROW
EXECUTE FUNCTION "__mj_bizappscommittees"."fn_trg_update_artifact"();



-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Artifacts
-- Item: spDeleteArtifact
-- ============================================================

------------------------------------------------------------
----- DELETE FUNCTION FOR Artifact
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spDeleteArtifact'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spDeleteArtifact"(
    p_id UUID
) RETURNS TABLE("ID" UUID) AS $$
#variable_conflict use_column
DECLARE
    v_affected_count INTEGER;
BEGIN

    DELETE FROM "__mj_bizappscommittees"."Artifact"
    WHERE "ID" = p_id;

    GET DIAGNOSTICS v_affected_count = ROW_COUNT;

    IF v_affected_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "ID";
    ELSE
        RETURN QUERY SELECT p_id AS "ID";
    END IF;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spDeleteArtifact" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spDeleteArtifact" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Comments
-- Item: Index for Foreign Keys
-- ============================================================
-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Comment'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'CommitteeID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_comment_committee_id"
            ON "__mj_bizappscommittees"."Comment" ("CommitteeID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Comment'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'MeetingID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_comment_meeting_id"
            ON "__mj_bizappscommittees"."Comment" ("MeetingID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Comment'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'AgendaItemID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_comment_agenda_item_id"
            ON "__mj_bizappscommittees"."Comment" ("AgendaItemID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Comment'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'TaskID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_comment_task_id"
            ON "__mj_bizappscommittees"."Comment" ("TaskID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Comment'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'ArtifactID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_comment_artifact_id"
            ON "__mj_bizappscommittees"."Comment" ("ArtifactID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Comment'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'ParentCommentID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_comment_parent_comment_id"
            ON "__mj_bizappscommittees"."Comment" ("ParentCommentID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Comment'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'PersonID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_comment_person_id"
            ON "__mj_bizappscommittees"."Comment" ("PersonID");
    END IF;
END
$$;

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Comments
-- Item: fn_comment_parent_comment_id_get_hierarchy_meta
-- ============================================================

------------------------------------------------------------
----- HIERARCHY METADATA FUNCTION FOR: Comment.ParentCommentID
------------------------------------------------------------
CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."fn_comment_parent_comment_id_get_hierarchy_meta"(
    p_record_id UUID,
    p_parent_id UUID
) RETURNS TABLE (
    "RootID" UUID,
    "Depth" INTEGER,
    "Path" TEXT,
    "IsLeaf" BOOLEAN,
    "ChildCount" INTEGER
) AS $$
    WITH RECURSIVE cte_ancestors AS (
        SELECT
            "ID",
            "ParentCommentID",
            0 AS depth,
            '/' || "ID"::TEXT || '/' AS path
        FROM
            "__mj_bizappscommittees"."Comment"
        WHERE
            "ID" = p_record_id

        UNION ALL

        SELECT
            p."ID",
            p."ParentCommentID",
            c.depth + 1 AS depth,
            '/' || p."ID"::TEXT || c.path AS path
        FROM
            "__mj_bizappscommittees"."Comment" p
        INNER JOIN
            cte_ancestors c ON p."ID" = c."ParentCommentID"
        WHERE
            c.depth < 100
    )
    SELECT
        a."ID" AS "RootID",
        a.depth::INTEGER AS "Depth",
        a.path::TEXT AS "Path",
        (ch.child_count = 0)::BOOLEAN AS "IsLeaf",
        ch.child_count AS "ChildCount"
    FROM
        cte_ancestors a
    CROSS JOIN LATERAL (
        SELECT COUNT(1)::INTEGER AS child_count
        FROM "__mj_bizappscommittees"."Comment"
        WHERE "ParentCommentID" = p_record_id
    ) ch
    WHERE
        a."ParentCommentID" IS NULL OR p_parent_id IS NULL
    ORDER BY
        a.depth DESC
    LIMIT 1;
$$ LANGUAGE sql STABLE;


-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Comments
-- Item: fn_comment_parent_comment_id_get_descendants
-- ============================================================

------------------------------------------------------------
----- DESCENDANTS FUNCTION FOR: Comment.ParentCommentID
------------------------------------------------------------
CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."fn_comment_parent_comment_id_get_descendants"(
    p_root_id UUID,
    p_max_depth INTEGER DEFAULT NULL
) RETURNS TABLE (
    "ID" UUID,
    "Depth" INTEGER,
    "Path" TEXT,
    "IsLeaf" BOOLEAN,
    "ChildCount" INTEGER
) AS $$
    WITH RECURSIVE cte_descendants AS (
        SELECT
            "ID",
            "ParentCommentID",
            0 AS relative_depth,
            '/' || "ID"::TEXT || '/' AS path
        FROM
            "__mj_bizappscommittees"."Comment"
        WHERE
            "ID" = p_root_id

        UNION ALL

        SELECT
            c."ID",
            c."ParentCommentID",
            p.relative_depth + 1 AS relative_depth,
            p.path || c."ID"::TEXT || '/' AS path
        FROM
            "__mj_bizappscommittees"."Comment" c
        INNER JOIN
            cte_descendants p ON c."ParentCommentID" = p."ID"
        WHERE
            (p_max_depth IS NULL OR p.relative_depth < p_max_depth)
            AND p.relative_depth < 100
    )
    SELECT
        d."ID" AS "ID",
        d.relative_depth AS "Depth",
        d.path AS "Path",
        (NOT EXISTS (SELECT 1 FROM "__mj_bizappscommittees"."Comment" WHERE "ParentCommentID" = d."ID"))::BOOLEAN AS "IsLeaf",
        (SELECT COUNT(1)::INTEGER FROM "__mj_bizappscommittees"."Comment" WHERE "ParentCommentID" = d."ID") AS "ChildCount"
    FROM
        cte_descendants d;
$$ LANGUAGE sql STABLE;


-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Comments
-- Item: fn_comment_parent_comment_id_get_ancestors
-- ============================================================

------------------------------------------------------------
----- ANCESTORS FUNCTION FOR: Comment.ParentCommentID
------------------------------------------------------------
CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."fn_comment_parent_comment_id_get_ancestors"(
    p_record_id UUID
) RETURNS TABLE (
    "ID" UUID,
    "LevelUp" INTEGER,
    "Path" TEXT
) AS $$
    WITH RECURSIVE cte_ancestors AS (
        SELECT
            "ID",
            "ParentCommentID",
            0 AS level_up,
            '/' || "ID"::TEXT || '/' AS path
        FROM
            "__mj_bizappscommittees"."Comment"
        WHERE
            "ID" = p_record_id

        UNION ALL

        SELECT
            p."ID",
            p."ParentCommentID",
            c.level_up + 1 AS level_up,
            '/' || p."ID"::TEXT || c.path AS path
        FROM
            "__mj_bizappscommittees"."Comment" p
        INNER JOIN
            cte_ancestors c ON p."ID" = c."ParentCommentID"
        WHERE
            c.level_up < 100
    )
    SELECT
        a."ID" AS "ID",
        a.level_up AS "LevelUp",
        a.path AS "Path"
    FROM
        cte_ancestors a;
$$ LANGUAGE sql STABLE;


-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Comments
-- Item: fn_comment_parent_comment_id_get_root_id
-- ============================================================

------------------------------------------------------------
----- ROOT ID FUNCTION FOR: Comment.ParentCommentID
------------------------------------------------------------
CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."fn_comment_parent_comment_id_get_root_id"(
    p_record_id UUID,
    p_parent_id UUID
) RETURNS UUID AS $$
    WITH RECURSIVE cte_root_parent AS (
        -- Anchor: Start from p_parent_id if not null, otherwise start from p_record_id
        SELECT
            "ID",
            "ParentCommentID",
            "ID" AS root_parent_id,
            0 AS depth
        FROM
            "__mj_bizappscommittees"."Comment"
        WHERE
            "ID" = COALESCE(p_parent_id, p_record_id)

        UNION ALL

        -- Recursive: Keep going up the hierarchy
        SELECT
            c."ID",
            c."ParentCommentID",
            c."ID" AS root_parent_id,
            p.depth + 1 AS depth
        FROM
            "__mj_bizappscommittees"."Comment" c
        INNER JOIN
            cte_root_parent p ON c."ID" = p."ParentCommentID"
        WHERE
            p.depth < 100  -- Prevent infinite loops
    )
    SELECT root_parent_id
    FROM cte_root_parent
    WHERE "ParentCommentID" IS NULL
    ORDER BY root_parent_id
    LIMIT 1;
$$ LANGUAGE sql STABLE;


-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Comments
-- Item: vwComments
-- ============================================================

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Committees: Comments
-----               SCHEMA:      __mj_bizappscommittees
-----               BASE TABLE:  Comment
-----               PRIMARY KEY: ID
------------------------------------------------------------
DO $vw_regen$
DECLARE
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW "__mj_bizappscommittees"."vwComments"
AS
SELECT
    c.*,
    mjBizAppsCommitteesCommittee_CommitteeID."Name" AS "Committee",
    mjBizAppsTasksMeeting_MeetingID."Name" AS "Meeting",
    mjBizAppsTasksMeetingAgendaItem_AgendaItemID."Name" AS "AgendaItem",
    mjBizAppsTasksTask_TaskID."Name" AS "Task",
    mjBizAppsCommitteesArtifact_ArtifactID."Name" AS "Artifact",
    mjbizappscommonPerson_PersonID."DisplayName" AS "Person",
    hier_ParentCommentID."RootID" AS "RootParentCommentID",
    hier_ParentCommentID."Depth" AS "ParentCommentIDDepth",
    hier_ParentCommentID."Path" AS "ParentCommentIDPath",
    hier_ParentCommentID."IsLeaf" AS "ParentCommentIDIsLeaf",
    hier_ParentCommentID."ChildCount" AS "ParentCommentIDChildCount"
FROM
    "__mj_bizappscommittees"."Comment" AS c
LEFT OUTER JOIN
    "__mj_bizappscommittees"."vwCommittees" AS mjBizAppsCommitteesCommittee_CommitteeID
  ON
    "c"."CommitteeID" = mjBizAppsCommitteesCommittee_CommitteeID."ID"
LEFT OUTER JOIN
    "__mj_bizappstasks"."Meeting" AS mjBizAppsTasksMeeting_MeetingID
  ON
    "c"."MeetingID" = mjBizAppsTasksMeeting_MeetingID."ID"
LEFT OUTER JOIN
    "__mj_bizappstasks"."MeetingAgendaItem" AS mjBizAppsTasksMeetingAgendaItem_AgendaItemID
  ON
    "c"."AgendaItemID" = mjBizAppsTasksMeetingAgendaItem_AgendaItemID."ID"
LEFT OUTER JOIN
    "__mj_bizappstasks"."Task" AS mjBizAppsTasksTask_TaskID
  ON
    "c"."TaskID" = mjBizAppsTasksTask_TaskID."ID"
LEFT OUTER JOIN
    "__mj_bizappscommittees"."Artifact" AS mjBizAppsCommitteesArtifact_ArtifactID
  ON
    "c"."ArtifactID" = mjBizAppsCommitteesArtifact_ArtifactID."ID"
LEFT OUTER JOIN
    "__mj_bizappscommon"."vwPeople" AS mjbizappscommonPerson_PersonID
  ON
    "c"."PersonID" = mjbizappscommonPerson_PersonID."ID"

LEFT JOIN LATERAL "__mj_bizappscommittees"."fn_comment_parent_comment_id_get_hierarchy_meta"(c."ID", c."ParentCommentID") AS hier_ParentCommentID ON true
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
        AND tc.relname = 'vwComments'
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
                           AND tc.relname = 'vwComments'
                           AND tc.relkind IN ('v', 'm')))
        AND (pp.prorettype = c.reltype
             OR EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass
                          AND d.objid = pp.oid
                          AND d.refobjid = c.oid))
  );

  DROP VIEW IF EXISTS "__mj_bizappscommittees"."vwComments" CASCADE;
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
GRANT SELECT ON "__mj_bizappscommittees"."vwComments" TO "cdp_UI";
GRANT SELECT ON "__mj_bizappscommittees"."vwComments" TO "cdp_Developer";
GRANT SELECT ON "__mj_bizappscommittees"."vwComments" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Comments
-- Item: spCreateComment
-- ============================================================

------------------------------------------------------------
----- CREATE FUNCTION FOR Comment
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spCreateComment'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spCreateComment"(
    p_id UUID DEFAULT NULL,
    p_committeeid UUID DEFAULT NULL,
    p_meetingid_clear boolean DEFAULT false,
    p_meetingid UUID DEFAULT NULL,
    p_agendaitemid_clear boolean DEFAULT false,
    p_agendaitemid UUID DEFAULT NULL,
    p_taskid_clear boolean DEFAULT false,
    p_taskid UUID DEFAULT NULL,
    p_artifactid_clear boolean DEFAULT false,
    p_artifactid UUID DEFAULT NULL,
    p_parentcommentid_clear boolean DEFAULT false,
    p_parentcommentid UUID DEFAULT NULL,
    p_personid UUID DEFAULT NULL,
    p_commenttext TEXT DEFAULT NULL,
    p_mentionedpersonids_clear boolean DEFAULT false,
    p_mentionedpersonids TEXT DEFAULT NULL,
    p_isresolved BOOLEAN DEFAULT NULL
) RETURNS SETOF "__mj_bizappscommittees"."vwComments" AS $$
DECLARE
    v_new_id UUID;
BEGIN
    v_new_id := COALESCE(p_id, gen_random_uuid());
    INSERT INTO "__mj_bizappscommittees"."Comment"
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
            v_new_id,
            p_committeeid,
                CASE WHEN p_meetingid_clear = true THEN NULL ELSE COALESCE(p_meetingid, NULL) END,
                CASE WHEN p_agendaitemid_clear = true THEN NULL ELSE COALESCE(p_agendaitemid, NULL) END,
                CASE WHEN p_taskid_clear = true THEN NULL ELSE COALESCE(p_taskid, NULL) END,
                CASE WHEN p_artifactid_clear = true THEN NULL ELSE COALESCE(p_artifactid, NULL) END,
                CASE WHEN p_parentcommentid_clear = true THEN NULL ELSE COALESCE(p_parentcommentid, NULL) END,
                p_personid,
                p_commenttext,
                CASE WHEN p_mentionedpersonids_clear = true THEN NULL ELSE COALESCE(p_mentionedpersonids, NULL) END,
                COALESCE(p_isresolved, FALSE)
        )
    ;

    RETURN QUERY
    SELECT * FROM "__mj_bizappscommittees"."vwComments"
    WHERE "ID" = v_new_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spCreateComment" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spCreateComment" TO "cdp_Integration";


-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Comments
-- Item: spUpdateComment
-- ============================================================

------------------------------------------------------------
----- UPDATE FUNCTION FOR Comment
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spUpdateComment'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spUpdateComment"(
    p_id UUID,
    p_committeeid UUID DEFAULT NULL,
    p_meetingid_clear boolean DEFAULT false,
    p_meetingid UUID DEFAULT NULL,
    p_agendaitemid_clear boolean DEFAULT false,
    p_agendaitemid UUID DEFAULT NULL,
    p_taskid_clear boolean DEFAULT false,
    p_taskid UUID DEFAULT NULL,
    p_artifactid_clear boolean DEFAULT false,
    p_artifactid UUID DEFAULT NULL,
    p_parentcommentid_clear boolean DEFAULT false,
    p_parentcommentid UUID DEFAULT NULL,
    p_personid UUID DEFAULT NULL,
    p_commenttext TEXT DEFAULT NULL,
    p_mentionedpersonids_clear boolean DEFAULT false,
    p_mentionedpersonids TEXT DEFAULT NULL,
    p_isresolved BOOLEAN DEFAULT NULL
) RETURNS SETOF "__mj_bizappscommittees"."vwComments" AS $$
DECLARE
    v_updated_count INTEGER;
BEGIN
    UPDATE "__mj_bizappscommittees"."Comment"
    SET
        "CommitteeID" = COALESCE(p_committeeid, "CommitteeID"),
        "MeetingID" = CASE WHEN p_meetingid_clear = true THEN NULL ELSE COALESCE(p_meetingid, "MeetingID") END,
        "AgendaItemID" = CASE WHEN p_agendaitemid_clear = true THEN NULL ELSE COALESCE(p_agendaitemid, "AgendaItemID") END,
        "TaskID" = CASE WHEN p_taskid_clear = true THEN NULL ELSE COALESCE(p_taskid, "TaskID") END,
        "ArtifactID" = CASE WHEN p_artifactid_clear = true THEN NULL ELSE COALESCE(p_artifactid, "ArtifactID") END,
        "ParentCommentID" = CASE WHEN p_parentcommentid_clear = true THEN NULL ELSE COALESCE(p_parentcommentid, "ParentCommentID") END,
        "PersonID" = COALESCE(p_personid, "PersonID"),
        "CommentText" = COALESCE(p_commenttext, "CommentText"),
        "MentionedPersonIDs" = CASE WHEN p_mentionedpersonids_clear = true THEN NULL ELSE COALESCE(p_mentionedpersonids, "MentionedPersonIDs") END,
        "IsResolved" = COALESCE(p_isresolved, "IsResolved"),
        "__mj_UpdatedAt" = (NOW() AT TIME ZONE 'UTC')
    WHERE
        "ID" = p_id;

    GET DIAGNOSTICS v_updated_count = ROW_COUNT;

    IF v_updated_count = 0 THEN
        -- Nothing was updated, return empty result set
        RETURN;
    END IF;

    -- Return the updated record from the base view
    RETURN QUERY
    SELECT * FROM "__mj_bizappscommittees"."vwComments"
    WHERE "ID" = p_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spUpdateComment" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spUpdateComment" TO "cdp_Integration";


------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the Comment table
------------------------------------------------------------
CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."fn_trg_update_comment"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" := NOW() AT TIME ZONE 'UTC';
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_update_comment" ON "__mj_bizappscommittees"."Comment";

CREATE TRIGGER "trg_update_comment"
BEFORE UPDATE ON "__mj_bizappscommittees"."Comment"
FOR EACH ROW
EXECUTE FUNCTION "__mj_bizappscommittees"."fn_trg_update_comment"();



-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Comments
-- Item: spDeleteComment
-- ============================================================

------------------------------------------------------------
----- DELETE FUNCTION FOR Comment
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spDeleteComment'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spDeleteComment"(
    p_id UUID
) RETURNS TABLE("ID" UUID) AS $$
#variable_conflict use_column
DECLARE
    v_affected_count INTEGER;
BEGIN

    DELETE FROM "__mj_bizappscommittees"."Comment"
    WHERE "ID" = p_id;

    GET DIAGNOSTICS v_affected_count = ROW_COUNT;

    IF v_affected_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "ID";
    ELSE
        RETURN QUERY SELECT p_id AS "ID";
    END IF;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spDeleteComment" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spDeleteComment" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Meeting Governances
-- Item: Index for Foreign Keys
-- ============================================================
-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'MeetingGovernance'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'MeetingID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_meeting_governance_meeting_id"
            ON "__mj_bizappscommittees"."MeetingGovernance" ("MeetingID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'MeetingGovernance'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'CommitteeID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_meeting_governance_committee_id"
            ON "__mj_bizappscommittees"."MeetingGovernance" ("CommitteeID");
    END IF;
END
$$;

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Meeting Governances
-- Item: vwMeetingGovernances
-- ============================================================

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Committees: Meeting Governances
-----               SCHEMA:      __mj_bizappscommittees
-----               BASE TABLE:  MeetingGovernance
-----               PRIMARY KEY: ID
------------------------------------------------------------
DO $vw_regen$
DECLARE
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW "__mj_bizappscommittees"."vwMeetingGovernances"
AS
SELECT
    m.*,
    mjBizAppsTasksMeeting_MeetingID."Name" AS "Meeting",
    mjBizAppsCommitteesCommittee_CommitteeID."Name" AS "Committee"
FROM
    "__mj_bizappscommittees"."MeetingGovernance" AS m
LEFT OUTER JOIN
    "__mj_bizappstasks"."Meeting" AS mjBizAppsTasksMeeting_MeetingID
  ON
    "m"."MeetingID" = mjBizAppsTasksMeeting_MeetingID."ID"
LEFT OUTER JOIN
    "__mj_bizappscommittees"."vwCommittees" AS mjBizAppsCommitteesCommittee_CommitteeID
  ON
    "m"."CommitteeID" = mjBizAppsCommitteesCommittee_CommitteeID."ID"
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
        AND tc.relname = 'vwMeetingGovernances'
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
                           AND tc.relname = 'vwMeetingGovernances'
                           AND tc.relkind IN ('v', 'm')))
        AND (pp.prorettype = c.reltype
             OR EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass
                          AND d.objid = pp.oid
                          AND d.refobjid = c.oid))
  );

  DROP VIEW IF EXISTS "__mj_bizappscommittees"."vwMeetingGovernances" CASCADE;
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
GRANT SELECT ON "__mj_bizappscommittees"."vwMeetingGovernances" TO "cdp_UI";
GRANT SELECT ON "__mj_bizappscommittees"."vwMeetingGovernances" TO "cdp_Developer";
GRANT SELECT ON "__mj_bizappscommittees"."vwMeetingGovernances" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Meeting Governances
-- Item: spCreateMeetingGovernance
-- ============================================================

------------------------------------------------------------
----- CREATE FUNCTION FOR MeetingGovernance
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spCreateMeetingGovernance'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spCreateMeetingGovernance"(
    p_id UUID DEFAULT NULL,
    p_meetingid UUID DEFAULT NULL,
    p_committeeid UUID DEFAULT NULL,
    p_quorumrequired_clear boolean DEFAULT false,
    p_quorumrequired int DEFAULT NULL,
    p_quorummet_clear boolean DEFAULT false,
    p_quorummet BOOLEAN DEFAULT NULL,
    p_calltoorderat_clear boolean DEFAULT false,
    p_calltoorderat TIMESTAMPTZ DEFAULT NULL,
    p_adjournedat_clear boolean DEFAULT false,
    p_adjournedat TIMESTAMPTZ DEFAULT NULL,
    p_hasexecutivesession BOOLEAN DEFAULT NULL,
    p_predictedquorumriskprobability_clear boolean DEFAULT false,
    p_predictedquorumriskprobability decimal(5, 4) DEFAULT NULL,
    p_predictedquorumriskband_clear boolean DEFAULT false,
    p_predictedquorumriskband varchar(20) DEFAULT NULL,
    p_predictedquorumriskscoredat_clear boolean DEFAULT false,
    p_predictedquorumriskscoredat TIMESTAMPTZ DEFAULT NULL
) RETURNS SETOF "__mj_bizappscommittees"."vwMeetingGovernances" AS $$
DECLARE
    v_new_id UUID;
BEGIN
    v_new_id := COALESCE(p_id, gen_random_uuid());
    INSERT INTO "__mj_bizappscommittees"."MeetingGovernance"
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
            v_new_id,
            p_meetingid,
                p_committeeid,
                CASE WHEN p_quorumrequired_clear = true THEN NULL ELSE COALESCE(p_quorumrequired, NULL) END,
                CASE WHEN p_quorummet_clear = true THEN NULL ELSE COALESCE(p_quorummet, NULL) END,
                CASE WHEN p_calltoorderat_clear = true THEN NULL ELSE COALESCE(p_calltoorderat, NULL) END,
                CASE WHEN p_adjournedat_clear = true THEN NULL ELSE COALESCE(p_adjournedat, NULL) END,
                COALESCE(p_hasexecutivesession, FALSE),
                CASE WHEN p_predictedquorumriskprobability_clear = true THEN NULL ELSE COALESCE(p_predictedquorumriskprobability, NULL) END,
                CASE WHEN p_predictedquorumriskband_clear = true THEN NULL ELSE COALESCE(p_predictedquorumriskband, NULL) END,
                CASE WHEN p_predictedquorumriskscoredat_clear = true THEN NULL ELSE COALESCE(p_predictedquorumriskscoredat, NULL) END
        )
    ;

    RETURN QUERY
    SELECT * FROM "__mj_bizappscommittees"."vwMeetingGovernances"
    WHERE "ID" = v_new_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spCreateMeetingGovernance" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spCreateMeetingGovernance" TO "cdp_Integration";


-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Meeting Governances
-- Item: spUpdateMeetingGovernance
-- ============================================================

------------------------------------------------------------
----- UPDATE FUNCTION FOR MeetingGovernance
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spUpdateMeetingGovernance'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spUpdateMeetingGovernance"(
    p_id UUID,
    p_meetingid UUID DEFAULT NULL,
    p_committeeid UUID DEFAULT NULL,
    p_quorumrequired_clear boolean DEFAULT false,
    p_quorumrequired int DEFAULT NULL,
    p_quorummet_clear boolean DEFAULT false,
    p_quorummet BOOLEAN DEFAULT NULL,
    p_calltoorderat_clear boolean DEFAULT false,
    p_calltoorderat TIMESTAMPTZ DEFAULT NULL,
    p_adjournedat_clear boolean DEFAULT false,
    p_adjournedat TIMESTAMPTZ DEFAULT NULL,
    p_hasexecutivesession BOOLEAN DEFAULT NULL,
    p_predictedquorumriskprobability_clear boolean DEFAULT false,
    p_predictedquorumriskprobability decimal(5, 4) DEFAULT NULL,
    p_predictedquorumriskband_clear boolean DEFAULT false,
    p_predictedquorumriskband varchar(20) DEFAULT NULL,
    p_predictedquorumriskscoredat_clear boolean DEFAULT false,
    p_predictedquorumriskscoredat TIMESTAMPTZ DEFAULT NULL
) RETURNS SETOF "__mj_bizappscommittees"."vwMeetingGovernances" AS $$
DECLARE
    v_updated_count INTEGER;
BEGIN
    UPDATE "__mj_bizappscommittees"."MeetingGovernance"
    SET
        "MeetingID" = COALESCE(p_meetingid, "MeetingID"),
        "CommitteeID" = COALESCE(p_committeeid, "CommitteeID"),
        "QuorumRequired" = CASE WHEN p_quorumrequired_clear = true THEN NULL ELSE COALESCE(p_quorumrequired, "QuorumRequired") END,
        "QuorumMet" = CASE WHEN p_quorummet_clear = true THEN NULL ELSE COALESCE(p_quorummet, "QuorumMet") END,
        "CallToOrderAt" = CASE WHEN p_calltoorderat_clear = true THEN NULL ELSE COALESCE(p_calltoorderat, "CallToOrderAt") END,
        "AdjournedAt" = CASE WHEN p_adjournedat_clear = true THEN NULL ELSE COALESCE(p_adjournedat, "AdjournedAt") END,
        "HasExecutiveSession" = COALESCE(p_hasexecutivesession, "HasExecutiveSession"),
        "PredictedQuorumRiskProbability" = CASE WHEN p_predictedquorumriskprobability_clear = true THEN NULL ELSE COALESCE(p_predictedquorumriskprobability, "PredictedQuorumRiskProbability") END,
        "PredictedQuorumRiskBand" = CASE WHEN p_predictedquorumriskband_clear = true THEN NULL ELSE COALESCE(p_predictedquorumriskband, "PredictedQuorumRiskBand") END,
        "PredictedQuorumRiskScoredAt" = CASE WHEN p_predictedquorumriskscoredat_clear = true THEN NULL ELSE COALESCE(p_predictedquorumriskscoredat, "PredictedQuorumRiskScoredAt") END,
        "__mj_UpdatedAt" = (NOW() AT TIME ZONE 'UTC')
    WHERE
        "ID" = p_id;

    GET DIAGNOSTICS v_updated_count = ROW_COUNT;

    IF v_updated_count = 0 THEN
        -- Nothing was updated, return empty result set
        RETURN;
    END IF;

    -- Return the updated record from the base view
    RETURN QUERY
    SELECT * FROM "__mj_bizappscommittees"."vwMeetingGovernances"
    WHERE "ID" = p_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spUpdateMeetingGovernance" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spUpdateMeetingGovernance" TO "cdp_Integration";


------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the MeetingGovernance table
------------------------------------------------------------
CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."fn_trg_update_meeting_governance"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" := NOW() AT TIME ZONE 'UTC';
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_update_meeting_governance" ON "__mj_bizappscommittees"."MeetingGovernance";

CREATE TRIGGER "trg_update_meeting_governance"
BEFORE UPDATE ON "__mj_bizappscommittees"."MeetingGovernance"
FOR EACH ROW
EXECUTE FUNCTION "__mj_bizappscommittees"."fn_trg_update_meeting_governance"();



-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Meeting Governances
-- Item: spDeleteMeetingGovernance
-- ============================================================

------------------------------------------------------------
----- DELETE FUNCTION FOR MeetingGovernance
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spDeleteMeetingGovernance'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spDeleteMeetingGovernance"(
    p_id UUID
) RETURNS TABLE("ID" UUID) AS $$
#variable_conflict use_column
DECLARE
    v_affected_count INTEGER;
BEGIN

    DELETE FROM "__mj_bizappscommittees"."MeetingGovernance"
    WHERE "ID" = p_id;

    GET DIAGNOSTICS v_affected_count = ROW_COUNT;

    IF v_affected_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "ID";
    ELSE
        RETURN QUERY SELECT p_id AS "ID";
    END IF;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spDeleteMeetingGovernance" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spDeleteMeetingGovernance" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Memberships
-- Item: Index for Foreign Keys
-- ============================================================
-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Membership'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'PersonID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_membership_person_id"
            ON "__mj_bizappscommittees"."Membership" ("PersonID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Membership'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'RoleID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_membership_role_id"
            ON "__mj_bizappscommittees"."Membership" ("RoleID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Membership'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'TermID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_membership_term_id"
            ON "__mj_bizappscommittees"."Membership" ("TermID");
    END IF;
END
$$;

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Memberships
-- Item: vwMemberships
-- ============================================================

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Committees: Memberships
-----               SCHEMA:      __mj_bizappscommittees
-----               BASE TABLE:  Membership
-----               PRIMARY KEY: ID
------------------------------------------------------------
DO $vw_regen$
DECLARE
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW "__mj_bizappscommittees"."vwMemberships"
AS
SELECT
    m.*,
    mjbizappscommonPerson_PersonID."DisplayName" AS "Person",
    mjBizAppsCommitteesRole_RoleID."Name" AS "Role",
    mjBizAppsCommitteesTerm_TermID."Name" AS "Term"
FROM
    "__mj_bizappscommittees"."Membership" AS m
LEFT OUTER JOIN
    "__mj_bizappscommon"."vwPeople" AS mjbizappscommonPerson_PersonID
  ON
    "m"."PersonID" = mjbizappscommonPerson_PersonID."ID"
LEFT OUTER JOIN
    "__mj_bizappscommittees"."Role" AS mjBizAppsCommitteesRole_RoleID
  ON
    "m"."RoleID" = mjBizAppsCommitteesRole_RoleID."ID"
LEFT OUTER JOIN
    "__mj_bizappscommittees"."vwTerms" AS mjBizAppsCommitteesTerm_TermID
  ON
    "m"."TermID" = mjBizAppsCommitteesTerm_TermID."ID"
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
        AND tc.relname = 'vwMemberships'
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
                           AND tc.relname = 'vwMemberships'
                           AND tc.relkind IN ('v', 'm')))
        AND (pp.prorettype = c.reltype
             OR EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass
                          AND d.objid = pp.oid
                          AND d.refobjid = c.oid))
  );

  DROP VIEW IF EXISTS "__mj_bizappscommittees"."vwMemberships" CASCADE;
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
GRANT SELECT ON "__mj_bizappscommittees"."vwMemberships" TO "cdp_UI";
GRANT SELECT ON "__mj_bizappscommittees"."vwMemberships" TO "cdp_Developer";
GRANT SELECT ON "__mj_bizappscommittees"."vwMemberships" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Memberships
-- Item: spCreateMembership
-- ============================================================

------------------------------------------------------------
----- CREATE FUNCTION FOR Membership
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spCreateMembership'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spCreateMembership"(
    p_id UUID DEFAULT NULL,
    p_personid UUID DEFAULT NULL,
    p_roleid UUID DEFAULT NULL,
    p_termid UUID DEFAULT NULL,
    p_startdate date DEFAULT NULL,
    p_enddate_clear boolean DEFAULT false,
    p_enddate date DEFAULT NULL,
    p_status varchar(50) DEFAULT NULL,
    p_endreason_clear boolean DEFAULT false,
    p_endreason varchar(100) DEFAULT NULL,
    p_notes_clear boolean DEFAULT false,
    p_notes TEXT DEFAULT NULL,
    p_renewalintent_clear boolean DEFAULT false,
    p_renewalintent varchar(20) DEFAULT NULL
) RETURNS SETOF "__mj_bizappscommittees"."vwMemberships" AS $$
DECLARE
    v_new_id UUID;
BEGIN
    v_new_id := COALESCE(p_id, gen_random_uuid());
    INSERT INTO "__mj_bizappscommittees"."Membership"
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
            v_new_id,
            p_personid,
                p_roleid,
                p_termid,
                p_startdate,
                CASE WHEN p_enddate_clear = true THEN NULL ELSE COALESCE(p_enddate, NULL) END,
                COALESCE(p_status, 'Active'),
                CASE WHEN p_endreason_clear = true THEN NULL ELSE COALESCE(p_endreason, NULL) END,
                CASE WHEN p_notes_clear = true THEN NULL ELSE COALESCE(p_notes, NULL) END,
                CASE WHEN p_renewalintent_clear = true THEN NULL ELSE COALESCE(p_renewalintent, NULL) END
        )
    ;

    RETURN QUERY
    SELECT * FROM "__mj_bizappscommittees"."vwMemberships"
    WHERE "ID" = v_new_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spCreateMembership" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spCreateMembership" TO "cdp_Integration";


-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Memberships
-- Item: spUpdateMembership
-- ============================================================

------------------------------------------------------------
----- UPDATE FUNCTION FOR Membership
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spUpdateMembership'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spUpdateMembership"(
    p_id UUID,
    p_personid UUID DEFAULT NULL,
    p_roleid UUID DEFAULT NULL,
    p_termid UUID DEFAULT NULL,
    p_startdate date DEFAULT NULL,
    p_enddate_clear boolean DEFAULT false,
    p_enddate date DEFAULT NULL,
    p_status varchar(50) DEFAULT NULL,
    p_endreason_clear boolean DEFAULT false,
    p_endreason varchar(100) DEFAULT NULL,
    p_notes_clear boolean DEFAULT false,
    p_notes TEXT DEFAULT NULL,
    p_renewalintent_clear boolean DEFAULT false,
    p_renewalintent varchar(20) DEFAULT NULL
) RETURNS SETOF "__mj_bizappscommittees"."vwMemberships" AS $$
DECLARE
    v_updated_count INTEGER;
BEGIN
    UPDATE "__mj_bizappscommittees"."Membership"
    SET
        "PersonID" = COALESCE(p_personid, "PersonID"),
        "RoleID" = COALESCE(p_roleid, "RoleID"),
        "TermID" = COALESCE(p_termid, "TermID"),
        "StartDate" = COALESCE(p_startdate, "StartDate"),
        "EndDate" = CASE WHEN p_enddate_clear = true THEN NULL ELSE COALESCE(p_enddate, "EndDate") END,
        "Status" = COALESCE(p_status, "Status"),
        "EndReason" = CASE WHEN p_endreason_clear = true THEN NULL ELSE COALESCE(p_endreason, "EndReason") END,
        "Notes" = CASE WHEN p_notes_clear = true THEN NULL ELSE COALESCE(p_notes, "Notes") END,
        "RenewalIntent" = CASE WHEN p_renewalintent_clear = true THEN NULL ELSE COALESCE(p_renewalintent, "RenewalIntent") END,
        "__mj_UpdatedAt" = (NOW() AT TIME ZONE 'UTC')
    WHERE
        "ID" = p_id;

    GET DIAGNOSTICS v_updated_count = ROW_COUNT;

    IF v_updated_count = 0 THEN
        -- Nothing was updated, return empty result set
        RETURN;
    END IF;

    -- Return the updated record from the base view
    RETURN QUERY
    SELECT * FROM "__mj_bizappscommittees"."vwMemberships"
    WHERE "ID" = p_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spUpdateMembership" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spUpdateMembership" TO "cdp_Integration";


------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the Membership table
------------------------------------------------------------
CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."fn_trg_update_membership"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" := NOW() AT TIME ZONE 'UTC';
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_update_membership" ON "__mj_bizappscommittees"."Membership";

CREATE TRIGGER "trg_update_membership"
BEFORE UPDATE ON "__mj_bizappscommittees"."Membership"
FOR EACH ROW
EXECUTE FUNCTION "__mj_bizappscommittees"."fn_trg_update_membership"();



-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Memberships
-- Item: spDeleteMembership
-- ============================================================

------------------------------------------------------------
----- DELETE FUNCTION FOR Membership
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spDeleteMembership'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spDeleteMembership"(
    p_id UUID
) RETURNS TABLE("ID" UUID) AS $$
#variable_conflict use_column
DECLARE
    v_affected_count INTEGER;
BEGIN

    DELETE FROM "__mj_bizappscommittees"."Membership"
    WHERE "ID" = p_id;

    GET DIAGNOSTICS v_affected_count = ROW_COUNT;

    IF v_affected_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "ID";
    ELSE
        RETURN QUERY SELECT p_id AS "ID";
    END IF;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spDeleteMembership" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spDeleteMembership" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Minutes
-- Item: Index for Foreign Keys
-- ============================================================
-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Minute'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'ArtifactID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_minute_artifact_id"
            ON "__mj_bizappscommittees"."Minute" ("ArtifactID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Minute'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'MeetingID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_minute_meeting_id"
            ON "__mj_bizappscommittees"."Minute" ("MeetingID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Minute'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'ApprovedByMeetingID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_minute_approved_by_meeting_id"
            ON "__mj_bizappscommittees"."Minute" ("ApprovedByMeetingID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Minute'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'MJArtifactID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_minute_mj_artifact_id"
            ON "__mj_bizappscommittees"."Minute" ("MJArtifactID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Minute'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'ApprovedArtifactVersionID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_minute_approved_artifact_version_id"
            ON "__mj_bizappscommittees"."Minute" ("ApprovedArtifactVersionID");
    END IF;
END
$$;

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Minutes
-- Item: vwMinutes
-- ============================================================

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Committees: Minutes
-----               SCHEMA:      __mj_bizappscommittees
-----               BASE TABLE:  Minute
-----               PRIMARY KEY: ID
------------------------------------------------------------
DO $vw_regen$
DECLARE
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW "__mj_bizappscommittees"."vwMinutes"
AS
SELECT
    m.*,
    mjBizAppsCommitteesArtifact_ArtifactID."Name" AS "Artifact",
    mjBizAppsTasksMeeting_MeetingID."Name" AS "Meeting",
    mjBizAppsTasksMeeting_ApprovedByMeetingID."Name" AS "ApprovedByMeeting",
    MJArtifact_MJArtifactID."Name" AS "MJArtifact",
    MJArtifactVersion_ApprovedArtifactVersionID."Name" AS "ApprovedArtifactVersion"
FROM
    "__mj_bizappscommittees"."Minute" AS m
LEFT OUTER JOIN
    "__mj_bizappscommittees"."Artifact" AS mjBizAppsCommitteesArtifact_ArtifactID
  ON
    "m"."ArtifactID" = mjBizAppsCommitteesArtifact_ArtifactID."ID"
LEFT OUTER JOIN
    "__mj_bizappstasks"."Meeting" AS mjBizAppsTasksMeeting_MeetingID
  ON
    "m"."MeetingID" = mjBizAppsTasksMeeting_MeetingID."ID"
LEFT OUTER JOIN
    "__mj_bizappstasks"."Meeting" AS mjBizAppsTasksMeeting_ApprovedByMeetingID
  ON
    "m"."ApprovedByMeetingID" = mjBizAppsTasksMeeting_ApprovedByMeetingID."ID"
LEFT OUTER JOIN
    "__mj"."Artifact" AS MJArtifact_MJArtifactID
  ON
    "m"."MJArtifactID" = MJArtifact_MJArtifactID."ID"
LEFT OUTER JOIN
    "__mj"."ArtifactVersion" AS MJArtifactVersion_ApprovedArtifactVersionID
  ON
    "m"."ApprovedArtifactVersionID" = MJArtifactVersion_ApprovedArtifactVersionID."ID"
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
        AND tc.relname = 'vwMinutes'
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
                           AND tc.relname = 'vwMinutes'
                           AND tc.relkind IN ('v', 'm')))
        AND (pp.prorettype = c.reltype
             OR EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass
                          AND d.objid = pp.oid
                          AND d.refobjid = c.oid))
  );

  DROP VIEW IF EXISTS "__mj_bizappscommittees"."vwMinutes" CASCADE;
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
GRANT SELECT ON "__mj_bizappscommittees"."vwMinutes" TO "cdp_UI";
GRANT SELECT ON "__mj_bizappscommittees"."vwMinutes" TO "cdp_Developer";
GRANT SELECT ON "__mj_bizappscommittees"."vwMinutes" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Minutes
-- Item: spCreateMinute
-- ============================================================

------------------------------------------------------------
----- CREATE FUNCTION FOR Minute
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spCreateMinute'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spCreateMinute"(
    p_id UUID DEFAULT NULL,
    p_artifactid_clear boolean DEFAULT false,
    p_artifactid UUID DEFAULT NULL,
    p_meetingid_clear boolean DEFAULT false,
    p_meetingid UUID DEFAULT NULL,
    p_content_clear boolean DEFAULT false,
    p_content TEXT DEFAULT NULL,
    p_approvalstatus varchar(50) DEFAULT NULL,
    p_approvedat_clear boolean DEFAULT false,
    p_approvedat TIMESTAMPTZ DEFAULT NULL,
    p_approvedbymeetingid_clear boolean DEFAULT false,
    p_approvedbymeetingid UUID DEFAULT NULL,
    p_notes_clear boolean DEFAULT false,
    p_notes TEXT DEFAULT NULL,
    p_mjartifactid_clear boolean DEFAULT false,
    p_mjartifactid UUID DEFAULT NULL,
    p_approvedartifactversionid_clear boolean DEFAULT false,
    p_approvedartifactversionid UUID DEFAULT NULL
) RETURNS SETOF "__mj_bizappscommittees"."vwMinutes" AS $$
DECLARE
    v_new_id UUID;
BEGIN
    v_new_id := COALESCE(p_id, gen_random_uuid());
    INSERT INTO "__mj_bizappscommittees"."Minute"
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
            v_new_id,
            CASE WHEN p_artifactid_clear = true THEN NULL ELSE COALESCE(p_artifactid, NULL) END,
                CASE WHEN p_meetingid_clear = true THEN NULL ELSE COALESCE(p_meetingid, NULL) END,
                CASE WHEN p_content_clear = true THEN NULL ELSE COALESCE(p_content, NULL) END,
                COALESCE(p_approvalstatus, 'Draft'),
                CASE WHEN p_approvedat_clear = true THEN NULL ELSE COALESCE(p_approvedat, NULL) END,
                CASE WHEN p_approvedbymeetingid_clear = true THEN NULL ELSE COALESCE(p_approvedbymeetingid, NULL) END,
                CASE WHEN p_notes_clear = true THEN NULL ELSE COALESCE(p_notes, NULL) END,
                CASE WHEN p_mjartifactid_clear = true THEN NULL ELSE COALESCE(p_mjartifactid, NULL) END,
                CASE WHEN p_approvedartifactversionid_clear = true THEN NULL ELSE COALESCE(p_approvedartifactversionid, NULL) END
        )
    ;

    RETURN QUERY
    SELECT * FROM "__mj_bizappscommittees"."vwMinutes"
    WHERE "ID" = v_new_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spCreateMinute" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spCreateMinute" TO "cdp_Integration";


-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Minutes
-- Item: spUpdateMinute
-- ============================================================

------------------------------------------------------------
----- UPDATE FUNCTION FOR Minute
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spUpdateMinute'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spUpdateMinute"(
    p_id UUID,
    p_artifactid_clear boolean DEFAULT false,
    p_artifactid UUID DEFAULT NULL,
    p_meetingid_clear boolean DEFAULT false,
    p_meetingid UUID DEFAULT NULL,
    p_content_clear boolean DEFAULT false,
    p_content TEXT DEFAULT NULL,
    p_approvalstatus varchar(50) DEFAULT NULL,
    p_approvedat_clear boolean DEFAULT false,
    p_approvedat TIMESTAMPTZ DEFAULT NULL,
    p_approvedbymeetingid_clear boolean DEFAULT false,
    p_approvedbymeetingid UUID DEFAULT NULL,
    p_notes_clear boolean DEFAULT false,
    p_notes TEXT DEFAULT NULL,
    p_mjartifactid_clear boolean DEFAULT false,
    p_mjartifactid UUID DEFAULT NULL,
    p_approvedartifactversionid_clear boolean DEFAULT false,
    p_approvedartifactversionid UUID DEFAULT NULL
) RETURNS SETOF "__mj_bizappscommittees"."vwMinutes" AS $$
DECLARE
    v_updated_count INTEGER;
BEGIN
    UPDATE "__mj_bizappscommittees"."Minute"
    SET
        "ArtifactID" = CASE WHEN p_artifactid_clear = true THEN NULL ELSE COALESCE(p_artifactid, "ArtifactID") END,
        "MeetingID" = CASE WHEN p_meetingid_clear = true THEN NULL ELSE COALESCE(p_meetingid, "MeetingID") END,
        "Content" = CASE WHEN p_content_clear = true THEN NULL ELSE COALESCE(p_content, "Content") END,
        "ApprovalStatus" = COALESCE(p_approvalstatus, "ApprovalStatus"),
        "ApprovedAt" = CASE WHEN p_approvedat_clear = true THEN NULL ELSE COALESCE(p_approvedat, "ApprovedAt") END,
        "ApprovedByMeetingID" = CASE WHEN p_approvedbymeetingid_clear = true THEN NULL ELSE COALESCE(p_approvedbymeetingid, "ApprovedByMeetingID") END,
        "Notes" = CASE WHEN p_notes_clear = true THEN NULL ELSE COALESCE(p_notes, "Notes") END,
        "MJArtifactID" = CASE WHEN p_mjartifactid_clear = true THEN NULL ELSE COALESCE(p_mjartifactid, "MJArtifactID") END,
        "ApprovedArtifactVersionID" = CASE WHEN p_approvedartifactversionid_clear = true THEN NULL ELSE COALESCE(p_approvedartifactversionid, "ApprovedArtifactVersionID") END,
        "__mj_UpdatedAt" = (NOW() AT TIME ZONE 'UTC')
    WHERE
        "ID" = p_id;

    GET DIAGNOSTICS v_updated_count = ROW_COUNT;

    IF v_updated_count = 0 THEN
        -- Nothing was updated, return empty result set
        RETURN;
    END IF;

    -- Return the updated record from the base view
    RETURN QUERY
    SELECT * FROM "__mj_bizappscommittees"."vwMinutes"
    WHERE "ID" = p_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spUpdateMinute" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spUpdateMinute" TO "cdp_Integration";


------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the Minute table
------------------------------------------------------------
CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."fn_trg_update_minute"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" := NOW() AT TIME ZONE 'UTC';
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_update_minute" ON "__mj_bizappscommittees"."Minute";

CREATE TRIGGER "trg_update_minute"
BEFORE UPDATE ON "__mj_bizappscommittees"."Minute"
FOR EACH ROW
EXECUTE FUNCTION "__mj_bizappscommittees"."fn_trg_update_minute"();



-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Minutes
-- Item: spDeleteMinute
-- ============================================================

------------------------------------------------------------
----- DELETE FUNCTION FOR Minute
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spDeleteMinute'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spDeleteMinute"(
    p_id UUID
) RETURNS TABLE("ID" UUID) AS $$
#variable_conflict use_column
DECLARE
    v_affected_count INTEGER;
BEGIN

    DELETE FROM "__mj_bizappscommittees"."Minute"
    WHERE "ID" = p_id;

    GET DIAGNOSTICS v_affected_count = ROW_COUNT;

    IF v_affected_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "ID";
    ELSE
        RETURN QUERY SELECT p_id AS "ID";
    END IF;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spDeleteMinute" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spDeleteMinute" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Motions
-- Item: Index for Foreign Keys
-- ============================================================
-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Motion'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'MeetingID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_motion_meeting_id"
            ON "__mj_bizappscommittees"."Motion" ("MeetingID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Motion'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'AgendaItemID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_motion_agenda_item_id"
            ON "__mj_bizappscommittees"."Motion" ("AgendaItemID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Motion'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'MovedByMembershipID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_motion_moved_by_membership_id"
            ON "__mj_bizappscommittees"."Motion" ("MovedByMembershipID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Motion'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'SecondedByMembershipID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_motion_seconded_by_membership_id"
            ON "__mj_bizappscommittees"."Motion" ("SecondedByMembershipID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Motion'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'CommitteeID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_motion_committee_id"
            ON "__mj_bizappscommittees"."Motion" ("CommitteeID");
    END IF;
END
$$;

-- Skipped when another non-partial index already leads with the column.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_index ix
        INNER JOIN pg_class t ON t.oid = ix.indrelid
        INNER JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = '__mj_bizappscommittees'
          AND t.relname = 'Motion'
          AND ix.indpred IS NULL
          AND ix.indnkeyatts >= 1
              AND ix.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attname = 'VotingElectionID')
    ) THEN
        CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_motion_voting_election_id"
            ON "__mj_bizappscommittees"."Motion" ("VotingElectionID");
    END IF;
END
$$;

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Motions
-- Item: vwMotions
-- ============================================================

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Committees: Motions
-----               SCHEMA:      __mj_bizappscommittees
-----               BASE TABLE:  Motion
-----               PRIMARY KEY: ID
------------------------------------------------------------
DO $vw_regen$
DECLARE
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW "__mj_bizappscommittees"."vwMotions"
AS
SELECT
    m.*,
    mjBizAppsTasksMeeting_MeetingID."Name" AS "Meeting",
    mjBizAppsTasksMeetingAgendaItem_AgendaItemID."Name" AS "AgendaItem",
    mjBizAppsCommitteesCommittee_CommitteeID."Name" AS "Committee",
    mjbizappsvotingElection_VotingElectionID."Name" AS "VotingElection"
FROM
    "__mj_bizappscommittees"."Motion" AS m
LEFT OUTER JOIN
    "__mj_bizappstasks"."Meeting" AS mjBizAppsTasksMeeting_MeetingID
  ON
    "m"."MeetingID" = mjBizAppsTasksMeeting_MeetingID."ID"
LEFT OUTER JOIN
    "__mj_bizappstasks"."MeetingAgendaItem" AS mjBizAppsTasksMeetingAgendaItem_AgendaItemID
  ON
    "m"."AgendaItemID" = mjBizAppsTasksMeetingAgendaItem_AgendaItemID."ID"
LEFT OUTER JOIN
    "__mj_bizappscommittees"."vwCommittees" AS mjBizAppsCommitteesCommittee_CommitteeID
  ON
    "m"."CommitteeID" = mjBizAppsCommitteesCommittee_CommitteeID."ID"
LEFT OUTER JOIN
    "__mj_bizappsvoting"."Election" AS mjbizappsvotingElection_VotingElectionID
  ON
    "m"."VotingElectionID" = mjbizappsvotingElection_VotingElectionID."ID"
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
        AND tc.relname = 'vwMotions'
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
                           AND tc.relname = 'vwMotions'
                           AND tc.relkind IN ('v', 'm')))
        AND (pp.prorettype = c.reltype
             OR EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass
                          AND d.objid = pp.oid
                          AND d.refobjid = c.oid))
  );

  DROP VIEW IF EXISTS "__mj_bizappscommittees"."vwMotions" CASCADE;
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
GRANT SELECT ON "__mj_bizappscommittees"."vwMotions" TO "cdp_UI";
GRANT SELECT ON "__mj_bizappscommittees"."vwMotions" TO "cdp_Developer";
GRANT SELECT ON "__mj_bizappscommittees"."vwMotions" TO "cdp_Integration";

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Motions
-- Item: spCreateMotion
-- ============================================================

------------------------------------------------------------
----- CREATE FUNCTION FOR Motion
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spCreateMotion'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spCreateMotion"(
    p_id UUID DEFAULT NULL,
    p_meetingid_clear boolean DEFAULT false,
    p_meetingid UUID DEFAULT NULL,
    p_agendaitemid_clear boolean DEFAULT false,
    p_agendaitemid UUID DEFAULT NULL,
    p_sequence int DEFAULT NULL,
    p_name varchar(255) DEFAULT NULL,
    p_description_clear boolean DEFAULT false,
    p_description TEXT DEFAULT NULL,
    p_movedbymembershipid_clear boolean DEFAULT false,
    p_movedbymembershipid UUID DEFAULT NULL,
    p_secondedbymembershipid_clear boolean DEFAULT false,
    p_secondedbymembershipid UUID DEFAULT NULL,
    p_result varchar(50) DEFAULT NULL,
    p_resultsummary_clear boolean DEFAULT false,
    p_resultsummary varchar(255) DEFAULT NULL,
    p_yescount_clear boolean DEFAULT false,
    p_yescount int DEFAULT NULL,
    p_nocount_clear boolean DEFAULT false,
    p_nocount int DEFAULT NULL,
    p_abstaincount_clear boolean DEFAULT false,
    p_abstaincount int DEFAULT NULL,
    p_notes_clear boolean DEFAULT false,
    p_notes TEXT DEFAULT NULL,
    p_committeeid_clear boolean DEFAULT false,
    p_committeeid UUID DEFAULT NULL,
    p_votingelectionid_clear boolean DEFAULT false,
    p_votingelectionid UUID DEFAULT NULL
) RETURNS SETOF "__mj_bizappscommittees"."vwMotions" AS $$
DECLARE
    v_new_id UUID;
BEGIN
    v_new_id := COALESCE(p_id, gen_random_uuid());
    INSERT INTO "__mj_bizappscommittees"."Motion"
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
            v_new_id,
            CASE WHEN p_meetingid_clear = true THEN NULL ELSE COALESCE(p_meetingid, NULL) END,
                CASE WHEN p_agendaitemid_clear = true THEN NULL ELSE COALESCE(p_agendaitemid, NULL) END,
                COALESCE(p_sequence, 1),
                p_name,
                CASE WHEN p_description_clear = true THEN NULL ELSE COALESCE(p_description, NULL) END,
                CASE WHEN p_movedbymembershipid_clear = true THEN NULL ELSE COALESCE(p_movedbymembershipid, NULL) END,
                CASE WHEN p_secondedbymembershipid_clear = true THEN NULL ELSE COALESCE(p_secondedbymembershipid, NULL) END,
                COALESCE(p_result, 'Pending'),
                CASE WHEN p_resultsummary_clear = true THEN NULL ELSE COALESCE(p_resultsummary, NULL) END,
                CASE WHEN p_yescount_clear = true THEN NULL ELSE COALESCE(p_yescount, NULL) END,
                CASE WHEN p_nocount_clear = true THEN NULL ELSE COALESCE(p_nocount, NULL) END,
                CASE WHEN p_abstaincount_clear = true THEN NULL ELSE COALESCE(p_abstaincount, NULL) END,
                CASE WHEN p_notes_clear = true THEN NULL ELSE COALESCE(p_notes, NULL) END,
                CASE WHEN p_committeeid_clear = true THEN NULL ELSE COALESCE(p_committeeid, NULL) END,
                CASE WHEN p_votingelectionid_clear = true THEN NULL ELSE COALESCE(p_votingelectionid, NULL) END
        )
    ;

    RETURN QUERY
    SELECT * FROM "__mj_bizappscommittees"."vwMotions"
    WHERE "ID" = v_new_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spCreateMotion" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spCreateMotion" TO "cdp_Integration";


-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Motions
-- Item: spUpdateMotion
-- ============================================================

------------------------------------------------------------
----- UPDATE FUNCTION FOR Motion
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spUpdateMotion'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spUpdateMotion"(
    p_id UUID,
    p_meetingid_clear boolean DEFAULT false,
    p_meetingid UUID DEFAULT NULL,
    p_agendaitemid_clear boolean DEFAULT false,
    p_agendaitemid UUID DEFAULT NULL,
    p_sequence int DEFAULT NULL,
    p_name varchar(255) DEFAULT NULL,
    p_description_clear boolean DEFAULT false,
    p_description TEXT DEFAULT NULL,
    p_movedbymembershipid_clear boolean DEFAULT false,
    p_movedbymembershipid UUID DEFAULT NULL,
    p_secondedbymembershipid_clear boolean DEFAULT false,
    p_secondedbymembershipid UUID DEFAULT NULL,
    p_result varchar(50) DEFAULT NULL,
    p_resultsummary_clear boolean DEFAULT false,
    p_resultsummary varchar(255) DEFAULT NULL,
    p_yescount_clear boolean DEFAULT false,
    p_yescount int DEFAULT NULL,
    p_nocount_clear boolean DEFAULT false,
    p_nocount int DEFAULT NULL,
    p_abstaincount_clear boolean DEFAULT false,
    p_abstaincount int DEFAULT NULL,
    p_notes_clear boolean DEFAULT false,
    p_notes TEXT DEFAULT NULL,
    p_committeeid_clear boolean DEFAULT false,
    p_committeeid UUID DEFAULT NULL,
    p_votingelectionid_clear boolean DEFAULT false,
    p_votingelectionid UUID DEFAULT NULL
) RETURNS SETOF "__mj_bizappscommittees"."vwMotions" AS $$
DECLARE
    v_updated_count INTEGER;
BEGIN
    UPDATE "__mj_bizappscommittees"."Motion"
    SET
        "MeetingID" = CASE WHEN p_meetingid_clear = true THEN NULL ELSE COALESCE(p_meetingid, "MeetingID") END,
        "AgendaItemID" = CASE WHEN p_agendaitemid_clear = true THEN NULL ELSE COALESCE(p_agendaitemid, "AgendaItemID") END,
        "Sequence" = COALESCE(p_sequence, "Sequence"),
        "Name" = COALESCE(p_name, "Name"),
        "Description" = CASE WHEN p_description_clear = true THEN NULL ELSE COALESCE(p_description, "Description") END,
        "MovedByMembershipID" = CASE WHEN p_movedbymembershipid_clear = true THEN NULL ELSE COALESCE(p_movedbymembershipid, "MovedByMembershipID") END,
        "SecondedByMembershipID" = CASE WHEN p_secondedbymembershipid_clear = true THEN NULL ELSE COALESCE(p_secondedbymembershipid, "SecondedByMembershipID") END,
        "Result" = COALESCE(p_result, "Result"),
        "ResultSummary" = CASE WHEN p_resultsummary_clear = true THEN NULL ELSE COALESCE(p_resultsummary, "ResultSummary") END,
        "YesCount" = CASE WHEN p_yescount_clear = true THEN NULL ELSE COALESCE(p_yescount, "YesCount") END,
        "NoCount" = CASE WHEN p_nocount_clear = true THEN NULL ELSE COALESCE(p_nocount, "NoCount") END,
        "AbstainCount" = CASE WHEN p_abstaincount_clear = true THEN NULL ELSE COALESCE(p_abstaincount, "AbstainCount") END,
        "Notes" = CASE WHEN p_notes_clear = true THEN NULL ELSE COALESCE(p_notes, "Notes") END,
        "CommitteeID" = CASE WHEN p_committeeid_clear = true THEN NULL ELSE COALESCE(p_committeeid, "CommitteeID") END,
        "VotingElectionID" = CASE WHEN p_votingelectionid_clear = true THEN NULL ELSE COALESCE(p_votingelectionid, "VotingElectionID") END,
        "__mj_UpdatedAt" = (NOW() AT TIME ZONE 'UTC')
    WHERE
        "ID" = p_id;

    GET DIAGNOSTICS v_updated_count = ROW_COUNT;

    IF v_updated_count = 0 THEN
        -- Nothing was updated, return empty result set
        RETURN;
    END IF;

    -- Return the updated record from the base view
    RETURN QUERY
    SELECT * FROM "__mj_bizappscommittees"."vwMotions"
    WHERE "ID" = p_id;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spUpdateMotion" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spUpdateMotion" TO "cdp_Integration";


------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the Motion table
------------------------------------------------------------
CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."fn_trg_update_motion"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" := NOW() AT TIME ZONE 'UTC';
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_update_motion" ON "__mj_bizappscommittees"."Motion";

CREATE TRIGGER "trg_update_motion"
BEFORE UPDATE ON "__mj_bizappscommittees"."Motion"
FOR EACH ROW
EXECUTE FUNCTION "__mj_bizappscommittees"."fn_trg_update_motion"();



-- ============================================================
-- PostgreSQL Generated SQL for Entity: Committees: Motions
-- Item: spDeleteMotion
-- ============================================================

------------------------------------------------------------
----- DELETE FUNCTION FOR Motion
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spDeleteMotion'
               AND pronamespace = '__mj_bizappscommittees'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION "__mj_bizappscommittees"."spDeleteMotion"(
    p_id UUID
) RETURNS TABLE("ID" UUID) AS $$
#variable_conflict use_column
DECLARE
    v_affected_count INTEGER;
BEGIN

    DELETE FROM "__mj_bizappscommittees"."Motion"
    WHERE "ID" = p_id;

    GET DIAGNOSTICS v_affected_count = ROW_COUNT;

    IF v_affected_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "ID";
    ELSE
        RETURN QUERY SELECT p_id AS "ID";
    END IF;
END;
$$ LANGUAGE plpgsql;
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spDeleteMotion" TO "cdp_Developer";
GRANT EXECUTE ON FUNCTION "__mj_bizappscommittees"."spDeleteMotion" TO "cdp_Integration";
