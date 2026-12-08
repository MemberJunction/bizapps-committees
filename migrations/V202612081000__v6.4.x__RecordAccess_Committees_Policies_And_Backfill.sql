-- =============================================================================
-- BizApps Committees v6.4.x — Record Access Slice 6A: MaintainClosure,
-- Membership -> PrincipalGroupMember, Native RLS Filters (Zero Collab TVFs),
-- Atomic Backfill-Before-Flip (RecordAccessModel = 'RecordGrant')
-- =============================================================================
-- Plan: plans/mj-core-record-access-framework.md (Sections 6.1, 6.4, 7 Slice 6)
--
-- Schema note (post-C4 V202611281200):
--   Committee and Term are disjoint IsA subtypes of __mj_BizAppsCollaboration.Space
--   (Committee.ID = Space.ID; Term.ID = Space.ID). ParentCommitteeID was replaced
--   by Space.ParentID; Committee Containment/Membership closure is maintained from
--   Space.ParentID alongside Comment.ParentCommentID Containment closure.
-- =============================================================================

SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO

-- -----------------------------------------------------------------------------
-- 1. Least-privilege SELECT grants for [mj_rls_trigger_exec] on source tables
-- -----------------------------------------------------------------------------
GRANT SELECT ON [${flyway:defaultSchema}].[Committee] TO [mj_rls_trigger_exec];
GRANT SELECT ON [${flyway:defaultSchema}].[Term] TO [mj_rls_trigger_exec];
GRANT SELECT ON [${flyway:defaultSchema}].[Membership] TO [mj_rls_trigger_exec];
GRANT SELECT ON [${flyway:defaultSchema}].[Role] TO [mj_rls_trigger_exec];
GRANT SELECT ON [${flyway:defaultSchema}].[Comment] TO [mj_rls_trigger_exec];
GRANT SELECT ON [__mj_BizAppsCollaboration].[Space] TO [mj_rls_trigger_exec];
GRANT SELECT ON [__mj_BizAppsCommon].[Person] TO [mj_rls_trigger_exec];
GO

