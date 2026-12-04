/**
 * voting-motion-ballots — C4 integration checks verifying BizApps Voting lifecycle for Motions:
 * - VM1: CreateMotionVoteAction -> Voting.CreateElection (anchors, entity-query EligibilitySource,
 *        SecrecyMode) + Motion.VotingElectionID persistence; excludes non-voting roles.
 * - VM2: Open-election close/dissolve refusal on CommitteeSpaceServerDriver & TermSpaceServerDriver.
 * - VM3: Full Voting lifecycle (OpenElection -> GetMyBallot -> CastBallot as eligible members,
 *        ineligible outsider refusal -> CloseElection -> Tally).
 * - VM4: SyncMotionResultsAction -> Voting.GetResults syncs Result, YesCount, NoCount, AbstainCount,
 *        and ResultSummary onto Committees: Motions.
 * - VM5: Secrecy & roll-call isolation (Open secrecy exposes attributed roll call via GetMotionRollCall;
 *        Confidential/Secret keeps ballot choices sealed; LinkedEntityRecordID user-link works).
 */
import { type ActionParam } from '@memberjunction/actions-base';
import {
    Assert,
    IntegrationCheckRegistry,
    type IntegrationCheckContext,
    type NamedCheck,
} from '@memberjunction/testing-integration/registry';
import { MotionService } from '@mj-biz-apps/committees-core';
import type {
    mjBizAppsCommitteesCommitteeEntity,
    mjBizAppsCommitteesMotionEntity,
    mjBizAppsCommitteesTermEntity,
} from '@mj-biz-apps/committees-entities';
import {
    VotingCancelElectionOperation,
    VotingCastBallotOperation,
    VotingCloseElectionOperation,
    VotingGetMyBallotOperation,
    VotingGetRollCallOperation,
    VotingOpenElectionOperation,
    VotingTallyOperation,
} from '@mj-biz-apps/voting-entities';
import {
    DeleteRow,
    E_COMMITTEE,
    E_MEMBERSHIP,
    E_MOTION,
    E_PERSON,
    E_TERM,
    E_USER,
    E_VOTING_ELECTION,
    E_VOTING_ELIGIBLE_VOTER,
    FindRows,
    GetTypedEntity,
    LoadById,
    PersonaUser,
    ProviderOf,
    RequireSave,
    RunRegisteredAction,
    UpcomingWeekday,
    WORLD_MARK,
} from '../fixture.js';
import { LoadWorld, WorldUserEmail } from '../world/load-world.js';
import { World } from '../world/world.js';

interface CreatedMotionAndElection {
    motionId: string;
    electionId: string | null;
}

async function createTempMotion(
    ctx: IntegrationCheckContext,
    committeeId: string,
    movedByMembershipId: string,
    secondedByMembershipId: string,
    name: string,
): Promise<string> {
    const motion = await GetTypedEntity<mjBizAppsCommitteesMotionEntity>(ctx, E_MOTION);
    motion.NewRecord();
    motion.CommitteeID = committeeId;
    motion.MeetingID = null;
    motion.Sequence = 50;
    motion.MovedByMembershipID = movedByMembershipId;
    motion.SecondedByMembershipID = secondedByMembershipId;
    motion.Name = `${WORLD_MARK}:VM ${name}`;
    motion.Description = 'Temporary motion created by voting-motion-ballots integration checks.';
    motion.Result = 'Pending';
    await RequireSave(motion, `temp motion ${name}`);
    return motion.ID;
}

async function cleanupMotionAndElection(
    ctx: IntegrationCheckContext,
    created: CreatedMotionAndElection | null,
): Promise<void> {
    if (!created) return;
    if (created.electionId) {
        await new VotingCancelElectionOperation()
            .Execute(
                { ElectionID: created.electionId, Reason: 'Integration test cleanup' },
                { provider: ProviderOf(ctx), user: ctx.User },
            )
            .catch(() => undefined);
    }
    await DeleteRow(ctx, E_MOTION, created.motionId);
}

async function findActiveSeatId(
    ctx: IntegrationCheckContext,
    personId: string,
    termId: string,
): Promise<string> {
    const [row] = await FindRows<{ ID: string }>(
        ctx,
        E_MEMBERSHIP,
        `PersonID = '${personId}' AND TermID = '${termId}' AND Status = 'Active'`,
        ['ID'],
    );
    Assert(!!row, `Active membership required for person ${personId} in term ${termId}`);
    return row.ID;
}

