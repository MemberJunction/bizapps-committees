-- =============================================================================
-- Migration: V202612161850__v6.3.x__Committee_Organization_From_Space.sql
--
-- A committee's organization is its space's organization.
--
-- Committee is an IS-A child of MJ_BizApps_Collaboration: Spaces, and a space names the organization it belongs to in
-- Space.OrganizationID. Committee.OrganizationID said the same thing a second time, and the two columns cannot share
-- a name in the IS-A view (CodeGen refuses the collision and skips the committee's parent fields). The child column
-- goes; Committees: Committees keeps an OrganizationID field, now inherited from the space, so every reader of
-- Committee.OrganizationID is unchanged.
--
-- Writers are not. The field is now the space's, and Collaboration fixes a space's organization when the space is
-- created: a committee's organization is chosen when the committee is created and cannot be changed afterwards, and
-- naming an organization on a new top-level committee needs membership of it or Collaboration's 'Administer Spaces
-- of Every Organization' (Committees Staff holds it). A committee that should have an organization and has none must
-- be given one BEFORE this migration runs; afterwards the value cannot be set through the application.
--
-- A committee row that named an organization its space did not copies that organization onto the space first.
-- Where the space already names a different organization, the space's is kept and the committee's own value goes
-- with the column. The file counts those committees before it changes anything and reports the number as a message.
--
-- Then the committee's organization is copied down its tree. Collaboration keeps a tree inside one organization
-- and reads a space with no organization under a space with one as a boundary, so a term, working group or any
-- other space under an organization's committee must carry that organization or its committee's members stop
-- reaching it. The walk follows Space.ParentID from each committee and fills only spaces that have no organization.
-- A space on the way that names its own organization keeps it and is the source for everything beneath it, and the
-- walk stops at a sub-committee: a sub-committee keeps its own value and is the root of its own walk.
--
-- NEEDS BIZAPPS COLLABORATION'S Space.OrganizationID (its migration V202612161700), which shipped in BizApps
-- Collaboration 7.2.0; mj-app.json's range starts there. On a database that lacks the column all the same, the first
-- batch below stops the run with a message that says so, instead of "Invalid column name 'OrganizationID'" from the
-- first UPDATE.
--
-- The CodeGen block is one run of MemberJunction CodeGen 6.3.0-edge.4 after the DDL above and this repo's metadata,
-- on a database built from every migration through V202612152300 with BizApps Collaboration at V202612161700. It:
--   - gives Committees: Terms, also a space, the inherited OrganizationID field;
--   - gives both entities the seven Space fields BizApps Collaboration 7.0.0 added (its V202612152210): PriorityLevel,
--     ObjectiveSummary, KpiTargetSummary, CalendarSyncProvider, CalendarSyncBindingID, AssistantIndexingPolicy and
--     ContactPrivacyLevel;
--   - writes both entities' views and procedures over those fields, with Committees: Committees on a layered base
--     view (vwCommitteesGenerated; V202612161851 is the wrapper);
--   - rewrites spCreate for the other nine entities in the form this CodeGen version emits, and records the
--     schema's index metadata.
-- It has no schema-sync calls and no spDeleteUnneededEntityFields call (omitRecurringScriptsFromLog). The metadata
-- refresh that follows `mj migrate` and an app install runs the sync, which is what numbers the field sequences.
-- =============================================================================

IF COL_LENGTH(N'__mj_BizAppsCollaboration.Space', N'OrganizationID') IS NULL
    THROW 51000, N'bizapps-committees V202612161850 needs Space.OrganizationID from bizapps-collaboration (its migration V202612161700). Upgrade bizapps-collaboration first, then run this migration again.', 1;
GO

DECLARE @Differing INT = (
    SELECT COUNT(*)
    FROM [__mj_BizAppsCollaboration].[Space] AS s
    INNER JOIN [${flyway:defaultSchema}].[Committee] AS c ON c.[ID] = s.[ID]
    WHERE s.[OrganizationID] IS NOT NULL
      AND c.[OrganizationID] IS NOT NULL
      AND s.[OrganizationID] <> c.[OrganizationID]
);
IF @Differing > 0
    RAISERROR(N'bizapps-committees V202612161850: %d committee(s) name an organization other than the one their space names. The space''s organization is kept; the committee''s own value is dropped with the column.', 10, 1, @Differing) WITH NOWAIT;
GO

UPDATE s
SET s.[OrganizationID] = c.[OrganizationID]
FROM [__mj_BizAppsCollaboration].[Space] AS s
INNER JOIN [${flyway:defaultSchema}].[Committee] AS c ON c.[ID] = s.[ID]
WHERE s.[OrganizationID] IS NULL
  AND c.[OrganizationID] IS NOT NULL;
GO

WITH NonCommitteeSpace AS (
    SELECT s.[ID], s.[ParentID], s.[OrganizationID]
    FROM [__mj_BizAppsCollaboration].[Space] AS s
    WHERE NOT EXISTS (SELECT 1 FROM [${flyway:defaultSchema}].[Committee] AS c WHERE c.[ID] = s.[ID])
),
CommitteeTree AS (
    SELECT s.[ID], s.[OrganizationID] AS [TreeOrganizationID]
    FROM [__mj_BizAppsCollaboration].[Space] AS s
    INNER JOIN [${flyway:defaultSchema}].[Committee] AS c ON c.[ID] = s.[ID]
    WHERE s.[OrganizationID] IS NOT NULL
    UNION ALL
    SELECT child.[ID], COALESCE(child.[OrganizationID], parent.[TreeOrganizationID])
    FROM NonCommitteeSpace AS child
    INNER JOIN CommitteeTree AS parent ON child.[ParentID] = parent.[ID]
)
UPDATE s
SET s.[OrganizationID] = t.[TreeOrganizationID]
FROM [__mj_BizAppsCollaboration].[Space] AS s
INNER JOIN CommitteeTree AS t ON t.[ID] = s.[ID]
WHERE s.[OrganizationID] IS NULL;
GO

DROP INDEX [IDX_AUTO_MJ_FKEY_Committee_OrganizationID] ON [${flyway:defaultSchema}].[Committee];
GO

ALTER TABLE [${flyway:defaultSchema}].[Committee] DROP CONSTRAINT [FK_Committee_Organization];
GO

ALTER TABLE [${flyway:defaultSchema}].[Committee] DROP COLUMN [OrganizationID];
GO

-- Committees: Committees keeps its OrganizationID field row: it is now the field the committee inherits from its
-- space. The row is rewritten here, before the CodeGen block, with the values CodeGen gives an inherited field.
-- Left as the row of a column the table no longer has, it makes CodeGen build the committee's view with a join on
-- Committee.OrganizationID, which fails, and report a collision with the parent field of the same name.
UPDATE [${mjSchema}].[EntityField]
SET [IsVirtual] = 1,
    [Type] = 'uniqueidentifier',
    [Length] = 16,
    [Precision] = 0,
    [Scale] = 0,
    [AllowsNull] = 1,
    [AllowUpdateAPI] = 1,
    [IncludeRelatedEntityNameFieldInBaseView] = 0,
    [RelatedEntityID] = 'C70448F9-9792-41D7-A82C-784B66429D54',
    [RelatedEntityFieldName] = 'ID',
    [RelatedEntityDisplayType] = 'Search'
WHERE [EntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'
  AND [Name] = N'OrganizationID';
GO

-- The base view reads the committee's organization from its space. It is written here so the view is valid, with
-- the columns V202612161851's wrapper gives it (every Space field as of BizApps Collaboration 7.0.0, then the
-- organization's name), until that file replaces it.
CREATE OR ALTER VIEW [${flyway:defaultSchema}].[vwCommittees]
AS
SELECT
    c.*,
    __mj_isa_p1.[SpaceTypeID],
    __mj_isa_p1.[ParentID],
    __mj_isa_p1.[Name],
    __mj_isa_p1.[Description],
    __mj_isa_p1.[OwnerID],
    __mj_isa_p1.[InheritsMembership],
    __mj_isa_p1.[AgentRetrieval],
    __mj_isa_p1.[StartedAt],
    __mj_isa_p1.[ClosedAt],
    __mj_isa_p1.[AllowParentAssignees],
    __mj_isa_p1.[PlannedCloseAt],
    __mj_isa_p1.[IconClass],
    __mj_isa_p1.[Color],
    __mj_isa_p1.[BackgroundImageURL],
    __mj_isa_p1.[Configuration],
    __mj_isa_p1.[StatusID],
    __mj_isa_p1.[ImageURL],
    __mj_isa_p1.[PriorityLevel],
    __mj_isa_p1.[ObjectiveSummary],
    __mj_isa_p1.[KpiTargetSummary],
    __mj_isa_p1.[CalendarSyncProvider],
    __mj_isa_p1.[CalendarSyncBindingID],
    __mj_isa_p1.[AssistantIndexingPolicy],
    __mj_isa_p1.[ContactPrivacyLevel],
    __mj_isa_p1.[OrganizationID],
    mjBizAppsCommitteesType_TypeID.[Name] AS [Type],
    mjBizAppsCommonOrganization_OrganizationID.[Name] AS [Organization]
FROM
    [${flyway:defaultSchema}].[Committee] AS c
INNER JOIN
    [__mj_BizAppsCollaboration].[Space] AS __mj_isa_p1
  ON
    [c].[ID] = __mj_isa_p1.[ID]
LEFT OUTER JOIN
    [${flyway:defaultSchema}].[Type] AS mjBizAppsCommitteesType_TypeID
  ON
    [c].[TypeID] = mjBizAppsCommitteesType_TypeID.[ID]
LEFT OUTER JOIN
    [__mj_BizAppsCommon].[Organization] AS mjBizAppsCommonOrganization_OrganizationID
  ON
    __mj_isa_p1.[OrganizationID] = mjBizAppsCommonOrganization_OrganizationID.[ID];
GO

GRANT SELECT ON [${flyway:defaultSchema}].[vwCommittees] TO [cdp_UI], [cdp_Developer], [cdp_Integration];
GO


















































/*
 * ==== CODEGEN OUTPUT - DO NOT EDIT BELOW THIS LINE ====
 * Generated automatically by MemberJunction CodeGen 6.3.0-edge.4 (this repo's mj.config.cjs) after the DDL above and
 * this repo's metadata, with Committees: Committees set to a layered base view (vwCommitteesGenerated); see
 * V202612161851.
 */

/* SQL text to insert 7 new entity field(s) */

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'a35b9e39-76dc-4051-aba3-0148369fcb56' OR (EntityID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND Name = 'PriorityLevel')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            'a35b9e39-76dc-4051-aba3-0148369fcb56',
            'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', -- Entity: Committees: Committees
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'),
            'PriorityLevel',
            'Priority Level',
            NULL,
            'nvarchar',
            40,
            0,
            0,
            0,
            NULL,
            0,
            0,
            1,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            0,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '20d846ca-f8dd-44a6-92f4-40f45fc52ca4' OR (EntityID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND Name = 'ObjectiveSummary')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            '20d846ca-f8dd-44a6-92f4-40f45fc52ca4',
            'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', -- Entity: Committees: Committees
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'),
            'ObjectiveSummary',
            'Objective Summary',
            NULL,
            'nvarchar',
            1000,
            0,
            0,
            1,
            NULL,
            0,
            0,
            1,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            0,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'cf42a15e-da89-4f5f-9ceb-7c3ff697ff8b' OR (EntityID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND Name = 'KpiTargetSummary')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            'cf42a15e-da89-4f5f-9ceb-7c3ff697ff8b',
            'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', -- Entity: Committees: Committees
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'),
            'KpiTargetSummary',
            'Kpi Target Summary',
            NULL,
            'nvarchar',
            1000,
            0,
            0,
            1,
            NULL,
            0,
            0,
            1,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            0,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'cd1fc05c-e70c-4258-a19f-dc8643419d9b' OR (EntityID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND Name = 'CalendarSyncProvider')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            'cd1fc05c-e70c-4258-a19f-dc8643419d9b',
            'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', -- Entity: Committees: Committees
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'),
            'CalendarSyncProvider',
            'Calendar Sync Provider',
            NULL,
            'nvarchar',
            40,
            0,
            0,
            0,
            NULL,
            0,
            0,
            1,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            0,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'df55669e-4f65-4a80-9f2e-69b59d347e24' OR (EntityID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND Name = 'CalendarSyncBindingID')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            'df55669e-4f65-4a80-9f2e-69b59d347e24',
            'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', -- Entity: Committees: Committees
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'),
            'CalendarSyncBindingID',
            'Calendar Sync Binding ID',
            NULL,
            'nvarchar',
            900,
            0,
            0,
            1,
            NULL,
            0,
            0,
            1,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            0,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'fc22d532-2f92-4f40-9d54-b912f2187f15' OR (EntityID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND Name = 'AssistantIndexingPolicy')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            'fc22d532-2f92-4f40-9d54-b912f2187f15',
            'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', -- Entity: Committees: Committees
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'),
            'AssistantIndexingPolicy',
            'Assistant Indexing Policy',
            NULL,
            'nvarchar',
            40,
            0,
            0,
            0,
            NULL,
            0,
            0,
            1,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            0,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '884354a5-1757-47d4-8bad-e9b82e940a26' OR (EntityID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND Name = 'ContactPrivacyLevel')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            '884354a5-1757-47d4-8bad-e9b82e940a26',
            'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', -- Entity: Committees: Committees
            (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'),
            'ContactPrivacyLevel',
            'Contact Privacy Level',
            NULL,
            'nvarchar',
            40,
            0,
            0,
            0,
            NULL,
            0,
            0,
            1,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            0,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

/* SQL text to sync entity indexes (46 added, 0 updated, 0 removed) */
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '3bd4fa35-5849-4c8d-a073-c2992d309b75', '07BB0F44-EC35-4CAF-8C36-A766A545159D', 'IDX_AUTO_MJ_FKEY_ArtifactType_ExtendedEntityID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '07BB0F44-EC35-4CAF-8C36-A766A545159D' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_ArtifactType_ExtendedEntityID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '4b0f95b4-387c-4579-906d-37b0ca73146e', ei.[ID], '5421629F-B7B1-47A0-B29F-0C8BE1F8D559', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '07BB0F44-EC35-4CAF-8C36-A766A545159D' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_ArtifactType_ExtendedEntityID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT 'e89cbbfe-f3c1-4d84-b1b0-e507066da582', '07BB0F44-EC35-4CAF-8C36-A766A545159D', 'PK_ArtifactType', 'BTree', 'CLUSTERED', 1, 1, 1, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '07BB0F44-EC35-4CAF-8C36-A766A545159D' AND existing.[Name] = 'PK_ArtifactType');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '3e4b58d4-a667-4ab9-b2c3-f9ab2b14f13e', ei.[ID], '6E7A9C12-E930-4A03-8713-D21AA478A44B', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '07BB0F44-EC35-4CAF-8C36-A766A545159D' AND ei.[Name] = 'PK_ArtifactType' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT 'f7eede78-7843-473b-bc4a-be925fad6f60', '07BB0F44-EC35-4CAF-8C36-A766A545159D', 'UQ_ArtifactType_Name', 'BTree', 'NONCLUSTERED', 1, 0, 0, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '07BB0F44-EC35-4CAF-8C36-A766A545159D' AND existing.[Name] = 'UQ_ArtifactType_Name');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'bbaefae5-fc43-4d83-b963-b5a1b68d6b69', ei.[ID], 'FCBFD0F8-4D64-43E3-81A9-9DE2B11B2B87', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '07BB0F44-EC35-4CAF-8C36-A766A545159D' AND ei.[Name] = 'UQ_ArtifactType_Name' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '572dc8ba-70c3-4203-92ca-f06f8d589b89', '0EC944F9-F908-4662-87B2-E57077A873FF', 'IDX_AUTO_MJ_FKEY_Minute_ApprovedArtifactVersionID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '0EC944F9-F908-4662-87B2-E57077A873FF' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Minute_ApprovedArtifactVersionID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '3de23bbd-f6e9-4f5b-9819-7f23c888b52b', ei.[ID], 'E52AEF7A-C9F8-4CDE-AB50-825E4304893A', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '0EC944F9-F908-4662-87B2-E57077A873FF' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Minute_ApprovedArtifactVersionID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '69f5aef1-8b3a-4fbe-aac4-5dfe04c6e32a', '0EC944F9-F908-4662-87B2-E57077A873FF', 'IDX_AUTO_MJ_FKEY_Minute_ApprovedByMeetingID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '0EC944F9-F908-4662-87B2-E57077A873FF' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Minute_ApprovedByMeetingID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'fe16270b-8a9b-4cef-8220-7156cde6cf33', ei.[ID], 'FA2001CB-5F3B-41B2-A9C9-303C7A025BF4', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '0EC944F9-F908-4662-87B2-E57077A873FF' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Minute_ApprovedByMeetingID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT 'e76d933d-e979-45b8-9bb0-110b3de11e18', '0EC944F9-F908-4662-87B2-E57077A873FF', 'IDX_AUTO_MJ_FKEY_Minute_ArtifactID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '0EC944F9-F908-4662-87B2-E57077A873FF' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Minute_ArtifactID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '237fe318-0926-4ce7-8027-634e374ae896', ei.[ID], '1E5CD98F-1514-45D0-AE5B-7A1067EF73B8', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '0EC944F9-F908-4662-87B2-E57077A873FF' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Minute_ArtifactID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT 'af20324f-9434-4a17-9baf-750c2ca980b0', '0EC944F9-F908-4662-87B2-E57077A873FF', 'IDX_AUTO_MJ_FKEY_Minute_MeetingID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '0EC944F9-F908-4662-87B2-E57077A873FF' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Minute_MeetingID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '5b723e36-a1c7-4f83-879f-bbaca7f63843', ei.[ID], '182F76F8-27F2-4C37-9CF0-DD16F58CBA1C', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '0EC944F9-F908-4662-87B2-E57077A873FF' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Minute_MeetingID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT 'a01a605d-06b0-4748-8882-3ccc2715fc94', '0EC944F9-F908-4662-87B2-E57077A873FF', 'IDX_AUTO_MJ_FKEY_Minute_MJArtifactID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '0EC944F9-F908-4662-87B2-E57077A873FF' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Minute_MJArtifactID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '1e01f984-3f23-4f49-a7a8-01abcdf843cb', ei.[ID], '94B85E5A-DE77-4B71-BC0D-0B7123794ED8', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '0EC944F9-F908-4662-87B2-E57077A873FF' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Minute_MJArtifactID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '7848a410-ebce-45fd-af7c-cf5d55236ba3', '0EC944F9-F908-4662-87B2-E57077A873FF', 'PK_Minute', 'BTree', 'CLUSTERED', 1, 1, 1, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '0EC944F9-F908-4662-87B2-E57077A873FF' AND existing.[Name] = 'PK_Minute');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'd912f4fb-4615-49c5-a6e2-01d17c7a93c4', ei.[ID], '0DF3891E-7CF4-486A-BB88-0D101F54C6E3', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '0EC944F9-F908-4662-87B2-E57077A873FF' AND ei.[Name] = 'PK_Minute' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '4c3dda5d-547d-4a37-bee4-01f74e96a7c3', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'IDX_AUTO_MJ_FKEY_Artifact_AgendaItemID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Artifact_AgendaItemID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '0ef2f357-fe8c-4dae-89ce-ee4f12224538', ei.[ID], '2D95FF9C-71FB-4FAC-A742-DB537C15D7D8', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Artifact_AgendaItemID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '93cff87e-8481-4fb2-8168-d0b93254680b', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'IDX_AUTO_MJ_FKEY_Artifact_ArtifactTypeID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Artifact_ArtifactTypeID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'd5cf50ce-ab8e-4a37-97aa-9e5a964ee781', ei.[ID], '536EEBAF-5B58-4634-8DFA-252BEA744994', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Artifact_ArtifactTypeID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '2a168889-501c-4994-a52f-f5f2e03b9b79', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'IDX_AUTO_MJ_FKEY_Artifact_CommitteeID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Artifact_CommitteeID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '0c48f63c-b73c-4a65-99d8-6cb6c6e49886', ei.[ID], '66B8C65F-5EAC-44C1-9A76-588836334E9F', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Artifact_CommitteeID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT 'e710c8f9-501d-48be-987a-2ed088bcee9a', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'IDX_AUTO_MJ_FKEY_Artifact_MeetingID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Artifact_MeetingID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'ddeecead-1fac-49f7-8804-3b42af0fa028', ei.[ID], 'EC872EA4-88B1-4787-90A5-144E6AABDDAA', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Artifact_MeetingID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '0883e116-3310-4b8f-a26b-6fe60524749c', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'IDX_AUTO_MJ_FKEY_Artifact_MJArtifactID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Artifact_MJArtifactID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '2a42d53d-d39c-4f37-94f9-7546a57feec9', ei.[ID], '85F11BA1-7826-422A-B8CB-A69B74192F25', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Artifact_MJArtifactID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '45676baf-130b-4a76-8abd-022709cff85b', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'IDX_AUTO_MJ_FKEY_Artifact_TaskID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Artifact_TaskID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '2a20e790-c96a-43de-97db-dac2cb69fd5a', ei.[ID], '529E01AD-5FF0-4848-B4D9-42DB7F4ADBD6', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Artifact_TaskID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '312af8db-b155-42fe-90e9-cbb7c3e18cca', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'IDX_AUTO_MJ_FKEY_Artifact_UploadedByPersonID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Artifact_UploadedByPersonID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '2060159d-17f7-4bad-b618-d0055e37dfc2', ei.[ID], '8A56701E-8B90-4FAB-A477-39A2E489C13E', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Artifact_UploadedByPersonID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '684ab5b0-0b38-4e97-8023-d00ee3b0ca07', '272BEFB5-727A-4525-B235-775A56B7ACBB', 'PK_Artifact', 'BTree', 'CLUSTERED', 1, 1, 1, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND existing.[Name] = 'PK_Artifact');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'dc439e56-d7a0-48fa-8c52-915a44d91fb5', ei.[ID], 'B0E41A0D-FC55-417E-9C25-2ABCFA49EFB5', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '272BEFB5-727A-4525-B235-775A56B7ACBB' AND ei.[Name] = 'PK_Artifact' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '9fd98ee4-8997-4f26-9bd4-77490617648e', '51239E59-38B2-4229-B664-7374F464CF69', 'IDX_AUTO_MJ_FKEY_MeetingGovernance_CommitteeID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '51239E59-38B2-4229-B664-7374F464CF69' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_MeetingGovernance_CommitteeID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'b81fe7b3-38a9-4113-a9d3-d2463bd9fa35', ei.[ID], 'B8FD6776-32A7-4591-BE2E-9A045A5765CF', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '51239E59-38B2-4229-B664-7374F464CF69' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_MeetingGovernance_CommitteeID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '5ead7860-0d2f-4ae2-8233-bb7fd7901872', '51239E59-38B2-4229-B664-7374F464CF69', 'PK_MeetingGovernance', 'BTree', 'CLUSTERED', 1, 1, 1, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '51239E59-38B2-4229-B664-7374F464CF69' AND existing.[Name] = 'PK_MeetingGovernance');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'dbef9d66-5e4d-4539-bbc0-73314fba67f6', ei.[ID], 'E8B42C2A-5736-4FBF-92D3-9FD7F74FADE4', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '51239E59-38B2-4229-B664-7374F464CF69' AND ei.[Name] = 'PK_MeetingGovernance' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT 'ee505cd0-8c95-4083-98e9-11e2e494da3a', '51239E59-38B2-4229-B664-7374F464CF69', 'UQ_MeetingGovernance_Meeting', 'BTree', 'NONCLUSTERED', 1, 0, 0, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '51239E59-38B2-4229-B664-7374F464CF69' AND existing.[Name] = 'UQ_MeetingGovernance_Meeting');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'd131eac7-aad7-491e-b726-f338458adcfa', ei.[ID], 'A8BC5F76-E359-492E-86D1-3769F499AF81', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '51239E59-38B2-4229-B664-7374F464CF69' AND ei.[Name] = 'UQ_MeetingGovernance_Meeting' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT 'aa68be5c-8a19-4ea2-95d6-270bd24422fb', '87BEDFA6-F149-4AF2-993C-81BD01169584', 'PK_Term', 'BTree', 'CLUSTERED', 1, 1, 1, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND existing.[Name] = 'PK_Term');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'fdfd2e39-dbfa-4fc4-a974-bafbefb8c3ce', ei.[ID], 'E19536F8-37D2-44EB-ACCD-C824B1027B5E', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND ei.[Name] = 'PK_Term' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '5158c9e6-a394-4c9f-8032-82e7968ea456', '93C97937-A33B-41D2-9791-FC271E49F96F', 'PK_Type', 'BTree', 'CLUSTERED', 1, 1, 1, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '93C97937-A33B-41D2-9791-FC271E49F96F' AND existing.[Name] = 'PK_Type');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'ea6b8074-fde8-4532-a0c6-f490a9a4fd81', ei.[ID], '4700115B-6EC6-4E51-A927-9361B44B70EB', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '93C97937-A33B-41D2-9791-FC271E49F96F' AND ei.[Name] = 'PK_Type' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT 'e33aca33-3f2c-4a11-bb31-c7da47329977', '93C97937-A33B-41D2-9791-FC271E49F96F', 'UQ_Type_Name', 'BTree', 'NONCLUSTERED', 1, 0, 0, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '93C97937-A33B-41D2-9791-FC271E49F96F' AND existing.[Name] = 'UQ_Type_Name');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '25322ea2-fb8b-45b5-a960-25b0622940ed', ei.[ID], 'C3C2A890-F56E-42F5-B7A2-364C153EABDC', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '93C97937-A33B-41D2-9791-FC271E49F96F' AND ei.[Name] = 'UQ_Type_Name' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '71a60914-89cd-49fc-841f-ac23ede94561', '9BEDCBE8-0EF8-4F86-AB72-2063CE41A138', 'PK_Role', 'BTree', 'CLUSTERED', 1, 1, 1, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '9BEDCBE8-0EF8-4F86-AB72-2063CE41A138' AND existing.[Name] = 'PK_Role');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'fe1d477a-c2bb-406c-a65d-d0e351a42113', ei.[ID], 'EDF71D72-0FBF-431B-9CF7-F94203F56EE9', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '9BEDCBE8-0EF8-4F86-AB72-2063CE41A138' AND ei.[Name] = 'PK_Role' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '58ca0c5d-ede2-416d-b7c9-9fd895aa6ce1', '9BEDCBE8-0EF8-4F86-AB72-2063CE41A138', 'UQ_Role_Name', 'BTree', 'NONCLUSTERED', 1, 0, 0, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = '9BEDCBE8-0EF8-4F86-AB72-2063CE41A138' AND existing.[Name] = 'UQ_Role_Name');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '6df19a41-f993-45d0-9be4-7fbac398bdcb', ei.[ID], '05A46DD1-B38F-4F88-9FF3-19AE9E079909', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = '9BEDCBE8-0EF8-4F86-AB72-2063CE41A138' AND ei.[Name] = 'UQ_Role_Name' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '6e8a6d04-021b-44a0-a90f-70f36d364d86', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', 'IDX_AUTO_MJ_FKEY_Committee_TypeID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Committee_TypeID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '1ed93cb2-88a0-4276-b0e9-fd36821e0d1c', ei.[ID], '1575A61C-8D36-4BDB-B686-08DE0C9A9EA9', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Committee_TypeID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '31697fc5-f6f0-42b2-a769-e261fb7fe767', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', 'PK_Committee', 'BTree', 'CLUSTERED', 1, 1, 1, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND existing.[Name] = 'PK_Committee');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '1db6affa-e993-408a-b296-c05486c1ce98', ei.[ID], 'F78AB99A-8C46-47B1-96D2-6A8FBCCB1F54', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND ei.[Name] = 'PK_Committee' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT 'ab2251f9-f537-47ea-97e9-b71750eeb422', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', 'IDX_AUTO_MJ_FKEY_Motion_AgendaItemID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Motion_AgendaItemID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '11fc6d74-4fe3-40d0-820f-bccec94f0561', ei.[ID], '00099C83-C202-489F-B975-8F97FB844E68', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Motion_AgendaItemID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT 'afde89e2-e25c-4085-942e-db0edfe02879', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', 'IDX_AUTO_MJ_FKEY_Motion_CommitteeID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Motion_CommitteeID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '968e21ce-10e8-487c-b2b3-4c5a6d37b3e9', ei.[ID], '40A6BBE1-34AD-4F8D-B0A6-E81D255D2FB1', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Motion_CommitteeID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '7ee1156e-87f8-4d91-a15a-38b391b8f97f', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', 'IDX_AUTO_MJ_FKEY_Motion_MeetingID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Motion_MeetingID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '415bbead-b33b-4d19-9e1a-6c35697ac84d', ei.[ID], '18E4A1B6-F158-4EDA-87EF-1D12AF630BB6', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Motion_MeetingID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '5186012f-2f08-4f02-920c-f68824122db6', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', 'IDX_AUTO_MJ_FKEY_Motion_MovedByMembershipID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Motion_MovedByMembershipID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'ec569c1f-ab68-4c9e-86f5-3b31b6d6b4f7', ei.[ID], '0D0A1C9C-E69A-4C4D-828B-6E2ED76AC569', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Motion_MovedByMembershipID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '0b355e65-bfaf-4490-8d44-6bd34a7f1967', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', 'IDX_AUTO_MJ_FKEY_Motion_SecondedByMembershipID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Motion_SecondedByMembershipID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '11893391-bff4-4070-963a-e2533c8be5b0', ei.[ID], '8887C47D-72DA-49DA-A8DE-24FA3B5B7B0A', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Motion_SecondedByMembershipID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '588eb9d9-37e1-41ca-b615-3ce618fedce0', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', 'IDX_AUTO_MJ_FKEY_Motion_VotingElectionID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Motion_VotingElectionID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'c4e4058c-1a25-43e6-8a76-68c054346df7', ei.[ID], '0168952A-CCA7-4583-893A-06C480854B0F', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Motion_VotingElectionID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '223bd264-0e85-42ef-8354-6e8b63ee135a', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', 'PK_Motion', 'BTree', 'CLUSTERED', 1, 1, 1, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND existing.[Name] = 'PK_Motion');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '304158c3-d6b8-4398-aa58-f6186238a6fe', ei.[ID], 'E54EFE89-A3E3-4B11-8A95-FAA48D134D21', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A' AND ei.[Name] = 'PK_Motion' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT 'bc32d05b-0847-4a9a-a477-7daddc86c7b7', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'IDX_AUTO_MJ_FKEY_Comment_AgendaItemID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Comment_AgendaItemID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'b54f80d4-fc6e-4068-b8ac-d25619fc0805', ei.[ID], 'DE3AE885-3E72-4625-8390-AFD515A116D1', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Comment_AgendaItemID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '073c47ef-b52e-4bea-936c-f6ae6db345fe', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'IDX_AUTO_MJ_FKEY_Comment_ArtifactID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Comment_ArtifactID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '60cbcd9d-3e46-4b20-bb8b-ebe47a729a37', ei.[ID], '29440BEF-5351-477E-A826-ECC0408CE365', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Comment_ArtifactID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT 'b643ec37-ed15-4196-a5b4-3d0057d4cf5b', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'IDX_AUTO_MJ_FKEY_Comment_CommitteeID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Comment_CommitteeID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '7afac174-fe8a-4515-857d-d9e10fdfbee8', ei.[ID], 'A67DD4B3-C305-4B0A-A7A2-B0184AD7FEE8', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Comment_CommitteeID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '7030ae24-727b-4db3-a10b-1fd74294b0a6', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'IDX_AUTO_MJ_FKEY_Comment_MeetingID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Comment_MeetingID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '0d434e5e-10ca-4d71-8662-6d084803958d', ei.[ID], '51D7D037-B163-45DE-AAFA-673336E89905', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Comment_MeetingID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT 'b62d5b7d-5363-4973-9ccb-3b9d8ea8b1cd', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'IDX_AUTO_MJ_FKEY_Comment_ParentCommentID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Comment_ParentCommentID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'f139c25c-df7e-42de-b1ef-51fcd2cd29fa', ei.[ID], '4D316764-A3C3-473B-BEF5-03B6CC27699F', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Comment_ParentCommentID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '3d194f12-2a76-4b2f-a0d8-d0c88b51e32d', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'IDX_AUTO_MJ_FKEY_Comment_PersonID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Comment_PersonID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT 'cc36f327-6acb-4c27-8c21-9ce94017987e', ei.[ID], 'D3C9161B-B9FA-429C-A316-2BDAA149B19B', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Comment_PersonID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT 'f55cae5e-df7a-47e4-8536-5aca25b043dc', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'IDX_AUTO_MJ_FKEY_Comment_TaskID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Comment_TaskID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '3ca82c80-1e53-4d8b-a421-9dbf4468a234', ei.[ID], '0462212D-0B87-4EC3-8BF4-6A79D1B492F0', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Comment_TaskID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '0a6b31ae-401b-44dc-8c0c-4b27f12b2868', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', 'PK_Comment', 'BTree', 'CLUSTERED', 1, 1, 1, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND existing.[Name] = 'PK_Comment');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '096716ea-65bd-43f9-b340-25e873075aca', ei.[ID], '1CE7D067-9CE0-4CE4-A0AC-97DE46A9D883', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF' AND ei.[Name] = 'PK_Comment' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT 'e326f93c-5de9-4b90-bb8e-c267d7de1cc8', 'F8FADBBE-A323-48FB-8395-3B543729F6E6', 'IDX_AUTO_MJ_FKEY_Membership_PersonID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Membership_PersonID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '47ecaf46-d0fd-47d5-a521-b03610b170cc', ei.[ID], 'F60B8D57-F085-4766-A8A3-9E5E6CCBD660', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Membership_PersonID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '5a94c885-bd71-45bd-8a87-092c85a40f86', 'F8FADBBE-A323-48FB-8395-3B543729F6E6', 'IDX_AUTO_MJ_FKEY_Membership_RoleID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Membership_RoleID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '2d7c7b2a-edef-4004-b7fe-ab48ec5dc8c9', ei.[ID], '69965319-BAA4-4C27-9E09-6C7240987300', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Membership_RoleID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '9416bed6-2cb5-49bc-81bc-f2752c485e2f', 'F8FADBBE-A323-48FB-8395-3B543729F6E6', 'IDX_AUTO_MJ_FKEY_Membership_TermID', 'BTree', 'NONCLUSTERED', 0, 0, 0, NULL, 0, 'CodeGen', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND existing.[Name] = 'IDX_AUTO_MJ_FKEY_Membership_TermID');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '7ef18517-9b07-4ea2-b710-260e0c85c234', ei.[ID], '80F460C9-DB4A-4C4A-BB37-E2379CEC2418', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND ei.[Name] = 'IDX_AUTO_MJ_FKEY_Membership_TermID' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);
INSERT INTO [${mjSchema}].[EntityIndex] ([ID], [EntityID], [Name], [IndexType], [NativeType], [IsUnique], [IsPrimaryKey], [IsClustered], [FilterDefinition], [HasExpressions], [Source], [Status], [Description]) SELECT '5cb5cefb-5462-426e-86aa-e4c9bc3216b7', 'F8FADBBE-A323-48FB-8395-3B543729F6E6', 'PK_Membership', 'BTree', 'CLUSTERED', 1, 1, 1, NULL, 0, 'Database', 'Active', NULL WHERE NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndex] existing WHERE existing.[EntityID] = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND existing.[Name] = 'PK_Membership');
INSERT INTO [${mjSchema}].[EntityIndexField] ([ID], [EntityIndexID], [EntityFieldID], [Expression], [Sequence], [Role], [SortDirection]) SELECT '73bed237-a345-40cd-818b-a180fbc453ce', ei.[ID], 'E69216E4-1F01-4B30-B7A9-B8634870EDD4', NULL, 1, 'Key', 'ASC' FROM [${mjSchema}].[EntityIndex] ei WHERE ei.[EntityID] = 'F8FADBBE-A323-48FB-8395-3B543729F6E6' AND ei.[Name] = 'PK_Membership' AND ei.[Status] = 'Active' AND NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityIndexField] existingField WHERE existingField.[EntityIndexID] = ei.[ID] AND existingField.[Sequence] = 1);

