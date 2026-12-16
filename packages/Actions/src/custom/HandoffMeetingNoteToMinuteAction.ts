import { BaseAction } from '@memberjunction/actions';
import { type ActionResultSimple, type RunActionParams } from '@memberjunction/actions-base';
import { type IMetadataProvider, Metadata, type UserInfo } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import {
    MinuteArtifactBridgeService,
    type PublishMeetingNoteCallback,
} from '@mj-biz-apps/committees-core';
import { PublishMeetingNoteAsMJDoc } from '@mj-biz-apps/tasks-actions';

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

function defaultPublishCallback(artifactName?: string): PublishMeetingNoteCallback {
    return async (meetingNoteId: string, contextUser?: UserInfo, provider?: IMetadataProvider) => {
        if (!contextUser) {
            throw new Error('ContextUser is required to publish a Tasks Meeting Note as an MJ Doc.');
        }
        const outcome = await PublishMeetingNoteAsMJDoc(
            {
                MeetingNoteID: meetingNoteId,
                Title: artifactName,
            },
            contextUser,
            provider as Parameters<typeof PublishMeetingNoteAsMJDoc>[2]
        );
        return {
            ArtifactID: outcome.ArtifactID,
            ArtifactVersionID: outcome.ArtifactVersionID,
            VersionNumber: outcome.VersionNumber,
        };
    };
}

/**
 * Action: Handoff Meeting Note to Minute (`Committees.HandoffMeetingNoteToMinute`)
 * Publishes an `MJ_BizApps_Tasks: Meeting Notes` record (when `ArtifactID` is unset) via
 * `PublishMeetingNoteAsMJDoc`, binds `MJ: Artifacts.DelegateEntityID`/`DelegateRecordID`
 * to a Committee `SpaceItem` (`Team` band draft or `Shared` if approved), and links
 * `Committees: Minutes.MJArtifactID`.
 */
@RegisterClass(BaseAction, 'HandoffMeetingNoteToMinuteAction')
@RegisterClass(BaseAction, 'Committees.HandoffMeetingNoteToMinute')
export class HandoffMeetingNoteToMinuteAction extends BaseAction {
    private readonly bridgeFactory: () => MinuteArtifactBridgeService;
    private readonly publishCallbackOverride?: PublishMeetingNoteCallback;

    constructor(
        bridgeFactory: () => MinuteArtifactBridgeService = () => new MinuteArtifactBridgeService(),
        publishCallbackOverride?: PublishMeetingNoteCallback
    ) {
        super();
        this.bridgeFactory = bridgeFactory;
        this.publishCallbackOverride = publishCallbackOverride;
    }

    protected override async InternalRunAction(params: RunActionParams): Promise<ActionResultSimple> {
        const meetingNoteId = getStringParam(params, 'MeetingNoteID');
        if (!meetingNoteId || !UUID_PATTERN.test(meetingNoteId)) {
            return {
                Success: false,
                ResultCode: 'VALIDATION_ERROR',
                Message: "Parameter 'MeetingNoteID' must be a valid UUID.",
            };
        }

        const minuteId = getStringParam(params, 'MinuteID');
        const meetingId = getStringParam(params, 'MeetingID');
        const committeeId = getStringParam(params, 'CommitteeID');
        const spaceId = getStringParam(params, 'SpaceID');
        const artifactName = getStringParam(params, 'ArtifactName');
        const promoteIfApproved = getBooleanParam(params, 'PromoteIfApproved', true);

        const provider = params.Provider ?? Metadata.Provider;
        const result = await this.bridgeFactory().HandoffMeetingNoteToMinute(
            {
                MeetingNoteID: meetingNoteId,
                MinuteID: minuteId,
                MeetingID: meetingId,
                CommitteeID: committeeId,
                SpaceID: spaceId,
                ArtifactName: artifactName,
                PromoteIfApproved: promoteIfApproved,
                PublishMeetingNote: this.publishCallbackOverride ?? defaultPublishCallback(artifactName),
            },
            params.ContextUser,
            provider
        );

        if (!result.Success || !result.MinuteID || !result.MJArtifactID) {
            return {
                Success: false,
                ResultCode: 'OPERATION_FAILED',
                Message: result.ErrorMessage ?? 'Failed to hand off MeetingNote to Committees: Minutes.',
            };
        }

        setOutputParam(params, 'MeetingNoteID', result.MeetingNoteID);
        setOutputParam(params, 'MinuteID', result.MinuteID);
        setOutputParam(params, 'MJArtifactID', result.MJArtifactID);
        setOutputParam(params, 'SpaceItemID', result.SpaceItemID);
        setOutputParam(params, 'Band', result.Band);
        setOutputParam(params, 'DelegateEntityID', result.DelegateEntityID);
        setOutputParam(params, 'DelegateRecordID', result.DelegateRecordID);

        return {
            Success: true,
            ResultCode: 'SUCCESS',
            Message: `Handed off MeetingNote '${result.MeetingNoteID}' to Minute '${result.MinuteID}' (Artifact '${result.MJArtifactID}').`,
        };
    }
}
