import { describe, it, expect, vi } from 'vitest';
import { BaseAction } from '@memberjunction/actions';
import { type ActionParam, type RunActionParams } from '@memberjunction/actions-base';
import { type IMetadataProvider, type UserInfo } from '@memberjunction/core';
import { MJGlobal } from '@memberjunction/global';
import { MotionService, MinuteArtifactBridgeService } from '@mj-biz-apps/committees-core';
import {
    CreateMotionVoteAction,
    SyncMotionResultsAction,
    HandoffMeetingNoteToMinuteAction,
    LoadCommitteesActions,
} from '../index.js';

const MOTION_ID = '10000000-0000-4000-8000-000000000001';
const COMMITTEE_ID = '20000000-0000-4000-8000-000000000001';
const TERM_ID = '30000000-0000-4000-8000-000000000001';
const ELECTION_ID = '50000000-0000-4000-8000-000000000001';
const NOTE_ID = '60000000-0000-4000-8000-000000000001';
const MINUTE_ID = '70000000-0000-4000-8000-000000000001';
const ARTIFACT_ID = '80000000-0000-4000-8000-000000000001';
const SPACE_ITEM_ID = '90000000-0000-4000-8000-000000000001';

function buildParams(input: Record<string, string | boolean>): RunActionParams {
    const params: ActionParam[] = Object.entries(input).map(([Name, Value]) => ({
        Name,
        Type: 'Input',
        Value,
    }));
    return {
        Action: {} as RunActionParams['Action'],
        Params: params,
        ContextUser: { ID: 'user-1' } as UserInfo,
        Provider: {} as IMetadataProvider,
        Filters: [],
    };
}

function getOutput(params: RunActionParams, name: string): unknown {
    return params.Params.find(p => p.Name === name && p.Type === 'Output')?.Value;
}

describe('Committees Actions', () => {
    it('registers CreateMotionVoteAction, SyncMotionResultsAction, and HandoffMeetingNoteToMinuteAction in ClassFactory', () => {
        LoadCommitteesActions();
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseAction, 'CreateMotionVoteAction')?.SubClass).toBe(CreateMotionVoteAction);
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseAction, 'Committees.CreateMotionVote')?.SubClass).toBe(CreateMotionVoteAction);
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseAction, 'SyncMotionResultsAction')?.SubClass).toBe(SyncMotionResultsAction);
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseAction, 'Committees.SyncMotionResults')?.SubClass).toBe(SyncMotionResultsAction);
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseAction, 'HandoffMeetingNoteToMinuteAction')?.SubClass).toBe(HandoffMeetingNoteToMinuteAction);
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseAction, 'Committees.HandoffMeetingNoteToMinute')?.SubClass).toBe(HandoffMeetingNoteToMinuteAction);
    });

    it('CreateMotionVoteAction validates parameters and invokes MotionService.LaunchMotionVote', async () => {
        const launchSpy = vi.fn().mockResolvedValue({
            Success: true,
            MotionID: MOTION_ID,
            CommitteeID: COMMITTEE_ID,
            TermID: TERM_ID,
            ElectionID: ELECTION_ID,
        });
        const mockService = { LaunchMotionVote: launchSpy } as Partial<MotionService> as MotionService;
        const action = new CreateMotionVoteAction(() => mockService);

        const badParams = buildParams({ MotionID: 'not-a-uuid' });
        const badRes = await action.Run(badParams);
        expect(badRes.Success).toBe(false);
        expect(badRes.ResultCode).toBe('VALIDATION_ERROR');

        const badSecrecy = buildParams({ MotionID: MOTION_ID, SecrecyMode: 'InvalidMode' });
        const badSecrecyRes = await action.Run(badSecrecy);
        expect(badSecrecyRes.Success).toBe(false);

        const goodParams = buildParams({
            MotionID: MOTION_ID,
            CommitteeID: COMMITTEE_ID,
            TermID: TERM_ID,
            ElectionTypeCode: 'motion',
            SecrecyMode: 'Open',
            Threshold: 'TwoThirds',
            ClosesAt: '2026-12-20T18:00:00Z',
        });
        const goodRes = await action.Run(goodParams);
        expect(goodRes.Success).toBe(true);
        expect(goodRes.ResultCode).toBe('SUCCESS');
        expect(getOutput(goodParams, 'ElectionID')).toBe(ELECTION_ID);
        expect(launchSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                MotionID: MOTION_ID,
                CommitteeID: COMMITTEE_ID,
                TermID: TERM_ID,
                ElectionTypeCode: 'motion',
                SecrecyMode: 'Open',
                Threshold: 'TwoThirds',
            }),
            expect.objectContaining({ ID: 'user-1' }),
            expect.anything()
        );
    });

    it('SyncMotionResultsAction validates MotionID and emits synced tally outputs', async () => {
        const syncSpy = vi.fn().mockResolvedValue({
            Success: true,
            MotionID: MOTION_ID,
            ElectionID: ELECTION_ID,
            Synced: true,
            Visible: true,
            IsFinal: true,
            Result: 'Passed',
            YesCount: 6,
            NoCount: 1,
            AbstainCount: 0,
        });
        const mockService = { SyncMotionResultsFromVoting: syncSpy } as Partial<MotionService> as MotionService;
        const action = new SyncMotionResultsAction(() => mockService);

        const params = buildParams({ MotionID: MOTION_ID });
        const res = await action.Run(params);
        expect(res.Success).toBe(true);
        expect(getOutput(params, 'Result')).toBe('Passed');
        expect(getOutput(params, 'YesCount')).toBe(6);
        expect(getOutput(params, 'NoCount')).toBe(1);
    });

    it('HandoffMeetingNoteToMinuteAction delegates to MinuteArtifactBridgeService.HandoffMeetingNoteToMinute', async () => {
        const handoffSpy = vi.fn().mockResolvedValue({
            Success: true,
            MeetingNoteID: NOTE_ID,
            MinuteID: MINUTE_ID,
            MJArtifactID: ARTIFACT_ID,
            ApprovedArtifactVersionID: null,
            SpaceItemID: SPACE_ITEM_ID,
            Band: 'Team',
            DelegateEntityID: 'ent-items',
            DelegateRecordID: SPACE_ITEM_ID,
            CreatedMinute: false,
            PublishedMeetingNote: true,
        });
        const mockBridge = { HandoffMeetingNoteToMinute: handoffSpy } as Partial<MinuteArtifactBridgeService> as MinuteArtifactBridgeService;
        const action = new HandoffMeetingNoteToMinuteAction(() => mockBridge);

        const params = buildParams({ MeetingNoteID: NOTE_ID, CommitteeID: COMMITTEE_ID });
        const res = await action.Run(params);
        expect(res.Success).toBe(true);
        expect(getOutput(params, 'MinuteID')).toBe(MINUTE_ID);
        expect(getOutput(params, 'MJArtifactID')).toBe(ARTIFACT_ID);
        expect(getOutput(params, 'Band')).toBe('Team');
        expect(handoffSpy).toHaveBeenCalledTimes(1);
    });
});