/* Update IS-A parent field PriorityLevel on Committees: Committees */
UPDATE [${mjSchema}].[EntityField]
                  SET [IsVirtual]=1,
                      [Type]='nvarchar',
                      [Length]=40,
                      [Precision]=0,
                      [Scale]=0,
                      [AllowsNull]=0,
                      [AllowUpdateAPI]=1,
                      [IncludeRelatedEntityNameFieldInBaseView]=0,
                      [RelatedEntityID]=NULL,
                      [RelatedEntityFieldName]=NULL,
                      [RelatedEntityDisplayType]='Search'
                  WHERE [ID]='A35B9E39-76DC-4051-ABA3-0148369FCB56';

/* Update IS-A parent field ObjectiveSummary on Committees: Committees */
UPDATE [${mjSchema}].[EntityField]
                  SET [IsVirtual]=1,
                      [Type]='nvarchar',
                      [Length]=1000,
                      [Precision]=0,
                      [Scale]=0,
                      [AllowsNull]=1,
                      [AllowUpdateAPI]=1,
                      [IncludeRelatedEntityNameFieldInBaseView]=0,
                      [RelatedEntityID]=NULL,
                      [RelatedEntityFieldName]=NULL,
                      [RelatedEntityDisplayType]='Search'
                  WHERE [ID]='20D846CA-F8DD-44A6-92F4-40F45FC52CA4';

