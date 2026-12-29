import { Arg, Ctx, Mutation, Resolver, Field, ObjectType, InputType } from '@memberjunction/server';
import { AppContext, ResolverBase } from '@memberjunction/server';
import { MinutesService } from '@mj-biz-apps/committees-core-entities-server';
import type { IMetadataProvider, UserInfo } from '@memberjunction/core';
import { CommitteeAuthorization } from '../authorization/CommitteeAuthorization.js';

@ObjectType()
export class MinutesSaveDraftResponse {
    @Field()
    Success!: boolean;

    @Field({ nullable: true })
    ErrorMessage?: string;

    @Field()
    MinuteID!: string;
}

@ObjectType()
export class MinutesDraftResponse {
    @Field()
    Success!: boolean;

    @Field({ nullable: true })
    ErrorMessage?: string;

    @Field()
    MeetingID!: string;

    @Field()
    Content!: string;
}

@InputType()
export class GenerateMinutesInput {
    @Field()
    MeetingID!: string;

    @Field({ nullable: true })
    Transcript?: string;

    @Field({ nullable: true })
    TranscriptURL?: string;
}

@Resolver()
export class MinutesResolver extends ResolverBase {
    @Mutation(() => MinutesDraftResponse)
    async GenerateMeetingMinutes(
        @Arg('input', () => GenerateMinutesInput) input: GenerateMinutesInput,
        @Ctx() { userPayload, providers }: AppContext
    ): Promise<MinutesDraftResponse> {
        const contextUser = this.GetUserFromPayload(userPayload);
        const provider = CommitteeAuthorization.RequestProvider(providers);
        if (!contextUser) {
            return {
                Success: false,
                ErrorMessage: 'Unauthorized: could not resolve user from session',
                MeetingID: input.MeetingID,
                Content: '',
            };
        }

        if (!await this.canManageMeeting(input.MeetingID, contextUser, provider)) {
            return {
                Success: false,
                ErrorMessage: 'Forbidden: you are not authorized to manage this meeting',
                MeetingID: input.MeetingID,
                Content: '',
            };
        }

        const service = new MinutesService();
        const result = await service.GenerateDraftMinutes(
            input.MeetingID,
            input.Transcript ?? null,
            contextUser,
            input.TranscriptURL ?? null
        );

        return {
            Success: result.Success,
            ErrorMessage: result.ErrorMessage,
            MeetingID: result.MeetingID,
            Content: result.Content,
        };
    }

    @Mutation(() => MinutesSaveDraftResponse)
    async SaveMinutesDraft(
        @Arg('MeetingID') meetingID: string,
        @Arg('Content') content: string,
        @Ctx() { userPayload, providers }: AppContext
    ): Promise<MinutesSaveDraftResponse> {
        const contextUser = this.GetUserFromPayload(userPayload);
        const provider = CommitteeAuthorization.RequestProvider(providers);
        if (!contextUser) {
            return { Success: false, ErrorMessage: 'Unauthorized: could not resolve user from session', MinuteID: '' };
        }

        if (!await this.canManageMeeting(meetingID, contextUser, provider)) {
            return { Success: false, ErrorMessage: 'Forbidden: you are not authorized to manage this meeting', MinuteID: '' };
        }

        const service = new MinutesService();
        const result = await service.SaveDraftMinutes(meetingID, content, contextUser);
        return { Success: result.Success, ErrorMessage: result.ErrorMessage, MinuteID: result.MinuteID };
    }

    /**
     * Authorizes a minutes operation: the caller must be staff or an active officer
     * of the committee that owns the meeting. Fails closed if the meeting (and thus
     * its committee) cannot be resolved.
     */
    private async canManageMeeting(meetingID: string, contextUser: UserInfo, provider: IMetadataProvider): Promise<boolean> {
        const committeeID = await CommitteeAuthorization.GetMeetingCommitteeID(meetingID, contextUser, provider);
        return CommitteeAuthorization.CanActOnCommittee(committeeID, contextUser, provider);
    }
}