-- -----------------------------------------------------------------------------
-- 2a. Trigger: Comment (ParentCommentID) -> RecordHierarchyClosure (Containment)
-- -----------------------------------------------------------------------------
SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO
CREATE OR ALTER TRIGGER [${flyway:defaultSchema}].[trgComment_ParentCommentID_HierarchyClosure]
ON [${flyway:defaultSchema}].[Comment]
WITH EXECUTE AS N'mj_rls_trigger_exec'
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM inserted) AND NOT EXISTS (SELECT 1 FROM deleted)
        RETURN;

    IF EXISTS (SELECT 1 FROM inserted AS i WHERE i.[ID] = i.[ParentCommentID])
        THROW 50001, N'Hierarchy cycle detected in Committees: Comments (ParentCommentID): a record cannot be its own ancestor.', 1;

    DECLARE @IsUpdate BIT = CASE WHEN EXISTS (SELECT 1 FROM inserted) AND EXISTS (SELECT 1 FROM deleted) THEN 1 ELSE 0 END;
    IF @IsUpdate = 1 AND NOT UPDATE([ParentCommentID])
        RETURN;

    DECLARE @LockRes INT;
    EXEC @LockRes = sp_getapplock
        @Resource = N'MJ_RHC:C1CEF804-AA80-47A0-9750-2A4C5227B6DF:Containment',
        @LockMode = 'Exclusive',
        @LockOwner = 'Transaction',
        @LockTimeout = 30000;
    IF @LockRes < 0
        THROW 50002, N'Failed to acquire hierarchy closure lock for Committees: Comments.', 1;

    DECLARE @Walk TABLE (
        AncestorUUID   UNIQUEIDENTIFIER NOT NULL,
        DescendantUUID UNIQUEIDENTIFIER NOT NULL,
        Depth          INT NOT NULL,
        IsCycle        BIT NOT NULL
    );

    ;WITH CommentWalk AS (
        SELECT c.[ID] AS AncestorUUID, c.[ID] AS DescendantUUID, 0 AS Depth,
               CASE WHEN c.[ParentCommentID] = c.[ID] THEN 1 ELSE 0 END AS IsCycle
        FROM [${flyway:defaultSchema}].[Comment] AS c
        UNION ALL
        SELECT w.AncestorUUID, ch.[ID], w.Depth + 1,
               CASE WHEN ch.[ID] = w.AncestorUUID THEN 1 ELSE 0 END
        FROM CommentWalk AS w
        INNER JOIN [${flyway:defaultSchema}].[Comment] AS ch
            ON ch.[ParentCommentID] = w.DescendantUUID
        WHERE w.Depth < 33 AND w.IsCycle = 0
    )
    INSERT INTO @Walk (AncestorUUID, DescendantUUID, Depth, IsCycle)
    SELECT AncestorUUID, DescendantUUID, Depth, IsCycle
    FROM CommentWalk
    OPTION (MAXRECURSION 100);

    IF EXISTS (SELECT 1 FROM @Walk WHERE IsCycle = 1 OR Depth > 32)
        THROW 50001, N'Hierarchy integrity violation in Committees: Comments (ParentCommentID): cycle or depth > 32 detected.', 1;

    DELETE FROM [${mjSchema}].[RecordHierarchyClosure]
    WHERE [EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'
      AND [InheritanceScope] = N'Containment';

    INSERT INTO [${mjSchema}].[RecordHierarchyClosure]
        ([EntityID], [AncestorUUID], [DescendantUUID], [AncestorKey], [DescendantKey], [Depth], [InheritanceScope])
    SELECT
        'C1CEF804-AA80-47A0-9750-2A4C5227B6DF',
        w.AncestorUUID, w.DescendantUUID,
        LOWER(CONVERT(NVARCHAR(36), w.AncestorUUID)),
        LOWER(CONVERT(NVARCHAR(36), w.DescendantUUID)),
        w.Depth, N'Containment'
    FROM @Walk AS w
    WHERE w.IsCycle = 0 AND w.Depth <= 32;
END;
GO

-- -----------------------------------------------------------------------------
-- 2b. Trigger: Committee -> RecordHierarchyClosure (Containment & Membership
--     from Space.ParentID) + RecordAccessGrant (Committee & Space principals)
-- -----------------------------------------------------------------------------
SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO
CREATE OR ALTER TRIGGER [${flyway:defaultSchema}].[trgCommittee_ProjectEntityAccessPolicy]
ON [${flyway:defaultSchema}].[Committee]
WITH EXECUTE AS N'mj_rls_trigger_exec'
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM inserted) AND NOT EXISTS (SELECT 1 FROM deleted)
        RETURN;

    DECLARE @LockRes INT;
    EXEC @LockRes = sp_getapplock
        @Resource = N'MJ_RHC:A5DA88A1-AA21-4A3F-B1C4-42652FB440CE:Containment',
        @LockMode = 'Exclusive',
        @LockOwner = 'Transaction',
        @LockTimeout = 30000;
    IF @LockRes < 0
        THROW 50002, N'Failed to acquire hierarchy closure lock for Committees: Committees.', 1;

    DECLARE @CWalk TABLE (
        AncestorUUID   UNIQUEIDENTIFIER NOT NULL,
        DescendantUUID UNIQUEIDENTIFIER NOT NULL,
        Depth          INT NOT NULL,
        IsCycle        BIT NOT NULL
    );

    ;WITH CommitteeNodes AS (
        SELECT c.[ID], sp.[ParentID]
        FROM [${flyway:defaultSchema}].[Committee] AS c
        INNER JOIN [__mj_BizAppsCollaboration].[Space] AS sp ON sp.[ID] = c.[ID]
    ),
    CWalk AS (
        SELECT n.[ID] AS AncestorUUID, n.[ID] AS DescendantUUID, 0 AS Depth,
               CASE WHEN n.[ParentID] = n.[ID] THEN 1 ELSE 0 END AS IsCycle
        FROM CommitteeNodes AS n
        UNION ALL
        SELECT w.AncestorUUID, ch.[ID], w.Depth + 1,
               CASE WHEN ch.[ID] = w.AncestorUUID THEN 1 ELSE 0 END
        FROM CWalk AS w
        INNER JOIN CommitteeNodes AS ch ON ch.[ParentID] = w.DescendantUUID
        WHERE w.Depth < 33 AND w.IsCycle = 0
    )
    INSERT INTO @CWalk (AncestorUUID, DescendantUUID, Depth, IsCycle)
    SELECT AncestorUUID, DescendantUUID, Depth, IsCycle
    FROM CWalk
    OPTION (MAXRECURSION 100);

    IF EXISTS (SELECT 1 FROM @CWalk WHERE IsCycle = 1 OR Depth > 32)
        THROW 50001, N'Hierarchy integrity violation in Committees: Committees (Space.ParentID): cycle or depth > 32 detected.', 1;

    DELETE FROM [${mjSchema}].[RecordHierarchyClosure]
    WHERE [EntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'
      AND [InheritanceScope] IN (N'Containment', N'Membership');

    INSERT INTO [${mjSchema}].[RecordHierarchyClosure]
        ([EntityID], [AncestorUUID], [DescendantUUID], [AncestorKey], [DescendantKey], [Depth], [InheritanceScope])
    SELECT
        'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE',
        w.AncestorUUID, w.DescendantUUID,
        LOWER(CONVERT(NVARCHAR(36), w.AncestorUUID)),
        LOWER(CONVERT(NVARCHAR(36), w.DescendantUUID)),
        w.Depth, sc.[ScopeName]
    FROM @CWalk AS w
    CROSS JOIN (VALUES (N'Containment'), (N'Membership')) AS sc([ScopeName])
    WHERE w.IsCycle = 0 AND w.Depth <= 32;

    DECLARE @AffectedKeys TABLE (SourceKey NVARCHAR(250) NOT NULL PRIMARY KEY);
    INSERT INTO @AffectedKeys (SourceKey)
    SELECT DISTINCT LOWER(CONVERT(NVARCHAR(36), src.[ID]))
    FROM (SELECT [ID] FROM deleted UNION ALL SELECT [ID] FROM inserted) AS src;

    DELETE rag
    FROM [${mjSchema}].[RecordAccessGrant] AS rag
    INNER JOIN @AffectedKeys AS ak ON rag.[SourceRecordKey] = ak.SourceKey
    WHERE rag.[SourceEntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'
      AND rag.[SourceKind] = N'Owner';

    IF EXISTS (SELECT 1 FROM inserted)
    BEGIN
        INSERT INTO [${mjSchema}].[RecordAccessGrant]
            ([EntityID], [RecordUUID], [RecordKey], [PrincipalType], [PrincipalID],
             [CanRead], [CanUpdate], [CanDelete], [CanShare],
             [MaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
             [SourceKind], [SourceEntityID], [SourceRecordKey], [ExpiresAt])
        SELECT
            CAST('A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AS UNIQUEIDENTIFIER),
            i.[ID], LOWER(CONVERT(NVARCHAR(36), i.[ID])),
            CAST(N'Committee' AS NVARCHAR(50)), i.[ID],
            CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
            CAST(2 AS TINYINT), CAST(1 AS BIT), CAST(1 AS BIT),
            CAST(N'Owner' AS NVARCHAR(30)),
            CAST('A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AS UNIQUEIDENTIFIER),
            LOWER(CONVERT(NVARCHAR(36), i.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
        FROM inserted AS i

        UNION ALL

        SELECT
            CAST('A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AS UNIQUEIDENTIFIER),
            i.[ID], LOWER(CONVERT(NVARCHAR(36), i.[ID])),
            CAST(N'Space' AS NVARCHAR(50)), i.[ID],
            CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
            CAST(2 AS TINYINT), CAST(1 AS BIT), CAST(1 AS BIT),
            CAST(N'Owner' AS NVARCHAR(30)),
            CAST('A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AS UNIQUEIDENTIFIER),
            LOWER(CONVERT(NVARCHAR(36), i.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
        FROM inserted AS i

        UNION ALL

        SELECT
            CAST('3648DC35-1DC4-4ED6-A1A6-5D87271A54DB' AS UNIQUEIDENTIFIER),
            i.[ID], LOWER(CONVERT(NVARCHAR(36), i.[ID])),
            CAST(N'Committee' AS NVARCHAR(50)), i.[ID],
            CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
            CAST(2 AS TINYINT), CAST(1 AS BIT), CAST(1 AS BIT),
            CAST(N'Owner' AS NVARCHAR(30)),
            CAST('A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AS UNIQUEIDENTIFIER),
            LOWER(CONVERT(NVARCHAR(36), i.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
        FROM inserted AS i;
    END;
END;
GO

-- -----------------------------------------------------------------------------
-- 2c. Trigger: Term -> RecordAccessGrant (Committee & Space principals)
-- -----------------------------------------------------------------------------
SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO
CREATE OR ALTER TRIGGER [${flyway:defaultSchema}].[trgTerm_ProjectEntityAccessPolicy]
ON [${flyway:defaultSchema}].[Term]
WITH EXECUTE AS N'mj_rls_trigger_exec'
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM inserted) AND NOT EXISTS (SELECT 1 FROM deleted)
        RETURN;

    DECLARE @AffectedKeys TABLE (SourceKey NVARCHAR(250) NOT NULL PRIMARY KEY);
    INSERT INTO @AffectedKeys (SourceKey)
    SELECT DISTINCT LOWER(CONVERT(NVARCHAR(36), src.[ID]))
    FROM (SELECT [ID] FROM deleted UNION ALL SELECT [ID] FROM inserted) AS src;

    DELETE rag
    FROM [${mjSchema}].[RecordAccessGrant] AS rag
    INNER JOIN @AffectedKeys AS ak ON rag.[SourceRecordKey] = ak.SourceKey
    WHERE rag.[SourceEntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584'
      AND rag.[SourceKind] = N'Owner';

    IF EXISTS (SELECT 1 FROM inserted)
    BEGIN
        INSERT INTO [${mjSchema}].[RecordAccessGrant]
            ([EntityID], [RecordUUID], [RecordKey], [PrincipalType], [PrincipalID],
             [CanRead], [CanUpdate], [CanDelete], [CanShare],
             [MaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
             [SourceKind], [SourceEntityID], [SourceRecordKey], [ExpiresAt])
        SELECT
            u.[EntityID], u.[RecordUUID], u.[RecordKey], u.[PrincipalType], u.[PrincipalID],
            CAST(MAX(CAST(u.[CanRead] AS TINYINT)) AS BIT),
            CAST(MAX(CAST(u.[CanUpdate] AS TINYINT)) AS BIT),
            CAST(MAX(CAST(u.[CanDelete] AS TINYINT)) AS BIT),
            CAST(MAX(CAST(u.[CanShare] AS TINYINT)) AS BIT),
            CAST(MAX(u.[MaxVisibilityTier]) AS TINYINT),
            CAST(MAX(CAST(u.[InheritUpHierarchy] AS TINYINT)) AS BIT),
            CAST(MAX(CAST(u.[PropagatesToLinked] AS TINYINT)) AS BIT),
            u.[SourceKind], u.[SourceEntityID], u.[SourceRecordKey], MAX(u.[ExpiresAt])
        FROM (
            SELECT
                CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER) AS [EntityID],
                i.[ID] AS [RecordUUID], LOWER(CONVERT(NVARCHAR(36), i.[ID])) AS [RecordKey],
                CAST(N'Committee' AS NVARCHAR(50)) AS [PrincipalType], i.[ID] AS [PrincipalID],
                CAST(1 AS BIT) AS [CanRead], CAST(1 AS BIT) AS [CanUpdate], CAST(0 AS BIT) AS [CanDelete], CAST(0 AS BIT) AS [CanShare],
                CAST(2 AS TINYINT) AS [MaxVisibilityTier], CAST(1 AS BIT) AS [InheritUpHierarchy], CAST(1 AS BIT) AS [PropagatesToLinked],
                CAST(N'Owner' AS NVARCHAR(30)) AS [SourceKind],
                CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER) AS [SourceEntityID],
                LOWER(CONVERT(NVARCHAR(36), i.[ID])) AS [SourceRecordKey], CAST(NULL AS DATETIMEOFFSET(7)) AS [ExpiresAt]
            FROM inserted AS i

            UNION ALL

            SELECT
                CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
                i.[ID], LOWER(CONVERT(NVARCHAR(36), i.[ID])),
                CAST(N'Space' AS NVARCHAR(50)), i.[ID],
                CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
                CAST(2 AS TINYINT), CAST(1 AS BIT), CAST(1 AS BIT),
                CAST(N'Owner' AS NVARCHAR(30)),
                CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
                LOWER(CONVERT(NVARCHAR(36), i.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
            FROM inserted AS i

            UNION ALL

            SELECT
                CAST('3648DC35-1DC4-4ED6-A1A6-5D87271A54DB' AS UNIQUEIDENTIFIER),
                i.[ID], LOWER(CONVERT(NVARCHAR(36), i.[ID])),
                CAST(N'Committee' AS NVARCHAR(50)), i.[ID],
                CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
                CAST(2 AS TINYINT), CAST(1 AS BIT), CAST(1 AS BIT),
                CAST(N'Owner' AS NVARCHAR(30)),
                CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
                LOWER(CONVERT(NVARCHAR(36), i.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
            FROM inserted AS i

            UNION ALL

            -- Owning parent Committee principal on Term (enables parent/ancestor Committee members to read child Terms)
            SELECT
                CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
                i.[ID], LOWER(CONVERT(NVARCHAR(36), i.[ID])),
                CAST(N'Committee' AS NVARCHAR(50)), sp.[ParentID],
                CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
                CAST(2 AS TINYINT), CAST(1 AS BIT), CAST(1 AS BIT),
                CAST(N'Owner' AS NVARCHAR(30)),
                CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
                LOWER(CONVERT(NVARCHAR(36), i.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
            FROM inserted AS i
            INNER JOIN [__mj_BizAppsCollaboration].[Space] AS sp ON sp.[ID] = i.[ID]
            WHERE sp.[ParentID] IS NOT NULL AND sp.[ParentID] <> i.[ID]

            UNION ALL

            -- Owning parent Committee principal mirrored on Space (IsA base entity for Collaboration: Visible Spaces)
            SELECT
                CAST('3648DC35-1DC4-4ED6-A1A6-5D87271A54DB' AS UNIQUEIDENTIFIER),
                i.[ID], LOWER(CONVERT(NVARCHAR(36), i.[ID])),
                CAST(N'Committee' AS NVARCHAR(50)), sp.[ParentID],
                CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
                CAST(2 AS TINYINT), CAST(1 AS BIT), CAST(1 AS BIT),
                CAST(N'Owner' AS NVARCHAR(30)),
                CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
                LOWER(CONVERT(NVARCHAR(36), i.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
            FROM inserted AS i
            INNER JOIN [__mj_BizAppsCollaboration].[Space] AS sp ON sp.[ID] = i.[ID]
            WHERE sp.[ParentID] IS NOT NULL AND sp.[ParentID] <> i.[ID]
        ) AS u
        GROUP BY u.[EntityID], u.[RecordUUID], u.[RecordKey], u.[PrincipalType], u.[PrincipalID], u.[SourceKind], u.[SourceEntityID], u.[SourceRecordKey];
    END;
END;
GO

-- -----------------------------------------------------------------------------
-- 2d. Trigger: Membership -> PrincipalGroupMember (Committee & Term principals)
-- -----------------------------------------------------------------------------
SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO
CREATE OR ALTER TRIGGER [${flyway:defaultSchema}].[trgMembership_ProjectPrincipalGroupMember]
ON [${flyway:defaultSchema}].[Membership]
WITH EXECUTE AS N'mj_rls_trigger_exec'
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM inserted) AND NOT EXISTS (SELECT 1 FROM deleted)
        RETURN;

    IF EXISTS (SELECT 1 FROM inserted) AND EXISTS (SELECT 1 FROM deleted)
    BEGIN
        IF NOT (UPDATE([ID]) OR UPDATE([PersonID]) OR UPDATE([RoleID]) OR UPDATE([TermID]) OR UPDATE([Status]))
            RETURN;
    END;

    DECLARE @AffectedKeys TABLE (SourceKey NVARCHAR(250) NOT NULL PRIMARY KEY);
    INSERT INTO @AffectedKeys (SourceKey)
    SELECT DISTINCT LOWER(CONVERT(NVARCHAR(36), src.[ID]))
    FROM (SELECT [ID] FROM deleted UNION ALL SELECT [ID] FROM inserted) AS src;

    DELETE pgm
    FROM [${mjSchema}].[PrincipalGroupMember] AS pgm
    INNER JOIN @AffectedKeys AS ak ON pgm.[SourceRecordKey] = ak.SourceKey
    WHERE pgm.[SourceEntityID] = 'F8FADBBE-A323-48FB-8395-3B543729F6E6'
      AND pgm.[PrincipalType] = N'Committee';

    IF EXISTS (SELECT 1 FROM inserted)
    BEGIN
        INSERT INTO [${mjSchema}].[PrincipalGroupMember]
            ([PrincipalType], [PrincipalID], [PrincipalHierarchyEntityID], [PrincipalHierarchyScope],
             [MemberType], [MemberID], [TierLevel], [SourceEntityID], [SourceRecordKey], [IsActive], [ExpiresAt])
        SELECT
            u.[PrincipalType], u.[PrincipalID],
            MAX(u.[PrincipalHierarchyEntityID]), MAX(u.[PrincipalHierarchyScope]),
            u.[MemberType], u.[MemberID],
            MIN(u.[TierLevel]),
            u.[SourceEntityID], u.[SourceRecordKey],
            CAST(1 AS BIT), CAST(NULL AS DATETIMEOFFSET(7))
        FROM (
            -- Direct Term Committee principal
            SELECT
                CAST(N'Committee' AS NVARCHAR(50)) AS [PrincipalType],
                i.[TermID] AS [PrincipalID],
                CAST('3648DC35-1DC4-4ED6-A1A6-5D87271A54DB' AS UNIQUEIDENTIFIER) AS [PrincipalHierarchyEntityID],
                CAST(N'Membership' AS NVARCHAR(30)) AS [PrincipalHierarchyScope],
                CAST(N'User' AS NVARCHAR(20)) AS [MemberType],
                p.[LinkedUserID] AS [MemberID],
                CAST(CASE WHEN r.[IsOfficer] = 1 THEN 1 ELSE 2 END AS TINYINT) AS [TierLevel],
                CAST('F8FADBBE-A323-48FB-8395-3B543729F6E6' AS UNIQUEIDENTIFIER) AS [SourceEntityID],
                LOWER(CONVERT(NVARCHAR(36), i.[ID])) AS [SourceRecordKey]
            FROM inserted AS i
            INNER JOIN [__mj_BizAppsCommon].[Person] AS p ON p.[ID] = i.[PersonID]
            INNER JOIN [${flyway:defaultSchema}].[Role] AS r ON r.[ID] = i.[RoleID]
            WHERE i.[Status] = N'Active'
              AND p.[LinkedUserID] IS NOT NULL
              AND p.[LinkedUserID] <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'

            UNION ALL

            -- Owning Committee principal (via Term Space.ParentID -> Committee)
            SELECT
                CAST(N'Committee' AS NVARCHAR(50)),
                sp.[ParentID],
                CAST('A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AS UNIQUEIDENTIFIER),
                CAST(N'Membership' AS NVARCHAR(30)),
                CAST(N'User' AS NVARCHAR(20)),
                p.[LinkedUserID],
                CAST(CASE WHEN r.[IsOfficer] = 1 THEN 1 ELSE 2 END AS TINYINT),
                CAST('F8FADBBE-A323-48FB-8395-3B543729F6E6' AS UNIQUEIDENTIFIER),
                LOWER(CONVERT(NVARCHAR(36), i.[ID]))
            FROM inserted AS i
            INNER JOIN [__mj_BizAppsCommon].[Person] AS p ON p.[ID] = i.[PersonID]
            INNER JOIN [${flyway:defaultSchema}].[Role] AS r ON r.[ID] = i.[RoleID]
            INNER JOIN [__mj_BizAppsCollaboration].[Space] AS sp ON sp.[ID] = i.[TermID]
            WHERE i.[Status] = N'Active'
              AND p.[LinkedUserID] IS NOT NULL
              AND p.[LinkedUserID] <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'
              AND sp.[ParentID] IS NOT NULL
              AND sp.[ParentID] <> i.[TermID]
        ) AS u
        GROUP BY u.[PrincipalType], u.[PrincipalID], u.[MemberType], u.[MemberID], u.[SourceEntityID], u.[SourceRecordKey];
    END;
END;
GO

-- -----------------------------------------------------------------------------
-- 2e. Trigger: Space (ParentID reparent) -> Sync Committee Closure, Term Grants,
--     and affected Membership PrincipalGroupMember projections
-- -----------------------------------------------------------------------------
SET ANSI_NULLS ON;
GO
SET QUOTED_IDENTIFIER ON;
GO
CREATE OR ALTER TRIGGER [__mj_BizAppsCollaboration].[trgSpace_ParentID_SyncCommitteeRecordAccess]
ON [__mj_BizAppsCollaboration].[Space]
WITH EXECUTE AS N'mj_rls_trigger_exec'
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT UPDATE([ParentID])
        RETURN;

    DECLARE @ChangedSpaces TABLE (ID UNIQUEIDENTIFIER NOT NULL PRIMARY KEY);
    INSERT INTO @ChangedSpaces (ID)
    SELECT i.[ID]
    FROM inserted AS i
    INNER JOIN deleted AS d ON d.[ID] = i.[ID]
    WHERE (i.[ParentID] <> d.[ParentID])
       OR (i.[ParentID] IS NULL AND d.[ParentID] IS NOT NULL)
       OR (i.[ParentID] IS NOT NULL AND d.[ParentID] IS NULL);

    IF NOT EXISTS (SELECT 1 FROM @ChangedSpaces)
        RETURN;

    -- Refresh Committee Containment & Membership closures when any reparented Space is a Committee
    IF EXISTS (
        SELECT 1
        FROM @ChangedSpaces AS cs
        INNER JOIN [${flyway:defaultSchema}].[Committee] AS c ON c.[ID] = cs.ID
    )
    BEGIN
        DECLARE @LockRes INT;
        EXEC @LockRes = sp_getapplock
            @Resource = N'MJ_RHC:A5DA88A1-AA21-4A3F-B1C4-42652FB440CE:Containment',
            @LockMode = 'Exclusive',
            @LockOwner = 'Transaction',
            @LockTimeout = 30000;
        IF @LockRes < 0
            THROW 50002, N'Failed to acquire hierarchy closure lock for Committees: Committees.', 1;

        DECLARE @CWalk TABLE (
            AncestorUUID   UNIQUEIDENTIFIER NOT NULL,
            DescendantUUID UNIQUEIDENTIFIER NOT NULL,
            Depth          INT NOT NULL,
            IsCycle        BIT NOT NULL
        );

        ;WITH CommitteeNodes AS (
            SELECT c.[ID], sp.[ParentID]
            FROM [${flyway:defaultSchema}].[Committee] AS c
            INNER JOIN [__mj_BizAppsCollaboration].[Space] AS sp ON sp.[ID] = c.[ID]
        ),
        CWalk AS (
            SELECT n.[ID] AS AncestorUUID, n.[ID] AS DescendantUUID, 0 AS Depth,
                   CASE WHEN n.[ParentID] = n.[ID] THEN 1 ELSE 0 END AS IsCycle
            FROM CommitteeNodes AS n
            UNION ALL
            SELECT w.AncestorUUID, ch.[ID], w.Depth + 1,
                   CASE WHEN ch.[ID] = w.AncestorUUID THEN 1 ELSE 0 END
            FROM CWalk AS w
            INNER JOIN CommitteeNodes AS ch ON ch.[ParentID] = w.DescendantUUID
            WHERE w.Depth < 33 AND w.IsCycle = 0
        )
        INSERT INTO @CWalk (AncestorUUID, DescendantUUID, Depth, IsCycle)
        SELECT AncestorUUID, DescendantUUID, Depth, IsCycle
        FROM CWalk
        OPTION (MAXRECURSION 100);

        IF EXISTS (SELECT 1 FROM @CWalk WHERE IsCycle = 1 OR Depth > 32)
            THROW 50001, N'Hierarchy integrity violation in Committees: Committees (Space.ParentID): cycle or depth > 32 detected.', 1;

        DELETE FROM [${mjSchema}].[RecordHierarchyClosure]
        WHERE [EntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'
          AND [InheritanceScope] IN (N'Containment', N'Membership');

        INSERT INTO [${mjSchema}].[RecordHierarchyClosure]
            ([EntityID], [AncestorUUID], [DescendantUUID], [AncestorKey], [DescendantKey], [Depth], [InheritanceScope])
        SELECT
            'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE',
            w.AncestorUUID, w.DescendantUUID,
            LOWER(CONVERT(NVARCHAR(36), w.AncestorUUID)),
            LOWER(CONVERT(NVARCHAR(36), w.DescendantUUID)),
            w.Depth, sc.[ScopeName]
        FROM @CWalk AS w
        CROSS JOIN (VALUES (N'Containment'), (N'Membership')) AS sc([ScopeName])
        WHERE w.IsCycle = 0 AND w.Depth <= 32;
    END;

    -- Refresh Term RecordAccessGrant & Membership PrincipalGroupMember when any reparented Space is a Term
    DECLARE @ChangedTerms TABLE (ID UNIQUEIDENTIFIER NOT NULL PRIMARY KEY);
    INSERT INTO @ChangedTerms (ID)
    SELECT t.[ID]
    FROM @ChangedSpaces AS cs
    INNER JOIN [${flyway:defaultSchema}].[Term] AS t ON t.[ID] = cs.ID;

    IF EXISTS (SELECT 1 FROM @ChangedTerms)
    BEGIN
        DELETE rag
        FROM [${mjSchema}].[RecordAccessGrant] AS rag
        INNER JOIN @ChangedTerms AS ct ON rag.[SourceRecordKey] = LOWER(CONVERT(NVARCHAR(36), ct.ID))
        WHERE rag.[SourceEntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584'
          AND rag.[SourceKind] = N'Owner';

        INSERT INTO [${mjSchema}].[RecordAccessGrant]
            ([EntityID], [RecordUUID], [RecordKey], [PrincipalType], [PrincipalID],
             [CanRead], [CanUpdate], [CanDelete], [CanShare],
             [MaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
             [SourceKind], [SourceEntityID], [SourceRecordKey], [ExpiresAt])
        SELECT
            u.[EntityID], u.[RecordUUID], u.[RecordKey], u.[PrincipalType], u.[PrincipalID],
            CAST(MAX(CAST(u.[CanRead] AS TINYINT)) AS BIT),
            CAST(MAX(CAST(u.[CanUpdate] AS TINYINT)) AS BIT),
            CAST(MAX(CAST(u.[CanDelete] AS TINYINT)) AS BIT),
            CAST(MAX(CAST(u.[CanShare] AS TINYINT)) AS BIT),
            CAST(MAX(u.[MaxVisibilityTier]) AS TINYINT),
            CAST(MAX(CAST(u.[InheritUpHierarchy] AS TINYINT)) AS BIT),
            CAST(MAX(CAST(u.[PropagatesToLinked] AS TINYINT)) AS BIT),
            u.[SourceKind], u.[SourceEntityID], u.[SourceRecordKey], MAX(u.[ExpiresAt])
        FROM (
            SELECT
                CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER) AS [EntityID],
                ct.ID AS [RecordUUID], LOWER(CONVERT(NVARCHAR(36), ct.ID)) AS [RecordKey],
                CAST(N'Committee' AS NVARCHAR(50)) AS [PrincipalType], ct.ID AS [PrincipalID],
                CAST(1 AS BIT) AS [CanRead], CAST(1 AS BIT) AS [CanUpdate], CAST(0 AS BIT) AS [CanDelete], CAST(0 AS BIT) AS [CanShare],
                CAST(2 AS TINYINT) AS [MaxVisibilityTier], CAST(1 AS BIT) AS [InheritUpHierarchy], CAST(1 AS BIT) AS [PropagatesToLinked],
                CAST(N'Owner' AS NVARCHAR(30)) AS [SourceKind],
                CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER) AS [SourceEntityID],
                LOWER(CONVERT(NVARCHAR(36), ct.ID)) AS [SourceRecordKey], CAST(NULL AS DATETIMEOFFSET(7)) AS [ExpiresAt]
            FROM @ChangedTerms AS ct

            UNION ALL

            SELECT
                CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
                ct.ID, LOWER(CONVERT(NVARCHAR(36), ct.ID)),
                CAST(N'Space' AS NVARCHAR(50)), ct.ID,
                CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
                CAST(2 AS TINYINT), CAST(1 AS BIT), CAST(1 AS BIT),
                CAST(N'Owner' AS NVARCHAR(30)),
                CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
                LOWER(CONVERT(NVARCHAR(36), ct.ID)), CAST(NULL AS DATETIMEOFFSET(7))
            FROM @ChangedTerms AS ct

            UNION ALL

            SELECT
                CAST('3648DC35-1DC4-4ED6-A1A6-5D87271A54DB' AS UNIQUEIDENTIFIER),
                ct.ID, LOWER(CONVERT(NVARCHAR(36), ct.ID)),
                CAST(N'Committee' AS NVARCHAR(50)), ct.ID,
                CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
                CAST(2 AS TINYINT), CAST(1 AS BIT), CAST(1 AS BIT),
                CAST(N'Owner' AS NVARCHAR(30)),
                CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
                LOWER(CONVERT(NVARCHAR(36), ct.ID)), CAST(NULL AS DATETIMEOFFSET(7))
            FROM @ChangedTerms AS ct

            UNION ALL

            SELECT
                CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
                ct.ID, LOWER(CONVERT(NVARCHAR(36), ct.ID)),
                CAST(N'Committee' AS NVARCHAR(50)), sp.[ParentID],
                CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
                CAST(2 AS TINYINT), CAST(1 AS BIT), CAST(1 AS BIT),
                CAST(N'Owner' AS NVARCHAR(30)),
                CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
                LOWER(CONVERT(NVARCHAR(36), ct.ID)), CAST(NULL AS DATETIMEOFFSET(7))
            FROM @ChangedTerms AS ct
            INNER JOIN [__mj_BizAppsCollaboration].[Space] AS sp ON sp.[ID] = ct.ID
            WHERE sp.[ParentID] IS NOT NULL AND sp.[ParentID] <> ct.ID

            UNION ALL

            SELECT
                CAST('3648DC35-1DC4-4ED6-A1A6-5D87271A54DB' AS UNIQUEIDENTIFIER),
                ct.ID, LOWER(CONVERT(NVARCHAR(36), ct.ID)),
                CAST(N'Committee' AS NVARCHAR(50)), sp.[ParentID],
                CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
                CAST(2 AS TINYINT), CAST(1 AS BIT), CAST(1 AS BIT),
                CAST(N'Owner' AS NVARCHAR(30)),
                CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
                LOWER(CONVERT(NVARCHAR(36), ct.ID)), CAST(NULL AS DATETIMEOFFSET(7))
            FROM @ChangedTerms AS ct
            INNER JOIN [__mj_BizAppsCollaboration].[Space] AS sp ON sp.[ID] = ct.ID
            WHERE sp.[ParentID] IS NOT NULL AND sp.[ParentID] <> ct.ID
        ) AS u
        GROUP BY u.[EntityID], u.[RecordUUID], u.[RecordKey], u.[PrincipalType], u.[PrincipalID], u.[SourceKind], u.[SourceEntityID], u.[SourceRecordKey];

        DECLARE @AffectedMemberships TABLE (ID UNIQUEIDENTIFIER NOT NULL PRIMARY KEY);
        INSERT INTO @AffectedMemberships (ID)
        SELECT m.[ID]
        FROM [${flyway:defaultSchema}].[Membership] AS m
        INNER JOIN @ChangedTerms AS ct ON ct.ID = m.[TermID];

        IF EXISTS (SELECT 1 FROM @AffectedMemberships)
        BEGIN
            DELETE pgm
            FROM [${mjSchema}].[PrincipalGroupMember] AS pgm
            INNER JOIN @AffectedMemberships AS am ON pgm.[SourceRecordKey] = LOWER(CONVERT(NVARCHAR(36), am.ID))
            WHERE pgm.[SourceEntityID] = 'F8FADBBE-A323-48FB-8395-3B543729F6E6'
              AND pgm.[PrincipalType] = N'Committee';

            INSERT INTO [${mjSchema}].[PrincipalGroupMember]
                ([PrincipalType], [PrincipalID], [PrincipalHierarchyEntityID], [PrincipalHierarchyScope],
                 [MemberType], [MemberID], [TierLevel], [SourceEntityID], [SourceRecordKey], [IsActive], [ExpiresAt])
            SELECT
                u.[PrincipalType], u.[PrincipalID],
                MAX(u.[PrincipalHierarchyEntityID]), MAX(u.[PrincipalHierarchyScope]),
                u.[MemberType], u.[MemberID],
                MIN(u.[TierLevel]),
                u.[SourceEntityID], u.[SourceRecordKey],
                CAST(1 AS BIT), CAST(NULL AS DATETIMEOFFSET(7))
            FROM (
                SELECT
                    CAST(N'Committee' AS NVARCHAR(50)) AS [PrincipalType],
                    m.[TermID] AS [PrincipalID],
                    CAST('3648DC35-1DC4-4ED6-A1A6-5D87271A54DB' AS UNIQUEIDENTIFIER) AS [PrincipalHierarchyEntityID],
                    CAST(N'Membership' AS NVARCHAR(30)) AS [PrincipalHierarchyScope],
                    CAST(N'User' AS NVARCHAR(20)) AS [MemberType],
                    p.[LinkedUserID] AS [MemberID],
                    CAST(CASE WHEN r.[IsOfficer] = 1 THEN 1 ELSE 2 END AS TINYINT) AS [TierLevel],
                    CAST('F8FADBBE-A323-48FB-8395-3B543729F6E6' AS UNIQUEIDENTIFIER) AS [SourceEntityID],
                    LOWER(CONVERT(NVARCHAR(36), m.[ID])) AS [SourceRecordKey]
                FROM [${flyway:defaultSchema}].[Membership] AS m
                INNER JOIN @AffectedMemberships AS am ON am.ID = m.[ID]
                INNER JOIN [__mj_BizAppsCommon].[Person] AS p ON p.[ID] = m.[PersonID]
                INNER JOIN [${flyway:defaultSchema}].[Role] AS r ON r.[ID] = m.[RoleID]
                WHERE m.[Status] = N'Active'
                  AND p.[LinkedUserID] IS NOT NULL
                  AND p.[LinkedUserID] <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'

                UNION ALL

                SELECT
                    CAST(N'Committee' AS NVARCHAR(50)),
                    sp.[ParentID],
                    CAST('A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AS UNIQUEIDENTIFIER),
                    CAST(N'Membership' AS NVARCHAR(30)),
                    CAST(N'User' AS NVARCHAR(20)),
                    p.[LinkedUserID],
                    CAST(CASE WHEN r.[IsOfficer] = 1 THEN 1 ELSE 2 END AS TINYINT),
                    CAST('F8FADBBE-A323-48FB-8395-3B543729F6E6' AS UNIQUEIDENTIFIER),
                    LOWER(CONVERT(NVARCHAR(36), m.[ID]))
                FROM [${flyway:defaultSchema}].[Membership] AS m
                INNER JOIN @AffectedMemberships AS am ON am.ID = m.[ID]
                INNER JOIN [__mj_BizAppsCommon].[Person] AS p ON p.[ID] = m.[PersonID]
                INNER JOIN [${flyway:defaultSchema}].[Role] AS r ON r.[ID] = m.[RoleID]
                INNER JOIN [__mj_BizAppsCollaboration].[Space] AS sp ON sp.[ID] = m.[TermID]
                WHERE m.[Status] = N'Active'
                  AND p.[LinkedUserID] IS NOT NULL
                  AND p.[LinkedUserID] <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'
                  AND sp.[ParentID] IS NOT NULL
                  AND sp.[ParentID] <> m.[TermID]
            ) AS u
            GROUP BY u.[PrincipalType], u.[PrincipalID], u.[MemberType], u.[MemberID], u.[SourceEntityID], u.[SourceRecordKey];
        END;
    END;
END;
GO

-- -----------------------------------------------------------------------------
-- 3. Upsert MJ: Entity Access Policies & Native / Native RowLevelSecurityFilter
-- -----------------------------------------------------------------------------
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '89464CCB-D565-4C0A-89CE-3E77A06FAEED')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE',
           [Name] = N'Committees: Committee Principal Access',
           [Description] = N'Grants Committee principal members (projected from active Memberships via PrincipalGroupMember) read/update access on the Committee and propagates to linked records.',
           [PolicyKind] = N'Owner',
           [SourceEntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = N'Committee',
           [PrincipalIDField] = N'ID',
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 1,
           [PropagatesToLinked] = 1,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = NULL,
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 10
     WHERE [ID] = '89464CCB-D565-4C0A-89CE-3E77A06FAEED';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [DefaultMaxVisibilityTier], [InheritUpHierarchy],
         [PropagatesToLinked], [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('89464CCB-D565-4C0A-89CE-3E77A06FAEED', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', N'Committees: Committee Principal Access', N'Grants Committee principal members (projected from active Memberships via PrincipalGroupMember) read/update access on the Committee and propagates to linked records.', N'Owner',
         'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', N'ID', N'Committee',
         N'ID', 2, 1,
         1, 1, 1,
         0, 0, NULL,
         NULL, 1, 10);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '229DC6AC-CE5D-41A5-B59F-0922FDA974A8')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE',
           [Name] = N'Committees: Committee Space Principal Access',
           [Description] = N'Grants Collaboration Space principal members (Committee IsA Space) access on the Committee via Space.ID.',
           [PolicyKind] = N'Owner',
           [SourceEntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = N'Space',
           [PrincipalIDField] = N'ID',
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 1,
           [PropagatesToLinked] = 1,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = NULL,
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 20
     WHERE [ID] = '229DC6AC-CE5D-41A5-B59F-0922FDA974A8';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [DefaultMaxVisibilityTier], [InheritUpHierarchy],
         [PropagatesToLinked], [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('229DC6AC-CE5D-41A5-B59F-0922FDA974A8', 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', N'Committees: Committee Space Principal Access', N'Grants Collaboration Space principal members (Committee IsA Space) access on the Committee via Space.ID.', N'Owner',
         'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', N'ID', N'Space',
         N'ID', 2, 1,
         1, 1, 1,
         0, 0, NULL,
         NULL, 1, 20);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '1E25F991-875B-442B-87E7-E84A6F0067DA')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584',
           [Name] = N'Committees: Term Principal Access',
           [Description] = N'Grants Committee principal members (projected from active Term Memberships) access on the Term and propagates to linked records.',
           [PolicyKind] = N'Owner',
           [SourceEntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = N'Committee',
           [PrincipalIDField] = N'ID',
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 1,
           [PropagatesToLinked] = 1,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = NULL,
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 10
     WHERE [ID] = '1E25F991-875B-442B-87E7-E84A6F0067DA';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [DefaultMaxVisibilityTier], [InheritUpHierarchy],
         [PropagatesToLinked], [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('1E25F991-875B-442B-87E7-E84A6F0067DA', '87BEDFA6-F149-4AF2-993C-81BD01169584', N'Committees: Term Principal Access', N'Grants Committee principal members (projected from active Term Memberships) access on the Term and propagates to linked records.', N'Owner',
         '87BEDFA6-F149-4AF2-993C-81BD01169584', N'ID', N'Committee',
         N'ID', 2, 1,
         1, 1, 1,
         0, 0, NULL,
         NULL, 1, 10);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '9FA285E4-EC09-429A-814C-F582E2E0E158')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584',
           [Name] = N'Committees: Term Space Principal Access',
           [Description] = N'Grants Collaboration Space principal members (Term IsA Space) access on the Term via Space.ID.',
           [PolicyKind] = N'Owner',
           [SourceEntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = N'Space',
           [PrincipalIDField] = N'ID',
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 1,
           [PropagatesToLinked] = 1,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = NULL,
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 20
     WHERE [ID] = '9FA285E4-EC09-429A-814C-F582E2E0E158';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [DefaultMaxVisibilityTier], [InheritUpHierarchy],
         [PropagatesToLinked], [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('9FA285E4-EC09-429A-814C-F582E2E0E158', '87BEDFA6-F149-4AF2-993C-81BD01169584', N'Committees: Term Space Principal Access', N'Grants Collaboration Space principal members (Term IsA Space) access on the Term via Space.ID.', N'Owner',
         '87BEDFA6-F149-4AF2-993C-81BD01169584', N'ID', N'Space',
         N'ID', 2, 1,
         1, 1, 1,
         0, 0, NULL,
         NULL, 1, 20);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '3E72AE42-9966-4236-98A9-F9DCA51283C4')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = 'F8FADBBE-A323-48FB-8395-3B543729F6E6',
           [Name] = N'Committees: Memberships Inherit Term',
           [Description] = N'Inherits record access on Membership rows from the parent Term via TermID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'TermID',
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 10
     WHERE [ID] = '3E72AE42-9966-4236-98A9-F9DCA51283C4';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [DefaultMaxVisibilityTier], [InheritUpHierarchy],
         [PropagatesToLinked], [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('3E72AE42-9966-4236-98A9-F9DCA51283C4', 'F8FADBBE-A323-48FB-8395-3B543729F6E6', N'Committees: Memberships Inherit Term', N'Inherits record access on Membership rows from the parent Term via TermID.', N'ParentInherit',
         '87BEDFA6-F149-4AF2-993C-81BD01169584', N'ID', NULL,
         NULL, 2, 0,
         0, 1, 1,
         0, 0, N'TermID',
         NULL, 1, 10);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '3325D14E-3B51-4A77-B404-AC1C5E8C895D')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = '51239E59-38B2-4229-B664-7374F464CF69',
           [Name] = N'Committees: Meeting Governance Inherit Committee',
           [Description] = N'Inherits record access on MeetingGovernance rows from the owning Committee via CommitteeID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'CommitteeID',
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 10
     WHERE [ID] = '3325D14E-3B51-4A77-B404-AC1C5E8C895D';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [DefaultMaxVisibilityTier], [InheritUpHierarchy],
         [PropagatesToLinked], [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('3325D14E-3B51-4A77-B404-AC1C5E8C895D', '51239E59-38B2-4229-B664-7374F464CF69', N'Committees: Meeting Governance Inherit Committee', N'Inherits record access on MeetingGovernance rows from the owning Committee via CommitteeID.', N'ParentInherit',
         'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', N'ID', NULL,
         NULL, 2, 0,
         0, 1, 1,
         0, 0, N'CommitteeID',
         NULL, 1, 10);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '0597AAFE-404B-41E0-A2B9-A71DE486A523')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = '51239E59-38B2-4229-B664-7374F464CF69',
           [Name] = N'Committees: Meeting Governance Inherit Meeting',
           [Description] = N'Inherits record access on MeetingGovernance rows from the linked Tasks Meeting via MeetingID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = 'D8B37817-4EB1-414C-9273-5977AB80DB63',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'MeetingID',
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 20
     WHERE [ID] = '0597AAFE-404B-41E0-A2B9-A71DE486A523';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [DefaultMaxVisibilityTier], [InheritUpHierarchy],
         [PropagatesToLinked], [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('0597AAFE-404B-41E0-A2B9-A71DE486A523', '51239E59-38B2-4229-B664-7374F464CF69', N'Committees: Meeting Governance Inherit Meeting', N'Inherits record access on MeetingGovernance rows from the linked Tasks Meeting via MeetingID.', N'ParentInherit',
         'D8B37817-4EB1-414C-9273-5977AB80DB63', N'ID', NULL,
         NULL, 2, 0,
         0, 1, 1,
         0, 0, N'MeetingID',
         NULL, 1, 20);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '704E8C53-C046-4BB9-8497-D5A090D0B8AE')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A',
           [Name] = N'Committees: Motions Inherit Committee',
           [Description] = N'Inherits record access on Motion rows from the parent Committee via CommitteeID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'CommitteeID',
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 10
     WHERE [ID] = '704E8C53-C046-4BB9-8497-D5A090D0B8AE';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [DefaultMaxVisibilityTier], [InheritUpHierarchy],
         [PropagatesToLinked], [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('704E8C53-C046-4BB9-8497-D5A090D0B8AE', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', N'Committees: Motions Inherit Committee', N'Inherits record access on Motion rows from the parent Committee via CommitteeID.', N'ParentInherit',
         'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', N'ID', NULL,
         NULL, 2, 0,
         0, 1, 1,
         0, 0, N'CommitteeID',
         NULL, 1, 10);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '163D5C47-A80C-46C8-AB25-632945A5ED2F')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = 'AAAEE71B-D7CF-4628-BED0-59D43256E46A',
           [Name] = N'Committees: Motions Inherit Meeting',
           [Description] = N'Inherits record access on Motion rows from the linked Tasks Meeting via MeetingID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = 'D8B37817-4EB1-414C-9273-5977AB80DB63',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'MeetingID',
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 20
     WHERE [ID] = '163D5C47-A80C-46C8-AB25-632945A5ED2F';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [DefaultMaxVisibilityTier], [InheritUpHierarchy],
         [PropagatesToLinked], [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('163D5C47-A80C-46C8-AB25-632945A5ED2F', 'AAAEE71B-D7CF-4628-BED0-59D43256E46A', N'Committees: Motions Inherit Meeting', N'Inherits record access on Motion rows from the linked Tasks Meeting via MeetingID.', N'ParentInherit',
         'D8B37817-4EB1-414C-9273-5977AB80DB63', N'ID', NULL,
         NULL, 2, 0,
         0, 1, 1,
         0, 0, N'MeetingID',
         NULL, 1, 20);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = 'F7CA438F-2FBD-49B2-A2A8-1CF65ED0F9BF')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = '0EC944F9-F908-4662-87B2-E57077A873FF',
           [Name] = N'Committees: Minutes Inherit Meeting',
           [Description] = N'Inherits record access on Minute rows from the linked Tasks Meeting via MeetingID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = 'D8B37817-4EB1-414C-9273-5977AB80DB63',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'MeetingID',
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 10
     WHERE [ID] = 'F7CA438F-2FBD-49B2-A2A8-1CF65ED0F9BF';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [DefaultMaxVisibilityTier], [InheritUpHierarchy],
         [PropagatesToLinked], [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('F7CA438F-2FBD-49B2-A2A8-1CF65ED0F9BF', '0EC944F9-F908-4662-87B2-E57077A873FF', N'Committees: Minutes Inherit Meeting', N'Inherits record access on Minute rows from the linked Tasks Meeting via MeetingID.', N'ParentInherit',
         'D8B37817-4EB1-414C-9273-5977AB80DB63', N'ID', NULL,
         NULL, 2, 0,
         0, 1, 1,
         0, 0, N'MeetingID',
         NULL, 1, 10);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = 'E77A505C-ACD0-4E7E-89D3-7C3DB64B0671')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = '272BEFB5-727A-4525-B235-775A56B7ACBB',
           [Name] = N'Committees: Artifacts Inherit Committee',
           [Description] = N'Inherits record access on Committee Artifact rows from the owning Committee via CommitteeID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'CommitteeID',
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 10
     WHERE [ID] = 'E77A505C-ACD0-4E7E-89D3-7C3DB64B0671';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [DefaultMaxVisibilityTier], [InheritUpHierarchy],
         [PropagatesToLinked], [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('E77A505C-ACD0-4E7E-89D3-7C3DB64B0671', '272BEFB5-727A-4525-B235-775A56B7ACBB', N'Committees: Artifacts Inherit Committee', N'Inherits record access on Committee Artifact rows from the owning Committee via CommitteeID.', N'ParentInherit',
         'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', N'ID', NULL,
         NULL, 2, 0,
         0, 1, 1,
         0, 0, N'CommitteeID',
         NULL, 1, 10);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = 'CF24343C-FA48-4F5F-BC14-D45454677310')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = '272BEFB5-727A-4525-B235-775A56B7ACBB',
           [Name] = N'Committees: Artifacts Inherit Meeting',
           [Description] = N'Inherits record access on Committee Artifact rows from the linked Tasks Meeting via MeetingID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = 'D8B37817-4EB1-414C-9273-5977AB80DB63',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'MeetingID',
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 20
     WHERE [ID] = 'CF24343C-FA48-4F5F-BC14-D45454677310';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [DefaultMaxVisibilityTier], [InheritUpHierarchy],
         [PropagatesToLinked], [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('CF24343C-FA48-4F5F-BC14-D45454677310', '272BEFB5-727A-4525-B235-775A56B7ACBB', N'Committees: Artifacts Inherit Meeting', N'Inherits record access on Committee Artifact rows from the linked Tasks Meeting via MeetingID.', N'ParentInherit',
         'D8B37817-4EB1-414C-9273-5977AB80DB63', N'ID', NULL,
         NULL, 2, 0,
         0, 1, 1,
         0, 0, N'MeetingID',
         NULL, 1, 20);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '3D396E56-CF39-497E-8234-212D13B76A08')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF',
           [Name] = N'Committees: Comments Inherit Committee',
           [Description] = N'Inherits record access on Committee Comment rows from the owning Committee via CommitteeID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'CommitteeID',
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 10
     WHERE [ID] = '3D396E56-CF39-497E-8234-212D13B76A08';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [DefaultMaxVisibilityTier], [InheritUpHierarchy],
         [PropagatesToLinked], [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('3D396E56-CF39-497E-8234-212D13B76A08', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', N'Committees: Comments Inherit Committee', N'Inherits record access on Committee Comment rows from the owning Committee via CommitteeID.', N'ParentInherit',
         'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE', N'ID', NULL,
         NULL, 2, 0,
         0, 1, 1,
         0, 0, N'CommitteeID',
         NULL, 1, 10);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '0B7AC218-D18A-4776-B7F3-B458DC0908DE')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF',
           [Name] = N'Committees: Comments Inherit Meeting',
           [Description] = N'Inherits record access on Committee Comment rows from the linked Tasks Meeting via MeetingID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = 'D8B37817-4EB1-414C-9273-5977AB80DB63',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 1,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'MeetingID',
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 20
     WHERE [ID] = '0B7AC218-D18A-4776-B7F3-B458DC0908DE';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [DefaultMaxVisibilityTier], [InheritUpHierarchy],
         [PropagatesToLinked], [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('0B7AC218-D18A-4776-B7F3-B458DC0908DE', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', N'Committees: Comments Inherit Meeting', N'Inherits record access on Committee Comment rows from the linked Tasks Meeting via MeetingID.', N'ParentInherit',
         'D8B37817-4EB1-414C-9273-5977AB80DB63', N'ID', NULL,
         NULL, 2, 0,
         0, 1, 1,
         0, 0, N'MeetingID',
         NULL, 1, 20);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[EntityAccessPolicy] WHERE [ID] = '42610BE6-6F87-4DBB-9984-360F81A9B698')
    UPDATE [${mjSchema}].[EntityAccessPolicy]
       SET [EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF',
           [Name] = N'Committees: Comments Containment Thread',
           [Description] = N'Resolves nested Comment thread access via same-entity Containment closure on ParentCommentID.',
           [PolicyKind] = N'ParentInherit',
           [SourceEntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF',
           [TargetRecordField] = N'ID',
           [PrincipalSourceType] = NULL,
           [PrincipalIDField] = NULL,
           [DefaultMaxVisibilityTier] = 2,
           [InheritUpHierarchy] = 0,
           [PropagatesToLinked] = 0,
           [CanRead] = 1,
           [CanUpdate] = 0,
           [CanDelete] = 0,
           [CanShare] = 0,
           [ParentEntityField] = N'ParentCommentID',
           [ConditionRulesJSON] = NULL,
           [IsActive] = 1,
           [Sequence] = 30
     WHERE [ID] = '42610BE6-6F87-4DBB-9984-360F81A9B698';
ELSE
    INSERT INTO [${mjSchema}].[EntityAccessPolicy]
        ([ID], [EntityID], [Name], [Description], [PolicyKind], [SourceEntityID], [TargetRecordField],
         [PrincipalSourceType], [PrincipalIDField], [DefaultMaxVisibilityTier], [InheritUpHierarchy],
         [PropagatesToLinked], [CanRead], [CanUpdate], [CanDelete], [CanShare],
         [ParentEntityField], [ConditionRulesJSON], [IsActive], [Sequence])
    VALUES
        ('42610BE6-6F87-4DBB-9984-360F81A9B698', 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', N'Committees: Comments Containment Thread', N'Resolves nested Comment thread access via same-entity Containment closure on ParentCommentID.', N'ParentInherit',
         'C1CEF804-AA80-47A0-9750-2A4C5227B6DF', N'ID', NULL,
         NULL, 2, 0,
         0, 1, 0,
         0, 0, N'ParentCommentID',
         NULL, 1, 30);
IF EXISTS (SELECT 1 FROM [${mjSchema}].[RowLevelSecurityFilter] WHERE [ID] = 'C0300001-0000-4000-8000-000000000001')
    UPDATE [${mjSchema}].[RowLevelSecurityFilter]
       SET [Name] = N'Collaboration: Data Reach - Committees: Committees',
           [Description] = N'Native RecordAccessGrant RLS filter for Committees: Committees (direct Committee/Space grants and Containment hierarchy closure; zero Collaboration TVF coupling).',
           [FilterText] = N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR [ID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))',
           [PlatformVariants] = N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR \"ID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}'
     WHERE [ID] = 'C0300001-0000-4000-8000-000000000001';
ELSE
    INSERT INTO [${mjSchema}].[RowLevelSecurityFilter]
        ([ID], [Name], [Description], [FilterText], [PlatformVariants])
    VALUES
        ('C0300001-0000-4000-8000-000000000001', N'Collaboration: Data Reach - Committees: Committees', N'Native RecordAccessGrant RLS filter for Committees: Committees (direct Committee/Space grants and Containment hierarchy closure; zero Collaboration TVF coupling).', N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR [ID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))', N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR \"ID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}');
IF EXISTS (SELECT 1 FROM [${mjSchema}].[RowLevelSecurityFilter] WHERE [ID] = 'C0300001-0000-4000-8000-000000000002')
    UPDATE [${mjSchema}].[RowLevelSecurityFilter]
       SET [Name] = N'Collaboration: Data Reach - Committees: Terms',
           [Description] = N'Native RecordAccessGrant RLS filter for Committees: Terms (direct Term/Space grants and parent Committee Containment hierarchy closure; zero Collaboration TVF coupling).',
           [FilterText] = N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR [ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR [ID] IN (SELECT [sp].[ID] FROM [__mj_BizAppsCollaboration].[Space] AS [sp] INNER JOIN [__mj].[RecordHierarchyClosure] AS [rhc_p] ON [rhc_p].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[DescendantUUID] = [sp].[ParentID] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [sp].[ParentID] IS NOT NULL AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())))',
           [PlatformVariants] = N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR \"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR \"ID\" IN (SELECT sp.\"ID\" FROM __mj_bizappscollaboration.\"Space\" AS sp INNER JOIN \"__mj\".\"RecordHierarchyClosure\" AS rhc_p ON rhc_p.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"DescendantUUID\" = sp.\"ParentID\" INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE sp.\"ParentID\" IS NOT NULL AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}'
     WHERE [ID] = 'C0300001-0000-4000-8000-000000000002';
ELSE
    INSERT INTO [${mjSchema}].[RowLevelSecurityFilter]
        ([ID], [Name], [Description], [FilterText], [PlatformVariants])
    VALUES
        ('C0300001-0000-4000-8000-000000000002', N'Collaboration: Data Reach - Committees: Terms', N'Native RecordAccessGrant RLS filter for Committees: Terms (direct Term/Space grants and parent Committee Containment hierarchy closure; zero Collaboration TVF coupling).', N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR [ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR [ID] IN (SELECT [sp].[ID] FROM [__mj_BizAppsCollaboration].[Space] AS [sp] INNER JOIN [__mj].[RecordHierarchyClosure] AS [rhc_p] ON [rhc_p].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[DescendantUUID] = [sp].[ParentID] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [sp].[ParentID] IS NOT NULL AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())))', N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR \"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR \"ID\" IN (SELECT sp.\"ID\" FROM __mj_bizappscollaboration.\"Space\" AS sp INNER JOIN \"__mj\".\"RecordHierarchyClosure\" AS rhc_p ON rhc_p.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"DescendantUUID\" = sp.\"ParentID\" INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE sp.\"ParentID\" IS NOT NULL AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}');
IF EXISTS (SELECT 1 FROM [${mjSchema}].[RowLevelSecurityFilter] WHERE [ID] = 'C0300001-0000-4000-8000-000000000003')
    UPDATE [${mjSchema}].[RowLevelSecurityFilter]
       SET [Name] = N'Collaboration: Data Reach - Committees: Memberships',
           [Description] = N'Native RecordAccessGrant RLS filter for Committees: Memberships inheriting from parent Term via TermID (zero Collaboration TVF coupling).',
           [FilterText] = N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''F8FADBBE-A323-48FB-8395-3B543729F6E6'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''F8FADBBE-A323-48FB-8395-3B543729F6E6'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR ([TermID] IS NOT NULL AND [TermID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([TermID] IS NOT NULL AND [TermID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR ([TermID] IS NOT NULL AND [TermID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([TermID] IS NOT NULL AND [TermID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))',
           [PlatformVariants] = N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''F8FADBBE-A323-48FB-8395-3B543729F6E6'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''F8FADBBE-A323-48FB-8395-3B543729F6E6'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR (\"TermID\" IS NOT NULL AND \"TermID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"TermID\" IS NOT NULL AND \"TermID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR (\"TermID\" IS NOT NULL AND \"TermID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"TermID\" IS NOT NULL AND \"TermID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}'
     WHERE [ID] = 'C0300001-0000-4000-8000-000000000003';
ELSE
    INSERT INTO [${mjSchema}].[RowLevelSecurityFilter]
        ([ID], [Name], [Description], [FilterText], [PlatformVariants])
    VALUES
        ('C0300001-0000-4000-8000-000000000003', N'Collaboration: Data Reach - Committees: Memberships', N'Native RecordAccessGrant RLS filter for Committees: Memberships inheriting from parent Term via TermID (zero Collaboration TVF coupling).', N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''F8FADBBE-A323-48FB-8395-3B543729F6E6'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''F8FADBBE-A323-48FB-8395-3B543729F6E6'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR ([TermID] IS NOT NULL AND [TermID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([TermID] IS NOT NULL AND [TermID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR ([TermID] IS NOT NULL AND [TermID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([TermID] IS NOT NULL AND [TermID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))', N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''F8FADBBE-A323-48FB-8395-3B543729F6E6'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''F8FADBBE-A323-48FB-8395-3B543729F6E6'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR (\"TermID\" IS NOT NULL AND \"TermID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"TermID\" IS NOT NULL AND \"TermID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR (\"TermID\" IS NOT NULL AND \"TermID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"TermID\" IS NOT NULL AND \"TermID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''3648DC35-1DC4-4ED6-A1A6-5D87271A54DB'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}');
IF EXISTS (SELECT 1 FROM [${mjSchema}].[RowLevelSecurityFilter] WHERE [ID] = 'C0300001-0000-4000-8000-000000000005')
    UPDATE [${mjSchema}].[RowLevelSecurityFilter]
       SET [Name] = N'Collaboration: Data Reach - Committees: Motions',
           [Description] = N'Native RecordAccessGrant RLS filter for Committees: Motions inheriting from parent Committee (CommitteeID), Meeting (MeetingID), or MovedByMembership Term (zero Collaboration TVF coupling).',
           [FilterText] = N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''AAAEE71B-D7CF-4628-BED0-59D43256E46A'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''AAAEE71B-D7CF-4628-BED0-59D43256E46A'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR ([MovedByMembershipID] IS NOT NULL AND [MovedByMembershipID] IN (SELECT [mb].[ID] FROM [__mj_BizAppsCommittees].[Membership] AS [mb] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND [rag].[RecordUUID] = [mb].[TermID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))))',
           [PlatformVariants] = N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''AAAEE71B-D7CF-4628-BED0-59D43256E46A'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''AAAEE71B-D7CF-4628-BED0-59D43256E46A'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR (\"MovedByMembershipID\" IS NOT NULL AND \"MovedByMembershipID\" IN (SELECT mb.\"ID\" FROM __mj_bizappscommittees.\"Membership\" AS mb INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND rag.\"RecordUUID\" = mb.\"TermID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}'
     WHERE [ID] = 'C0300001-0000-4000-8000-000000000005';
ELSE
    INSERT INTO [${mjSchema}].[RowLevelSecurityFilter]
        ([ID], [Name], [Description], [FilterText], [PlatformVariants])
    VALUES
        ('C0300001-0000-4000-8000-000000000005', N'Collaboration: Data Reach - Committees: Motions', N'Native RecordAccessGrant RLS filter for Committees: Motions inheriting from parent Committee (CommitteeID), Meeting (MeetingID), or MovedByMembership Term (zero Collaboration TVF coupling).', N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''AAAEE71B-D7CF-4628-BED0-59D43256E46A'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''AAAEE71B-D7CF-4628-BED0-59D43256E46A'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR ([MovedByMembershipID] IS NOT NULL AND [MovedByMembershipID] IN (SELECT [mb].[ID] FROM [__mj_BizAppsCommittees].[Membership] AS [mb] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND [rag].[RecordUUID] = [mb].[TermID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))))', N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''AAAEE71B-D7CF-4628-BED0-59D43256E46A'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''AAAEE71B-D7CF-4628-BED0-59D43256E46A'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR (\"MovedByMembershipID\" IS NOT NULL AND \"MovedByMembershipID\" IN (SELECT mb.\"ID\" FROM __mj_bizappscommittees.\"Membership\" AS mb INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = ''87BEDFA6-F149-4AF2-993C-81BD01169584'' AND rag.\"RecordUUID\" = mb.\"TermID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}');
IF EXISTS (SELECT 1 FROM [${mjSchema}].[RowLevelSecurityFilter] WHERE [ID] = 'C0300001-0000-4000-8000-000000000006')
    UPDATE [${mjSchema}].[RowLevelSecurityFilter]
       SET [Name] = N'Collaboration: Data Reach - Committees: Minutes',
           [Description] = N'Native RecordAccessGrant RLS filter for Committees: Minutes inheriting from parent Tasks Meeting via MeetingID (zero Collaboration TVF coupling).',
           [FilterText] = N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''0EC944F9-F908-4662-87B2-E57077A873FF'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''0EC944F9-F908-4662-87B2-E57077A873FF'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))',
           [PlatformVariants] = N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''0EC944F9-F908-4662-87B2-E57077A873FF'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''0EC944F9-F908-4662-87B2-E57077A873FF'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}'
     WHERE [ID] = 'C0300001-0000-4000-8000-000000000006';
ELSE
    INSERT INTO [${mjSchema}].[RowLevelSecurityFilter]
        ([ID], [Name], [Description], [FilterText], [PlatformVariants])
    VALUES
        ('C0300001-0000-4000-8000-000000000006', N'Collaboration: Data Reach - Committees: Minutes', N'Native RecordAccessGrant RLS filter for Committees: Minutes inheriting from parent Tasks Meeting via MeetingID (zero Collaboration TVF coupling).', N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''0EC944F9-F908-4662-87B2-E57077A873FF'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''0EC944F9-F908-4662-87B2-E57077A873FF'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))', N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''0EC944F9-F908-4662-87B2-E57077A873FF'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''0EC944F9-F908-4662-87B2-E57077A873FF'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}');
IF EXISTS (SELECT 1 FROM [${mjSchema}].[RowLevelSecurityFilter] WHERE [ID] = 'C0300001-0000-4000-8000-000000000007')
    UPDATE [${mjSchema}].[RowLevelSecurityFilter]
       SET [Name] = N'Collaboration: Data Reach - Committees: Artifacts',
           [Description] = N'Native RecordAccessGrant RLS filter for Committees: Artifacts inheriting from CommitteeID or MeetingID (zero Collaboration TVF coupling).',
           [FilterText] = N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''272BEFB5-727A-4525-B235-775A56B7ACBB'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''272BEFB5-727A-4525-B235-775A56B7ACBB'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))',
           [PlatformVariants] = N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''272BEFB5-727A-4525-B235-775A56B7ACBB'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''272BEFB5-727A-4525-B235-775A56B7ACBB'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}'
     WHERE [ID] = 'C0300001-0000-4000-8000-000000000007';
ELSE
    INSERT INTO [${mjSchema}].[RowLevelSecurityFilter]
        ([ID], [Name], [Description], [FilterText], [PlatformVariants])
    VALUES
        ('C0300001-0000-4000-8000-000000000007', N'Collaboration: Data Reach - Committees: Artifacts', N'Native RecordAccessGrant RLS filter for Committees: Artifacts inheriting from CommitteeID or MeetingID (zero Collaboration TVF coupling).', N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''272BEFB5-727A-4525-B235-775A56B7ACBB'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''272BEFB5-727A-4525-B235-775A56B7ACBB'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))', N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''272BEFB5-727A-4525-B235-775A56B7ACBB'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''272BEFB5-727A-4525-B235-775A56B7ACBB'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}');
IF EXISTS (SELECT 1 FROM [${mjSchema}].[RowLevelSecurityFilter] WHERE [ID] = 'C0300001-0000-4000-8000-000000000008')
    UPDATE [${mjSchema}].[RowLevelSecurityFilter]
       SET [Name] = N'Collaboration: Data Reach - Committees: Comments',
           [Description] = N'Native RecordAccessGrant RLS filter for Committees: Comments inheriting from CommitteeID, MeetingID, and Containment thread closure on ParentCommentID (zero Collaboration TVF coupling).',
           [FilterText] = N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''C1CEF804-AA80-47A0-9750-2A4C5227B6DF'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''C1CEF804-AA80-47A0-9750-2A4C5227B6DF'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR [ID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''C1CEF804-AA80-47A0-9750-2A4C5227B6DF'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))',
           [PlatformVariants] = N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''C1CEF804-AA80-47A0-9750-2A4C5227B6DF'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''C1CEF804-AA80-47A0-9750-2A4C5227B6DF'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR \"ID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''C1CEF804-AA80-47A0-9750-2A4C5227B6DF'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}'
     WHERE [ID] = 'C0300001-0000-4000-8000-000000000008';
ELSE
    INSERT INTO [${mjSchema}].[RowLevelSecurityFilter]
        ([ID], [Name], [Description], [FilterText], [PlatformVariants])
    VALUES
        ('C0300001-0000-4000-8000-000000000008', N'Collaboration: Data Reach - Committees: Comments', N'Native RecordAccessGrant RLS filter for Committees: Comments inheriting from CommitteeID, MeetingID, and Containment thread closure on ParentCommentID (zero Collaboration TVF coupling).', N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''C1CEF804-AA80-47A0-9750-2A4C5227B6DF'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''C1CEF804-AA80-47A0-9750-2A4C5227B6DF'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR [ID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''C1CEF804-AA80-47A0-9750-2A4C5227B6DF'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))', N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''C1CEF804-AA80-47A0-9750-2A4C5227B6DF'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''C1CEF804-AA80-47A0-9750-2A4C5227B6DF'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR \"ID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''C1CEF804-AA80-47A0-9750-2A4C5227B6DF'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}');
IF EXISTS (SELECT 1 FROM [${mjSchema}].[RowLevelSecurityFilter] WHERE [ID] = 'C0300001-0000-4000-8000-000000000009')
    UPDATE [${mjSchema}].[RowLevelSecurityFilter]
       SET [Name] = N'Collaboration: Data Reach - Committees: Meeting Governance',
           [Description] = N'Native RecordAccessGrant RLS filter for Committees: Meeting Governances inheriting from CommitteeID or MeetingID (zero Collaboration TVF coupling).',
           [FilterText] = N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''51239E59-38B2-4229-B664-7374F464CF69'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''51239E59-38B2-4229-B664-7374F464CF69'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))',
           [PlatformVariants] = N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''51239E59-38B2-4229-B664-7374F464CF69'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''51239E59-38B2-4229-B664-7374F464CF69'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}'
     WHERE [ID] = 'C0300001-0000-4000-8000-000000000009';
ELSE
    INSERT INTO [${mjSchema}].[RowLevelSecurityFilter]
        ([ID], [Name], [Description], [FilterText], [PlatformVariants])
    VALUES
        ('C0300001-0000-4000-8000-000000000009', N'Collaboration: Data Reach - Committees: Meeting Governance', N'Native RecordAccessGrant RLS filter for Committees: Meeting Governances inheriting from CommitteeID or MeetingID (zero Collaboration TVF coupling).', N'([ID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''51239E59-38B2-4229-B664-7374F464CF69'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE())) OR [ID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''51239E59-38B2-4229-B664-7374F464CF69'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR ([CommitteeID] IS NOT NULL AND [CommitteeID] IN (SELECT [rhc_p].[DescendantUUID] FROM [__mj].[RecordHierarchyClosure] AS [rhc_p] INNER JOIN [__mj].[RecordAccessGrant] AS [rag] ON [rag].[EntityID] = [rhc_p].[EntityID] AND [rag].[RecordUUID] = [rhc_p].[AncestorUUID] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rhc_p].[EntityID] = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND [rhc_p].[InheritanceScope] = N''Containment'' AND [rhc_p].[Depth] > 0 AND [rag].[CanRead] = 1 AND [uep].[UserID] = ''{{UserID}}'' AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag] INNER JOIN [__mj].[vwUserEffectivePrincipals] AS [uep] ON [uep].[PrincipalType] = [rag].[PrincipalType] AND [uep].[PrincipalID] = [rag].[PrincipalID] WHERE [rag].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag].[RecordUUID] IS NOT NULL AND [uep].[UserID] = ''{{UserID}}'' AND [rag].[CanRead] = 1 AND [uep].[MaxVisibilityTier] <= [rag].[MaxVisibilityTier] AND ([rag].[InheritUpHierarchy] = 1 OR [uep].[ViaHierarchy] = 0) AND ([rag].[ExpiresAt] IS NULL OR [rag].[ExpiresAt] > GETUTCDATE()))) OR ([MeetingID] IS NOT NULL AND [MeetingID] IN (SELECT [rag_b].[RecordUUID] FROM [__mj].[RecordAccessGrant] AS [rag_b] WHERE [rag_b].[EntityID] = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND [rag_b].[RecordUUID] IS NOT NULL AND [rag_b].[CanRead] = 1 AND ([rag_b].[ExpiresAt] IS NULL OR [rag_b].[ExpiresAt] > GETUTCDATE()) AND ([rag_b].[PrincipalType] = N''Public'' OR ([rag_b].[PrincipalType] = N''Everyone'' AND EXISTS (SELECT 1 FROM [__mj].[User] AS [eu] WHERE [eu].[ID] = ''{{UserID}}'' AND [eu].[ID] <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))', N'{"FilterText":{"postgresql":"(\"ID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''51239E59-38B2-4229-B664-7374F464CF69'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW())) OR \"ID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''51239E59-38B2-4229-B664-7374F464CF69'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1'')))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))) OR (\"CommitteeID\" IS NOT NULL AND \"CommitteeID\" IN (SELECT rhc_p.\"DescendantUUID\" FROM \"__mj\".\"RecordHierarchyClosure\" AS rhc_p INNER JOIN \"__mj\".\"RecordAccessGrant\" AS rag ON rag.\"EntityID\" = rhc_p.\"EntityID\" AND rag.\"RecordUUID\" = rhc_p.\"AncestorUUID\" INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rhc_p.\"EntityID\" = ''A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'' AND rhc_p.\"InheritanceScope\" = ''Containment'' AND rhc_p.\"Depth\" > 0 AND rag.\"CanRead\" = TRUE AND uep.\"UserID\" = ''{{UserID}}'' AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag INNER JOIN \"__mj\".\"vwUserEffectivePrincipals\" AS uep ON uep.\"PrincipalType\" = rag.\"PrincipalType\" AND uep.\"PrincipalID\" = rag.\"PrincipalID\" WHERE rag.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag.\"RecordUUID\" IS NOT NULL AND uep.\"UserID\" = ''{{UserID}}'' AND rag.\"CanRead\" = TRUE AND uep.\"MaxVisibilityTier\" <= rag.\"MaxVisibilityTier\" AND (rag.\"InheritUpHierarchy\" = TRUE OR uep.\"ViaHierarchy\" = FALSE) AND (rag.\"ExpiresAt\" IS NULL OR rag.\"ExpiresAt\" > NOW()))) OR (\"MeetingID\" IS NOT NULL AND \"MeetingID\" IN (SELECT rag_b.\"RecordUUID\" FROM \"__mj\".\"RecordAccessGrant\" AS rag_b WHERE rag_b.\"EntityID\" = ''D8B37817-4EB1-414C-9273-5977AB80DB63'' AND rag_b.\"RecordUUID\" IS NOT NULL AND rag_b.\"CanRead\" = TRUE AND (rag_b.\"ExpiresAt\" IS NULL OR rag_b.\"ExpiresAt\" > NOW()) AND (rag_b.\"PrincipalType\" = ''Public'' OR (rag_b.\"PrincipalType\" = ''Everyone'' AND EXISTS (SELECT 1 FROM \"__mj\".\"User\" AS eu WHERE eu.\"ID\" = ''{{UserID}}'' AND eu.\"ID\" <> ''273910DF-28F1-45C1-A8F8-6E9AD8E5F008'' AND ''{{IsAnonymous}}'' <> ''1''))))))"},"_meta":{"translatedBy":"record-access-compiler","sourceDialect":"sqlserver","verified":true}}');
GO

-- -----------------------------------------------------------------------------
-- 4. Atomic Backfill-Before-Flip (Closures + PrincipalGroupMember + Grants -> RecordGrant)
-- -----------------------------------------------------------------------------
SET XACT_ABORT ON;
BEGIN TRANSACTION;

-- 4a. Backfill Committees: Committees [Containment] & [Membership] closure via Space.ParentID
DECLARE @CommitteeWalk TABLE (
    AncestorUUID   UNIQUEIDENTIFIER NOT NULL,
    DescendantUUID UNIQUEIDENTIFIER NOT NULL,
    Depth          INT NOT NULL,
    IsCycle        BIT NOT NULL
);

;WITH CommitteeNodes AS (
    SELECT c.[ID], sp.[ParentID]
    FROM [${flyway:defaultSchema}].[Committee] AS c
    INNER JOIN [__mj_BizAppsCollaboration].[Space] AS sp ON sp.[ID] = c.[ID]
),
CWalk AS (
    SELECT n.[ID] AS AncestorUUID, n.[ID] AS DescendantUUID, 0 AS Depth,
           CASE WHEN n.[ParentID] = n.[ID] THEN 1 ELSE 0 END AS IsCycle
    FROM CommitteeNodes AS n
    UNION ALL
    SELECT w.AncestorUUID, ch.[ID], w.Depth + 1,
           CASE WHEN ch.[ID] = w.AncestorUUID THEN 1 ELSE 0 END
    FROM CWalk AS w
    INNER JOIN CommitteeNodes AS ch ON ch.[ParentID] = w.DescendantUUID
    WHERE w.Depth < 33 AND w.IsCycle = 0
)
INSERT INTO @CommitteeWalk (AncestorUUID, DescendantUUID, Depth, IsCycle)
SELECT AncestorUUID, DescendantUUID, Depth, IsCycle
FROM CWalk
OPTION (MAXRECURSION 100);

IF EXISTS (SELECT 1 FROM @CommitteeWalk WHERE IsCycle = 1 OR Depth > 32)
    THROW 50001, N'Hierarchy integrity violation in Committees: Committees backfill: cycle or depth > 32 detected.', 1;

DELETE FROM [${mjSchema}].[RecordHierarchyClosure]
WHERE [EntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE'
  AND [InheritanceScope] IN (N'Containment', N'Membership');

INSERT INTO [${mjSchema}].[RecordHierarchyClosure]
    ([EntityID], [AncestorUUID], [DescendantUUID], [AncestorKey], [DescendantKey], [Depth], [InheritanceScope])
SELECT
    'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE',
    w.AncestorUUID, w.DescendantUUID,
    LOWER(CONVERT(NVARCHAR(36), w.AncestorUUID)),
    LOWER(CONVERT(NVARCHAR(36), w.DescendantUUID)),
    w.Depth, sc.[ScopeName]
FROM @CommitteeWalk AS w
CROSS JOIN (VALUES (N'Containment'), (N'Membership')) AS sc([ScopeName])
WHERE w.IsCycle = 0 AND w.Depth <= 32;

-- 4b. Backfill Committees: Comments [Containment] closure
DECLARE @CommentWalk TABLE (
    AncestorUUID   UNIQUEIDENTIFIER NOT NULL,
    DescendantUUID UNIQUEIDENTIFIER NOT NULL,
    Depth          INT NOT NULL,
    IsCycle        BIT NOT NULL
);

;WITH CommentWalk AS (
    SELECT c.[ID] AS AncestorUUID, c.[ID] AS DescendantUUID, 0 AS Depth,
           CASE WHEN c.[ParentCommentID] = c.[ID] THEN 1 ELSE 0 END AS IsCycle
    FROM [${flyway:defaultSchema}].[Comment] AS c
    UNION ALL
    SELECT w.AncestorUUID, ch.[ID], w.Depth + 1,
           CASE WHEN ch.[ID] = w.AncestorUUID THEN 1 ELSE 0 END
    FROM CommentWalk AS w
    INNER JOIN [${flyway:defaultSchema}].[Comment] AS ch ON ch.[ParentCommentID] = w.DescendantUUID
    WHERE w.Depth < 33 AND w.IsCycle = 0
)
INSERT INTO @CommentWalk (AncestorUUID, DescendantUUID, Depth, IsCycle)
SELECT AncestorUUID, DescendantUUID, Depth, IsCycle
FROM CommentWalk
OPTION (MAXRECURSION 100);

IF EXISTS (SELECT 1 FROM @CommentWalk WHERE IsCycle = 1 OR Depth > 32)
    THROW 50001, N'Hierarchy integrity violation in Committees: Comments backfill: cycle or depth > 32 detected.', 1;

DELETE FROM [${mjSchema}].[RecordHierarchyClosure]
WHERE [EntityID] = 'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'
  AND [InheritanceScope] = N'Containment';

INSERT INTO [${mjSchema}].[RecordHierarchyClosure]
    ([EntityID], [AncestorUUID], [DescendantUUID], [AncestorKey], [DescendantKey], [Depth], [InheritanceScope])
SELECT
    'C1CEF804-AA80-47A0-9750-2A4C5227B6DF',
    w.AncestorUUID, w.DescendantUUID,
    LOWER(CONVERT(NVARCHAR(36), w.AncestorUUID)),
    LOWER(CONVERT(NVARCHAR(36), w.DescendantUUID)),
    w.Depth, N'Containment'
FROM @CommentWalk AS w
WHERE w.IsCycle = 0 AND w.Depth <= 32;

-- 4c. Backfill PrincipalGroupMember from active Memberships
DELETE FROM [${mjSchema}].[PrincipalGroupMember]
WHERE [SourceEntityID] = 'F8FADBBE-A323-48FB-8395-3B543729F6E6'
  AND [PrincipalType] = N'Committee';

INSERT INTO [${mjSchema}].[PrincipalGroupMember]
    ([PrincipalType], [PrincipalID], [PrincipalHierarchyEntityID], [PrincipalHierarchyScope],
     [MemberType], [MemberID], [TierLevel], [SourceEntityID], [SourceRecordKey], [IsActive], [ExpiresAt])
SELECT
    u.[PrincipalType], u.[PrincipalID],
    MAX(u.[PrincipalHierarchyEntityID]), MAX(u.[PrincipalHierarchyScope]),
    u.[MemberType], u.[MemberID],
    MIN(u.[TierLevel]),
    u.[SourceEntityID], u.[SourceRecordKey],
    CAST(1 AS BIT), CAST(NULL AS DATETIMEOFFSET(7))
FROM (
    SELECT
        CAST(N'Committee' AS NVARCHAR(50)) AS [PrincipalType],
        m.[TermID] AS [PrincipalID],
        CAST('3648DC35-1DC4-4ED6-A1A6-5D87271A54DB' AS UNIQUEIDENTIFIER) AS [PrincipalHierarchyEntityID],
        CAST(N'Membership' AS NVARCHAR(30)) AS [PrincipalHierarchyScope],
        CAST(N'User' AS NVARCHAR(20)) AS [MemberType],
        p.[LinkedUserID] AS [MemberID],
        CAST(CASE WHEN r.[IsOfficer] = 1 THEN 1 ELSE 2 END AS TINYINT) AS [TierLevel],
        CAST('F8FADBBE-A323-48FB-8395-3B543729F6E6' AS UNIQUEIDENTIFIER) AS [SourceEntityID],
        LOWER(CONVERT(NVARCHAR(36), m.[ID])) AS [SourceRecordKey]
    FROM [${flyway:defaultSchema}].[Membership] AS m
    INNER JOIN [__mj_BizAppsCommon].[Person] AS p ON p.[ID] = m.[PersonID]
    INNER JOIN [${flyway:defaultSchema}].[Role] AS r ON r.[ID] = m.[RoleID]
    WHERE m.[Status] = N'Active'
      AND p.[LinkedUserID] IS NOT NULL
      AND p.[LinkedUserID] <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'

    UNION ALL

    SELECT
        CAST(N'Committee' AS NVARCHAR(50)),
        sp.[ParentID],
        CAST('A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AS UNIQUEIDENTIFIER),
        CAST(N'Membership' AS NVARCHAR(30)),
        CAST(N'User' AS NVARCHAR(20)),
        p.[LinkedUserID],
        CAST(CASE WHEN r.[IsOfficer] = 1 THEN 1 ELSE 2 END AS TINYINT),
        CAST('F8FADBBE-A323-48FB-8395-3B543729F6E6' AS UNIQUEIDENTIFIER),
        LOWER(CONVERT(NVARCHAR(36), m.[ID]))
    FROM [${flyway:defaultSchema}].[Membership] AS m
    INNER JOIN [__mj_BizAppsCommon].[Person] AS p ON p.[ID] = m.[PersonID]
    INNER JOIN [${flyway:defaultSchema}].[Role] AS r ON r.[ID] = m.[RoleID]
    INNER JOIN [__mj_BizAppsCollaboration].[Space] AS sp ON sp.[ID] = m.[TermID]
    WHERE m.[Status] = N'Active'
      AND p.[LinkedUserID] IS NOT NULL
      AND p.[LinkedUserID] <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'
      AND sp.[ParentID] IS NOT NULL
      AND sp.[ParentID] <> m.[TermID]
) AS u
GROUP BY u.[PrincipalType], u.[PrincipalID], u.[MemberType], u.[MemberID], u.[SourceEntityID], u.[SourceRecordKey];

-- 4d. Backfill RecordAccessGrant for Committees & Terms
DELETE FROM [${mjSchema}].[RecordAccessGrant]
WHERE ([SourceEntityID] = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AND [SourceKind] = N'Owner')
   OR ([SourceEntityID] = '87BEDFA6-F149-4AF2-993C-81BD01169584' AND [SourceKind] = N'Owner');

INSERT INTO [${mjSchema}].[RecordAccessGrant]
    ([EntityID], [RecordUUID], [RecordKey], [PrincipalType], [PrincipalID],
     [CanRead], [CanUpdate], [CanDelete], [CanShare],
     [MaxVisibilityTier], [InheritUpHierarchy], [PropagatesToLinked],
     [SourceKind], [SourceEntityID], [SourceRecordKey], [ExpiresAt])
SELECT
    u.[EntityID], u.[RecordUUID], u.[RecordKey], u.[PrincipalType], u.[PrincipalID],
    CAST(MAX(CAST(u.[CanRead] AS TINYINT)) AS BIT),
    CAST(MAX(CAST(u.[CanUpdate] AS TINYINT)) AS BIT),
    CAST(MAX(CAST(u.[CanDelete] AS TINYINT)) AS BIT),
    CAST(MAX(CAST(u.[CanShare] AS TINYINT)) AS BIT),
    CAST(MAX(u.[MaxVisibilityTier]) AS TINYINT),
    CAST(MAX(CAST(u.[InheritUpHierarchy] AS TINYINT)) AS BIT),
    CAST(MAX(CAST(u.[PropagatesToLinked] AS TINYINT)) AS BIT),
    u.[SourceKind], u.[SourceEntityID], u.[SourceRecordKey], MAX(u.[ExpiresAt])
FROM (
    SELECT
        CAST('A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AS UNIQUEIDENTIFIER) AS [EntityID],
        c.[ID] AS [RecordUUID], LOWER(CONVERT(NVARCHAR(36), c.[ID])) AS [RecordKey],
        CAST(N'Committee' AS NVARCHAR(50)) AS [PrincipalType], c.[ID] AS [PrincipalID],
        CAST(1 AS BIT) AS [CanRead], CAST(1 AS BIT) AS [CanUpdate], CAST(0 AS BIT) AS [CanDelete], CAST(0 AS BIT) AS [CanShare],
        CAST(2 AS TINYINT) AS [MaxVisibilityTier], CAST(1 AS BIT) AS [InheritUpHierarchy], CAST(1 AS BIT) AS [PropagatesToLinked],
        CAST(N'Owner' AS NVARCHAR(30)) AS [SourceKind],
        CAST('A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AS UNIQUEIDENTIFIER) AS [SourceEntityID],
        LOWER(CONVERT(NVARCHAR(36), c.[ID])) AS [SourceRecordKey], CAST(NULL AS DATETIMEOFFSET(7)) AS [ExpiresAt]
    FROM [${flyway:defaultSchema}].[Committee] AS c

    UNION ALL

    SELECT
        CAST('A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AS UNIQUEIDENTIFIER),
        c.[ID], LOWER(CONVERT(NVARCHAR(36), c.[ID])),
        CAST(N'Space' AS NVARCHAR(50)), c.[ID],
        CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
        CAST(2 AS TINYINT), CAST(1 AS BIT), CAST(1 AS BIT),
        CAST(N'Owner' AS NVARCHAR(30)),
        CAST('A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AS UNIQUEIDENTIFIER),
        LOWER(CONVERT(NVARCHAR(36), c.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
    FROM [${flyway:defaultSchema}].[Committee] AS c

    UNION ALL

    SELECT
        CAST('3648DC35-1DC4-4ED6-A1A6-5D87271A54DB' AS UNIQUEIDENTIFIER),
        c.[ID], LOWER(CONVERT(NVARCHAR(36), c.[ID])),
        CAST(N'Committee' AS NVARCHAR(50)), c.[ID],
        CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
        CAST(2 AS TINYINT), CAST(1 AS BIT), CAST(1 AS BIT),
        CAST(N'Owner' AS NVARCHAR(30)),
        CAST('A5DA88A1-AA21-4A3F-B1C4-42652FB440CE' AS UNIQUEIDENTIFIER),
        LOWER(CONVERT(NVARCHAR(36), c.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
    FROM [${flyway:defaultSchema}].[Committee] AS c

    UNION ALL

    SELECT
        CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
        t.[ID], LOWER(CONVERT(NVARCHAR(36), t.[ID])),
        CAST(N'Committee' AS NVARCHAR(50)), t.[ID],
        CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
        CAST(2 AS TINYINT), CAST(1 AS BIT), CAST(1 AS BIT),
        CAST(N'Owner' AS NVARCHAR(30)),
        CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
        LOWER(CONVERT(NVARCHAR(36), t.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
    FROM [${flyway:defaultSchema}].[Term] AS t

    UNION ALL

    SELECT
        CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
        t.[ID], LOWER(CONVERT(NVARCHAR(36), t.[ID])),
        CAST(N'Space' AS NVARCHAR(50)), t.[ID],
        CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
        CAST(2 AS TINYINT), CAST(1 AS BIT), CAST(1 AS BIT),
        CAST(N'Owner' AS NVARCHAR(30)),
        CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
        LOWER(CONVERT(NVARCHAR(36), t.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
    FROM [${flyway:defaultSchema}].[Term] AS t

    UNION ALL

    SELECT
        CAST('3648DC35-1DC4-4ED6-A1A6-5D87271A54DB' AS UNIQUEIDENTIFIER),
        t.[ID], LOWER(CONVERT(NVARCHAR(36), t.[ID])),
        CAST(N'Committee' AS NVARCHAR(50)), t.[ID],
        CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
        CAST(2 AS TINYINT), CAST(1 AS BIT), CAST(1 AS BIT),
        CAST(N'Owner' AS NVARCHAR(30)),
        CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
        LOWER(CONVERT(NVARCHAR(36), t.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
    FROM [${flyway:defaultSchema}].[Term] AS t

    UNION ALL

    SELECT
        CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
        t.[ID], LOWER(CONVERT(NVARCHAR(36), t.[ID])),
        CAST(N'Committee' AS NVARCHAR(50)), sp.[ParentID],
        CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
        CAST(2 AS TINYINT), CAST(1 AS BIT), CAST(1 AS BIT),
        CAST(N'Owner' AS NVARCHAR(30)),
        CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
        LOWER(CONVERT(NVARCHAR(36), t.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
    FROM [${flyway:defaultSchema}].[Term] AS t
    INNER JOIN [__mj_BizAppsCollaboration].[Space] AS sp ON sp.[ID] = t.[ID]
    WHERE sp.[ParentID] IS NOT NULL AND sp.[ParentID] <> t.[ID]

    UNION ALL

    SELECT
        CAST('3648DC35-1DC4-4ED6-A1A6-5D87271A54DB' AS UNIQUEIDENTIFIER),
        t.[ID], LOWER(CONVERT(NVARCHAR(36), t.[ID])),
        CAST(N'Committee' AS NVARCHAR(50)), sp.[ParentID],
        CAST(1 AS BIT), CAST(1 AS BIT), CAST(0 AS BIT), CAST(0 AS BIT),
        CAST(2 AS TINYINT), CAST(1 AS BIT), CAST(1 AS BIT),
        CAST(N'Owner' AS NVARCHAR(30)),
        CAST('87BEDFA6-F149-4AF2-993C-81BD01169584' AS UNIQUEIDENTIFIER),
        LOWER(CONVERT(NVARCHAR(36), t.[ID])), CAST(NULL AS DATETIMEOFFSET(7))
    FROM [${flyway:defaultSchema}].[Term] AS t
    INNER JOIN [__mj_BizAppsCollaboration].[Space] AS sp ON sp.[ID] = t.[ID]
    WHERE sp.[ParentID] IS NOT NULL AND sp.[ParentID] <> t.[ID]
) AS u
GROUP BY u.[EntityID], u.[RecordUUID], u.[RecordKey], u.[PrincipalType], u.[PrincipalID], u.[SourceKind], u.[SourceEntityID], u.[SourceRecordKey];

-- 4e. Atomic model flip AFTER backfill completes
UPDATE [${mjSchema}].[Entity]
   SET [HasContainmentClosure] = 1
 WHERE [ID] IN (
     'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE',
     'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'
 );

UPDATE [${mjSchema}].[Entity]
   SET [RecordAccessModel] = N'RecordGrant'
 WHERE [ID] IN (
     'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE',
     '87BEDFA6-F149-4AF2-993C-81BD01169584',
     'F8FADBBE-A323-48FB-8395-3B543729F6E6',
     '51239E59-38B2-4229-B664-7374F464CF69',
     'AAAEE71B-D7CF-4628-BED0-59D43256E46A',
     '0EC944F9-F908-4662-87B2-E57077A873FF',
     '272BEFB5-727A-4525-B235-775A56B7ACBB',
     'C1CEF804-AA80-47A0-9750-2A4C5227B6DF'
 );

COMMIT TRANSACTION;
GO