/* Update IS-A parent field KpiTargetSummary on Committees: Committees */
UPDATE [${mjSchema}].[EntityField]
                  SET [IsVirtual]=1,
                      [Type]='nvarchar',
                      [Length]=1000,
                      [Precision]=0,
                      [Scale]=0,
                      [AllowsNull]=1,
                      [AllowUpdateAPI]=1,
                      [IncludeRelatedEntityNameFieldInBaseView]=0,
                      [RelatedEntityID]=NULL,
                      [RelatedEntityFieldName]=NULL,
                      [RelatedEntityDisplayType]='Search'
                  WHERE [ID]='CF42A15E-DA89-4F5F-9CEB-7C3FF697FF8B';

/* Update IS-A parent field CalendarSyncProvider on Committees: Committees */
UPDATE [${mjSchema}].[EntityField]
                  SET [IsVirtual]=1,
                      [Type]='nvarchar',
                      [Length]=40,
                      [Precision]=0,
                      [Scale]=0,
                      [AllowsNull]=0,
                      [AllowUpdateAPI]=1,
                      [IncludeRelatedEntityNameFieldInBaseView]=0,
                      [RelatedEntityID]=NULL,
                      [RelatedEntityFieldName]=NULL,
                      [RelatedEntityDisplayType]='Search'
                  WHERE [ID]='CD1FC05C-E70C-4258-A19F-DC8643419D9B';

/* Update IS-A parent field CalendarSyncBindingID on Committees: Committees */
UPDATE [${mjSchema}].[EntityField]
                  SET [IsVirtual]=1,
                      [Type]='nvarchar',
                      [Length]=900,
                      [Precision]=0,
                      [Scale]=0,
                      [AllowsNull]=1,
                      [AllowUpdateAPI]=1,
                      [IncludeRelatedEntityNameFieldInBaseView]=0,
                      [RelatedEntityID]=NULL,
                      [RelatedEntityFieldName]=NULL,
                      [RelatedEntityDisplayType]='Search'
                  WHERE [ID]='DF55669E-4F65-4A80-9F2E-69B59D347E24';

/* Update IS-A parent field AssistantIndexingPolicy on Committees: Committees */
UPDATE [${mjSchema}].[EntityField]
                  SET [IsVirtual]=1,
                      [Type]='nvarchar',
                      [Length]=40,
                      [Precision]=0,
                      [Scale]=0,
                      [AllowsNull]=0,
                      [AllowUpdateAPI]=1,
                      [IncludeRelatedEntityNameFieldInBaseView]=0,
                      [RelatedEntityID]=NULL,
                      [RelatedEntityFieldName]=NULL,
                      [RelatedEntityDisplayType]='Search'
                  WHERE [ID]='FC22D532-2F92-4F40-9D54-B912F2187F15';

/* Update IS-A parent field ContactPrivacyLevel on Committees: Committees */
UPDATE [${mjSchema}].[EntityField]
                  SET [IsVirtual]=1,
                      [Type]='nvarchar',
                      [Length]=40,
                      [Precision]=0,
                      [Scale]=0,
                      [AllowsNull]=0,
                      [AllowUpdateAPI]=1,
                      [IncludeRelatedEntityNameFieldInBaseView]=0,
                      [RelatedEntityID]=NULL,
                      [RelatedEntityFieldName]=NULL,
                      [RelatedEntityDisplayType]='Search'
                  WHERE [ID]='884354A5-1757-47D4-8BAD-E9B82E940A26';

