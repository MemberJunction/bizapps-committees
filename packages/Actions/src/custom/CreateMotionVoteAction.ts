import { BaseAction } from '@memberjunction/actions';
import { type ActionResultSimple, type RunActionParams } from '@memberjunction/actions-base';
import { Metadata } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import { MotionService } from '@mj-biz-apps/committees-core';
import type {
    VotingResultsAudience,
    VotingResultsTiming,
    VotingSecrecyMode,
    VotingThresholdKind,
} from '@mj-biz-apps/voting-entities';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_SECRECY_MODES: ReadonlyArray<VotingSecrecyMode> = ['Open', 'Confidential', 'Secret'];
const VALID_THRESHOLDS: ReadonlyArray<VotingThresholdKind> = [
    'None', 'Majority', 'ThreeFifths', 'TwoThirds', 'ThreeQuarters', 'Unanimous', 'Custom',
];
const VALID_TIMINGS: ReadonlyArray<VotingResultsTiming> = [
    'AfterClose', 'AfterVoting', 'Live', 'AdministratorsOnly',
];
const VALID_AUDIENCES: ReadonlyArray<VotingResultsAudience> = [
    'Voters', 'Eligible', 'HostMembers', 'Public', 'Administrators',
];

function getStringParam(params: RunActionParams, name: string): string | undefined {
    const param = params.Params.find(p => p.Name.trim().toLowerCase() === name.toLowerCase());
    if (!param || param.Value === undefined || param.Value === null) {
        return undefined;
    }
    const text = String(param.Value).trim();
    return text.length > 0 ? text : undefined;
}

function setOutputParam(params: RunActionParams, name: string, value: string | number | boolean | null): void {
    params.Params.push({
        Name: name,
        Type: 'Output',
        Value: value,
    });
}

/**
 * Action: Create Motion Vote (`Committees.CreateMotionVote`)
 * Launches a BizApps Voting election (`Voting.CreateElection`) anchored to a
 * `Committees: Motions` record and its owning `Committees: Committees` space,
 * with `entity-query` eligibility against active voting memberships in the active
 * term, and persists `Motion.VotingElectionID`.
 */
@RegisterClass(BaseAction, 'CreateMotionVoteAction')
@RegisterClass(BaseAction, 'Committees.CreateMotionVote')
export class CreateMotionVoteAction extends BaseAction {
    private readonly motionServiceFactory: () => MotionService;

    constructor(motionServiceFactory: () => MotionService = () => new MotionService()) {
        super();
        this.motionServiceFactory = motionServiceFactory;
    }

    protected override async InternalRunAction(params: RunActionParams): Promise<ActionResultSimple> {
        const motionId = getStringParam(params, 'MotionID');
        if (!motionId || !UUID_PATTERN.test(motionId)) {
            return {
                Success: false,
                ResultCode: 'VALIDATION_ERROR',
                Message: "Parameter 'MotionID' must be a valid UUID.",
            };
        }

        const committeeId = getStringParam(params, 'CommitteeID');
        if (committeeId && !UUID_PATTERN.test(committeeId)) {
            return {
                Success: false,
                ResultCode: 'VALIDATION_ERROR',
                Message: "Parameter 'CommitteeID' must be a valid UUID.",
            };
        }

        const termId = getStringParam(params, 'TermID');
        if (termId && !UUID_PATTERN.test(termId)) {
            return {
                Success: false,
                ResultCode: 'VALIDATION_ERROR',
                Message: "Parameter 'TermID' must be a valid UUID.",
            };
        }

        const rawTypeCode = getStringParam(params, 'ElectionTypeCode') ?? 'motion';
        if (rawTypeCode !== 'motion' && rawTypeCode !== 'board-election') {
            return {
                Success: false,
                ResultCode: 'VALIDATION_ERROR',
                Message: "Parameter 'ElectionTypeCode' must be 'motion' or 'board-election'.",
            };
        }

        const rawSecrecy = getStringParam(params, 'SecrecyMode') ?? 'Confidential';
        const secrecyMode = VALID_SECRECY_MODES.find(m => m.toLowerCase() === rawSecrecy.toLowerCase());
        if (!secrecyMode) {
            return {
                Success: false,
                ResultCode: 'VALIDATION_ERROR',
                Message: `Invalid SecrecyMode '${rawSecrecy}'. Expected one of: ${VALID_SECRECY_MODES.join(', ')}.`,
            };
        }

        const rawThreshold = getStringParam(params, 'Threshold') ?? 'Majority';
        const threshold = VALID_THRESHOLDS.find(t => t.toLowerCase() === rawThreshold.toLowerCase());
        if (!threshold) {
            return {
                Success: false,
                ResultCode: 'VALIDATION_ERROR',
                Message: `Invalid Threshold '${rawThreshold}'. Expected one of: ${VALID_THRESHOLDS.join(', ')}.`,
            };
        }

        const rawTiming = getStringParam(params, 'ResultsTiming');
        const resultsTiming = rawTiming
            ? VALID_TIMINGS.find(t => t.toLowerCase() === rawTiming.toLowerCase())
            : undefined;
        if (rawTiming && !resultsTiming) {
            return {
                Success: false,
                ResultCode: 'VALIDATION_ERROR',
                Message: `Invalid ResultsTiming '${rawTiming}'. Expected one of: ${VALID_TIMINGS.join(', ')}.`,
            };
        }

        const rawAudience = getStringParam(params, 'ResultsAudience');
        const resultsAudience = rawAudience
            ? VALID_AUDIENCES.find(a => a.toLowerCase() === rawAudience.toLowerCase())
            : undefined;
        if (rawAudience && !resultsAudience) {
            return {
                Success: false,
                ResultCode: 'VALIDATION_ERROR',
                Message: `Invalid ResultsAudience '${rawAudience}'. Expected one of: ${VALID_AUDIENCES.join(', ')}.`,
            };
        }

        const rawClosesAt = getStringParam(params, 'ClosesAt');
        let closesAtIso: string | undefined;
        if (rawClosesAt) {
            const parsed = new Date(rawClosesAt);
            if (Number.isNaN(parsed.getTime())) {
                return {
                    Success: false,
                    ResultCode: 'VALIDATION_ERROR',
                    Message: `Invalid ClosesAt date '${rawClosesAt}'.`,
                };
            }
            closesAtIso = parsed.toISOString();
        }

        const provider = params.Provider ?? Metadata.Provider;
        const result = await this.motionServiceFactory().LaunchMotionVote(
            {
                MotionID: motionId,
                CommitteeID: committeeId,
                TermID: termId,
                ElectionTypeCode: rawTypeCode,
                SecrecyMode: secrecyMode,
                Threshold: threshold,
                ResultsTiming: resultsTiming,
                ResultsAudience: resultsAudience,
                ClosesAt: closesAtIso,
            },
            params.ContextUser,
            provider
        );

        if (!result.Success || !result.ElectionID) {
            return {
                Success: false,
                ResultCode: 'OPERATION_FAILED',
                Message: result.ErrorMessage ?? 'Failed to launch motion vote.',
            };
        }

        setOutputParam(params, 'ElectionID', result.ElectionID);
        setOutputParam(params, 'MotionID', result.MotionID);
        setOutputParam(params, 'CommitteeID', result.CommitteeID);
        setOutputParam(params, 'TermID', result.TermID);

        return {
            Success: true,
            ResultCode: 'SUCCESS',
            Message: `Launched ${secrecyMode} ${rawTypeCode} election '${result.ElectionID}' for motion '${result.MotionID}'.`,
        };
    }
}
