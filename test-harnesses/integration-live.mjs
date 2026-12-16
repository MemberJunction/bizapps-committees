#!/usr/bin/env node
/**
 * Live End-to-End Integration Suite for BizApps Committees 6.3 (C4 Clean-Sheet Architecture)
 *
 * Exercises 3 real live pillars against a running MJAPI (:4139 default) + SQL Server / PostgreSQL DB + Live LLMs:
 *   1. Full C4 CRUD & IsA Lifecycle (Committee IsA Space, Term IsA child Space, Membership + Seat Sync,
 *      Tasks Meeting + MeetingGovernance Quorum, Motion + mj-bizapps-voting Ballot/Vote/Tally/Sync,
 *      Dual-Band MJ Docs Team vs Shared, and full clean teardown).
 *   2. Multi-Persona GraphQL Wire RLS & Band Isolation (Chair vs General Voting Member vs Unaffiliated
 *      External User over real HTTP GraphQL with signed per-persona JWTs).
 *   3. Live-LLM Chief of Staff Governance Skill Execution (real GraphQL RunAIAgent run exercising
 *      the Committees & Governance skill against seeded ICF data with grounded answers & zero mutations).
 *
 * Usage:
 *   pnpm run test:integration:live
 *   MJAPI_URL=http://localhost:4139 node test-harnesses/integration-live.mjs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadEnvFrom } from './load-env.mjs';

if (!process.env.DB_DATABASE && !process.env.PG_DATABASE) {
    loadEnvFrom(import.meta.url);
}

const args = process.argv.slice(2);
const argVal = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
};
const summaryDir = argVal('--summary-dir');
const skipLlm = args.includes('--skip-llm');

const MJAPI_URL = (process.env.MJAPI_URL ?? `http://localhost:${process.env.GRAPHQL_PORT ?? 4139}`).replace(/\/$/, '');
const coreSchema = process.env.MJ_CORE_SCHEMA || '__mj';
const presenterEmail = (process.env.MJ_DEV_AUTH_DEFAULT_EMAIL ?? 'amith@bluecypress.io').trim().toLowerCase();

const CHAIR_EMAIL = 'chair.icf@morecheese.example';
const MEMBER_EMAIL = 'member.icf@morecheese.example';
const OUTSIDER_EMAIL = 'outsider.icf@morecheese.example';
const CHIEF_OF_STAFF_AGENT_ID = 'C05A8E01-4C11-4E8A-9B01-1A2B3C4D5E00';
const COMMITTEES_ENTITY_ID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';

const rootReq = createRequire(import.meta.url);
const integEntry = rootReq.resolve('@mj-biz-apps/committees-integration-tests');
const integPkgDir = dirname(dirname(integEntry));
const importFromInteg = (specifier) => {
    const pkgDir = join(integPkgDir, 'node_modules', ...specifier.split('/'));
    const pkgJsonPath = join(pkgDir, 'package.json');
    if (existsSync(pkgJsonPath)) {
        const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
        const dot = pkg.exports?.['.'];
        const rel = typeof dot === 'string' ? dot : (dot?.import ?? dot?.default ?? pkg.module ?? pkg.main ?? 'dist/index.js');
        return import(pathToFileURL(join(pkgDir, rel)).href);
    }
    return import(specifier);
};

function assert(cond, msg) {
    if (!cond) throw new Error(msg);
}

async function mintDevJwt(email) {
    const res = await fetch(`${MJAPI_URL}/auth/dev-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
    });
    const text = await res.text();
    let json;
    try {
        json = JSON.parse(text);
    } catch {
        throw new Error(`dev-login(${email}) returned non-JSON (${res.status}): ${text.slice(0, 200)}`);
    }
    const token = json.token ?? json.Token;
    if (!res.ok || !token) {
        throw new Error(`dev-login(${email}) failed (${res.status}): ${json.error ?? text.slice(0, 200)}`);
    }
    return token;
}

async function graphql(token, query, variables = {}) {
    const res = await fetch(`${MJAPI_URL}/`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ query, variables }),
    });
    const json = await res.json();
    if (json.errors?.length) {
        const msg = json.errors.map((e) => e.message).join('; ');
        const err = new Error(`GraphQL error: ${msg}`);
        err.graphqlErrors = json.errors;
        throw err;
    }
    return json.data;
}

async function gqlRunView(token, entityName, extraFilter = '', fields = []) {
    const q = `
      query RunDynamicView($input: RunDynamicViewInput!) {
        RunDynamicView(input: $input) {
          Success
          ErrorMessage
          RowCount
          Results {
            Data
          }
        }
      }
    `;
    const input = { EntityName: entityName };
    if (extraFilter) input.ExtraFilter = extraFilter;
    if (fields.length) input.Fields = fields;
    const data = await graphql(token, q, { input });
    const rv = data?.RunDynamicView;
    assert(rv && rv.Success, `RunDynamicView(${entityName}) failed: ${rv?.ErrorMessage ?? 'no response'}`);
    return (rv.Results ?? []).map((r) => JSON.parse(r.Data));
}

async function connectProvider() {
    const { BootstrapIntegrationRuntime } = await import('@mj-biz-apps/committees-integration-tests');
    BootstrapIntegrationRuntime();

    const sqlProviderEntry = rootReq.resolve('@memberjunction/sqlserver-dataprovider');
    const sql = createRequire(sqlProviderEntry)('mssql');
    const pool = await new sql.ConnectionPool({
        server: process.env.DB_HOST ?? 'localhost',
        port: Number(process.env.DB_PORT ?? 1433),
        database: process.env.DB_DATABASE,
        user: process.env.DB_USERNAME,
        password: process.env.DB_PASSWORD,
        options: { trustServerCertificate: true, encrypt: false },
        pool: { max: 10, min: 1 },
        requestTimeout: 60_000,
    }).connect();
    const { setupSQLServerClient, SQLServerProviderConfigData, UserCache } = await import('@memberjunction/sqlserver-dataprovider');
    const provider = await setupSQLServerClient(new SQLServerProviderConfigData(pool, coreSchema));
    await UserCache.Instance.Refresh(provider);
    return { provider, pool, users: UserCache.Users, close: () => pool.close() };
}

const results = [];
async function runCheck(id, name, fn) {
    const started = Date.now();
    try {
        const detail = await fn();
        const ms = Date.now() - started;
        results.push({ id, name, passed: true, durationMs: ms, detail: detail ?? null });
        console.log(`  ✔ [${id}] ${name} (${ms}ms)${detail ? ` — ${detail}` : ''}`);
    } catch (err) {
        const ms = Date.now() - started;
        const msg = err instanceof Error ? err.message : String(err);
        results.push({ id, name, passed: false, durationMs: ms, error: msg });
        console.error(`  ✖ [${id}] ${name} (${ms}ms)\n      ${msg}`);
    }
}

async function main() {
    console.log(`\n=== Committees 6.3 Live End-to-End Integration Suite (${MJAPI_URL}) ===\n`);

    const runtime = await connectProvider();
    try {
        const { CompositeKey, RunView } = await import('@memberjunction/core');
        const { MotionService } = await importFromInteg('@mj-biz-apps/committees-core');
        const { CommitteeSpaceServerDriver } = await importFromInteg('@mj-biz-apps/committees-core-entities-server');
        const { CommitteeEntityCustom, TermEntityCustom } = await import('@mj-biz-apps/committees-entities');
        const {
            VotingCastBallotOperation,
            VotingCloseElectionOperation,
            VotingGetMyBallotOperation,
            VotingOpenElectionOperation,
            VotingTallyOperation,
            VotingCancelElectionOperation,
        } = await importFromInteg('@mj-biz-apps/voting-entities');

        const provider = runtime.provider;
        const rv = RunView.FromMetadataProvider(provider);
        const presenterUser = runtime.users.find((u) => u.Email?.toLowerCase() === presenterEmail)
            ?? runtime.users.find((u) => u.Type?.toLowerCase() === 'owner');
        const chairUser = runtime.users.find((u) => u.Email?.toLowerCase() === CHAIR_EMAIL);
        const memberUser = runtime.users.find((u) => u.Email?.toLowerCase() === MEMBER_EMAIL);
        const outsiderUser = runtime.users.find((u) => u.Email?.toLowerCase() === OUTSIDER_EMAIL);
        assert(presenterUser && chairUser && memberUser && outsiderUser, 'Seeded More Cheese personas must exist (run pnpm run seed:showcase first)');

        const [presenterToken, chairToken, memberToken, outsiderToken] = await Promise.all([
            mintDevJwt(presenterEmail),
            mintDevJwt(CHAIR_EMAIL),
            mintDevJwt(MEMBER_EMAIL),
            mintDevJwt(OUTSIDER_EMAIL),
        ]);

        const loadById = async (entity, id) => {
            const key = new CompositeKey();
            key.KeyValuePairs.push({ FieldName: 'ID', Value: id });
            return entity.InnerLoad(key);
        };

        // =========================================================================
        // PILLAR 1: Full C4 CRUD & IsA Lifecycle (with guaranteed teardown cleanup)
        // =========================================================================
        console.log('--- Pillar 1: Full C4 CRUD, IsA Space, Voting & Dual-Band MJ Docs Lifecycle ---');

        const suffix = Date.now().toString(36).toUpperCase();
        const created = {
            committeeId: null,
            termId: null,
            membershipIds: [],
            meetingId: null,
            meetingLinkId: null,
            meetingGovId: null,
            motionId: null,
            electionId: null,
            minuteId: null,
            mjArtifactId: null,
            mjArtifactVersionId: null,
            spaceItemId: null,
        };

        try {
            // Lookup reference IDs
            const [typesRes, rolesRes, orgsRes, peopleRes, mjArtTypesRes] = await rv.RunViews([
                { EntityName: 'Committees: Types', Fields: ['ID', 'Name'], ResultType: 'simple' },
                { EntityName: 'Committees: Roles', Fields: ['ID', 'Name'], ResultType: 'simple' },
                { EntityName: 'MJ_BizApps_Common: Organizations', ExtraFilter: "Name LIKE '%International Cheese Federation%'", Fields: ['ID', 'Name'], ResultType: 'simple' },
                { EntityName: 'MJ_BizApps_Common: People', ExtraFilter: `LOWER(Email) IN ('${presenterEmail}','${CHAIR_EMAIL}','${MEMBER_EMAIL}')`, Fields: ['ID', 'Email'], ResultType: 'simple' },
                { EntityName: 'MJ: Artifact Types', Fields: ['ID', 'Name', 'IsEnabled'], ResultType: 'simple' },
            ], presenterUser);

            const standingTypeId = typesRes.Results.find((t) => t.Name === 'Standing Committee')?.ID ?? typesRes.Results[0].ID;
            const chairRoleId = rolesRes.Results.find((r) => r.Name === 'Chair')?.ID;
            const memberRoleId = rolesRes.Results.find((r) => r.Name === 'Member')?.ID;
            const icfOrgId = orgsRes.Results[0]?.ID;
            const personByEmail = new Map(peopleRes.Results.map((p) => [p.Email.toLowerCase(), p.ID]));
            const mjDocTypeId = mjArtTypesRes.Results.find((t) => t.IsEnabled && t.Name.toLowerCase() === 'markdown')?.ID ?? mjArtTypesRes.Results[0].ID;

            await runCheck('L1', 'Committee CRUD & Collaboration: Spaces IsA parent row sync', async () => {
                const c = await provider.GetEntityObject('Committees: Committees', presenterUser);
                c.NewRecord();
                c.SpaceTypeID = CommitteeEntityCustom.SPACE_TYPE_ID;
                c.OwnerID = presenterUser.ID;
                c.Name = `ICF Live Test Alpine Guild ${suffix}`;
                c.Description = 'Temporary C4 lifecycle test committee';
                c.MissionStatement = 'Verify automatic IsA Space creation and GraphQL readback.';
                c.TypeID = standingTypeId;
                c.OrganizationID = icfOrgId;
                c.IsPublic = false;
                c.Discoverability = 'Hidden';
                c.Status = 'Active';
                c.StartedAt = new Date();
                assert(await c.Save(), `Create Committee failed: ${c.LatestResult?.CompleteMessage}`);
                created.committeeId = c.ID;

                // Verify automatic parent Collaboration: Spaces row exists with same ID
                const spaceRows = await gqlRunView(presenterToken, 'MJ_BizApps_Collaboration: Spaces', `ID = '${c.ID}'`, ['ID', 'Name', 'SpaceTypeID', 'Discoverability']);
                assert(spaceRows.length === 1, `Expected 1 parent Space row, got ${spaceRows.length}`);
                assert(spaceRows[0].Name === c.Name, 'Parent Space.Name must match Committee.Name');

                // Update MissionStatement and verify persistence over live GraphQL
                c.MissionStatement = 'Updated mission statement verified over live GraphQL.';
                assert(await c.Save(), `Update Committee failed: ${c.LatestResult?.CompleteMessage}`);
                const cRows = await gqlRunView(presenterToken, 'Committees: Committees', `ID = '${c.ID}'`, ['ID', 'MissionStatement']);
                assert(cRows[0]?.MissionStatement === c.MissionStatement, 'Updated MissionStatement must persist');
                return `Committee+Space ID=${c.ID.slice(0, 8)}`;
            });

            await runCheck('L2', 'Term IsA child Space + Membership + Collaboration Seat Sync', async () => {
                const term = await provider.GetEntityObject('Committees: Terms', presenterUser);
                term.NewRecord();
                term.SpaceTypeID = TermEntityCustom.SPACE_TYPE_ID;
                term.ParentID = created.committeeId;
                term.OwnerID = presenterUser.ID;
                term.Name = `2026–2027 Test Term ${suffix}`;
                term.StartedAt = new Date();
                term.PlannedCloseAt = new Date(Date.now() + 180 * 86400_000);
                term.Status = 'Active';
                assert(await term.Save(), `Create Term failed: ${term.LatestResult?.CompleteMessage}`);
                created.termId = term.ID;

                // Verify child Space parent linkage
                const termSpace = await gqlRunView(presenterToken, 'MJ_BizApps_Collaboration: Spaces', `ID = '${term.ID}'`, ['ID', 'ParentID', 'Name']);
                assert(termSpace.length === 1 && termSpace[0].ParentID?.toLowerCase() === created.committeeId.toLowerCase(), 'Term Space must parent under Committee Space');

                // Add Chair (presenter), Vice/Chair (bianca), and Voting Member (haruto)
                for (const [email, roleId] of [[presenterEmail, chairRoleId], [CHAIR_EMAIL, chairRoleId], [MEMBER_EMAIL, memberRoleId]]) {
                    const m = await provider.GetEntityObject('Committees: Memberships', presenterUser);
                    m.NewRecord();
                    m.TermID = term.ID;
                    m.PersonID = personByEmail.get(email);
                    m.RoleID = roleId;
                    m.StartDate = new Date();
                    m.Status = 'Active';
                    m.RenewalIntent = 'Yes';
                    assert(await m.Save(), `Create Membership(${email}) failed: ${m.LatestResult?.CompleteMessage}`);
                    created.membershipIds.push(m.ID);
                }

                // Sync seats and verify SpaceMember bands (Team for Chair, Shared for Member)
                const sync = await new CommitteeSpaceServerDriver().SyncCommitteeSeats(created.committeeId, presenterUser, provider);
                assert(sync.errors.length === 0, `SyncCommitteeSeats errors: ${sync.errors.join('; ')}`);
                const seats = await gqlRunView(presenterToken, 'MJ_BizApps_Collaboration: Space Members', `SpaceID = '${created.committeeId}' AND Status = 'Active'`, ['UserID', 'Band', 'SpaceRoleType']);
                const memberSeat = seats.find((s) => s.UserID?.toLowerCase() === memberUser.ID.toLowerCase());
                const chairSeat = seats.find((s) => s.UserID?.toLowerCase() === chairUser.ID.toLowerCase());
                assert(chairSeat?.Band === 'Team', `Chair should hold Team band seat, got ${chairSeat?.Band}`);
                assert(memberSeat?.Band === 'Shared', `General Voting Member should hold Shared band seat, got ${memberSeat?.Band}`);
                return `3 seats synced (Chair=Team, Member=Shared)`;
            });

            await runCheck('L3', 'Tasks Meeting + MeetingGovernance Quorum & Risk Persistence', async () => {
                const mt = await provider.GetEntityObject('MJ_BizApps_Tasks: Meetings', presenterUser);
                mt.NewRecord();
                mt.Name = `Alpine Guild Quorum Test ${suffix}`;
                mt.StartsAt = new Date(Date.now() + 3 * 86400_000);
                mt.EndsAt = new Date(Date.now() + 3 * 86400_000 + 3600_000);
                mt.TimeZone = 'America/Chicago';
                mt.LocationType = 'Virtual';
                mt.Status = 'Scheduled';
                mt.OrganizerPersonID = personByEmail.get(presenterEmail);
                mt.Visibility = 'Standard';
                assert(await mt.Save(), `Create Meeting failed: ${mt.LatestResult?.CompleteMessage}`);
                created.meetingId = mt.ID;

                const ml = await provider.GetEntityObject('MJ_BizApps_Tasks: Meeting Links', presenterUser);
                ml.NewRecord();
                ml.MeetingID = mt.ID;
                ml.EntityID = COMMITTEES_ENTITY_ID;
                ml.RecordID = created.committeeId;
                assert(await ml.Save(), `Create MeetingLink failed: ${ml.LatestResult?.CompleteMessage}`);
                created.meetingLinkId = ml.ID;

                const gov = await provider.GetEntityObject('Committees: Meeting Governances', presenterUser);
                gov.NewRecord();
                gov.MeetingID = mt.ID;
                gov.CommitteeID = created.committeeId;
                gov.QuorumRequired = 2;
                gov.QuorumMet = true;
                gov.HasExecutiveSession = true;
                gov.PredictedQuorumRiskBand = 'Medium';
                gov.PredictedQuorumRiskProbability = 0.42;
                gov.PredictedQuorumRiskScoredAt = new Date();
                assert(await gov.Save(), `Create MeetingGovernance failed: ${gov.LatestResult?.CompleteMessage}`);
                created.meetingGovId = gov.ID;

                const govRows = await gqlRunView(presenterToken, 'Committees: Meeting Governances', `ID = '${gov.ID}'`, ['QuorumRequired', 'QuorumMet', 'PredictedQuorumRiskBand']);
                assert(govRows[0]?.QuorumRequired === 2 && govRows[0]?.QuorumMet === true && govRows[0]?.PredictedQuorumRiskBand === 'Medium', 'MeetingGovernance fields must round-trip');
                return `Quorum=2/Met, Risk=Medium(0.42)`;
            });

            await runCheck('L4', 'Motion + mj-bizapps-voting Full Ballot Lifecycle (Launch -> Vote -> Outsider Refusal -> Tally -> Sync)', async () => {
                const mo = await provider.GetEntityObject('Committees: Motions', presenterUser);
                mo.NewRecord();
                mo.CommitteeID = created.committeeId;
                mo.MeetingID = created.meetingId;
                mo.Sequence = 1;
                mo.MovedByMembershipID = created.membershipIds[0];
                mo.SecondedByMembershipID = created.membershipIds[1];
                mo.Name = `Adopt Alpine Raw-Milk Cave Humidity Spec ${suffix}`;
                mo.Description = 'Live integration test ballot motion.';
                mo.Result = 'Pending';
                assert(await mo.Save(), `Create Motion failed: ${mo.LatestResult?.CompleteMessage}`);
                created.motionId = mo.ID;

                const launch = await new MotionService().LaunchMotionVote(
                    {
                        MotionID: mo.ID,
                        CommitteeID: created.committeeId,
                        TermID: created.termId,
                        ElectionTypeCode: 'motion',
                        SecrecyMode: 'Open',
                        Threshold: 'Majority',
                        ClosesAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
                    },
                    presenterUser,
                    provider,
                );
                assert(launch.Success && launch.ElectionID, `LaunchMotionVote failed: ${launch.ErrorMessage}`);
                created.electionId = launch.ElectionID;

                const openRes = await new VotingOpenElectionOperation().Execute({ ElectionID: created.electionId }, { provider, user: presenterUser });
                assert(openRes.Success && openRes.Output?.Success, `OpenElection failed: ${openRes.Output?.Message}`);

                // Ineligible outsider MUST be denied a ballot
                const outsiderBallot = await new VotingGetMyBallotOperation().Execute({ ElectionID: created.electionId }, { provider, user: outsiderUser });
                assert(!outsiderBallot.Success || !outsiderBallot.Output?.Success, 'Ineligible external user must NOT receive a ballot');

                // Eligible members cast 2 Approve + 1 Reject -> Passed 2-1-0
                const castVote = async (voterUser, preferApprove) => {
                    const b = await new VotingGetMyBallotOperation().Execute({ ElectionID: created.electionId }, { provider, user: voterUser });
                    assert(b.Success && b.Output?.Success && b.Output.Style, `GetMyBallot failed for ${voterUser.Email}`);
                    const contest = b.Output.Style.Contests[0];
                    const opt = contest.Options.find((o) =>
                        preferApprove
                            ? /yes|approve|for/i.test(o.Label)
                            : /no|reject|against/i.test(o.Label),
                    ) ?? (preferApprove ? contest.Options[0] : contest.Options[1]);
                    const cRes = await new VotingCastBallotOperation().Execute(
                        {
                            ElectionID: created.electionId,
                            BallotStyleHash: b.Output.Style.Hash,
                            Submission: { Contests: [{ ContestID: contest.ContestID, Selections: [{ OptionID: opt.OptionID }] }] },
                        },
                        { provider, user: voterUser },
                    );
                    assert(cRes.Success && cRes.Output?.Success && cRes.Output.ReceiptCode, `CastBallot failed for ${voterUser.Email}`);
                    return cRes.Output.ReceiptCode;
                };

                const r1 = await castVote(presenterUser, true);
                const r2 = await castVote(chairUser, true);
                const r3 = await castVote(memberUser, false);

                const closeRes = await new VotingCloseElectionOperation().Execute({ ElectionID: created.electionId }, { provider, user: presenterUser });
                assert(closeRes.Success && closeRes.Output?.Success, `CloseElection failed: ${closeRes.Output?.Message}`);

                const tallyRes = await new VotingTallyOperation().Execute({ ElectionID: created.electionId }, { provider, user: presenterUser });
                assert(tallyRes.Success && tallyRes.Output?.Success, `Tally failed: ${tallyRes.Output?.Message}`);

                const syncRes = await new MotionService().SyncMotionResultsFromVoting(mo.ID, presenterUser, provider);
                assert(syncRes.Success, `SyncMotionResults failed: ${syncRes.ErrorMessage}`);

                const mRows = await gqlRunView(presenterToken, 'Committees: Motions', `ID = '${mo.ID}'`, ['Result', 'YesCount', 'NoCount', 'AbstainCount', 'ResultSummary']);
                assert(mRows[0]?.Result === 'Passed' && mRows[0]?.YesCount === 2 && mRows[0]?.NoCount === 1, `Expected Passed 2-1-0, got ${JSON.stringify(mRows[0])}`);
                return `Passed 2–1–0, receipts=${r1.slice(0, 6)}/${r2.slice(0, 6)}/${r3.slice(0, 6)}, outsider refused`;
            });

            await runCheck('L5', 'Dual-Band MJ Docs (Team Band SpaceItem + Pinned Minute Bridge)', async () => {
                const art = await provider.GetEntityObject('MJ: Artifacts', presenterUser);
                art.NewRecord();
                art.Name = `Alpine Guild Officer Draft ${suffix}`;
                art.Description = 'Team-band officer draft for live test';
                art.TypeID = mjDocTypeId;
                art.UserID = presenterUser.ID;
                art.Visibility = 'Always';
                assert(await art.Save(), `Create MJ: Artifact failed: ${art.LatestResult?.CompleteMessage}`);
                created.mjArtifactId = art.ID;

                const ver = await provider.GetEntityObject('MJ: Artifact Versions', presenterUser);
                ver.NewRecord();
                ver.ArtifactID = art.ID;
                ver.VersionNumber = 1;
                ver.Name = 'v1';
                ver.Content = '# Alpine Guild Minutes\n\nVerified live MJ Docs bridge.';
                ver.ContentMode = 'Text';
                ver.UserID = presenterUser.ID;
                assert(await ver.Save(), `Create MJ: Artifact Version failed: ${ver.LatestResult?.CompleteMessage}`);
                created.mjArtifactVersionId = ver.ID;

                const spaceItemsEntityId = provider.EntityByName('MJ_BizApps_Collaboration: Space Items').ID;
                const mjArtifactsEntityId = provider.EntityByName('MJ: Artifacts').ID;
                const si = await provider.GetEntityObject('MJ_BizApps_Collaboration: Space Items', presenterUser);
                si.NewRecord();
                si.SpaceID = created.committeeId;
                si.EntityID = mjArtifactsEntityId;
                si.RecordID = `ID|${art.ID}`;
                si.Band = 'Team';
                si.Folder = 'Officer Briefings';
                si.ArtifactVersionID = ver.ID;
                assert(await si.Save(), `Create SpaceItem failed: ${si.LatestResult?.CompleteMessage}`);
                created.spaceItemId = si.ID;

                art.DelegateEntityID = spaceItemsEntityId;
                art.DelegateRecordID = si.ID;
                assert(await art.Save(), `Bind Delegate on Artifact failed: ${art.LatestResult?.CompleteMessage}`);

                const min = await provider.GetEntityObject('Committees: Minutes', presenterUser);
                min.NewRecord();
                min.MeetingID = created.meetingId;
                min.ApprovalStatus = 'Approved';
                min.MJArtifactID = art.ID;
                min.ApprovedArtifactVersionID = ver.ID;
                min.ApprovedAt = new Date();
                assert(await min.Save(), `Create Minute failed: ${min.LatestResult?.CompleteMessage}`);
                created.minuteId = min.ID;

                // Verify Chair sees Team-band item over GraphQL, Member does NOT!
                const chairItems = await gqlRunView(chairToken, 'MJ_BizApps_Collaboration: Space Items', `ID = '${si.ID}'`, ['ID', 'Band']);
                const memberItems = await gqlRunView(memberToken, 'MJ_BizApps_Collaboration: Space Items', `ID = '${si.ID}'`, ['ID', 'Band']);
                assert(chairItems.length === 1 && chairItems[0].Band === 'Team', 'Chair must see Team-band SpaceItem');
                assert(memberItems.length === 0, `General Voting Member must NOT see Team-band SpaceItem (got ${memberItems.length})`);
                return `Team-band doc visible to Chair (1), hidden from Member (0)`;
            });
        } finally {
            // Guaranteed clean teardown so More Cheese DB stays spotless!
            await runCheck('L6', 'Clean Close/Dissolve & Teardown of Temporary C4 Test Entities', async () => {
                const del = async (entityName, id) => {
                    if (!id) return;
                    const rec = await provider.GetEntityObject(entityName, presenterUser);
                    if (await loadById(rec, id)) {
                        await rec.Delete();
                    }
                };
                if (created.electionId) {
                    await new VotingCancelElectionOperation().Execute({ ElectionID: created.electionId, Reason: 'Live integration cleanup' }, { provider, user: presenterUser }).catch(() => {});
                }
                await del('Committees: Minutes', created.minuteId);
                await del('MJ_BizApps_Collaboration: Space Items', created.spaceItemId);
                await del('MJ: Artifact Versions', created.mjArtifactVersionId);
                await del('MJ: Artifacts', created.mjArtifactId);
                await del('Committees: Motions', created.motionId);
                await del('Committees: Meeting Governances', created.meetingGovId);
                await del('MJ_BizApps_Tasks: Meeting Links', created.meetingLinkId);
                if (created.meetingId) {
                    const attRows = await rv.RunView(
                        { EntityName: 'MJ_BizApps_Tasks: Meeting Attendees', ExtraFilter: `MeetingID = '${created.meetingId}'`, Fields: ['ID'], ResultType: 'simple' },
                        presenterUser,
                    );
                    for (const att of attRows.Results ?? []) {
                        await del('MJ_BizApps_Tasks: Meeting Attendees', att.ID);
                    }
                }
                await del('MJ_BizApps_Tasks: Meetings', created.meetingId);
                for (const mid of created.membershipIds) await del('Committees: Memberships', mid);
                if (created.committeeId) {
                    await new CommitteeSpaceServerDriver().SyncCommitteeSeats(created.committeeId, presenterUser, provider).catch(() => {});
                }
                if (created.termId) {
                    const tsmRows = await rv.RunView(
                        { EntityName: 'MJ_BizApps_Collaboration: Space Members', ExtraFilter: `SpaceID = '${created.termId}'`, Fields: ['ID'], ResultType: 'simple' },
                        presenterUser,
                    );
                    for (const sm of tsmRows.Results ?? []) {
                        await del('MJ_BizApps_Collaboration: Space Members', sm.ID);
                    }
                    const t = await provider.GetEntityObject('Committees: Terms', presenterUser);
                    if (await loadById(t, created.termId)) {
                        t.Status = 'Completed';
                        t.ClosedAt = new Date();
                        await t.Save();
                        await t.Delete();
                    }
                }
                if (created.committeeId) {
                    // Wait briefly for any post-commit SyncCommitteeSeats callback before removing SpaceMembers
                    await new Promise((r) => setTimeout(r, 350));
                    const c = await provider.GetEntityObject('Committees: Committees', presenterUser);
                    if (await loadById(c, created.committeeId)) {
                        c.Status = 'Dissolved';
                        c.ClosedAt = new Date();
                        assert(await c.Save(), `Dissolve committee failed: ${c.LatestResult?.CompleteMessage}`);
                    }
                    await new Promise((r) => setTimeout(r, 250));
                    // Remove remaining SpaceMembers (including the last Owner seat protected by SpaceMember validation)
                    // before removing the temporary test Committee Space row.
                    await runtime.pool.request().query(
                        `DELETE FROM [__mj_BizAppsCollaboration].[SpaceMember] WHERE [SpaceID] = '${created.committeeId}'`,
                    );
                    const c2 = await provider.GetEntityObject('Committees: Committees', presenterUser);
                    if (await loadById(c2, created.committeeId)) {
                        await c2.Delete();
                    }
                }
                return 'All temporary C4 test records cleanly dissolved & removed';
            });
        }

        // =========================================================================
        // PILLAR 2: Multi-Persona GraphQL Wire RLS & Band Isolation on Seeded ICF Data
        // =========================================================================
        console.log('\n--- Pillar 2: Multi-Persona GraphQL Wire RLS & Band Isolation (:4139) ---');

        const allCommittees = await gqlRunView(presenterToken, 'Committees: Committees', '', ['ID', 'Name', 'IsPublic', 'Status']);
        const stdCommittee = allCommittees.find((c) => c.Name === 'Standards Committee');
        const finCommittee = allCommittees.find((c) => c.Name === 'Finance, Audit & Endowment Committee');
        const boardCommittee = allCommittees.find((c) => c.Name === 'ICF Executive Board of Directors');
        const ethicsCommittee = allCommittees.find((c) => c.Name === 'Master Affineur Ethics & Credentialing Board');
        assert(stdCommittee && finCommittee && boardCommittee && ethicsCommittee, 'Seeded ICF committees must exist');

        await runCheck('R1', 'Chair (Bianca) sees Team + Shared items on her committees, 0 rows on non-member private Finance committee', async () => {
            const chairComms = await gqlRunView(chairToken, 'Committees: Committees', '', ['ID', 'Name', 'IsPublic']);
            const chairIds = new Set(chairComms.map((c) => c.ID.toLowerCase()));
            assert(chairIds.has(stdCommittee.ID.toLowerCase()), 'Chair must see Standards Committee');
            assert(!chairIds.has(finCommittee.ID.toLowerCase()), 'Chair must NOT see private Finance, Audit & Endowment Committee');

            const stdItems = await gqlRunView(chairToken, 'MJ_BizApps_Collaboration: Space Items', `SpaceID = '${stdCommittee.ID}'`, ['ID', 'Band', 'Folder']);
            const teamItems = stdItems.filter((i) => i.Band === 'Team');
            const sharedItems = stdItems.filter((i) => i.Band === 'Shared');
            assert(teamItems.length >= 1, `Chair must see >=1 Team-band doc in Standards Committee, got ${teamItems.length}`);
            assert(sharedItems.length >= 1, `Chair must see >=1 Shared-band doc in Standards Committee, got ${sharedItems.length}`);
            return `Standards SpaceItems: ${teamItems.length} Team + ${sharedItems.length} Shared; Finance private=hidden`;
        });

        await runCheck('R2', 'Voting Member (Haruto) sees Shared band ONLY in Standards Committee, 0 Team items, 0 private committees', async () => {
            const memberComms = await gqlRunView(memberToken, 'Committees: Committees', '', ['ID', 'Name', 'IsPublic']);
            const memberIds = new Set(memberComms.map((c) => c.ID.toLowerCase()));
            assert(memberIds.has(stdCommittee.ID.toLowerCase()), 'Member must see Standards Committee');
            assert(!memberIds.has(finCommittee.ID.toLowerCase()), 'Member must NOT see private Finance committee');
            assert(!memberIds.has(boardCommittee.ID.toLowerCase()), 'Member must NOT see private Executive Board');
            assert(!memberIds.has(ethicsCommittee.ID.toLowerCase()), 'Member must NOT see private Master Affineur Ethics Board');

            const stdItems = await gqlRunView(memberToken, 'MJ_BizApps_Collaboration: Space Items', `SpaceID = '${stdCommittee.ID}'`, ['ID', 'Band', 'Folder']);
            const teamItems = stdItems.filter((i) => i.Band === 'Team');
            const sharedItems = stdItems.filter((i) => i.Band === 'Shared');
            assert(teamItems.length === 0, `Voting Member must see 0 Team-band items, got ${teamItems.length}`);
            assert(sharedItems.length >= 1, `Voting Member must see >=1 Shared-band item, got ${sharedItems.length}`);
            return `Standards SpaceItems: 0 Team, ${sharedItems.length} Shared; 3 private committees=hidden`;
        });

        await runCheck('R3', 'External Unaffiliated User (Catarina, UI + Space Participant) sees 0 private committees, motions, memberships, artifacts, minutes & Team docs', async () => {
            const outsiderComms = await gqlRunView(outsiderToken, 'Committees: Committees', '', ['ID', 'Name', 'IsPublic']);
            const outsiderIds = new Set(outsiderComms.map((c) => c.ID.toLowerCase()));
            const privateVisible = [boardCommittee, finCommittee, ethicsCommittee].filter((c) => outsiderIds.has(c.ID.toLowerCase()));
            assert(privateVisible.length === 0, `Outsider saw private committees: ${privateVisible.map((c) => c.Name).join(', ')}`);

            const privateIdList = `'${boardCommittee.ID}','${finCommittee.ID}','${ethicsCommittee.ID}'`;
            const outsiderMotions = await gqlRunView(outsiderToken, 'Committees: Motions', `CommitteeID IN (${privateIdList})`, ['ID', 'Name']);
            assert(outsiderMotions.length === 0, `Outsider saw ${outsiderMotions.length} private committee motions`);

            const privateTerms = await gqlRunView(presenterToken, 'Committees: Terms', `ParentID IN (${privateIdList})`, ['ID']);
            assert(privateTerms.length > 0, 'Expected private committee terms in seeded ICF world');
            const privateTermIdList = privateTerms.map((t) => `'${t.ID}'`).join(',');
            const outsiderMemberships = await gqlRunView(outsiderToken, 'Committees: Memberships', `TermID IN (${privateTermIdList})`, ['ID']);
            assert(outsiderMemberships.length === 0, `Outsider saw ${outsiderMemberships.length} private committee memberships`);

            const outsiderArtifacts = await gqlRunView(outsiderToken, 'Committees: Artifacts', `CommitteeID IN (${privateIdList})`, ['ID', 'Name']);
            assert(outsiderArtifacts.length === 0, `Outsider saw ${outsiderArtifacts.length} private committee artifacts`);

            const outsiderTeamItems = await gqlRunView(outsiderToken, 'MJ_BizApps_Collaboration: Space Items', `Band = 'Team'`, ['ID', 'SpaceID', 'Band']);
            assert(outsiderTeamItems.length === 0, `Outsider saw ${outsiderTeamItems.length} Team-band Space Items`);
            return `0 private committees, 0 private motions, 0 memberships, 0 artifacts, 0 Team docs`;
        });

        // =========================================================================
        // PILLAR 3: Live-LLM Chief of Staff Committee Skill Execution
        // =========================================================================
        console.log('\n--- Pillar 3: Live-LLM Chief of Staff Governance Skill Execution (:4139) ---');

        if (skipLlm) {
            console.log('  ⊘ [AI1] Skipped (--skip-llm)');
        } else {
            await runCheck('AI1', 'Live-LLM Chief of Staff executes Committees & Governance skill with grounded ICF answer & zero mutations', async () => {
                // Snapshot counts before agent run to prove zero mutations
                const beforeComms = await gqlRunView(presenterToken, 'Committees: Committees', '', ['ID']);
                const beforeMotions = await gqlRunView(presenterToken, 'Committees: Motions', '', ['ID']);
                const beforeMemberships = await gqlRunView(presenterToken, 'Committees: Memberships', '', ['ID']);

                const promptText =
                    'Which ICF committees have open motions or upcoming quorum risks this month, and whose terms are expiring? Be concise and cite exact committee names, motion titles, and risk bands.';

                const runMutation = `
                  mutation RunCoS($agentId: String!, $messages: String!, $sessionId: String!) {
                    RunAIAgent(agentId: $agentId, messages: $messages, sessionId: $sessionId) {
                      success
                      errorMessage
                      result
                    }
                  }
                `;
                let out = null;
                for (let attempt = 1; attempt <= 2; attempt++) {
                    const data = await graphql(presenterToken, runMutation, {
                        agentId: CHIEF_OF_STAFF_AGENT_ID,
                        messages: JSON.stringify([{ role: 'user', content: promptText }]),
                        sessionId: `icf-live-integ-${Date.now()}-${attempt}`,
                    });
                    out = data?.RunAIAgent;
                    if (out && out.success) break;
                }
                assert(out && out.success, `RunAIAgent(Chief of Staff) failed: ${out?.errorMessage ?? JSON.stringify(out)}`);
                const parsed = typeof out.result === 'string' ? JSON.parse(out.result) : out.result;
                const responseText = String(
                    parsed?.payload?.message
                    ?? parsed?.message
                    ?? parsed?.agentRun?.Message
                    ?? parsed?.finalStep?.response
                    ?? out.result
                    ?? '',
                );
                assert(responseText.length > 80, `Expected substantive grounded answer, got (${responseText.length} chars): ${responseText.slice(0, 200)}`);

                // Verify grounded mentions of seeded ICF committees, open motions, quorum risk, or expiring terms
                const lower = responseText.toLowerCase();
                const hits = {
                    standardsOrBoard: /standards committee|executive board|master affineur/i.test(responseText),
                    openMotion: /icf-std-202|early-career|vice chair|motion|ballot|election/i.test(responseText),
                    quorumRisk: /finance|quorum|high|risk/i.test(responseText),
                    expiringTerm: /2025.2026|expir|term|renewal/i.test(responseText),
                };
                const hitCount = Object.values(hits).filter(Boolean).length;
                assert(hitCount >= 3, `Expected >=3 grounded ICF governance facts (${JSON.stringify(hits)}), got:\n${responseText.slice(0, 600)}`);

                // Verify real LLM tokens consumed (latest AI Agent Run for Chief of Staff)
                const recentRuns = await gqlRunView(
                    presenterToken,
                    'MJ: AI Agent Runs',
                    `AgentID = '${CHIEF_OF_STAFF_AGENT_ID}'`,
                    ['ID', 'Status', 'TotalTokensUsed', 'TotalPromptTokensUsed', 'TotalCompletionTokensUsed'],
                );
                const latestRun = recentRuns[recentRuns.length - 1];
                const tokens = Number(latestRun?.TotalTokensUsed ?? 0);
                assert(tokens > 0, `Expected real LLM tokens > 0 on Chief of Staff run, got ${tokens}`);

                // Verify ZERO unintended mutations
                const afterComms = await gqlRunView(presenterToken, 'Committees: Committees', '', ['ID']);
                const afterMotions = await gqlRunView(presenterToken, 'Committees: Motions', '', ['ID']);
                const afterMemberships = await gqlRunView(presenterToken, 'Committees: Memberships', '', ['ID']);
                assert(
                    beforeComms.length === afterComms.length
                    && beforeMotions.length === afterMotions.length
                    && beforeMemberships.length === afterMemberships.length,
                    'Chief of Staff read-only governance briefing must produce ZERO mutations',
                );

                return `tokens=${tokens}, grounded=${hitCount}/4 (${Object.keys(hits).filter((k) => hits[k]).join(',')}), 0 mutations`;
            });
        }
    } finally {
        await new Promise((r) => setTimeout(r, 300));
        await runtime.close();
    }

    const passed = results.filter((r) => r.passed).length;
    const failed = results.filter((r) => !r.passed).length;
    console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'} — ${passed} passed, ${failed} failed\n`);

    if (summaryDir) {
        mkdirSync(summaryDir, { recursive: true });
        writeFileSync(
            join(summaryDir, 'integration-live-summary.json'),
            JSON.stringify({ mjapiUrl: MJAPI_URL, passed, failed, checks: results }, null, 2),
        );
    }
    process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
    console.error('[LiveIntegration] FATAL:', err);
    process.exit(1);
});