/* Update entity timestamp for Committees: Committees after IS-A field sync */
UPDATE [${mjSchema}].[Entity] SET [__mj_UpdatedAt]=GETUTCDATE() WHERE ID='A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';

/* Create IS-A parent field PriorityLevel on Committees: Terms */
IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE [ID] = 'e432454b-d836-4f80-b7c0-e6b1f81552d9' OR ([EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND [Name] = 'PriorityLevel')) BEGIN
               INSERT INTO [${mjSchema}].[EntityField] (
                  [ID], [EntityID], [Name], [Type], [AllowsNull],
                  [Length], [Precision], [Scale],
                  [Sequence], [IsVirtual], [AllowUpdateAPI],
                  [IsPrimaryKey], [IsUnique],
                  [RelatedEntityID], [RelatedEntityFieldName], [RelatedEntityDisplayType],
                  [IncludeRelatedEntityNameFieldInBaseView],
                  [__mj_CreatedAt], [__mj_UpdatedAt])
               VALUES (
                  'e432454b-d836-4f80-b7c0-e6b1f81552d9', '87BEDFA6-F149-4AF2-993C-81BD01169584', 'PriorityLevel',
                  'nvarchar', 0,
                  40, 0, 0,
                  (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 1, 1, 0, 0,
                  NULL, NULL, 'Search',
                  0,
                  GETUTCDATE(), GETUTCDATE())
               END;

/* Create IS-A parent field ObjectiveSummary on Committees: Terms */
IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE [ID] = 'dc2bd0bf-3662-4a8a-b390-46ab5748ecaa' OR ([EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND [Name] = 'ObjectiveSummary')) BEGIN
               INSERT INTO [${mjSchema}].[EntityField] (
                  [ID], [EntityID], [Name], [Type], [AllowsNull],
                  [Length], [Precision], [Scale],
                  [Sequence], [IsVirtual], [AllowUpdateAPI],
                  [IsPrimaryKey], [IsUnique],
                  [RelatedEntityID], [RelatedEntityFieldName], [RelatedEntityDisplayType],
                  [IncludeRelatedEntityNameFieldInBaseView],
                  [__mj_CreatedAt], [__mj_UpdatedAt])
               VALUES (
                  'dc2bd0bf-3662-4a8a-b390-46ab5748ecaa', '87BEDFA6-F149-4AF2-993C-81BD01169584', 'ObjectiveSummary',
                  'nvarchar', 1,
                  1000, 0, 0,
                  (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 1, 1, 0, 0,
                  NULL, NULL, 'Search',
                  0,
                  GETUTCDATE(), GETUTCDATE())
               END;

/* Create IS-A parent field KpiTargetSummary on Committees: Terms */
IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE [ID] = 'e7e59631-db5c-4e37-bcf0-9c702f026291' OR ([EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND [Name] = 'KpiTargetSummary')) BEGIN
               INSERT INTO [${mjSchema}].[EntityField] (
                  [ID], [EntityID], [Name], [Type], [AllowsNull],
                  [Length], [Precision], [Scale],
                  [Sequence], [IsVirtual], [AllowUpdateAPI],
                  [IsPrimaryKey], [IsUnique],
                  [RelatedEntityID], [RelatedEntityFieldName], [RelatedEntityDisplayType],
                  [IncludeRelatedEntityNameFieldInBaseView],
                  [__mj_CreatedAt], [__mj_UpdatedAt])
               VALUES (
                  'e7e59631-db5c-4e37-bcf0-9c702f026291', '87BEDFA6-F149-4AF2-993C-81BD01169584', 'KpiTargetSummary',
                  'nvarchar', 1,
                  1000, 0, 0,
                  (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 1, 1, 0, 0,
                  NULL, NULL, 'Search',
                  0,
                  GETUTCDATE(), GETUTCDATE())
               END;

/* Create IS-A parent field CalendarSyncProvider on Committees: Terms */
IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE [ID] = '7e3d484d-5522-40c6-8c7e-f4c3451fcb83' OR ([EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND [Name] = 'CalendarSyncProvider')) BEGIN
               INSERT INTO [${mjSchema}].[EntityField] (
                  [ID], [EntityID], [Name], [Type], [AllowsNull],
                  [Length], [Precision], [Scale],
                  [Sequence], [IsVirtual], [AllowUpdateAPI],
                  [IsPrimaryKey], [IsUnique],
                  [RelatedEntityID], [RelatedEntityFieldName], [RelatedEntityDisplayType],
                  [IncludeRelatedEntityNameFieldInBaseView],
                  [__mj_CreatedAt], [__mj_UpdatedAt])
               VALUES (
                  '7e3d484d-5522-40c6-8c7e-f4c3451fcb83', '87BEDFA6-F149-4AF2-993C-81BD01169584', 'CalendarSyncProvider',
                  'nvarchar', 0,
                  40, 0, 0,
                  (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 1, 1, 0, 0,
                  NULL, NULL, 'Search',
                  0,
                  GETUTCDATE(), GETUTCDATE())
               END;

/* Create IS-A parent field CalendarSyncBindingID on Committees: Terms */
IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE [ID] = 'eade97a8-450f-4692-a483-2570341ee6cf' OR ([EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND [Name] = 'CalendarSyncBindingID')) BEGIN
               INSERT INTO [${mjSchema}].[EntityField] (
                  [ID], [EntityID], [Name], [Type], [AllowsNull],
                  [Length], [Precision], [Scale],
                  [Sequence], [IsVirtual], [AllowUpdateAPI],
                  [IsPrimaryKey], [IsUnique],
                  [RelatedEntityID], [RelatedEntityFieldName], [RelatedEntityDisplayType],
                  [IncludeRelatedEntityNameFieldInBaseView],
                  [__mj_CreatedAt], [__mj_UpdatedAt])
               VALUES (
                  'eade97a8-450f-4692-a483-2570341ee6cf', '87BEDFA6-F149-4AF2-993C-81BD01169584', 'CalendarSyncBindingID',
                  'nvarchar', 1,
                  900, 0, 0,
                  (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 1, 1, 0, 0,
                  NULL, NULL, 'Search',
                  0,
                  GETUTCDATE(), GETUTCDATE())
               END;

/* Create IS-A parent field AssistantIndexingPolicy on Committees: Terms */
IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE [ID] = '01ade3be-3192-4119-8917-ae07ef3b07aa' OR ([EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND [Name] = 'AssistantIndexingPolicy')) BEGIN
               INSERT INTO [${mjSchema}].[EntityField] (
                  [ID], [EntityID], [Name], [Type], [AllowsNull],
                  [Length], [Precision], [Scale],
                  [Sequence], [IsVirtual], [AllowUpdateAPI],
                  [IsPrimaryKey], [IsUnique],
                  [RelatedEntityID], [RelatedEntityFieldName], [RelatedEntityDisplayType],
                  [IncludeRelatedEntityNameFieldInBaseView],
                  [__mj_CreatedAt], [__mj_UpdatedAt])
               VALUES (
                  '01ade3be-3192-4119-8917-ae07ef3b07aa', '87BEDFA6-F149-4AF2-993C-81BD01169584', 'AssistantIndexingPolicy',
                  'nvarchar', 0,
                  40, 0, 0,
                  (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 1, 1, 0, 0,
                  NULL, NULL, 'Search',
                  0,
                  GETUTCDATE(), GETUTCDATE())
               END;

/* Create IS-A parent field ContactPrivacyLevel on Committees: Terms */
IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE [ID] = 'aec54a95-376b-4e8c-a8c1-907b62ddeed8' OR ([EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND [Name] = 'ContactPrivacyLevel')) BEGIN
               INSERT INTO [${mjSchema}].[EntityField] (
                  [ID], [EntityID], [Name], [Type], [AllowsNull],
                  [Length], [Precision], [Scale],
                  [Sequence], [IsVirtual], [AllowUpdateAPI],
                  [IsPrimaryKey], [IsUnique],
                  [RelatedEntityID], [RelatedEntityFieldName], [RelatedEntityDisplayType],
                  [IncludeRelatedEntityNameFieldInBaseView],
                  [__mj_CreatedAt], [__mj_UpdatedAt])
               VALUES (
                  'aec54a95-376b-4e8c-a8c1-907b62ddeed8', '87BEDFA6-F149-4AF2-993C-81BD01169584', 'ContactPrivacyLevel',
                  'nvarchar', 0,
                  40, 0, 0,
                  (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 1, 1, 0, 0,
                  NULL, NULL, 'Search',
                  0,
                  GETUTCDATE(), GETUTCDATE())
               END;

/* Create IS-A parent field OrganizationID on Committees: Terms */
IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE [ID] = 'eeffa3c0-f1fd-4c78-b117-d548976aff56' OR ([EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND [Name] = 'OrganizationID')) BEGIN
               INSERT INTO [${mjSchema}].[EntityField] (
                  [ID], [EntityID], [Name], [Type], [AllowsNull],
                  [Length], [Precision], [Scale],
                  [Sequence], [IsVirtual], [AllowUpdateAPI],
                  [IsPrimaryKey], [IsUnique],
                  [RelatedEntityID], [RelatedEntityFieldName], [RelatedEntityDisplayType],
                  [IncludeRelatedEntityNameFieldInBaseView],
                  [__mj_CreatedAt], [__mj_UpdatedAt])
               VALUES (
                  'eeffa3c0-f1fd-4c78-b117-d548976aff56', '87BEDFA6-F149-4AF2-993C-81BD01169584', 'OrganizationID',
                  'uniqueidentifier', 1,
                  16, 0, 0,
                  (SELECT COALESCE(MAX([Sequence]), 0) + 1 FROM [${mjSchema}].[EntityField] WHERE [EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584'), 1, 1, 0, 0,
                  'C70448F9-9792-41D7-A82C-784B66429D54', 'ID', 'Search',
                  0,
                  GETUTCDATE(), GETUTCDATE())
               END;

/* Update entity timestamp for Committees: Terms after IS-A field sync */
UPDATE [${mjSchema}].[Entity] SET [__mj_UpdatedAt]=GETUTCDATE() WHERE ID='87BEDFA6-F149-4AF2-993C-81BD01169584';

/* SQL text to update display name for field CalendarSyncBindingID */
UPDATE [${mjSchema}].[EntityField] SET [__mj_UpdatedAt]=GETUTCDATE(), DisplayName = 'Calendar Sync Binding' WHERE ID = 'EADE97A8-450F-4692-A483-2570341EE6CF';

/* SQL text to update display name for field ObjectiveSummary */
UPDATE [${mjSchema}].[EntityField] SET [__mj_UpdatedAt]=GETUTCDATE(), DisplayName = 'Objective Summary' WHERE ID = 'DC2BD0BF-3662-4A8A-B390-46AB5748ECAA';

/* SQL text to update display name for field ContactPrivacyLevel */
UPDATE [${mjSchema}].[EntityField] SET [__mj_UpdatedAt]=GETUTCDATE(), DisplayName = 'Contact Privacy Level' WHERE ID = 'AEC54A95-376B-4E8C-A8C1-907B62DDEED8';

/* SQL text to update display name for field KpiTargetSummary */
UPDATE [${mjSchema}].[EntityField] SET [__mj_UpdatedAt]=GETUTCDATE(), DisplayName = 'Kpi Target Summary' WHERE ID = 'E7E59631-DB5C-4E37-BCF0-9C702F026291';

/* SQL text to update display name for field AssistantIndexingPolicy */
UPDATE [${mjSchema}].[EntityField] SET [__mj_UpdatedAt]=GETUTCDATE(), DisplayName = 'Assistant Indexing Policy' WHERE ID = '01ADE3BE-3192-4119-8917-AE07EF3B07AA';

/* SQL text to update display name for field OrganizationID */
UPDATE [${mjSchema}].[EntityField] SET [__mj_UpdatedAt]=GETUTCDATE(), DisplayName = 'Organization' WHERE ID = 'EEFFA3C0-F1FD-4C78-B117-D548976AFF56';

/* SQL text to update display name for field PriorityLevel */
UPDATE [${mjSchema}].[EntityField] SET [__mj_UpdatedAt]=GETUTCDATE(), DisplayName = 'Priority Level' WHERE ID = 'E432454B-D836-4F80-B7C0-E6B1F81552D9';

/* SQL text to update display name for field CalendarSyncProvider */
UPDATE [${mjSchema}].[EntityField] SET [__mj_UpdatedAt]=GETUTCDATE(), DisplayName = 'Calendar Sync Provider' WHERE ID = '7E3D484D-5522-40C6-8C7E-F4C3451FCB83';

/* spCreate SQL for Committees: Artifact Types */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Artifact Types
-- Item: spCreateArtifactType
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR ArtifactType
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spCreateArtifactType]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spCreateArtifactType];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spCreateArtifactType]
    @ID uniqueidentifier = NULL,
    @Name nvarchar(100),
    @Description_Clear bit = 0,
    @Description nvarchar(MAX) = NULL,
    @ExtendedEntityID_Clear bit = 0,
    @ExtendedEntityID uniqueidentifier = NULL,
    @IconClass_Clear bit = 0,
    @IconClass nvarchar(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @InsertedRow TABLE ([ID] UNIQUEIDENTIFIER)

    IF @ID IS NOT NULL
    BEGIN
        -- User provided a value, use it
        INSERT INTO [${flyway:defaultSchema}].[ArtifactType]
            (
                [ID],
                [Name],
                [Description],
                [ExtendedEntityID],
                [IconClass]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @ID,
                @Name,
                CASE WHEN @Description_Clear = 1 THEN NULL ELSE ISNULL(@Description, NULL) END,
                CASE WHEN @ExtendedEntityID_Clear = 1 THEN NULL ELSE ISNULL(@ExtendedEntityID, NULL) END,
                CASE WHEN @IconClass_Clear = 1 THEN NULL ELSE ISNULL(@IconClass, NULL) END
            )
    END
    ELSE
    BEGIN
        -- No value provided, let database use its default (e.g., NEWSEQUENTIALID())
        INSERT INTO [${flyway:defaultSchema}].[ArtifactType]
            (
                [Name],
                [Description],
                [ExtendedEntityID],
                [IconClass]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @Name,
                CASE WHEN @Description_Clear = 1 THEN NULL ELSE ISNULL(@Description, NULL) END,
                CASE WHEN @ExtendedEntityID_Clear = 1 THEN NULL ELSE ISNULL(@ExtendedEntityID, NULL) END,
                CASE WHEN @IconClass_Clear = 1 THEN NULL ELSE ISNULL(@IconClass, NULL) END
            )
    END
    -- return the new record from the base view, which might have some calculated fields
    DECLARE @__mj_InsertedID UNIQUEIDENTIFIER = (SELECT TOP (1) [ID] FROM @InsertedRow);
    SELECT * FROM [${flyway:defaultSchema}].[vwArtifactTypes] WHERE [ID] = @__mj_InsertedID
END
GO
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateArtifactType] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateArtifactType] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateArtifactType] TO [cdp_Developer], [cdp_Integration];

/* spCreate Permissions for Committees: Artifact Types */

REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateArtifactType] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateArtifactType] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateArtifactType] TO [cdp_Developer], [cdp_Integration];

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
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spCreateArtifact]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spCreateArtifact];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spCreateArtifact]
    @ID uniqueidentifier = NULL,
    @CommitteeID_Clear bit = 0,
    @CommitteeID uniqueidentifier = NULL,
    @MeetingID_Clear bit = 0,
    @MeetingID uniqueidentifier = NULL,
    @AgendaItemID_Clear bit = 0,
    @AgendaItemID uniqueidentifier = NULL,
    @TaskID_Clear bit = 0,
    @TaskID uniqueidentifier = NULL,
    @Name nvarchar(255),
    @Description_Clear bit = 0,
    @Description nvarchar(MAX) = NULL,
    @ArtifactTypeID uniqueidentifier,
    @Provider nvarchar(50),
    @ExternalID_Clear bit = 0,
    @ExternalID nvarchar(500) = NULL,
    @URL nvarchar(2000),
    @MimeType_Clear bit = 0,
    @MimeType nvarchar(100) = NULL,
    @FileSize_Clear bit = 0,
    @FileSize bigint = NULL,
    @UploadedByPersonID_Clear bit = 0,
    @UploadedByPersonID uniqueidentifier = NULL,
    @MJArtifactID_Clear bit = 0,
    @MJArtifactID uniqueidentifier = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @InsertedRow TABLE ([ID] UNIQUEIDENTIFIER)

    IF @ID IS NOT NULL
    BEGIN
        -- User provided a value, use it
        INSERT INTO [${flyway:defaultSchema}].[Artifact]
            (
                [ID],
                [CommitteeID],
                [MeetingID],
                [AgendaItemID],
                [TaskID],
                [Name],
                [Description],
                [ArtifactTypeID],
                [Provider],
                [ExternalID],
                [URL],
                [MimeType],
                [FileSize],
                [UploadedByPersonID],
                [MJArtifactID]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @ID,
                CASE WHEN @CommitteeID_Clear = 1 THEN NULL ELSE ISNULL(@CommitteeID, NULL) END,
                CASE WHEN @MeetingID_Clear = 1 THEN NULL ELSE ISNULL(@MeetingID, NULL) END,
                CASE WHEN @AgendaItemID_Clear = 1 THEN NULL ELSE ISNULL(@AgendaItemID, NULL) END,
                CASE WHEN @TaskID_Clear = 1 THEN NULL ELSE ISNULL(@TaskID, NULL) END,
                @Name,
                CASE WHEN @Description_Clear = 1 THEN NULL ELSE ISNULL(@Description, NULL) END,
                @ArtifactTypeID,
                @Provider,
                CASE WHEN @ExternalID_Clear = 1 THEN NULL ELSE ISNULL(@ExternalID, NULL) END,
                @URL,
                CASE WHEN @MimeType_Clear = 1 THEN NULL ELSE ISNULL(@MimeType, NULL) END,
                CASE WHEN @FileSize_Clear = 1 THEN NULL ELSE ISNULL(@FileSize, NULL) END,
                CASE WHEN @UploadedByPersonID_Clear = 1 THEN NULL ELSE ISNULL(@UploadedByPersonID, NULL) END,
                CASE WHEN @MJArtifactID_Clear = 1 THEN NULL ELSE ISNULL(@MJArtifactID, NULL) END
            )
    END
    ELSE
    BEGIN
        -- No value provided, let database use its default (e.g., NEWSEQUENTIALID())
        INSERT INTO [${flyway:defaultSchema}].[Artifact]
            (
                [CommitteeID],
                [MeetingID],
                [AgendaItemID],
                [TaskID],
                [Name],
                [Description],
                [ArtifactTypeID],
                [Provider],
                [ExternalID],
                [URL],
                [MimeType],
                [FileSize],
                [UploadedByPersonID],
                [MJArtifactID]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                CASE WHEN @CommitteeID_Clear = 1 THEN NULL ELSE ISNULL(@CommitteeID, NULL) END,
                CASE WHEN @MeetingID_Clear = 1 THEN NULL ELSE ISNULL(@MeetingID, NULL) END,
                CASE WHEN @AgendaItemID_Clear = 1 THEN NULL ELSE ISNULL(@AgendaItemID, NULL) END,
                CASE WHEN @TaskID_Clear = 1 THEN NULL ELSE ISNULL(@TaskID, NULL) END,
                @Name,
                CASE WHEN @Description_Clear = 1 THEN NULL ELSE ISNULL(@Description, NULL) END,
                @ArtifactTypeID,
                @Provider,
                CASE WHEN @ExternalID_Clear = 1 THEN NULL ELSE ISNULL(@ExternalID, NULL) END,
                @URL,
                CASE WHEN @MimeType_Clear = 1 THEN NULL ELSE ISNULL(@MimeType, NULL) END,
                CASE WHEN @FileSize_Clear = 1 THEN NULL ELSE ISNULL(@FileSize, NULL) END,
                CASE WHEN @UploadedByPersonID_Clear = 1 THEN NULL ELSE ISNULL(@UploadedByPersonID, NULL) END,
                CASE WHEN @MJArtifactID_Clear = 1 THEN NULL ELSE ISNULL(@MJArtifactID, NULL) END
            )
    END
    -- return the new record from the base view, which might have some calculated fields
    DECLARE @__mj_InsertedID UNIQUEIDENTIFIER = (SELECT TOP (1) [ID] FROM @InsertedRow);
    SELECT * FROM [${flyway:defaultSchema}].[vwArtifacts] WHERE [ID] = @__mj_InsertedID
