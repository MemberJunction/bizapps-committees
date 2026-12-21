import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..', '..', '..', '..');
const POLICIES_PATH = join(REPO_ROOT, 'metadata', 'entity-access-policies', '.committees-entity-access-policies.json');
const RLS_PATH = join(REPO_ROOT, 'metadata', 'row-level-security-filters', '.row-level-security-filters.json');
const ENTITIES_PATH = join(REPO_ROOT, 'metadata', 'entities', '.entities.json');
const SYNC_PATH = join(REPO_ROOT, 'metadata', '.mj-sync.json');
const SQL_PATH = join(REPO_ROOT, 'migrations', 'V202612081000__v6.4.x__RecordAccess_Committees_Policies_And_Backfill.sql');
const PG_PATH = join(REPO_ROOT, 'migrations-pg', 'V202612081000__v6.4.x__RecordAccess_Committees_Policies_And_Backfill.pg.sql');

const VALID_UUID = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i;

describe('BizApps Committees — Record Access Slice 6A', () => {
    it('removes all bizapps-collaboration TVF calls from Committees RLS filters and emits Native/Native SQL + PG', () => {
        const allFilters = JSON.parse(readFileSync(RLS_PATH, 'utf8'));
        // No Committees filter may call a Collaboration function Record Access retired, whichever role it serves.
        for (const f of allFilters) {
            assert.match(f.primaryKey.ID, VALID_UUID);
            assert.ok(!/fnCollaboration\w+/.test(f.fields.FilterText), `${f.fields.Name} must not call a retired Collaboration function`);
        }
        // The Data Reach filters are the Record Access ones; the organization-scoped filters (a host's role confined to
        // one organization) read Committees' own tables and are checked by the organization-role tests.
        const filters = allFilters.filter((f) => f.fields.Name.startsWith('Collaboration: Data Reach - '));
        assert.equal(filters.length, 8);

        for (const f of filters) {
            assert.ok(!f.fields.FilterText.includes('fnCollaborationAccess'), `${f.fields.Name} must not reference fnCollaborationAccess`);
            assert.ok(!f.fields.FilterText.includes('fnCollaborationMeetingAccess'), `${f.fields.Name} must not reference fnCollaborationMeetingAccess`);
            assert.ok(f.fields.FilterText.includes('[__mj].[RecordAccessGrant]'));
            assert.ok(f.fields.FilterText.includes('[__mj].[vwUserEffectivePrincipals]'));
            assert.ok(f.fields.FilterText.includes("'{{IsAnonymous}}' <> '1'"));

            const pv = JSON.parse(f.fields.PlatformVariants);
            assert.equal(pv._meta.verified, true);
            assert.ok(!pv.FilterText.postgresql.includes('fnCollaborationAccess'));
            assert.ok(!pv.FilterText.postgresql.includes('fnCollaborationMeetingAccess'));
            assert.ok(pv.FilterText.postgresql.includes('"__mj"."RecordAccessGrant"'));
            assert.ok(pv.FilterText.postgresql.includes('"__mj"."vwUserEffectivePrincipals"'));
            assert.ok(pv.FilterText.postgresql.includes("'{{IsAnonymous}}' <> '1'"));
            assert.ok(pv.FilterText.postgresql.includes('NOW()'));
            assert.ok(!pv.FilterText.postgresql.includes('GETUTCDATE()'));
            assert.ok(!pv.FilterText.postgresql.includes('"__mj_BizApps'), `${f.fields.Name} PG variant must use lowercase schema names`);
        }

        const termsFilter = filters.find((f) => f.primaryKey.ID === 'C0300001-0000-4000-8000-000000000002');
        assert.ok(termsFilter.fields.FilterText.includes('RecordHierarchyClosure'), 'Terms RLS must support parent Committee Containment closure');
        const termsPg = JSON.parse(termsFilter.fields.PlatformVariants).FilterText.postgresql;
        assert.ok(termsPg.includes('__mj_bizappscollaboration."Space"'));
        assert.ok(termsPg.includes('"RecordHierarchyClosure"'));

        const motionsFilter = filters.find((f) => f.primaryKey.ID === 'C0300001-0000-4000-8000-000000000005');
        const motionsPg = JSON.parse(motionsFilter.fields.PlatformVariants).FilterText.postgresql;
        assert.ok(motionsPg.includes('__mj_bizappscommittees."Membership"'));
    });

    it('declares MaintainClosure metadata on Comments.ParentCommentID and valid EntityAccessPolicy metadata', () => {
        const entities = JSON.parse(readFileSync(ENTITIES_PATH, 'utf8'));
        const commentsEntity = entities.find((e) => e.primaryKey.ID.includes('Committees: Comments'));
        assert.ok(commentsEntity, 'Committees: Comments entry must exist');
        const parentField = commentsEntity.relatedEntities['MJ: Entity Fields'].find((ef) =>
            ef.primaryKey.ID.includes('Name=ParentCommentID'),
        );
        assert.ok(parentField, 'ParentCommentID hierarchy field config must exist');
        assert.equal(parentField.fields.Configuration.Hierarchy.MaintainClosure, true);
        assert.equal(parentField.fields.Configuration.Hierarchy.ClosureInheritanceScope, 'Containment');
        assert.equal(parentField.fields.Configuration.Hierarchy.MaxClosureDepth, 32);

        const policies = JSON.parse(readFileSync(POLICIES_PATH, 'utf8'));
        assert.ok(policies.length >= 15);
        for (const p of policies) {
            assert.match(p.primaryKey.ID, VALID_UUID);
            assert.ok(!('ConditionSQL' in p.fields));
            if (p.fields.PolicyKind === 'ParentInherit') {
                assert.ok(typeof p.fields.ParentEntityField === 'string');
                assert.equal(p.fields.PrincipalIDField, undefined);
            } else {
                assert.equal(p.fields.ParentEntityField, undefined);
                assert.ok(typeof p.fields.PrincipalIDField === 'string');
            }
        }

        const syncCfg = JSON.parse(readFileSync(SYNC_PATH, 'utf8'));
        assert.ok(syncCfg.directoryOrder.includes('entity-access-policies'));
    });

    it('maintains dual-DB migration parity (closure triggers, Membership -> PrincipalGroupMember, atomic backfill-before-flip)', () => {
        assert.equal(existsSync(SQL_PATH), true);
        assert.equal(existsSync(PG_PATH), true);

        const sql = readFileSync(SQL_PATH, 'utf8');
        const pg = readFileSync(PG_PATH, 'utf8');

        for (const trig of [
            'trgComment_ParentCommentID_HierarchyClosure',
            'trgCommittee_ProjectEntityAccessPolicy',
            'trgTerm_ProjectEntityAccessPolicy',
            'trgMembership_ProjectPrincipalGroupMember',
        ]) {
            assert.ok(sql.includes(trig), `SQL missing ${trig}`);
            assert.ok(pg.includes(`${trig}_func`), `PG missing ${trig}_func`);
            assert.ok(pg.includes(`${trig}_ins`), `PG missing ${trig}_ins`);
            assert.ok(pg.includes(`${trig}_upd`), `PG missing ${trig}_upd`);
            assert.ok(pg.includes(`${trig}_del`), `PG missing ${trig}_del`);
        }

        // Companion Space.ParentID reparent trigger + ANONYMOUS_USER_ID exclusion
        assert.ok(sql.includes('trgSpace_ParentID_SyncCommitteeRecordAccess'));
        assert.ok(pg.includes('trgSpace_ParentID_SyncCommitteeRecordAccess_func'));
        assert.ok(pg.includes('trgSpace_ParentID_SyncCommitteeRecordAccess_upd'));
        assert.ok(sql.includes("p.[LinkedUserID] <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'"));
        assert.ok(pg.includes(`p."LinkedUserID" <> '273910DF-28F1-45C1-A8F8-6E9AD8E5F008'::uuid`));

        // Lowercase PG schema names + exact split-bake v1 provenance header
        assert.ok(!pg.includes('"__mj_BizApps'), 'PG migration must not use quoted mixed-case schema names');
        assert.ok(pg.includes('__mj_bizappscommittees'));
        assert.ok(pg.includes('__mj_bizappscollaboration'));
        assert.ok(pg.includes('__mj_bizappscommon'));

        const sqlSha = createHash('sha256').update(readFileSync(SQL_PATH)).digest('hex');
        const firstLine = pg.split('\n', 1)[0];
        assert.equal(
            firstLine,
            `-- @mj-pg-provenance: split-bake v1 source=V202612081000__v6.4.x__RecordAccess_Committees_Policies_And_Backfill.sql source-sha256=${sqlSha} mode=baked`,
        );

        assert.ok(!sql.includes('fnCollaborationAccess'));
        assert.ok(!pg.includes('fnCollaborationAccess'));
        assert.ok(sql.includes("WITH EXECUTE AS N'mj_rls_trigger_exec'"));
        assert.ok(pg.includes('OWNER TO mj_rls_bypass'));
        assert.ok(sql.includes('[PrincipalGroupMember]'));
        assert.ok(pg.includes('"PrincipalGroupMember"'));

        // Atomic backfill-before-flip order in BOTH dialects
        const sqlBackfill = sql.indexOf('-- 4d. Backfill RecordAccessGrant');
        const sqlFlip = sql.indexOf("SET [RecordAccessModel] = N'RecordGrant'");
        assert.ok(sqlBackfill > 0 && sqlFlip > sqlBackfill, 'SQL must backfill grants before flipping RecordAccessModel');

        const pgBackfill = pg.indexOf('-- 4d. Backfill RecordAccessGrant');
        const pgFlip = pg.indexOf(`SET "RecordAccessModel" = 'RecordGrant'`);
        assert.ok(pgBackfill > 0 && pgFlip > pgBackfill, 'PG must backfill grants before flipping RecordAccessModel');
    });
});
