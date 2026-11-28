import { BaseAction } from '@memberjunction/actions';
import { type ActionResultSimple, type RunActionParams } from '@memberjunction/actions-base';
import { Metadata } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import { MotionService } from '@mj-biz-apps/committees-core';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getStringParam(params: RunActionParams, name: string): string | undefined {
    const param = params.Params.find(p => p.Name.trim().toLowerCase() === name.toLowerCase());
    if (!param || param.Value === undefined || param.Value === null) {
        return undefined;
    }
    const text = String(param.Value).trim();
    return text.length > 0 ? text : undefined;
}

function getBooleanParam(params: RunActionParams, name: string, defaultValue = false): boolean {
    const raw = getStringParam(params, name);
    if (!raw) return defaultValue;
    const norm = raw.toLowerCase();
    if (norm === 'true' || norm === '1' || norm === 'yes') return true;
    if (norm === 'false' || norm === '0' || norm === 'no') return false;
    return defaultValue;
}

function setOutputParam(params: RunActionParams, name: string, value: string | number | boolean | null): void {
    params.Params.push({
        Name: name,
        Type: 'Output',
        Value: value,
    });
}

/**
 * Action: Sync Motion Results (`Committees.SyncMotionResults`)
 * Synchronizes `Committees: Motions.Result`, `YesCount`, `NoCount`, `AbstainCount`,
 * and `ResultSummary` from the linked `Voting.GetResults` operation.
 */
@RegisterClass(BaseAction, 'SyncMotionResultsAction')
@RegisterClass(BaseAction, 'Committees.SyncMotionResults')
export class SyncMotionResultsAction extends BaseAction {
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

        const syncWhileRunning = getBooleanParam(params, 'SyncWhileRunning', false);
        const provider = params.Provider ?? Metadata.Provider;
        const result = await this.motionServiceFactory().SyncMotionResultsFromVoting(
            motionId,
            params.ContextUser,
            provider,
            { syncWhileRunning }
        );

        if (!result.Success) {
            return {
                Success: false,
                ResultCode: 'OPERATION_FAILED',
                Message: result.ErrorMessage ?? 'Failed to synchronize motion results from BizApps Voting.',
            };
        }

        setOutputParam(params, 'MotionID', result.MotionID);
        setOutputParam(params, 'ElectionID', result.ElectionID);
        setOutputParam(params, 'Synced', result.Synced);
        setOutputParam(params, 'Visible', result.Visible);
        setOutputParam(params, 'IsFinal', result.IsFinal);
        if (result.Result !== undefined) setOutputParam(params, 'Result', result.Result);
        if (result.YesCount !== undefined) setOutputParam(params, 'YesCount', result.YesCount);
        if (result.NoCount !== undefined) setOutputParam(params, 'NoCount', result.NoCount);
        if (result.AbstainCount !== undefined) setOutputParam(params, 'AbstainCount', result.AbstainCount);

        return {
            Success: true,
            ResultCode: 'SUCCESS',
            Message: result.Synced
                ? `Synchronized motion '${result.MotionID}' (${result.Result}: ${result.YesCount}Y/${result.NoCount}N/${result.AbstainCount}A).`
                : `Results not yet finalized/visible for motion '${result.MotionID}'.`,
        };
    }
}