END
GO
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateArtifact] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateArtifact] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateArtifact] TO [cdp_Developer], [cdp_Integration];

/* spCreate Permissions for Committees: Artifacts */

REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateArtifact] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateArtifact] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateArtifact] TO [cdp_Developer], [cdp_Integration];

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
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spCreateComment]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spCreateComment];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spCreateComment]
    @ID uniqueidentifier = NULL,
    @CommitteeID uniqueidentifier,
    @MeetingID_Clear bit = 0,
    @MeetingID uniqueidentifier = NULL,
    @AgendaItemID_Clear bit = 0,
    @AgendaItemID uniqueidentifier = NULL,
    @TaskID_Clear bit = 0,
    @TaskID uniqueidentifier = NULL,
    @ArtifactID_Clear bit = 0,
    @ArtifactID uniqueidentifier = NULL,
    @ParentCommentID_Clear bit = 0,
    @ParentCommentID uniqueidentifier = NULL,
    @PersonID uniqueidentifier,
    @CommentText nvarchar(MAX),
    @MentionedPersonIDs_Clear bit = 0,
    @MentionedPersonIDs nvarchar(MAX) = NULL,
    @IsResolved bit = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @InsertedRow TABLE ([ID] UNIQUEIDENTIFIER)

    IF @ID IS NOT NULL
    BEGIN
        -- User provided a value, use it
        INSERT INTO [${flyway:defaultSchema}].[Comment]
            (
                [ID],
                [CommitteeID],
                [MeetingID],
                [AgendaItemID],
                [TaskID],
                [ArtifactID],
                [ParentCommentID],
                [PersonID],
                [CommentText],
                [MentionedPersonIDs],
                [IsResolved]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @ID,
                @CommitteeID,
                CASE WHEN @MeetingID_Clear = 1 THEN NULL ELSE ISNULL(@MeetingID, NULL) END,
                CASE WHEN @AgendaItemID_Clear = 1 THEN NULL ELSE ISNULL(@AgendaItemID, NULL) END,
                CASE WHEN @TaskID_Clear = 1 THEN NULL ELSE ISNULL(@TaskID, NULL) END,
                CASE WHEN @ArtifactID_Clear = 1 THEN NULL ELSE ISNULL(@ArtifactID, NULL) END,
                CASE WHEN @ParentCommentID_Clear = 1 THEN NULL ELSE ISNULL(@ParentCommentID, NULL) END,
                @PersonID,
                @CommentText,
                CASE WHEN @MentionedPersonIDs_Clear = 1 THEN NULL ELSE ISNULL(@MentionedPersonIDs, NULL) END,
                ISNULL(@IsResolved, 0)
            )
    END
    ELSE
    BEGIN
        -- No value provided, let database use its default (e.g., NEWSEQUENTIALID())
        INSERT INTO [${flyway:defaultSchema}].[Comment]
            (
                [CommitteeID],
                [MeetingID],
                [AgendaItemID],
                [TaskID],
                [ArtifactID],
                [ParentCommentID],
                [PersonID],
                [CommentText],
                [MentionedPersonIDs],
                [IsResolved]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @CommitteeID,
                CASE WHEN @MeetingID_Clear = 1 THEN NULL ELSE ISNULL(@MeetingID, NULL) END,
                CASE WHEN @AgendaItemID_Clear = 1 THEN NULL ELSE ISNULL(@AgendaItemID, NULL) END,
                CASE WHEN @TaskID_Clear = 1 THEN NULL ELSE ISNULL(@TaskID, NULL) END,
                CASE WHEN @ArtifactID_Clear = 1 THEN NULL ELSE ISNULL(@ArtifactID, NULL) END,
                CASE WHEN @ParentCommentID_Clear = 1 THEN NULL ELSE ISNULL(@ParentCommentID, NULL) END,
                @PersonID,
                @CommentText,
                CASE WHEN @MentionedPersonIDs_Clear = 1 THEN NULL ELSE ISNULL(@MentionedPersonIDs, NULL) END,
                ISNULL(@IsResolved, 0)
            )
    END
    -- return the new record from the base view, which might have some calculated fields
    DECLARE @__mj_InsertedID UNIQUEIDENTIFIER = (SELECT TOP (1) [ID] FROM @InsertedRow);
    SELECT * FROM [${flyway:defaultSchema}].[vwComments] WHERE [ID] = @__mj_InsertedID
END
GO
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateComment] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateComment] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateComment] TO [cdp_Developer], [cdp_Integration];

/* spCreate Permissions for Committees: Comments */

REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateComment] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateComment] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateComment] TO [cdp_Developer], [cdp_Integration];

/* Index for Foreign Keys for Committee */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Committees
-- Item: Index for Foreign Keys
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------
-- Index for foreign key TypeID in table Committee
-- Skipped when the index exists or another unfiltered index already leads with the column.
IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = 'IDX_AUTO_MJ_FKEY_Committee_TypeID'
    AND object_id = OBJECT_ID('[${flyway:defaultSchema}].[Committee]')
    UNION ALL
    SELECT 1
    FROM sys.indexes i
    WHERE i.object_id = OBJECT_ID('[${flyway:defaultSchema}].[Committee]')
    AND i.has_filter = 0
    AND i.is_disabled = 0
    AND i.is_hypothetical = 0
    AND (
        SELECT COUNT(*)
        FROM sys.index_columns ic
        WHERE ic.object_id = i.object_id
        AND ic.index_id = i.index_id
        AND ic.is_included_column = 0
        AND ((ic.key_ordinal = 1 AND COL_NAME(ic.object_id, ic.column_id) = 'TypeID'))
    ) = 1
)
CREATE INDEX IDX_AUTO_MJ_FKEY_Committee_TypeID ON [${flyway:defaultSchema}].[Committee] ([TypeID]);

/* Base View SQL for Committees: Committees */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Committees
-- Item: vwCommitteesGenerated
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Committees: Committees
-----               SCHEMA:      ${flyway:defaultSchema}
-----               BASE TABLE:  Committee
-----               PRIMARY KEY: ID
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[vwCommitteesGenerated]', 'V') IS NOT NULL
    DROP VIEW [${flyway:defaultSchema}].[vwCommitteesGenerated];
GO