export const VotingMotionBallotsChecks: NamedCheck[] = [
    {
        Id: 'voting-motion-ballots.VM1',
        Name: 'VM1 — CreateMotionVoteAction creates anchored Voting election with entity-query eligibility excluding non-voting roles',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const priyaSeat = await findActiveSeatId(ctx, world.People.priya, world.Terms.finance);
            const alexSeat = await findActiveSeatId(ctx, world.People.alex, world.Terms.finance);

            let created: CreatedMotionAndElection | null = null;
            try {
                const motionId = await createTempMotion(ctx, world.Committees.finance, priyaSeat, alexSeat, 'VM1 CreateMotionVoteAction');
                created = { motionId, electionId: null };

                const params: ActionParam[] = [
                    { Name: 'MotionID', Type: 'Input', Value: motionId },
                    { Name: 'CommitteeID', Type: 'Input', Value: world.Committees.finance },
                    { Name: 'TermID', Type: 'Input', Value: world.Terms.finance },
                    { Name: 'ElectionTypeCode', Type: 'Input', Value: 'motion' },
                    { Name: 'SecrecyMode', Type: 'Input', Value: 'Confidential' },
                    { Name: 'Threshold', Type: 'Input', Value: 'Majority' },
                    { Name: 'ClosesAt', Type: 'Input', Value: UpcomingWeekday(5, 21, 1).toISOString() },
                ];
                const res = await RunRegisteredAction(ctx, 'Committees.CreateMotionVote', params);
                Assert(res.Success, `CreateMotionVoteAction failed: ${res.Message}`);

                const outElectionId = String(params.find((p) => p.Name === 'ElectionID')?.Value ?? '');
                Assert(outElectionId.length > 0, 'CreateMotionVoteAction outputs ElectionID');
                created.electionId = outElectionId;

                const [motionRow] = await FindRows<{ VotingElectionID: string | null }>(
                    ctx,
                    E_MOTION,
                    `ID = '${motionId}'`,
                    ['VotingElectionID'],
                );
                Assert(
                    motionRow.VotingElectionID?.toLowerCase() === outElectionId.toLowerCase(),
                    'Motion.VotingElectionID persisted in database',
                );

                // Open election so voter roll freezes from entity-query EligibilitySource
                const openRes = await new VotingOpenElectionOperation().Execute(
                    { ElectionID: outElectionId },
                    { provider: ProviderOf(ctx), user: ctx.User },
                );
                Assert(openRes.Success && openRes.Output?.Success, `OpenElection failed: ${openRes.Output?.Message ?? openRes.ErrorMessage}`);

                const voters = await FindRows<{ PersonID: string }>(
                    ctx,
                    E_VOTING_ELIGIBLE_VOTER,
                    `ElectionID = '${outElectionId}'`,
                    ['PersonID'],
                );
                const voterPersonIds = new Set(voters.map((v) => v.PersonID.toLowerCase()));
                Assert(voterPersonIds.has(world.People.priya.toLowerCase()), 'Voting Chair Priya is on voter roll');
                Assert(voterPersonIds.has(world.People.alex.toLowerCase()), 'Voting Member Alex is on voter roll');
                Assert(
                    !voterPersonIds.has(world.People.robin.toLowerCase()),
                    'Non-Voting Member Robin must be excluded from Voting eligibility roll',
                );
            } finally {
                await cleanupMotionAndElection(ctx, created);
            }
        },
    },
    {
        Id: 'voting-motion-ballots.VM2',
        Name: 'VM2 — CommitteeSpaceServerDriver and TermSpaceServerDriver refuse closing/dissolving while a linked election is Open',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();

            // Governance has COM-WORLD's open Confidential election
            const governance = await GetTypedEntity<mjBizAppsCommitteesCommitteeEntity>(ctx, E_COMMITTEE);
            Assert(await LoadById(governance, world.Committees.governance), 'load Governance committee');
            governance.Status = 'Dissolved';
            governance.ClosedAt = new Date();
            const closedGov = await governance.Save();
            Assert(!closedGov, 'Closing/dissolving Governance Committee while an election is Open must be refused');

            const govTerm = await GetTypedEntity<mjBizAppsCommitteesTermEntity>(ctx, E_TERM);
            Assert(await LoadById(govTerm, world.Terms.governance), 'load Governance term');
            govTerm.Status = 'Completed';
            govTerm.ClosedAt = new Date();
            const closedTerm = await govTerm.Save();
            Assert(!closedTerm, 'Completing/closing Governance Term while a linked election is Open must be refused');
        },
    },
    {
        Id: 'voting-motion-ballots.VM3',
        Name: 'VM3 — Full ballot casting lifecycle: eligible voters cast ballots, outsider is rejected, election closes and tallies',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const marcusSeat = await findActiveSeatId(ctx, world.People.marcus, world.Terms.governance);
            const priyaSeat = await findActiveSeatId(ctx, world.People.priya, world.Terms.governance);

            let created: CreatedMotionAndElection | null = null;
            try {
                const motionId = await createTempMotion(ctx, world.Committees.governance, marcusSeat, priyaSeat, 'VM3 Ballot Lifecycle');
                const launch = await new MotionService().LaunchMotionVote(
                    {
                        MotionID: motionId,
                        CommitteeID: world.Committees.governance,
                        TermID: world.Terms.governance,
                        SecrecyMode: 'Confidential',
                        Threshold: 'Majority',
                    },
                    ctx.User,
                    ProviderOf(ctx),
                );
                Assert(launch.Success && !!launch.ElectionID, `LaunchMotionVote failed: ${launch.ErrorMessage}`);
                const electionId = launch.ElectionID!;
                created = { motionId, electionId };

                const openRes = await new VotingOpenElectionOperation().Execute(
                    { ElectionID: electionId },
                    { provider: ProviderOf(ctx), user: ctx.User },
                );
                Assert(openRes.Success && openRes.Output?.Success, `OpenElection failed: ${openRes.Output?.Message}`);

                const [marcus, priya, alex, ruth] = await Promise.all([
                    PersonaUser(ctx, WorldUserEmail('marcus')),
                    PersonaUser(ctx, WorldUserEmail('priya')),
                    PersonaUser(ctx, WorldUserEmail('alex')),
                    PersonaUser(ctx, WorldUserEmail('ruth')),
                ]);

                // Ineligible outsider Ruth cannot retrieve or cast a ballot
                const ruthBallot = await new VotingGetMyBallotOperation().Execute(
                    { ElectionID: electionId },
                    { provider: ProviderOf(ctx), user: ruth },
                );
                Assert(
                    !ruthBallot.Success || !ruthBallot.Output?.Success,
                    'Outsider Ruth (not on Governance) must not receive a ballot',
                );

                // Eligible Governance members cast 2 Yes + 1 No
                const castAs = async (voterUser: typeof marcus, optionChoice: 'yes' | 'no'): Promise<void> => {
                    const ballotRes = await new VotingGetMyBallotOperation().Execute(
                        { ElectionID: electionId },
                        { provider: ProviderOf(ctx), user: voterUser },
                    );
                    Assert(
                        ballotRes.Success && ballotRes.Output?.Success && !!ballotRes.Output.Style,
                        `GetMyBallot failed for ${voterUser.Email}: ${ballotRes.Output?.Message ?? ballotRes.ErrorMessage}`,
                    );
                    const style = ballotRes.Output!.Style!;
                    const contest = style.Contests[0];
                    const chosen = contest.Options.find((o) =>
                        optionChoice === 'yes'
                            ? o.Label.toLowerCase().includes('yes') || o.Label.toLowerCase().includes('approve') || o.Label.toLowerCase().includes('for')
                            : o.Label.toLowerCase().includes('no') || o.Label.toLowerCase().includes('against') || o.Label.toLowerCase().includes('reject'),
                    ) ?? (optionChoice === 'yes' ? contest.Options[0] : contest.Options[1]);
                    Assert(!!chosen, `Option for ${optionChoice} found on contest`);

                    const castRes = await new VotingCastBallotOperation().Execute(
                        {
                            ElectionID: electionId,
                            BallotStyleHash: style.Hash,
                            Submission: {
                                Contests: [
                                    {
                                        ContestID: contest.ContestID,
                                        Selections: [{ OptionID: chosen.OptionID }],
                                    },
                                ],
                            },
                        },
                        { provider: ProviderOf(ctx), user: voterUser },
                    );
                    Assert(
                        castRes.Success && castRes.Output?.Success && !!castRes.Output.ReceiptCode,
                        `CastBallot failed for ${voterUser.Email}: ${castRes.Output?.Message ?? castRes.ErrorMessage}`,
                    );
                };

                await castAs(marcus, 'yes');
                await castAs(priya, 'yes');
                await castAs(alex, 'no');

                const closeRes = await new VotingCloseElectionOperation().Execute(
                    { ElectionID: electionId },
                    { provider: ProviderOf(ctx), user: ctx.User },
                );
                Assert(closeRes.Success && closeRes.Output?.Success, `CloseElection failed: ${closeRes.Output?.Message}`);

                const tallyRes = await new VotingTallyOperation().Execute(
                    { ElectionID: electionId },
                    { provider: ProviderOf(ctx), user: ctx.User },
                );
                Assert(tallyRes.Success && tallyRes.Output?.Success, `Tally failed: ${tallyRes.Output?.Message}`);

                // VM4: SyncMotionResultsAction persists tallies back onto Motion
                const syncParams: ActionParam[] = [{ Name: 'MotionID', Type: 'Input', Value: motionId }];
                const syncOutcome = await RunRegisteredAction(ctx, 'Committees.SyncMotionResults', syncParams);
                Assert(syncOutcome.Success, `SyncMotionResultsAction failed: ${syncOutcome.Message}`);

                const [syncedMotion] = await FindRows<{
                    Result: string;
                    YesCount: number | null;
                    NoCount: number | null;
                    AbstainCount: number | null;
                    ResultSummary: string | null;
                }>(
                    ctx,
                    E_MOTION,
                    `ID = '${motionId}'`,
                    ['Result', 'YesCount', 'NoCount', 'AbstainCount', 'ResultSummary'],
                );
                Assert(syncedMotion.Result === 'Passed', `Expected Motion.Result Passed, got ${syncedMotion.Result}`);
                Assert(syncedMotion.YesCount === 2, `Expected YesCount 2, got ${syncedMotion.YesCount}`);
                Assert(syncedMotion.NoCount === 1, `Expected NoCount 1, got ${syncedMotion.NoCount}`);
                Assert(syncedMotion.AbstainCount === 0, `Expected AbstainCount 0, got ${syncedMotion.AbstainCount}`);
                Assert(
                    (syncedMotion.ResultSummary ?? '').includes('BizApps Voting'),
                    `Expected BizApps Voting summary, got '${syncedMotion.ResultSummary}'`,
                );
            } finally {
                await cleanupMotionAndElection(ctx, created);
            }
        },
    },
    {
        Id: 'voting-motion-ballots.VM4',
        Name: 'VM4 — Jamie (bound via MJ: Users.LinkedEntityRecordID with empty People.LinkedUserID) casts a ballot cleanly on Governance Open election',
        RequiresMutation: false,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const [jamiePerson] = await FindRows<{ ID: string; LinkedUserID: string | null }>(
                ctx,
                E_PERSON,
                `ID = '${world.People.jamie}'`,
                ['ID', 'LinkedUserID'],
            );
            Assert(!jamiePerson.LinkedUserID, 'Jamie Person carries no LinkedUserID (bound via user-link)');
            const [jamieUser] = await FindRows<{ LinkedEntityRecordID: string | null }>(
                ctx,
                E_USER,
                `ID = '${world.Users.jamie}'`,
                ['LinkedEntityRecordID'],
            );
            Assert(
                jamieUser.LinkedEntityRecordID?.toLowerCase() === jamiePerson.ID.toLowerCase(),
                'Jamie MJ: Users record points to her Person via LinkedEntityRecordID',
            );

            const jamie = await PersonaUser(ctx, WorldUserEmail('jamie'));
            const ballot = await new VotingGetMyBallotOperation().Execute(
                { ElectionID: world.Elections.governanceOpen },
                { provider: ProviderOf(ctx), user: jamie },
            );
            Assert(
                ballot.Success && ballot.Output?.Success && !!ballot.Output.Style,
                `Jamie must receive her Governance ballot via LinkedEntityRecordID binding: ${ballot.Output?.Message ?? ballot.ErrorMessage}`,
            );
        },
    },
    {
        Id: 'voting-motion-ballots.VM5',
        Name: 'VM5 — Secrecy & roll-call isolation: Open secrecy exposes attributed roll call while Confidential hides roll call',
        RequiresMutation: true,
        Fn: async (ctx: IntegrationCheckContext) => {
            const world = World();
            const marcusSeat = await findActiveSeatId(ctx, world.People.marcus, world.Terms.governance);
            const priyaSeat = await findActiveSeatId(ctx, world.People.priya, world.Terms.governance);
            const motionService = new MotionService();

            // Confidential Governance election must refuse GetRollCall
            const confRollCall = await motionService.GetMotionRollCall(
                world.Motions.governanceOpen,
                ctx.User,
                ProviderOf(ctx),
            );
            Assert(
                !confRollCall.Success,
                'Confidential motion election must refuse attributed roll call',
            );

            // Open secrecy motion election exposes attributed roll call via GetRollCall
            let created: CreatedMotionAndElection | null = null;
            try {
                const motionId = await createTempMotion(ctx, world.Committees.governance, marcusSeat, priyaSeat, 'VM5 Open RollCall');
                const launch = await motionService.LaunchMotionVote(
                    {
                        MotionID: motionId,
                        CommitteeID: world.Committees.governance,
                        TermID: world.Terms.governance,
                        SecrecyMode: 'Open',
                        Threshold: 'Majority',
                    },
                    ctx.User,
                    ProviderOf(ctx),
                );
                Assert(launch.Success && !!launch.ElectionID, `Open LaunchMotionVote failed: ${launch.ErrorMessage}`);
                created = { motionId, electionId: launch.ElectionID! };

                const openRes = await new VotingOpenElectionOperation().Execute(
                    { ElectionID: created.electionId! },
                    { provider: ProviderOf(ctx), user: ctx.User },
                );
                Assert(openRes.Success && openRes.Output?.Success, 'Open Open-secrecy election');

                const marcus = await PersonaUser(ctx, WorldUserEmail('marcus'));
                const ballotRes = await new VotingGetMyBallotOperation().Execute(
                    { ElectionID: created.electionId! },
                    { provider: ProviderOf(ctx), user: marcus },
                );
                Assert(ballotRes.Success && ballotRes.Output?.Success && !!ballotRes.Output.Style, 'Marcus gets Open ballot');
                const style = ballotRes.Output!.Style!;
                const contest = style.Contests[0];
                const yesOpt = contest.Options[0];
                const castRes = await new VotingCastBallotOperation().Execute(
                    {
                        ElectionID: created.electionId!,
                        BallotStyleHash: style.Hash,
                        Submission: { Contests: [{ ContestID: contest.ContestID, Selections: [{ OptionID: yesOpt.OptionID }] }] },
                    },
                    { provider: ProviderOf(ctx), user: marcus },
                );
                Assert(castRes.Success && castRes.Output?.Success, 'Marcus casts Open ballot');

                const rollCall = await new VotingGetRollCallOperation().Execute(
                    { ElectionID: created.electionId! },
                    { provider: ProviderOf(ctx), user: ctx.User },
                );
                Assert(
                    rollCall.Success && rollCall.Output?.Success && (rollCall.Output.Contests?.[0]?.Entries.length ?? 0) >= 1,
                    `Open election must expose roll call entries: ${rollCall.Output?.Message ?? rollCall.ErrorMessage}`,
                );
                const marcusEntry = rollCall.Output!.Contests![0].Entries.find(
                    (e) => e.PersonID.toLowerCase() === world.People.marcus.toLowerCase(),
                );
                Assert(!!marcusEntry && marcusEntry.HasVoted === true, 'Roll call attributes Marcus vote');

                const [electionRow] = await FindRows<{ SecrecyMode: string }>(
                    ctx,
                    E_VOTING_ELECTION,
                    `ID = '${created.electionId}'`,
                    ['SecrecyMode'],
                );
                Assert(electionRow.SecrecyMode === 'Open', 'Election persisted SecrecyMode = Open');
            } finally {
                await cleanupMotionAndElection(ctx, created);
            }
        },
    },
];

for (const check of VotingMotionBallotsChecks) {
    IntegrationCheckRegistry.Instance.Register(check);
}

IntegrationCheckRegistry.Instance.RegisterLifecycle('voting-motion-ballots', {
    Setup: async (ctx: IntegrationCheckContext) => {
        await LoadWorld(ctx);
    },
    Teardown: async () => undefined,
});