CREATE VIEW [${flyway:defaultSchema}].[vwCommitteesGenerated]
AS
SELECT
    c.*,
    __mj_isa_p1.[SpaceTypeID],
    __mj_isa_p1.[ParentID],
    __mj_isa_p1.[Name],
    __mj_isa_p1.[Description],
    __mj_isa_p1.[OwnerID],
    __mj_isa_p1.[InheritsMembership],
    __mj_isa_p1.[AgentRetrieval],
    __mj_isa_p1.[StartedAt],
    __mj_isa_p1.[ClosedAt],
    __mj_isa_p1.[AllowParentAssignees],
    __mj_isa_p1.[PlannedCloseAt],
    __mj_isa_p1.[IconClass],
    __mj_isa_p1.[Color],
    __mj_isa_p1.[BackgroundImageURL],
    __mj_isa_p1.[Configuration],
    __mj_isa_p1.[StatusID],
    __mj_isa_p1.[ImageURL],
    __mj_isa_p1.[PriorityLevel],
    __mj_isa_p1.[ObjectiveSummary],
    __mj_isa_p1.[KpiTargetSummary],
    __mj_isa_p1.[CalendarSyncProvider],
    __mj_isa_p1.[CalendarSyncBindingID],
    __mj_isa_p1.[AssistantIndexingPolicy],
    __mj_isa_p1.[ContactPrivacyLevel],
    __mj_isa_p1.[OrganizationID],
    mjBizAppsCommitteesType_TypeID.[Name] AS [Type]
FROM
    [${flyway:defaultSchema}].[Committee] AS c
INNER JOIN
    [__mj_BizAppsCollaboration].[Space] AS __mj_isa_p1
  ON
    [c].[ID] = __mj_isa_p1.[ID]
LEFT OUTER JOIN
    [${flyway:defaultSchema}].[Type] AS mjBizAppsCommitteesType_TypeID
  ON
    [c].[TypeID] = mjBizAppsCommitteesType_TypeID.[ID]
GO
IF OBJECT_ID('[${flyway:defaultSchema}].[vwCommittees]', 'V') IS NOT NULL
BEGIN
    EXEC sp_executesql N'REVOKE SELECT ON [${flyway:defaultSchema}].[vwCommittees] FROM [cdp_Developer]
REVOKE SELECT ON [${flyway:defaultSchema}].[vwCommittees] FROM [cdp_Integration]
REVOKE SELECT ON [${flyway:defaultSchema}].[vwCommittees] FROM [cdp_UI]
GRANT SELECT ON [${flyway:defaultSchema}].[vwCommittees] TO [cdp_UI], [cdp_Developer], [cdp_Integration]';
END;

/* Refresh layered base view for Committees: Committees after its inner view changed */
EXEC sp_refreshview '${flyway:defaultSchema}.vwCommitteesGenerated';
IF OBJECT_ID('[${flyway:defaultSchema}].[vwCommittees]', 'V') IS NOT NULL
BEGIN
    EXEC sp_executesql N'EXEC sp_refreshview ''${flyway:defaultSchema}.vwCommittees'';';
END

GO

/* Base View Permissions SQL for Committees: Committees */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Committees
-- Item: Permissions for vwCommittees
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

IF OBJECT_ID('[${flyway:defaultSchema}].[vwCommittees]', 'V') IS NOT NULL
BEGIN
    EXEC sp_executesql N'REVOKE SELECT ON [${flyway:defaultSchema}].[vwCommittees] FROM [cdp_Developer]
REVOKE SELECT ON [${flyway:defaultSchema}].[vwCommittees] FROM [cdp_Integration]
REVOKE SELECT ON [${flyway:defaultSchema}].[vwCommittees] FROM [cdp_UI]
GRANT SELECT ON [${flyway:defaultSchema}].[vwCommittees] TO [cdp_UI], [cdp_Developer], [cdp_Integration]';
END;

/* spCreate SQL for Committees: Committees */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Committees
-- Item: spCreateCommittee
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR Committee
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spCreateCommittee]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spCreateCommittee];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spCreateCommittee]
    @ID uniqueidentifier = NULL,
    @TypeID uniqueidentifier,
    @CharterDocumentURL_Clear bit = 0,
    @CharterDocumentURL nvarchar(1000) = NULL,
    @MissionStatement_Clear bit = 0,
    @MissionStatement nvarchar(MAX) = NULL,
    @Status nvarchar(50) = NULL,
    @IsPublic bit = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @ActualID UNIQUEIDENTIFIER = ISNULL(@ID, NEWID())
    INSERT INTO
    [${flyway:defaultSchema}].[Committee]
        (
            [TypeID],
                [CharterDocumentURL],
                [MissionStatement],
                [Status],
                [IsPublic],
                [ID]
        )
    VALUES
        (
            @TypeID,
                CASE WHEN @CharterDocumentURL_Clear = 1 THEN NULL ELSE ISNULL(@CharterDocumentURL, NULL) END,
                CASE WHEN @MissionStatement_Clear = 1 THEN NULL ELSE ISNULL(@MissionStatement, NULL) END,
                ISNULL(@Status, 'Active'),
                ISNULL(@IsPublic, 1),
                @ActualID
        )
    -- return the new record from the base view, which might have some calculated fields
    SELECT * FROM [${flyway:defaultSchema}].[vwCommittees] WHERE [ID] = @ActualID
END
GO
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateCommittee] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateCommittee] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateCommittee] TO [cdp_Developer], [cdp_Integration];

/* spCreate Permissions for Committees: Committees */

REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateCommittee] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateCommittee] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateCommittee] TO [cdp_Developer], [cdp_Integration];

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
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spUpdateCommittee]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spUpdateCommittee];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spUpdateCommittee]
    @ID uniqueidentifier,
    @TypeID uniqueidentifier = NULL,
    @CharterDocumentURL_Clear bit = 0,
    @CharterDocumentURL nvarchar(1000) = NULL,
    @MissionStatement_Clear bit = 0,
    @MissionStatement nvarchar(MAX) = NULL,
    @Status nvarchar(50) = NULL,
    @IsPublic bit = NULL
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE
        [${flyway:defaultSchema}].[Committee]
    SET
        [TypeID] = ISNULL(@TypeID, [TypeID]),
        [CharterDocumentURL] = CASE WHEN @CharterDocumentURL_Clear = 1 THEN NULL ELSE ISNULL(@CharterDocumentURL, [CharterDocumentURL]) END,
        [MissionStatement] = CASE WHEN @MissionStatement_Clear = 1 THEN NULL ELSE ISNULL(@MissionStatement, [MissionStatement]) END,
        [Status] = ISNULL(@Status, [Status]),
        [IsPublic] = ISNULL(@IsPublic, [IsPublic]),
        [__mj_UpdatedAt] = GETUTCDATE()
    WHERE
        [ID] = @ID

    -- Check if the update was successful
    IF @@ROWCOUNT = 0
        -- Nothing was updated, return no rows, but column structure from base view intact, semantically correct this way.
        SELECT TOP 0 * FROM [${flyway:defaultSchema}].[vwCommittees] WHERE 1=0
    ELSE
        -- Return the updated record so the caller can see the updated values and any calculated fields
        SELECT
                                        *
                                    FROM
                                        [${flyway:defaultSchema}].[vwCommittees]
                                    WHERE
                                        [ID] = @ID
                                    
END
GO

REVOKE EXECUTE ON [${flyway:defaultSchema}].[spUpdateCommittee] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spUpdateCommittee] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spUpdateCommittee] TO [cdp_Developer], [cdp_Integration]
GO

------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the Committee table
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[trgUpdateCommittee]', 'TR') IS NOT NULL
    DROP TRIGGER [${flyway:defaultSchema}].[trgUpdateCommittee];
GO
CREATE TRIGGER [${flyway:defaultSchema}].trgUpdateCommittee
ON [${flyway:defaultSchema}].[Committee]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT UPDATE([__mj_UpdatedAt])
    BEGIN
        UPDATE
            [${flyway:defaultSchema}].[Committee]
        SET
            __mj_UpdatedAt = GETUTCDATE()
        FROM
            [${flyway:defaultSchema}].[Committee] AS _organicTable
        INNER JOIN
            INSERTED AS I ON
            _organicTable.[ID] = I.[ID];
    END
END;
GO

/* spUpdate Permissions for Committees: Committees */

REVOKE EXECUTE ON [${flyway:defaultSchema}].[spUpdateCommittee] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spUpdateCommittee] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spUpdateCommittee] TO [cdp_Developer], [cdp_Integration];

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
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spDeleteCommittee]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spDeleteCommittee];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spDeleteCommittee]
    @ID uniqueidentifier
AS
BEGIN
    SET NOCOUNT ON;

    DELETE FROM
        [${flyway:defaultSchema}].[Committee]
    WHERE
        [ID] = @ID


    -- Check if the delete was successful
    IF @@ROWCOUNT = 0
        SELECT NULL AS [ID] -- Return NULL for all primary key fields to indicate no record was deleted
    ELSE
        SELECT @ID AS [ID] -- Return the primary key values to indicate we successfully deleted the record
END
GO
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spDeleteCommittee] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spDeleteCommittee] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spDeleteCommittee] TO [cdp_Developer], [cdp_Integration];

/* spDelete Permissions for Committees: Committees */

REVOKE EXECUTE ON [${flyway:defaultSchema}].[spDeleteCommittee] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spDeleteCommittee] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spDeleteCommittee] TO [cdp_Developer], [cdp_Integration];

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
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spCreateMeetingGovernance]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spCreateMeetingGovernance];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spCreateMeetingGovernance]
    @ID uniqueidentifier = NULL,
    @MeetingID uniqueidentifier,
    @CommitteeID uniqueidentifier,
    @QuorumRequired_Clear bit = 0,
    @QuorumRequired int = NULL,
    @QuorumMet_Clear bit = 0,
    @QuorumMet bit = NULL,
    @CallToOrderAt_Clear bit = 0,
    @CallToOrderAt datetimeoffset = NULL,
    @AdjournedAt_Clear bit = 0,
    @AdjournedAt datetimeoffset = NULL,
    @HasExecutiveSession bit = NULL,
    @PredictedQuorumRiskProbability_Clear bit = 0,
    @PredictedQuorumRiskProbability decimal(5, 4) = NULL,
    @PredictedQuorumRiskBand_Clear bit = 0,
    @PredictedQuorumRiskBand nvarchar(20) = NULL,
    @PredictedQuorumRiskScoredAt_Clear bit = 0,
    @PredictedQuorumRiskScoredAt datetimeoffset = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @InsertedRow TABLE ([ID] UNIQUEIDENTIFIER)

    IF @ID IS NOT NULL
    BEGIN
        -- User provided a value, use it
        INSERT INTO [${flyway:defaultSchema}].[MeetingGovernance]
            (
                [ID],
                [MeetingID],
                [CommitteeID],
                [QuorumRequired],
                [QuorumMet],
                [CallToOrderAt],
                [AdjournedAt],
                [HasExecutiveSession],
                [PredictedQuorumRiskProbability],
                [PredictedQuorumRiskBand],
                [PredictedQuorumRiskScoredAt]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @ID,
                @MeetingID,
                @CommitteeID,
                CASE WHEN @QuorumRequired_Clear = 1 THEN NULL ELSE ISNULL(@QuorumRequired, NULL) END,
                CASE WHEN @QuorumMet_Clear = 1 THEN NULL ELSE ISNULL(@QuorumMet, NULL) END,
                CASE WHEN @CallToOrderAt_Clear = 1 THEN NULL ELSE ISNULL(@CallToOrderAt, NULL) END,
                CASE WHEN @AdjournedAt_Clear = 1 THEN NULL ELSE ISNULL(@AdjournedAt, NULL) END,
                ISNULL(@HasExecutiveSession, 0),
                CASE WHEN @PredictedQuorumRiskProbability_Clear = 1 THEN NULL ELSE ISNULL(@PredictedQuorumRiskProbability, NULL) END,
                CASE WHEN @PredictedQuorumRiskBand_Clear = 1 THEN NULL ELSE ISNULL(@PredictedQuorumRiskBand, NULL) END,
                CASE WHEN @PredictedQuorumRiskScoredAt_Clear = 1 THEN NULL ELSE ISNULL(@PredictedQuorumRiskScoredAt, NULL) END
            )
    END
    ELSE
    BEGIN
        -- No value provided, let database use its default (e.g., NEWSEQUENTIALID())
        INSERT INTO [${flyway:defaultSchema}].[MeetingGovernance]
            (
                [MeetingID],
                [CommitteeID],
                [QuorumRequired],
                [QuorumMet],
                [CallToOrderAt],
                [AdjournedAt],
                [HasExecutiveSession],
                [PredictedQuorumRiskProbability],
                [PredictedQuorumRiskBand],
                [PredictedQuorumRiskScoredAt]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @MeetingID,
                @CommitteeID,
                CASE WHEN @QuorumRequired_Clear = 1 THEN NULL ELSE ISNULL(@QuorumRequired, NULL) END,
                CASE WHEN @QuorumMet_Clear = 1 THEN NULL ELSE ISNULL(@QuorumMet, NULL) END,
                CASE WHEN @CallToOrderAt_Clear = 1 THEN NULL ELSE ISNULL(@CallToOrderAt, NULL) END,
                CASE WHEN @AdjournedAt_Clear = 1 THEN NULL ELSE ISNULL(@AdjournedAt, NULL) END,
                ISNULL(@HasExecutiveSession, 0),
                CASE WHEN @PredictedQuorumRiskProbability_Clear = 1 THEN NULL ELSE ISNULL(@PredictedQuorumRiskProbability, NULL) END,
                CASE WHEN @PredictedQuorumRiskBand_Clear = 1 THEN NULL ELSE ISNULL(@PredictedQuorumRiskBand, NULL) END,
                CASE WHEN @PredictedQuorumRiskScoredAt_Clear = 1 THEN NULL ELSE ISNULL(@PredictedQuorumRiskScoredAt, NULL) END
            )
    END
    -- return the new record from the base view, which might have some calculated fields
    DECLARE @__mj_InsertedID UNIQUEIDENTIFIER = (SELECT TOP (1) [ID] FROM @InsertedRow);
    SELECT * FROM [${flyway:defaultSchema}].[vwMeetingGovernances] WHERE [ID] = @__mj_InsertedID
END
GO
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateMeetingGovernance] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateMeetingGovernance] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateMeetingGovernance] TO [cdp_Developer], [cdp_Integration];

/* spCreate Permissions for Committees: Meeting Governances */

REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateMeetingGovernance] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateMeetingGovernance] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateMeetingGovernance] TO [cdp_Developer], [cdp_Integration];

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
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spCreateMembership]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spCreateMembership];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spCreateMembership]
    @ID uniqueidentifier = NULL,
    @PersonID uniqueidentifier,
    @RoleID uniqueidentifier,
    @TermID uniqueidentifier,
    @StartDate date,
    @EndDate_Clear bit = 0,
    @EndDate date = NULL,
    @Status nvarchar(50) = NULL,
    @EndReason_Clear bit = 0,
    @EndReason nvarchar(100) = NULL,
    @Notes_Clear bit = 0,
    @Notes nvarchar(MAX) = NULL,
    @RenewalIntent_Clear bit = 0,
    @RenewalIntent nvarchar(20) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @InsertedRow TABLE ([ID] UNIQUEIDENTIFIER)

    IF @ID IS NOT NULL
    BEGIN
        -- User provided a value, use it
        INSERT INTO [${flyway:defaultSchema}].[Membership]
            (
                [ID],
                [PersonID],
                [RoleID],
                [TermID],
                [StartDate],
                [EndDate],
                [Status],
                [EndReason],
                [Notes],
                [RenewalIntent]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @ID,
                @PersonID,
                @RoleID,
                @TermID,
                @StartDate,
                CASE WHEN @EndDate_Clear = 1 THEN NULL ELSE ISNULL(@EndDate, NULL) END,
                ISNULL(@Status, 'Active'),
                CASE WHEN @EndReason_Clear = 1 THEN NULL ELSE ISNULL(@EndReason, NULL) END,
                CASE WHEN @Notes_Clear = 1 THEN NULL ELSE ISNULL(@Notes, NULL) END,
                CASE WHEN @RenewalIntent_Clear = 1 THEN NULL ELSE ISNULL(@RenewalIntent, NULL) END
            )
    END
    ELSE
    BEGIN
        -- No value provided, let database use its default (e.g., NEWSEQUENTIALID())
        INSERT INTO [${flyway:defaultSchema}].[Membership]
            (
                [PersonID],
                [RoleID],
                [TermID],
                [StartDate],
                [EndDate],
                [Status],
                [EndReason],
                [Notes],
                [RenewalIntent]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @PersonID,
                @RoleID,
                @TermID,
                @StartDate,
                CASE WHEN @EndDate_Clear = 1 THEN NULL ELSE ISNULL(@EndDate, NULL) END,
                ISNULL(@Status, 'Active'),
                CASE WHEN @EndReason_Clear = 1 THEN NULL ELSE ISNULL(@EndReason, NULL) END,
                CASE WHEN @Notes_Clear = 1 THEN NULL ELSE ISNULL(@Notes, NULL) END,
                CASE WHEN @RenewalIntent_Clear = 1 THEN NULL ELSE ISNULL(@RenewalIntent, NULL) END
            )
    END
    -- return the new record from the base view, which might have some calculated fields
    DECLARE @__mj_InsertedID UNIQUEIDENTIFIER = (SELECT TOP (1) [ID] FROM @InsertedRow);
    SELECT * FROM [${flyway:defaultSchema}].[vwMemberships] WHERE [ID] = @__mj_InsertedID
END
GO
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateMembership] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateMembership] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateMembership] TO [cdp_Developer], [cdp_Integration];

/* spCreate Permissions for Committees: Memberships */

REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateMembership] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateMembership] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateMembership] TO [cdp_Developer], [cdp_Integration];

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
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spCreateMinute]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spCreateMinute];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spCreateMinute]
    @ID uniqueidentifier = NULL,
    @ArtifactID_Clear bit = 0,
    @ArtifactID uniqueidentifier = NULL,
    @MeetingID_Clear bit = 0,
    @MeetingID uniqueidentifier = NULL,
    @Content_Clear bit = 0,
    @Content nvarchar(MAX) = NULL,
    @ApprovalStatus nvarchar(50) = NULL,
    @ApprovedAt_Clear bit = 0,
    @ApprovedAt datetimeoffset = NULL,
    @ApprovedByMeetingID_Clear bit = 0,
    @ApprovedByMeetingID uniqueidentifier = NULL,
    @Notes_Clear bit = 0,
    @Notes nvarchar(MAX) = NULL,
    @MJArtifactID_Clear bit = 0,
    @MJArtifactID uniqueidentifier = NULL,
    @ApprovedArtifactVersionID_Clear bit = 0,
    @ApprovedArtifactVersionID uniqueidentifier = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @InsertedRow TABLE ([ID] UNIQUEIDENTIFIER)

    IF @ID IS NOT NULL
    BEGIN
        -- User provided a value, use it
        INSERT INTO [${flyway:defaultSchema}].[Minute]
            (
                [ID],
                [ArtifactID],
                [MeetingID],
                [Content],
                [ApprovalStatus],
                [ApprovedAt],
                [ApprovedByMeetingID],
                [Notes],
                [MJArtifactID],
                [ApprovedArtifactVersionID]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @ID,
                CASE WHEN @ArtifactID_Clear = 1 THEN NULL ELSE ISNULL(@ArtifactID, NULL) END,
                CASE WHEN @MeetingID_Clear = 1 THEN NULL ELSE ISNULL(@MeetingID, NULL) END,
                CASE WHEN @Content_Clear = 1 THEN NULL ELSE ISNULL(@Content, NULL) END,
                ISNULL(@ApprovalStatus, 'Draft'),
                CASE WHEN @ApprovedAt_Clear = 1 THEN NULL ELSE ISNULL(@ApprovedAt, NULL) END,
                CASE WHEN @ApprovedByMeetingID_Clear = 1 THEN NULL ELSE ISNULL(@ApprovedByMeetingID, NULL) END,
                CASE WHEN @Notes_Clear = 1 THEN NULL ELSE ISNULL(@Notes, NULL) END,
                CASE WHEN @MJArtifactID_Clear = 1 THEN NULL ELSE ISNULL(@MJArtifactID, NULL) END,
                CASE WHEN @ApprovedArtifactVersionID_Clear = 1 THEN NULL ELSE ISNULL(@ApprovedArtifactVersionID, NULL) END
            )
    END
    ELSE
    BEGIN
        -- No value provided, let database use its default (e.g., NEWSEQUENTIALID())
        INSERT INTO [${flyway:defaultSchema}].[Minute]
            (
                [ArtifactID],
                [MeetingID],
                [Content],
                [ApprovalStatus],
                [ApprovedAt],
                [ApprovedByMeetingID],
                [Notes],
                [MJArtifactID],
                [ApprovedArtifactVersionID]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                CASE WHEN @ArtifactID_Clear = 1 THEN NULL ELSE ISNULL(@ArtifactID, NULL) END,
                CASE WHEN @MeetingID_Clear = 1 THEN NULL ELSE ISNULL(@MeetingID, NULL) END,
                CASE WHEN @Content_Clear = 1 THEN NULL ELSE ISNULL(@Content, NULL) END,
                ISNULL(@ApprovalStatus, 'Draft'),
                CASE WHEN @ApprovedAt_Clear = 1 THEN NULL ELSE ISNULL(@ApprovedAt, NULL) END,
                CASE WHEN @ApprovedByMeetingID_Clear = 1 THEN NULL ELSE ISNULL(@ApprovedByMeetingID, NULL) END,
                CASE WHEN @Notes_Clear = 1 THEN NULL ELSE ISNULL(@Notes, NULL) END,
                CASE WHEN @MJArtifactID_Clear = 1 THEN NULL ELSE ISNULL(@MJArtifactID, NULL) END,
                CASE WHEN @ApprovedArtifactVersionID_Clear = 1 THEN NULL ELSE ISNULL(@ApprovedArtifactVersionID, NULL) END
            )
    END
    -- return the new record from the base view, which might have some calculated fields
    DECLARE @__mj_InsertedID UNIQUEIDENTIFIER = (SELECT TOP (1) [ID] FROM @InsertedRow);
    SELECT * FROM [${flyway:defaultSchema}].[vwMinutes] WHERE [ID] = @__mj_InsertedID
END
GO
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateMinute] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateMinute] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateMinute] TO [cdp_Developer], [cdp_Integration];

/* spCreate Permissions for Committees: Minutes */

REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateMinute] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateMinute] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateMinute] TO [cdp_Developer], [cdp_Integration];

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
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spCreateMotion]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spCreateMotion];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spCreateMotion]
    @ID uniqueidentifier = NULL,
    @MeetingID_Clear bit = 0,
    @MeetingID uniqueidentifier = NULL,
    @AgendaItemID_Clear bit = 0,
    @AgendaItemID uniqueidentifier = NULL,
    @Sequence int = NULL,
    @Name nvarchar(255),
    @Description_Clear bit = 0,
    @Description nvarchar(MAX) = NULL,
    @MovedByMembershipID_Clear bit = 0,
    @MovedByMembershipID uniqueidentifier = NULL,
    @SecondedByMembershipID_Clear bit = 0,
    @SecondedByMembershipID uniqueidentifier = NULL,
    @Result nvarchar(50) = NULL,
    @ResultSummary_Clear bit = 0,
    @ResultSummary nvarchar(255) = NULL,
    @YesCount_Clear bit = 0,
    @YesCount int = NULL,
    @NoCount_Clear bit = 0,
    @NoCount int = NULL,
    @AbstainCount_Clear bit = 0,
    @AbstainCount int = NULL,
    @Notes_Clear bit = 0,
    @Notes nvarchar(MAX) = NULL,
    @CommitteeID_Clear bit = 0,
    @CommitteeID uniqueidentifier = NULL,
    @VotingElectionID_Clear bit = 0,
    @VotingElectionID uniqueidentifier = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @InsertedRow TABLE ([ID] UNIQUEIDENTIFIER)

    IF @ID IS NOT NULL
    BEGIN
        -- User provided a value, use it
        INSERT INTO [${flyway:defaultSchema}].[Motion]
            (
                [ID],
                [MeetingID],
                [AgendaItemID],
                [Sequence],
                [Name],
                [Description],
                [MovedByMembershipID],
                [SecondedByMembershipID],
                [Result],
                [ResultSummary],
                [YesCount],
                [NoCount],
                [AbstainCount],
                [Notes],
                [CommitteeID],
                [VotingElectionID]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @ID,
                CASE WHEN @MeetingID_Clear = 1 THEN NULL ELSE ISNULL(@MeetingID, NULL) END,
                CASE WHEN @AgendaItemID_Clear = 1 THEN NULL ELSE ISNULL(@AgendaItemID, NULL) END,
                ISNULL(@Sequence, 1),
                @Name,
                CASE WHEN @Description_Clear = 1 THEN NULL ELSE ISNULL(@Description, NULL) END,
                CASE WHEN @MovedByMembershipID_Clear = 1 THEN NULL ELSE ISNULL(@MovedByMembershipID, NULL) END,
                CASE WHEN @SecondedByMembershipID_Clear = 1 THEN NULL ELSE ISNULL(@SecondedByMembershipID, NULL) END,
                ISNULL(@Result, 'Pending'),
                CASE WHEN @ResultSummary_Clear = 1 THEN NULL ELSE ISNULL(@ResultSummary, NULL) END,
                CASE WHEN @YesCount_Clear = 1 THEN NULL ELSE ISNULL(@YesCount, NULL) END,
                CASE WHEN @NoCount_Clear = 1 THEN NULL ELSE ISNULL(@NoCount, NULL) END,
                CASE WHEN @AbstainCount_Clear = 1 THEN NULL ELSE ISNULL(@AbstainCount, NULL) END,
                CASE WHEN @Notes_Clear = 1 THEN NULL ELSE ISNULL(@Notes, NULL) END,
                CASE WHEN @CommitteeID_Clear = 1 THEN NULL ELSE ISNULL(@CommitteeID, NULL) END,
                CASE WHEN @VotingElectionID_Clear = 1 THEN NULL ELSE ISNULL(@VotingElectionID, NULL) END
            )
    END
    ELSE
    BEGIN
        -- No value provided, let database use its default (e.g., NEWSEQUENTIALID())
        INSERT INTO [${flyway:defaultSchema}].[Motion]
            (
                [MeetingID],
                [AgendaItemID],
                [Sequence],
                [Name],
                [Description],
                [MovedByMembershipID],
                [SecondedByMembershipID],
                [Result],
                [ResultSummary],
                [YesCount],
                [NoCount],
                [AbstainCount],
                [Notes],
                [CommitteeID],
                [VotingElectionID]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                CASE WHEN @MeetingID_Clear = 1 THEN NULL ELSE ISNULL(@MeetingID, NULL) END,
                CASE WHEN @AgendaItemID_Clear = 1 THEN NULL ELSE ISNULL(@AgendaItemID, NULL) END,
                ISNULL(@Sequence, 1),
                @Name,
                CASE WHEN @Description_Clear = 1 THEN NULL ELSE ISNULL(@Description, NULL) END,
                CASE WHEN @MovedByMembershipID_Clear = 1 THEN NULL ELSE ISNULL(@MovedByMembershipID, NULL) END,
                CASE WHEN @SecondedByMembershipID_Clear = 1 THEN NULL ELSE ISNULL(@SecondedByMembershipID, NULL) END,
                ISNULL(@Result, 'Pending'),
                CASE WHEN @ResultSummary_Clear = 1 THEN NULL ELSE ISNULL(@ResultSummary, NULL) END,
                CASE WHEN @YesCount_Clear = 1 THEN NULL ELSE ISNULL(@YesCount, NULL) END,
                CASE WHEN @NoCount_Clear = 1 THEN NULL ELSE ISNULL(@NoCount, NULL) END,
                CASE WHEN @AbstainCount_Clear = 1 THEN NULL ELSE ISNULL(@AbstainCount, NULL) END,
                CASE WHEN @Notes_Clear = 1 THEN NULL ELSE ISNULL(@Notes, NULL) END,
                CASE WHEN @CommitteeID_Clear = 1 THEN NULL ELSE ISNULL(@CommitteeID, NULL) END,
                CASE WHEN @VotingElectionID_Clear = 1 THEN NULL ELSE ISNULL(@VotingElectionID, NULL) END
            )
    END
    -- return the new record from the base view, which might have some calculated fields
    DECLARE @__mj_InsertedID UNIQUEIDENTIFIER = (SELECT TOP (1) [ID] FROM @InsertedRow);
    SELECT * FROM [${flyway:defaultSchema}].[vwMotions] WHERE [ID] = @__mj_InsertedID
END
GO
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateMotion] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateMotion] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateMotion] TO [cdp_Developer], [cdp_Integration];

/* spCreate Permissions for Committees: Motions */

REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateMotion] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateMotion] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateMotion] TO [cdp_Developer], [cdp_Integration];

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
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spCreateRole]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spCreateRole];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spCreateRole]
    @ID uniqueidentifier = NULL,
    @Name nvarchar(100),
    @Description_Clear bit = 0,
    @Description nvarchar(MAX) = NULL,
    @IsOfficer bit = NULL,
    @IsVotingRole bit = NULL,
    @DefaultPermissionsJSON_Clear bit = 0,
    @DefaultPermissionsJSON nvarchar(MAX) = NULL,
    @Sequence int = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @InsertedRow TABLE ([ID] UNIQUEIDENTIFIER)

    IF @ID IS NOT NULL
    BEGIN
        -- User provided a value, use it
        INSERT INTO [${flyway:defaultSchema}].[Role]
            (
                [ID],
                [Name],
                [Description],
                [IsOfficer],
                [IsVotingRole],
                [DefaultPermissionsJSON],
                [Sequence]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @ID,
                @Name,
                CASE WHEN @Description_Clear = 1 THEN NULL ELSE ISNULL(@Description, NULL) END,
                ISNULL(@IsOfficer, 0),
                ISNULL(@IsVotingRole, 1),
                CASE WHEN @DefaultPermissionsJSON_Clear = 1 THEN NULL ELSE ISNULL(@DefaultPermissionsJSON, NULL) END,
                ISNULL(@Sequence, 100)
            )
    END
    ELSE
    BEGIN
        -- No value provided, let database use its default (e.g., NEWSEQUENTIALID())
        INSERT INTO [${flyway:defaultSchema}].[Role]
            (
                [Name],
                [Description],
                [IsOfficer],
                [IsVotingRole],
                [DefaultPermissionsJSON],
                [Sequence]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @Name,
                CASE WHEN @Description_Clear = 1 THEN NULL ELSE ISNULL(@Description, NULL) END,
                ISNULL(@IsOfficer, 0),
                ISNULL(@IsVotingRole, 1),
                CASE WHEN @DefaultPermissionsJSON_Clear = 1 THEN NULL ELSE ISNULL(@DefaultPermissionsJSON, NULL) END,
                ISNULL(@Sequence, 100)
            )
    END
    -- return the new record from the base view, which might have some calculated fields
    DECLARE @__mj_InsertedID UNIQUEIDENTIFIER = (SELECT TOP (1) [ID] FROM @InsertedRow);
    SELECT * FROM [${flyway:defaultSchema}].[vwRoles] WHERE [ID] = @__mj_InsertedID
END
GO
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateRole] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateRole] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateRole] TO [cdp_Developer], [cdp_Integration];

/* spCreate Permissions for Committees: Roles */

REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateRole] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateRole] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateRole] TO [cdp_Developer], [cdp_Integration];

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
-----               SCHEMA:      ${flyway:defaultSchema}
-----               BASE TABLE:  Term
-----               PRIMARY KEY: ID
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[vwTerms]', 'V') IS NOT NULL
    DROP VIEW [${flyway:defaultSchema}].[vwTerms];
GO

CREATE VIEW [${flyway:defaultSchema}].[vwTerms]
AS
SELECT
    t.*,
    __mj_isa_p1.[SpaceTypeID],
    __mj_isa_p1.[ParentID],
    __mj_isa_p1.[Name],
    __mj_isa_p1.[Description],
    __mj_isa_p1.[OwnerID],
    __mj_isa_p1.[InheritsMembership],
    __mj_isa_p1.[AgentRetrieval],
    __mj_isa_p1.[StartedAt],
    __mj_isa_p1.[ClosedAt],
    __mj_isa_p1.[AllowParentAssignees],
    __mj_isa_p1.[PlannedCloseAt],
    __mj_isa_p1.[IconClass],
    __mj_isa_p1.[Color],
    __mj_isa_p1.[BackgroundImageURL],
    __mj_isa_p1.[Configuration],
    __mj_isa_p1.[StatusID],
    __mj_isa_p1.[ImageURL],
    __mj_isa_p1.[PriorityLevel],
    __mj_isa_p1.[ObjectiveSummary],
    __mj_isa_p1.[KpiTargetSummary],
    __mj_isa_p1.[CalendarSyncProvider],
    __mj_isa_p1.[CalendarSyncBindingID],
    __mj_isa_p1.[AssistantIndexingPolicy],
    __mj_isa_p1.[ContactPrivacyLevel],
    __mj_isa_p1.[OrganizationID]
FROM
    [${flyway:defaultSchema}].[Term] AS t
INNER JOIN
    [__mj_BizAppsCollaboration].[Space] AS __mj_isa_p1
  ON
    [t].[ID] = __mj_isa_p1.[ID]
GO
REVOKE SELECT ON [${flyway:defaultSchema}].[vwTerms] FROM [cdp_Developer]
REVOKE SELECT ON [${flyway:defaultSchema}].[vwTerms] FROM [cdp_Integration]
REVOKE SELECT ON [${flyway:defaultSchema}].[vwTerms] FROM [cdp_UI]
GRANT SELECT ON [${flyway:defaultSchema}].[vwTerms] TO [cdp_UI], [cdp_Developer], [cdp_Integration];

/* Base View Permissions SQL for Committees: Terms */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Committees: Terms
-- Item: Permissions for vwTerms
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

REVOKE SELECT ON [${flyway:defaultSchema}].[vwTerms] FROM [cdp_Developer]
REVOKE SELECT ON [${flyway:defaultSchema}].[vwTerms] FROM [cdp_Integration]
REVOKE SELECT ON [${flyway:defaultSchema}].[vwTerms] FROM [cdp_UI]
GRANT SELECT ON [${flyway:defaultSchema}].[vwTerms] TO [cdp_UI], [cdp_Developer], [cdp_Integration];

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
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spCreateTerm]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spCreateTerm];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spCreateTerm]
    @ID uniqueidentifier = NULL,
    @Status nvarchar(50) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @ActualID UNIQUEIDENTIFIER = ISNULL(@ID, NEWID())
    INSERT INTO
    [${flyway:defaultSchema}].[Term]
        (
            [Status],
                [ID]
        )
    VALUES
        (
            ISNULL(@Status, 'Active'),
                @ActualID
        )
    -- return the new record from the base view, which might have some calculated fields
    SELECT * FROM [${flyway:defaultSchema}].[vwTerms] WHERE [ID] = @ActualID
END
GO
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateTerm] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateTerm] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateTerm] TO [cdp_Developer], [cdp_Integration];

/* spCreate Permissions for Committees: Terms */

REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateTerm] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateTerm] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateTerm] TO [cdp_Developer], [cdp_Integration];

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
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spUpdateTerm]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spUpdateTerm];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spUpdateTerm]
    @ID uniqueidentifier,
    @Status nvarchar(50) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE
        [${flyway:defaultSchema}].[Term]
    SET
        [Status] = ISNULL(@Status, [Status]),
        [__mj_UpdatedAt] = GETUTCDATE()
    WHERE
        [ID] = @ID

    -- Check if the update was successful
    IF @@ROWCOUNT = 0
        -- Nothing was updated, return no rows, but column structure from base view intact, semantically correct this way.
        SELECT TOP 0 * FROM [${flyway:defaultSchema}].[vwTerms] WHERE 1=0
    ELSE
        -- Return the updated record so the caller can see the updated values and any calculated fields
        SELECT
                                        *
                                    FROM
                                        [${flyway:defaultSchema}].[vwTerms]
                                    WHERE
                                        [ID] = @ID
                                    
END
GO

REVOKE EXECUTE ON [${flyway:defaultSchema}].[spUpdateTerm] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spUpdateTerm] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spUpdateTerm] TO [cdp_Developer], [cdp_Integration]
GO

------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the Term table
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[trgUpdateTerm]', 'TR') IS NOT NULL
    DROP TRIGGER [${flyway:defaultSchema}].[trgUpdateTerm];
GO
CREATE TRIGGER [${flyway:defaultSchema}].trgUpdateTerm
ON [${flyway:defaultSchema}].[Term]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    IF NOT UPDATE([__mj_UpdatedAt])
    BEGIN
        UPDATE
            [${flyway:defaultSchema}].[Term]
        SET
            __mj_UpdatedAt = GETUTCDATE()
        FROM
            [${flyway:defaultSchema}].[Term] AS _organicTable
        INNER JOIN
            INSERTED AS I ON
            _organicTable.[ID] = I.[ID];
    END
END;
GO

/* spUpdate Permissions for Committees: Terms */

REVOKE EXECUTE ON [${flyway:defaultSchema}].[spUpdateTerm] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spUpdateTerm] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spUpdateTerm] TO [cdp_Developer], [cdp_Integration];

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
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spDeleteTerm]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spDeleteTerm];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spDeleteTerm]
    @ID uniqueidentifier
AS
BEGIN
    SET NOCOUNT ON;

    DELETE FROM
        [${flyway:defaultSchema}].[Term]
    WHERE
        [ID] = @ID


    -- Check if the delete was successful
    IF @@ROWCOUNT = 0
        SELECT NULL AS [ID] -- Return NULL for all primary key fields to indicate no record was deleted
    ELSE
        SELECT @ID AS [ID] -- Return the primary key values to indicate we successfully deleted the record
END
GO
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spDeleteTerm] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spDeleteTerm] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spDeleteTerm] TO [cdp_Developer], [cdp_Integration];

/* spDelete Permissions for Committees: Terms */

REVOKE EXECUTE ON [${flyway:defaultSchema}].[spDeleteTerm] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spDeleteTerm] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spDeleteTerm] TO [cdp_Developer], [cdp_Integration];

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
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spCreateType]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spCreateType];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spCreateType]
    @ID uniqueidentifier = NULL,
    @Name nvarchar(100),
    @Description_Clear bit = 0,
    @Description nvarchar(MAX) = NULL,
    @IsStandards bit = NULL,
    @DefaultTermMonths_Clear bit = 0,
    @DefaultTermMonths int = NULL,
    @IconClass_Clear bit = 0,
    @IconClass nvarchar(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @InsertedRow TABLE ([ID] UNIQUEIDENTIFIER)

    IF @ID IS NOT NULL
    BEGIN
        -- User provided a value, use it
        INSERT INTO [${flyway:defaultSchema}].[Type]
            (
                [ID],
                [Name],
                [Description],
                [IsStandards],
                [DefaultTermMonths],
                [IconClass]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @ID,
                @Name,
                CASE WHEN @Description_Clear = 1 THEN NULL ELSE ISNULL(@Description, NULL) END,
                ISNULL(@IsStandards, 0),
                CASE WHEN @DefaultTermMonths_Clear = 1 THEN NULL ELSE ISNULL(@DefaultTermMonths, NULL) END,
                CASE WHEN @IconClass_Clear = 1 THEN NULL ELSE ISNULL(@IconClass, NULL) END
            )
    END
    ELSE
    BEGIN
        -- No value provided, let database use its default (e.g., NEWSEQUENTIALID())
        INSERT INTO [${flyway:defaultSchema}].[Type]
            (
                [Name],
                [Description],
                [IsStandards],
                [DefaultTermMonths],
                [IconClass]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @Name,
                CASE WHEN @Description_Clear = 1 THEN NULL ELSE ISNULL(@Description, NULL) END,
                ISNULL(@IsStandards, 0),
                CASE WHEN @DefaultTermMonths_Clear = 1 THEN NULL ELSE ISNULL(@DefaultTermMonths, NULL) END,
                CASE WHEN @IconClass_Clear = 1 THEN NULL ELSE ISNULL(@IconClass, NULL) END
            )
    END
    -- return the new record from the base view, which might have some calculated fields
    DECLARE @__mj_InsertedID UNIQUEIDENTIFIER = (SELECT TOP (1) [ID] FROM @InsertedRow);
    SELECT * FROM [${flyway:defaultSchema}].[vwTypes] WHERE [ID] = @__mj_InsertedID
END
GO
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateType] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateType] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateType] TO [cdp_Developer], [cdp_Integration];

/* spCreate Permissions for Committees: Types */

REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateType] FROM [cdp_Developer]
REVOKE EXECUTE ON [${flyway:defaultSchema}].[spCreateType] FROM [cdp_Integration]
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateType] TO [cdp_Developer], [cdp_Integration];

/* Refresh custom base views for modified entities so schema changes are picked up */
EXEC sp_refreshview '${flyway:defaultSchema}.vwCommitteesGenerated';
IF OBJECT_ID('[${flyway:defaultSchema}].[vwCommittees]', 'V') IS NOT NULL
BEGIN
    EXEC sp_executesql N'EXEC sp_refreshview ''${flyway:defaultSchema}.vwCommittees'';';
END;

