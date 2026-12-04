/********************************************************************************
* ALL ENTITIES - TypeGraphQL Type Class Definition - AUTO GENERATED FILE
* Generated Entities and Resolvers for Server
*
*   >>> DO NOT MODIFY THIS FILE!!!!!!!!!!!!
*   >>> YOUR CHANGES WILL BE OVERWRITTEN
*   >>> THE NEXT TIME THIS FILE IS GENERATED
*
**********************************************************************************/
import { Arg, Ctx, Int, Query, Resolver, Field, Float, ObjectType, InputType, Mutation,
            PubSub, PubSubEngine, ResolverBase, RunViewByIDInput, RunViewByNameInput, RunDynamicViewInput,
            AppContext, KeyValuePairInput, DeleteOptionsInput, GraphQLTimestamp as Timestamp,
            GetReadOnlyProvider, GetReadWriteProvider, RestoreContextInput } from '@memberjunction/server';
import { Metadata, EntityPermissionType, CompositeKey, UserInfo } from '@memberjunction/core';
import { MaxLength } from 'class-validator';
import { mjBizAppsCommitteesArtifactTypeEntity, mjBizAppsCommitteesArtifactEntity, mjBizAppsCommitteesCommentEntity, mjBizAppsCommitteesCommitteeEntity, mjBizAppsCommitteesMeetingGovernanceEntity, mjBizAppsCommitteesMembershipEntity, mjBizAppsCommitteesMinuteEntity, mjBizAppsCommitteesMotionEntity, mjBizAppsCommitteesRoleEntity, mjBizAppsCommitteesTermEntity, mjBizAppsCommitteesTypeEntity } from '@mj-biz-apps/committees-entities';

void [mjBizAppsCommitteesArtifactTypeEntity, mjBizAppsCommitteesArtifactEntity, mjBizAppsCommitteesCommentEntity, mjBizAppsCommitteesCommitteeEntity, mjBizAppsCommitteesMeetingGovernanceEntity, mjBizAppsCommitteesMembershipEntity, mjBizAppsCommitteesMinuteEntity, mjBizAppsCommitteesMotionEntity, mjBizAppsCommitteesRoleEntity, mjBizAppsCommitteesTermEntity, mjBizAppsCommitteesTypeEntity];

//****************************************************************************
// ENTITY CLASS for Committees: Artifact Types
//****************************************************************************
@ObjectType({ description: "Categories of committee artifacts with optional extension entity for type-specific fields" })
export class mjBizAppsCommitteesArtifactType_ {
    @Field()
    @MaxLength(36)
    ID!: string;

    @Field()
    @MaxLength(100)
    Name!: string;

    @Field({ nullable: true })
    Description?: string | null;

    @Field({ nullable: true })
    @MaxLength(36)
    ExtendedEntityID?: string | null;

    @Field({ nullable: true })
    @MaxLength(100)
    IconClass?: string | null;

    @Field()
    _mj__CreatedAt!: Date;

    @Field()
    _mj__UpdatedAt!: Date;

    @Field({ nullable: true })
    @MaxLength(255)
    ExtendedEntity?: string | null;

    @Field(() => [String], { nullable: true, description: `Field-level security: when non-null, the fields on this entity the calling user may read. Any other field arriving as null was withheld by the server rather than genuinely empty. Null for callers with no field restrictions.` })
    ReadableFields___?: string[];
}

//****************************************************************************
// INPUT TYPE for Committees: Artifact Types
//****************************************************************************
@InputType()
export class CreatemjBizAppsCommitteesArtifactTypeInput {
    @Field({ nullable: true })
    ID?: string | null;

    @Field({ nullable: true })
    Name?: string;

    @Field({ nullable: true })
    Description?: string | null;

    @Field({ nullable: true })
    ExtendedEntityID?: string | null;

    @Field({ nullable: true })
    IconClass?: string | null;

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// INPUT TYPE for Committees: Artifact Types
//****************************************************************************
@InputType()
export class UpdatemjBizAppsCommitteesArtifactTypeInput {
    @Field()
    ID!: string;

    @Field({ nullable: true })
    Name?: string | null;

    @Field({ nullable: true })
    Description?: string | null;

    @Field({ nullable: true })
    ExtendedEntityID?: string | null;

    @Field({ nullable: true })
    IconClass?: string | null;

    @Field(() => [KeyValuePairInput], { nullable: true })
    OldValues___?: KeyValuePairInput[];

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// RESOLVER for Committees: Artifact Types
//****************************************************************************
@ObjectType()
export class RunmjBizAppsCommitteesArtifactTypeViewResult {
    @Field(() => [mjBizAppsCommitteesArtifactType_])
    Results!: mjBizAppsCommitteesArtifactType_[];

    @Field(() => String, { nullable: true })
    UserViewRunID?: string;

    @Field(() => Int, { nullable: true })
    RowCount!: number;

    @Field(() => Int, { nullable: true })
    TotalRowCount!: number;

    @Field(() => Int, { nullable: true })
    ExecutionTime!: number;

    @Field({ nullable: true })
    ErrorMessage?: string;

    @Field(() => Boolean, { nullable: false })
    Success!: boolean;
}

@Resolver(mjBizAppsCommitteesArtifactType_)
export class mjBizAppsCommitteesArtifactTypeResolver extends ResolverBase {
    @Query(() => RunmjBizAppsCommitteesArtifactTypeViewResult)
    async RunmjBizAppsCommitteesArtifactTypeViewByID(@Arg('input', () => RunViewByIDInput) input: RunViewByIDInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByIDGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesArtifactTypeViewResult)
    async RunmjBizAppsCommitteesArtifactTypeViewByName(@Arg('input', () => RunViewByNameInput) input: RunViewByNameInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByNameGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesArtifactTypeViewResult)
    async RunmjBizAppsCommitteesArtifactTypeDynamicView(@Arg('input', () => RunDynamicViewInput) input: RunDynamicViewInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        input.EntityName = 'Committees: Artifact Types';
        return super.RunDynamicViewGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => mjBizAppsCommitteesArtifactType_, { nullable: true })
    async mjBizAppsCommitteesArtifactType(@Arg('ID', () => String) ID: string, @Ctx() { userPayload, providers }: AppContext): Promise<mjBizAppsCommitteesArtifactType_ | null> {
        this.CheckUserReadPermissions('Committees: Artifact Types', userPayload);
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        const sSQL = `SELECT * FROM ${provider.QuoteSchemaAndView('__mj_BizAppsCommittees', 'vwArtifactTypes')} WHERE ${provider.QuoteIdentifier('ID')}=${provider.BuildParameterPlaceholder(0)} ` + this.getRowLevelSecurityWhereClause(provider, 'Committees: Artifact Types', userPayload, EntityPermissionType.Read, 'AND');
        const rows = await provider.ExecuteSQL(sSQL, [ID], undefined, this.GetUserFromPayload(userPayload));
        const result = await this.MapFieldNamesToCodeNames('Committees: Artifact Types', rows && rows.length > 0 ? rows[0] : null, this.GetUserFromPayload(userPayload));
        return result as mjBizAppsCommitteesArtifactType_ | null;
    }

    @Mutation(() => mjBizAppsCommitteesArtifactType_)
    async CreatemjBizAppsCommitteesArtifactType(
        @Arg('input', () => CreatemjBizAppsCommitteesArtifactTypeInput) input: CreatemjBizAppsCommitteesArtifactTypeInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.CreateRecord('Committees: Artifact Types', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesArtifactType_)
    async UpdatemjBizAppsCommitteesArtifactType(
        @Arg('input', () => UpdatemjBizAppsCommitteesArtifactTypeInput) input: UpdatemjBizAppsCommitteesArtifactTypeInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.UpdateRecord('Committees: Artifact Types', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesArtifactType_)
    async DeletemjBizAppsCommitteesArtifactType(@Arg('ID', () => String) ID: string, @Arg('options___', () => DeleteOptionsInput) options: DeleteOptionsInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadWriteProvider(providers);
        const key = new CompositeKey([{ FieldName: 'ID', Value: ID }]);
        return this.DeleteRecord('Committees: Artifact Types', key, options, provider, userPayload, pubSub);
    }
}

//****************************************************************************
// ENTITY CLASS for Committees: Artifacts
//****************************************************************************
@ObjectType({ description: "Links to external documents and files from various providers" })
export class mjBizAppsCommitteesArtifact_ {
    @Field()
    @MaxLength(36)
    ID!: string;

    @Field({ nullable: true })
    @MaxLength(36)
    CommitteeID?: string | null;

    @Field({ nullable: true })
    @MaxLength(36)
    MeetingID?: string | null;

    @Field({ nullable: true })
    @MaxLength(36)
    AgendaItemID?: string | null;

    @Field({ nullable: true })
    @MaxLength(36)
    TaskID?: string | null;

    @Field()
    @MaxLength(255)
    Name!: string;

    @Field({ nullable: true })
    Description?: string | null;

    @Field()
    @MaxLength(36)
    ArtifactTypeID!: string;

    @Field()
    @MaxLength(50)
    Provider!: string;

    @Field({ nullable: true })
    @MaxLength(500)
    ExternalID?: string | null;

    @Field()
    @MaxLength(2000)
    URL!: string;

    @Field({ nullable: true })
    @MaxLength(100)
    MimeType?: string | null;

    @Field(() => Int, { nullable: true })
    FileSize?: number | null;

    @Field({ nullable: true })
    @MaxLength(36)
    UploadedByPersonID?: string | null;

    @Field()
    _mj__CreatedAt!: Date;

    @Field()
    _mj__UpdatedAt!: Date;

    @Field({ nullable: true })
    @MaxLength(36)
    MJArtifactID?: string | null;

    @Field({ nullable: true })
    @MaxLength(200)
    Committee?: string | null;

    @Field({ nullable: true })
    @MaxLength(255)
    Meeting?: string | null;

    @Field({ nullable: true })
    @MaxLength(500)
    AgendaItem?: string | null;

    @Field({ nullable: true })
    @MaxLength(255)
    Task?: string | null;

    @Field({ nullable: true })
    @MaxLength(100)
    ArtifactType?: string | null;

    @Field({ nullable: true })
    @MaxLength(250)
    UploadedByPerson?: string | null;

    @Field({ nullable: true })
    @MaxLength(255)
    MJArtifact?: string | null;

    @Field(() => [String], { nullable: true, description: `Field-level security: when non-null, the fields on this entity the calling user may read. Any other field arriving as null was withheld by the server rather than genuinely empty. Null for callers with no field restrictions.` })
    ReadableFields___?: string[];
}

//****************************************************************************
// INPUT TYPE for Committees: Artifacts
//****************************************************************************
@InputType()
export class CreatemjBizAppsCommitteesArtifactInput {
    @Field({ nullable: true })
    ID?: string | null;

    @Field({ nullable: true })
    CommitteeID?: string | null;

    @Field({ nullable: true })
    MeetingID?: string | null;

    @Field({ nullable: true })
    AgendaItemID?: string | null;

    @Field({ nullable: true })
    TaskID?: string | null;

    @Field({ nullable: true })
    Name?: string;

    @Field({ nullable: true })
    Description?: string | null;

    @Field({ nullable: true })
    ArtifactTypeID?: string;

    @Field({ nullable: true })
    Provider?: string;

    @Field({ nullable: true })
    ExternalID?: string | null;

    @Field({ nullable: true })
    URL?: string;

    @Field({ nullable: true })
    MimeType?: string | null;

    @Field(() => Int, { nullable: true })
    FileSize?: number | null;

    @Field({ nullable: true })
    UploadedByPersonID?: string | null;

    @Field({ nullable: true })
    MJArtifactID?: string | null;

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// INPUT TYPE for Committees: Artifacts
//****************************************************************************
@InputType()
export class UpdatemjBizAppsCommitteesArtifactInput {
    @Field()
    ID!: string;

    @Field({ nullable: true })
    CommitteeID?: string | null;

    @Field({ nullable: true })
    MeetingID?: string | null;

    @Field({ nullable: true })
    AgendaItemID?: string | null;

    @Field({ nullable: true })
    TaskID?: string | null;

    @Field({ nullable: true })
    Name?: string | null;

    @Field({ nullable: true })
    Description?: string | null;

    @Field({ nullable: true })
    ArtifactTypeID?: string | null;

    @Field({ nullable: true })
    Provider?: string | null;

    @Field({ nullable: true })
    ExternalID?: string | null;

    @Field({ nullable: true })
    URL?: string | null;

    @Field({ nullable: true })
    MimeType?: string | null;

    @Field(() => Int, { nullable: true })
    FileSize?: number | null;

    @Field({ nullable: true })
    UploadedByPersonID?: string | null;

    @Field({ nullable: true })
    MJArtifactID?: string | null;

    @Field(() => [KeyValuePairInput], { nullable: true })
    OldValues___?: KeyValuePairInput[];

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// RESOLVER for Committees: Artifacts
//****************************************************************************
@ObjectType()
export class RunmjBizAppsCommitteesArtifactViewResult {
    @Field(() => [mjBizAppsCommitteesArtifact_])
    Results!: mjBizAppsCommitteesArtifact_[];

    @Field(() => String, { nullable: true })
    UserViewRunID?: string;

    @Field(() => Int, { nullable: true })
    RowCount!: number;

    @Field(() => Int, { nullable: true })
    TotalRowCount!: number;

    @Field(() => Int, { nullable: true })
    ExecutionTime!: number;

    @Field({ nullable: true })
    ErrorMessage?: string;

    @Field(() => Boolean, { nullable: false })
    Success!: boolean;
}

@Resolver(mjBizAppsCommitteesArtifact_)
export class mjBizAppsCommitteesArtifactResolver extends ResolverBase {
    @Query(() => RunmjBizAppsCommitteesArtifactViewResult)
    async RunmjBizAppsCommitteesArtifactViewByID(@Arg('input', () => RunViewByIDInput) input: RunViewByIDInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByIDGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesArtifactViewResult)
    async RunmjBizAppsCommitteesArtifactViewByName(@Arg('input', () => RunViewByNameInput) input: RunViewByNameInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByNameGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesArtifactViewResult)
    async RunmjBizAppsCommitteesArtifactDynamicView(@Arg('input', () => RunDynamicViewInput) input: RunDynamicViewInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        input.EntityName = 'Committees: Artifacts';
        return super.RunDynamicViewGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => mjBizAppsCommitteesArtifact_, { nullable: true })
    async mjBizAppsCommitteesArtifact(@Arg('ID', () => String) ID: string, @Ctx() { userPayload, providers }: AppContext): Promise<mjBizAppsCommitteesArtifact_ | null> {
        this.CheckUserReadPermissions('Committees: Artifacts', userPayload);
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        const sSQL = `SELECT * FROM ${provider.QuoteSchemaAndView('__mj_BizAppsCommittees', 'vwArtifacts')} WHERE ${provider.QuoteIdentifier('ID')}=${provider.BuildParameterPlaceholder(0)} ` + this.getRowLevelSecurityWhereClause(provider, 'Committees: Artifacts', userPayload, EntityPermissionType.Read, 'AND');
        const rows = await provider.ExecuteSQL(sSQL, [ID], undefined, this.GetUserFromPayload(userPayload));
        const result = await this.MapFieldNamesToCodeNames('Committees: Artifacts', rows && rows.length > 0 ? rows[0] : null, this.GetUserFromPayload(userPayload));
        return result as mjBizAppsCommitteesArtifact_ | null;
    }

    @Mutation(() => mjBizAppsCommitteesArtifact_)
    async CreatemjBizAppsCommitteesArtifact(
        @Arg('input', () => CreatemjBizAppsCommitteesArtifactInput) input: CreatemjBizAppsCommitteesArtifactInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.CreateRecord('Committees: Artifacts', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesArtifact_)
    async UpdatemjBizAppsCommitteesArtifact(
        @Arg('input', () => UpdatemjBizAppsCommitteesArtifactInput) input: UpdatemjBizAppsCommitteesArtifactInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.UpdateRecord('Committees: Artifacts', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesArtifact_)
    async DeletemjBizAppsCommitteesArtifact(@Arg('ID', () => String) ID: string, @Arg('options___', () => DeleteOptionsInput) options: DeleteOptionsInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadWriteProvider(providers);
        const key = new CompositeKey([{ FieldName: 'ID', Value: ID }]);
        return this.DeleteRecord('Committees: Artifacts', key, options, provider, userPayload, pubSub);
    }
}

//****************************************************************************
// ENTITY CLASS for Committees: Comments
//****************************************************************************
@ObjectType({ description: "Threaded discussion comments on committee meetings, agenda items, tasks, and documents" })
export class mjBizAppsCommitteesComment_ {
    @Field()
    @MaxLength(36)
    ID!: string;

    @Field()
    @MaxLength(36)
    CommitteeID!: string;

    @Field({ nullable: true })
    @MaxLength(36)
    MeetingID?: string | null;

    @Field({ nullable: true })
    @MaxLength(36)
    AgendaItemID?: string | null;

    @Field({ nullable: true })
    @MaxLength(36)
    TaskID?: string | null;

    @Field({ nullable: true })
    @MaxLength(36)
    ArtifactID?: string | null;

    @Field({ nullable: true })
    @MaxLength(36)
    ParentCommentID?: string | null;

    @Field()
    @MaxLength(36)
    PersonID!: string;

    @Field()
    CommentText!: string;

    @Field({ nullable: true })
    MentionedPersonIDs?: string | null;

    @Field(() => Boolean)
    IsResolved!: boolean;

    @Field()
    _mj__CreatedAt!: Date;

    @Field()
    _mj__UpdatedAt!: Date;

    @Field({ nullable: true })
    @MaxLength(200)
    Committee?: string | null;

    @Field({ nullable: true })
    @MaxLength(255)
    Meeting?: string | null;

    @Field({ nullable: true })
    @MaxLength(500)
    AgendaItem?: string | null;

    @Field({ nullable: true })
    @MaxLength(255)
    Task?: string | null;

    @Field({ nullable: true })
    @MaxLength(255)
    Artifact?: string | null;

    @Field({ nullable: true })
    @MaxLength(250)
    Person?: string | null;

    @Field({ nullable: true })
    @MaxLength(36)
    RootParentCommentID?: string | null;

    @Field(() => Int, { nullable: true })
    ParentCommentIDDepth?: number | null;

    @Field({ nullable: true })
    ParentCommentIDPath?: string | null;

    @Field(() => Boolean, { nullable: true })
    ParentCommentIDIsLeaf?: boolean | null;

    @Field(() => Int, { nullable: true })
    ParentCommentIDChildCount?: number | null;

    @Field(() => [String], { nullable: true, description: `Field-level security: when non-null, the fields on this entity the calling user may read. Any other field arriving as null was withheld by the server rather than genuinely empty. Null for callers with no field restrictions.` })
    ReadableFields___?: string[];
}

//****************************************************************************
// INPUT TYPE for Committees: Comments
//****************************************************************************
@InputType()
export class CreatemjBizAppsCommitteesCommentInput {
    @Field({ nullable: true })
    ID?: string | null;

    @Field({ nullable: true })
    CommitteeID?: string;

    @Field({ nullable: true })
    MeetingID?: string | null;

    @Field({ nullable: true })
    AgendaItemID?: string | null;

    @Field({ nullable: true })
    TaskID?: string | null;

    @Field({ nullable: true })
    ArtifactID?: string | null;

    @Field({ nullable: true })
    ParentCommentID?: string | null;

    @Field({ nullable: true })
    PersonID?: string;

    @Field({ nullable: true })
    CommentText?: string;

    @Field({ nullable: true })
    MentionedPersonIDs?: string | null;

    @Field(() => Boolean, { nullable: true })
    IsResolved?: boolean;

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// INPUT TYPE for Committees: Comments
//****************************************************************************
@InputType()
export class UpdatemjBizAppsCommitteesCommentInput {
    @Field()
    ID!: string;

    @Field({ nullable: true })
    CommitteeID?: string | null;

    @Field({ nullable: true })
    MeetingID?: string | null;

    @Field({ nullable: true })
    AgendaItemID?: string | null;

    @Field({ nullable: true })
    TaskID?: string | null;

    @Field({ nullable: true })
    ArtifactID?: string | null;

    @Field({ nullable: true })
    ParentCommentID?: string | null;

    @Field({ nullable: true })
    PersonID?: string | null;

    @Field({ nullable: true })
    CommentText?: string | null;

    @Field({ nullable: true })
    MentionedPersonIDs?: string | null;

    @Field(() => Boolean, { nullable: true })
    IsResolved?: boolean | null;

    @Field(() => [KeyValuePairInput], { nullable: true })
    OldValues___?: KeyValuePairInput[];

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// RESOLVER for Committees: Comments
//****************************************************************************
@ObjectType()
export class RunmjBizAppsCommitteesCommentViewResult {
    @Field(() => [mjBizAppsCommitteesComment_])
    Results!: mjBizAppsCommitteesComment_[];

    @Field(() => String, { nullable: true })
    UserViewRunID?: string;

    @Field(() => Int, { nullable: true })
    RowCount!: number;

    @Field(() => Int, { nullable: true })
    TotalRowCount!: number;

    @Field(() => Int, { nullable: true })
    ExecutionTime!: number;

    @Field({ nullable: true })
    ErrorMessage?: string;

    @Field(() => Boolean, { nullable: false })
    Success!: boolean;
}

@Resolver(mjBizAppsCommitteesComment_)
export class mjBizAppsCommitteesCommentResolver extends ResolverBase {
    @Query(() => RunmjBizAppsCommitteesCommentViewResult)
    async RunmjBizAppsCommitteesCommentViewByID(@Arg('input', () => RunViewByIDInput) input: RunViewByIDInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByIDGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesCommentViewResult)
    async RunmjBizAppsCommitteesCommentViewByName(@Arg('input', () => RunViewByNameInput) input: RunViewByNameInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByNameGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesCommentViewResult)
    async RunmjBizAppsCommitteesCommentDynamicView(@Arg('input', () => RunDynamicViewInput) input: RunDynamicViewInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        input.EntityName = 'Committees: Comments';
        return super.RunDynamicViewGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => mjBizAppsCommitteesComment_, { nullable: true })
    async mjBizAppsCommitteesComment(@Arg('ID', () => String) ID: string, @Ctx() { userPayload, providers }: AppContext): Promise<mjBizAppsCommitteesComment_ | null> {
        this.CheckUserReadPermissions('Committees: Comments', userPayload);
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        const sSQL = `SELECT * FROM ${provider.QuoteSchemaAndView('__mj_BizAppsCommittees', 'vwComments')} WHERE ${provider.QuoteIdentifier('ID')}=${provider.BuildParameterPlaceholder(0)} ` + this.getRowLevelSecurityWhereClause(provider, 'Committees: Comments', userPayload, EntityPermissionType.Read, 'AND');
        const rows = await provider.ExecuteSQL(sSQL, [ID], undefined, this.GetUserFromPayload(userPayload));
        const result = await this.MapFieldNamesToCodeNames('Committees: Comments', rows && rows.length > 0 ? rows[0] : null, this.GetUserFromPayload(userPayload));
        return result as mjBizAppsCommitteesComment_ | null;
    }

    @Mutation(() => mjBizAppsCommitteesComment_)
    async CreatemjBizAppsCommitteesComment(
        @Arg('input', () => CreatemjBizAppsCommitteesCommentInput) input: CreatemjBizAppsCommitteesCommentInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.CreateRecord('Committees: Comments', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesComment_)
    async UpdatemjBizAppsCommitteesComment(
        @Arg('input', () => UpdatemjBizAppsCommitteesCommentInput) input: UpdatemjBizAppsCommitteesCommentInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.UpdateRecord('Committees: Comments', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesComment_)
    async DeletemjBizAppsCommitteesComment(@Arg('ID', () => String) ID: string, @Arg('options___', () => DeleteOptionsInput) options: DeleteOptionsInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadWriteProvider(providers);
        const key = new CompositeKey([{ FieldName: 'ID', Value: ID }]);
        return this.DeleteRecord('Committees: Comments', key, options, provider, userPayload, pubSub);
    }
}

//****************************************************************************
// ENTITY CLASS for Committees: Committees
//****************************************************************************
@ObjectType({ description: "Core committee governance record: an IsA subtype of __mj_BizAppsCollaboration.Space sharing Space.ID." })
export class mjBizAppsCommitteesCommittee_ {
    @Field()
    @MaxLength(36)
    ID!: string;

    @Field()
    @MaxLength(36)
    TypeID!: string;

    @Field({ nullable: true })
    @MaxLength(36)
    OrganizationID?: string | null;

    @Field({ nullable: true })
    @MaxLength(1000)
    CharterDocumentURL?: string | null;

    @Field({ nullable: true })
    MissionStatement?: string | null;

    @Field()
    @MaxLength(50)
    Status!: string;

    @Field(() => Boolean)
    IsPublic!: boolean;

    @Field()
    _mj__CreatedAt!: Date;

    @Field()
    _mj__UpdatedAt!: Date;

    @Field()
    @MaxLength(36)
    SpaceTypeID!: string;

    @Field({ nullable: true })
    @MaxLength(36)
    ParentID?: string | null;

    @Field()
    @MaxLength(200)
    Name!: string;

    @Field({ nullable: true })
    Description?: string | null;

    @Field()
    @MaxLength(36)
    OwnerID!: string;

    @Field(() => Boolean)
    InheritsMembership!: boolean;

    @Field()
    @MaxLength(30)
    AgentRetrieval!: string;

    @Field({ nullable: true })
    StartedAt?: Date | null;

    @Field({ nullable: true })
    ClosedAt?: Date | null;

    @Field(() => Boolean)
    AllowParentAssignees!: boolean;

    @Field({ nullable: true })
    PlannedCloseAt?: Date | null;

    @Field({ nullable: true })
    @MaxLength(100)
    IconClass?: string | null;

    @Field({ nullable: true })
    @MaxLength(50)
    Color?: string | null;

    @Field({ nullable: true })
    @MaxLength(1000)
    BackgroundImageURL?: string | null;

    @Field({ nullable: true })
    Configuration?: string | null;

    @Field({ nullable: true })
    @MaxLength(36)
    StatusID?: string | null;

    @Field({ nullable: true })
    ImageURL?: string | null;

    @Field({ nullable: true })
    @MaxLength(100)
    Type?: string | null;

    @Field({ nullable: true })
    @MaxLength(255)
    Organization?: string | null;

    @Field(() => [String], { nullable: true, description: `Field-level security: when non-null, the fields on this entity the calling user may read. Any other field arriving as null was withheld by the server rather than genuinely empty. Null for callers with no field restrictions.` })
    ReadableFields___?: string[];
}

//****************************************************************************
// INPUT TYPE for Committees: Committees
//****************************************************************************
@InputType()
export class CreatemjBizAppsCommitteesCommitteeInput {
    @Field({ nullable: true })
    ID?: string | null;

    @Field({ nullable: true })
    TypeID?: string;

    @Field({ nullable: true })
    OrganizationID?: string | null;

    @Field({ nullable: true })
    CharterDocumentURL?: string | null;

    @Field({ nullable: true })
    MissionStatement?: string | null;

    @Field({ nullable: true })
    Status?: string;

    @Field(() => Boolean, { nullable: true })
    IsPublic?: boolean;

    @Field({ nullable: true })
    SpaceTypeID?: string;

    @Field({ nullable: true })
    ParentID?: string | null;

    @Field({ nullable: true })
    Name?: string;

    @Field({ nullable: true })
    Description?: string | null;

    @Field({ nullable: true })
    OwnerID?: string;

    @Field(() => Boolean, { nullable: true })
    InheritsMembership?: boolean;

    @Field({ nullable: true })
    AgentRetrieval?: string;

    @Field({ nullable: true })
    StartedAt?: Date | null;

    @Field({ nullable: true })
    ClosedAt?: Date | null;

    @Field(() => Boolean, { nullable: true })
    AllowParentAssignees?: boolean;

    @Field({ nullable: true })
    PlannedCloseAt?: Date | null;

    @Field({ nullable: true })
    IconClass?: string | null;

    @Field({ nullable: true })
    Color?: string | null;

    @Field({ nullable: true })
    BackgroundImageURL?: string | null;

    @Field({ nullable: true })
    Configuration?: string | null;

    @Field({ nullable: true })
    StatusID?: string | null;

    @Field({ nullable: true })
    ImageURL?: string | null;

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// INPUT TYPE for Committees: Committees
//****************************************************************************
@InputType()
export class UpdatemjBizAppsCommitteesCommitteeInput {
    @Field()
    ID!: string;

    @Field({ nullable: true })
    TypeID?: string | null;

    @Field({ nullable: true })
    OrganizationID?: string | null;

    @Field({ nullable: true })
    CharterDocumentURL?: string | null;

    @Field({ nullable: true })
    MissionStatement?: string | null;

    @Field({ nullable: true })
    Status?: string | null;

    @Field(() => Boolean, { nullable: true })
    IsPublic?: boolean | null;

    @Field({ nullable: true })
    SpaceTypeID?: string | null;

    @Field({ nullable: true })
    ParentID?: string | null;

    @Field({ nullable: true })
    Name?: string | null;

    @Field({ nullable: true })
    Description?: string | null;

    @Field({ nullable: true })
    OwnerID?: string | null;

    @Field(() => Boolean, { nullable: true })
    InheritsMembership?: boolean | null;

    @Field({ nullable: true })
    AgentRetrieval?: string | null;

    @Field({ nullable: true })
    StartedAt?: Date | null;

    @Field({ nullable: true })
    ClosedAt?: Date | null;

    @Field(() => Boolean, { nullable: true })
    AllowParentAssignees?: boolean | null;

    @Field({ nullable: true })
    PlannedCloseAt?: Date | null;

    @Field({ nullable: true })
    IconClass?: string | null;

    @Field({ nullable: true })
    Color?: string | null;

    @Field({ nullable: true })
    BackgroundImageURL?: string | null;

    @Field({ nullable: true })
    Configuration?: string | null;

    @Field({ nullable: true })
    StatusID?: string | null;

    @Field({ nullable: true })
    ImageURL?: string | null;

    @Field(() => [KeyValuePairInput], { nullable: true })
    OldValues___?: KeyValuePairInput[];

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// RESOLVER for Committees: Committees
//****************************************************************************
@ObjectType()
export class RunmjBizAppsCommitteesCommitteeViewResult {
    @Field(() => [mjBizAppsCommitteesCommittee_])
    Results!: mjBizAppsCommitteesCommittee_[];

    @Field(() => String, { nullable: true })
    UserViewRunID?: string;

    @Field(() => Int, { nullable: true })
    RowCount!: number;

    @Field(() => Int, { nullable: true })
    TotalRowCount!: number;

    @Field(() => Int, { nullable: true })
    ExecutionTime!: number;

    @Field({ nullable: true })
    ErrorMessage?: string;

    @Field(() => Boolean, { nullable: false })
    Success!: boolean;
}

@Resolver(mjBizAppsCommitteesCommittee_)
export class mjBizAppsCommitteesCommitteeResolver extends ResolverBase {
    @Query(() => RunmjBizAppsCommitteesCommitteeViewResult)
    async RunmjBizAppsCommitteesCommitteeViewByID(@Arg('input', () => RunViewByIDInput) input: RunViewByIDInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByIDGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesCommitteeViewResult)
    async RunmjBizAppsCommitteesCommitteeViewByName(@Arg('input', () => RunViewByNameInput) input: RunViewByNameInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByNameGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesCommitteeViewResult)
    async RunmjBizAppsCommitteesCommitteeDynamicView(@Arg('input', () => RunDynamicViewInput) input: RunDynamicViewInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        input.EntityName = 'Committees: Committees';
        return super.RunDynamicViewGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => mjBizAppsCommitteesCommittee_, { nullable: true })
    async mjBizAppsCommitteesCommittee(@Arg('ID', () => String) ID: string, @Ctx() { userPayload, providers }: AppContext): Promise<mjBizAppsCommitteesCommittee_ | null> {
        this.CheckUserReadPermissions('Committees: Committees', userPayload);
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        const sSQL = `SELECT * FROM ${provider.QuoteSchemaAndView('__mj_BizAppsCommittees', 'vwCommittees')} WHERE ${provider.QuoteIdentifier('ID')}=${provider.BuildParameterPlaceholder(0)} ` + this.getRowLevelSecurityWhereClause(provider, 'Committees: Committees', userPayload, EntityPermissionType.Read, 'AND');
        const rows = await provider.ExecuteSQL(sSQL, [ID], undefined, this.GetUserFromPayload(userPayload));
        const result = await this.MapFieldNamesToCodeNames('Committees: Committees', rows && rows.length > 0 ? rows[0] : null, this.GetUserFromPayload(userPayload));
        return result as mjBizAppsCommitteesCommittee_ | null;
    }

    @Mutation(() => mjBizAppsCommitteesCommittee_)
    async CreatemjBizAppsCommitteesCommittee(
        @Arg('input', () => CreatemjBizAppsCommitteesCommitteeInput) input: CreatemjBizAppsCommitteesCommitteeInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.CreateRecord('Committees: Committees', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesCommittee_)
    async UpdatemjBizAppsCommitteesCommittee(
        @Arg('input', () => UpdatemjBizAppsCommitteesCommitteeInput) input: UpdatemjBizAppsCommitteesCommitteeInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.UpdateRecord('Committees: Committees', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesCommittee_)
    async DeletemjBizAppsCommitteesCommittee(@Arg('ID', () => String) ID: string, @Arg('options___', () => DeleteOptionsInput) options: DeleteOptionsInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadWriteProvider(providers);
        const key = new CompositeKey([{ FieldName: 'ID', Value: ID }]);
        return this.DeleteRecord('Committees: Committees', key, options, provider, userPayload, pubSub);
    }
}

//****************************************************************************
// ENTITY CLASS for Committees: Meeting Governances
//****************************************************************************
@ObjectType({ description: "Lean 1:1 committee parliamentary governance metadata for a __mj_BizAppsTasks.Meeting (quorum, gavel timestamps, executive session flag, and materialized quorum risk scoring)." })
export class mjBizAppsCommitteesMeetingGovernance_ {
    @Field()
    @MaxLength(36)
    ID!: string;

    @Field()
    @MaxLength(36)
    MeetingID!: string;

    @Field()
    @MaxLength(36)
    CommitteeID!: string;

    @Field(() => Int, { nullable: true })
    QuorumRequired?: number | null;

    @Field(() => Boolean, { nullable: true })
    QuorumMet?: boolean | null;

    @Field({ nullable: true })
    CallToOrderAt?: Date | null;

    @Field({ nullable: true })
    AdjournedAt?: Date | null;

    @Field(() => Boolean)
    HasExecutiveSession!: boolean;

    @Field(() => Float, { nullable: true })
    PredictedQuorumRiskProbability?: number | null;

    @Field({ nullable: true })
    @MaxLength(20)
    PredictedQuorumRiskBand?: string | null;

    @Field({ nullable: true })
    PredictedQuorumRiskScoredAt?: Date | null;

    @Field()
    _mj__CreatedAt!: Date;

    @Field()
    _mj__UpdatedAt!: Date;

    @Field({ nullable: true })
    @MaxLength(255)
    Meeting?: string | null;

    @Field({ nullable: true })
    @MaxLength(200)
    Committee?: string | null;

    @Field(() => [String], { nullable: true, description: `Field-level security: when non-null, the fields on this entity the calling user may read. Any other field arriving as null was withheld by the server rather than genuinely empty. Null for callers with no field restrictions.` })
    ReadableFields___?: string[];
}

//****************************************************************************
// INPUT TYPE for Committees: Meeting Governances
//****************************************************************************
@InputType()
export class CreatemjBizAppsCommitteesMeetingGovernanceInput {
    @Field({ nullable: true })
    ID?: string | null;

    @Field({ nullable: true })
    MeetingID?: string;

    @Field({ nullable: true })
    CommitteeID?: string;

    @Field(() => Int, { nullable: true })
    QuorumRequired?: number | null;

    @Field(() => Boolean, { nullable: true })
    QuorumMet?: boolean | null;

    @Field({ nullable: true })
    CallToOrderAt?: Date | null;

    @Field({ nullable: true })
    AdjournedAt?: Date | null;

    @Field(() => Boolean, { nullable: true })
    HasExecutiveSession?: boolean;

    @Field(() => Float, { nullable: true })
    PredictedQuorumRiskProbability?: number | null;

    @Field({ nullable: true })
    PredictedQuorumRiskBand?: string | null;

    @Field({ nullable: true })
    PredictedQuorumRiskScoredAt?: Date | null;

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// INPUT TYPE for Committees: Meeting Governances
//****************************************************************************
@InputType()
export class UpdatemjBizAppsCommitteesMeetingGovernanceInput {
    @Field()
    ID!: string;

    @Field({ nullable: true })
    MeetingID?: string | null;

    @Field({ nullable: true })
    CommitteeID?: string | null;

    @Field(() => Int, { nullable: true })
    QuorumRequired?: number | null;

    @Field(() => Boolean, { nullable: true })
    QuorumMet?: boolean | null;

    @Field({ nullable: true })
    CallToOrderAt?: Date | null;

    @Field({ nullable: true })
    AdjournedAt?: Date | null;

    @Field(() => Boolean, { nullable: true })
    HasExecutiveSession?: boolean | null;

    @Field(() => Float, { nullable: true })
    PredictedQuorumRiskProbability?: number | null;

    @Field({ nullable: true })
    PredictedQuorumRiskBand?: string | null;

    @Field({ nullable: true })
    PredictedQuorumRiskScoredAt?: Date | null;

    @Field(() => [KeyValuePairInput], { nullable: true })
    OldValues___?: KeyValuePairInput[];

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// RESOLVER for Committees: Meeting Governances
//****************************************************************************
@ObjectType()
export class RunmjBizAppsCommitteesMeetingGovernanceViewResult {
    @Field(() => [mjBizAppsCommitteesMeetingGovernance_])
    Results!: mjBizAppsCommitteesMeetingGovernance_[];

    @Field(() => String, { nullable: true })
    UserViewRunID?: string;

    @Field(() => Int, { nullable: true })
    RowCount!: number;

    @Field(() => Int, { nullable: true })
    TotalRowCount!: number;

    @Field(() => Int, { nullable: true })
    ExecutionTime!: number;

    @Field({ nullable: true })
    ErrorMessage?: string;

    @Field(() => Boolean, { nullable: false })
    Success!: boolean;
}

@Resolver(mjBizAppsCommitteesMeetingGovernance_)
export class mjBizAppsCommitteesMeetingGovernanceResolver extends ResolverBase {
    @Query(() => RunmjBizAppsCommitteesMeetingGovernanceViewResult)
    async RunmjBizAppsCommitteesMeetingGovernanceViewByID(@Arg('input', () => RunViewByIDInput) input: RunViewByIDInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByIDGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesMeetingGovernanceViewResult)
    async RunmjBizAppsCommitteesMeetingGovernanceViewByName(@Arg('input', () => RunViewByNameInput) input: RunViewByNameInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByNameGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesMeetingGovernanceViewResult)
    async RunmjBizAppsCommitteesMeetingGovernanceDynamicView(@Arg('input', () => RunDynamicViewInput) input: RunDynamicViewInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        input.EntityName = 'Committees: Meeting Governances';
        return super.RunDynamicViewGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => mjBizAppsCommitteesMeetingGovernance_, { nullable: true })
    async mjBizAppsCommitteesMeetingGovernance(@Arg('ID', () => String) ID: string, @Ctx() { userPayload, providers }: AppContext): Promise<mjBizAppsCommitteesMeetingGovernance_ | null> {
        this.CheckUserReadPermissions('Committees: Meeting Governances', userPayload);
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        const sSQL = `SELECT * FROM ${provider.QuoteSchemaAndView('__mj_BizAppsCommittees', 'vwMeetingGovernances')} WHERE ${provider.QuoteIdentifier('ID')}=${provider.BuildParameterPlaceholder(0)} ` + this.getRowLevelSecurityWhereClause(provider, 'Committees: Meeting Governances', userPayload, EntityPermissionType.Read, 'AND');
        const rows = await provider.ExecuteSQL(sSQL, [ID], undefined, this.GetUserFromPayload(userPayload));
        const result = await this.MapFieldNamesToCodeNames('Committees: Meeting Governances', rows && rows.length > 0 ? rows[0] : null, this.GetUserFromPayload(userPayload));
        return result as mjBizAppsCommitteesMeetingGovernance_ | null;
    }

    @Mutation(() => mjBizAppsCommitteesMeetingGovernance_)
    async CreatemjBizAppsCommitteesMeetingGovernance(
        @Arg('input', () => CreatemjBizAppsCommitteesMeetingGovernanceInput) input: CreatemjBizAppsCommitteesMeetingGovernanceInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.CreateRecord('Committees: Meeting Governances', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesMeetingGovernance_)
    async UpdatemjBizAppsCommitteesMeetingGovernance(
        @Arg('input', () => UpdatemjBizAppsCommitteesMeetingGovernanceInput) input: UpdatemjBizAppsCommitteesMeetingGovernanceInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.UpdateRecord('Committees: Meeting Governances', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesMeetingGovernance_)
    async DeletemjBizAppsCommitteesMeetingGovernance(@Arg('ID', () => String) ID: string, @Arg('options___', () => DeleteOptionsInput) options: DeleteOptionsInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadWriteProvider(providers);
        const key = new CompositeKey([{ FieldName: 'ID', Value: ID }]);
        return this.DeleteRecord('Committees: Meeting Governances', key, options, provider, userPayload, pubSub);
    }
}

//****************************************************************************
// ENTITY CLASS for Committees: Memberships
//****************************************************************************
@ObjectType({ description: "Person assignments to committees with roles and terms" })
export class mjBizAppsCommitteesMembership_ {
    @Field()
    @MaxLength(36)
    ID!: string;

    @Field()
    @MaxLength(36)
    PersonID!: string;

    @Field()
    @MaxLength(36)
    RoleID!: string;

    @Field()
    @MaxLength(36)
    TermID!: string;

    @Field()
    StartDate!: Date;

    @Field({ nullable: true })
    EndDate?: Date | null;

    @Field()
    @MaxLength(50)
    Status!: string;

    @Field({ nullable: true })
    @MaxLength(100)
    EndReason?: string | null;

    @Field({ nullable: true })
    Notes?: string | null;

    @Field()
    _mj__CreatedAt!: Date;

    @Field()
    _mj__UpdatedAt!: Date;

    @Field({ nullable: true })
    @MaxLength(20)
    RenewalIntent?: string | null;

    @Field({ nullable: true })
    @MaxLength(250)
    Person?: string | null;

    @Field({ nullable: true })
    @MaxLength(100)
    Role?: string | null;

    @Field({ nullable: true })
    @MaxLength(200)
    Term?: string | null;

    @Field(() => [String], { nullable: true, description: `Field-level security: when non-null, the fields on this entity the calling user may read. Any other field arriving as null was withheld by the server rather than genuinely empty. Null for callers with no field restrictions.` })
    ReadableFields___?: string[];
}

//****************************************************************************
// INPUT TYPE for Committees: Memberships
//****************************************************************************
@InputType()
export class CreatemjBizAppsCommitteesMembershipInput {
    @Field({ nullable: true })
    ID?: string | null;

    @Field({ nullable: true })
    PersonID?: string;

    @Field({ nullable: true })
    RoleID?: string;

    @Field({ nullable: true })
    TermID?: string;

    @Field({ nullable: true })
    StartDate?: Date;

    @Field({ nullable: true })
    EndDate?: Date | null;

    @Field({ nullable: true })
    Status?: string;

    @Field({ nullable: true })
    EndReason?: string | null;

    @Field({ nullable: true })
    Notes?: string | null;

    @Field({ nullable: true })
    RenewalIntent?: string | null;

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// INPUT TYPE for Committees: Memberships
//****************************************************************************
@InputType()
export class UpdatemjBizAppsCommitteesMembershipInput {
    @Field()
    ID!: string;

    @Field({ nullable: true })
    PersonID?: string | null;

    @Field({ nullable: true })
    RoleID?: string | null;

    @Field({ nullable: true })
    TermID?: string | null;

    @Field({ nullable: true })
    StartDate?: Date | null;

    @Field({ nullable: true })
    EndDate?: Date | null;

    @Field({ nullable: true })
    Status?: string | null;

    @Field({ nullable: true })
    EndReason?: string | null;

    @Field({ nullable: true })
    Notes?: string | null;

    @Field({ nullable: true })
    RenewalIntent?: string | null;

    @Field(() => [KeyValuePairInput], { nullable: true })
    OldValues___?: KeyValuePairInput[];

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// RESOLVER for Committees: Memberships
//****************************************************************************
@ObjectType()
export class RunmjBizAppsCommitteesMembershipViewResult {
    @Field(() => [mjBizAppsCommitteesMembership_])
    Results!: mjBizAppsCommitteesMembership_[];

    @Field(() => String, { nullable: true })
    UserViewRunID?: string;

    @Field(() => Int, { nullable: true })
    RowCount!: number;

    @Field(() => Int, { nullable: true })
    TotalRowCount!: number;

    @Field(() => Int, { nullable: true })
    ExecutionTime!: number;

    @Field({ nullable: true })
    ErrorMessage?: string;

    @Field(() => Boolean, { nullable: false })
    Success!: boolean;
}

@Resolver(mjBizAppsCommitteesMembership_)
export class mjBizAppsCommitteesMembershipResolver extends ResolverBase {
    @Query(() => RunmjBizAppsCommitteesMembershipViewResult)
    async RunmjBizAppsCommitteesMembershipViewByID(@Arg('input', () => RunViewByIDInput) input: RunViewByIDInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByIDGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesMembershipViewResult)
    async RunmjBizAppsCommitteesMembershipViewByName(@Arg('input', () => RunViewByNameInput) input: RunViewByNameInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByNameGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesMembershipViewResult)
    async RunmjBizAppsCommitteesMembershipDynamicView(@Arg('input', () => RunDynamicViewInput) input: RunDynamicViewInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        input.EntityName = 'Committees: Memberships';
        return super.RunDynamicViewGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => mjBizAppsCommitteesMembership_, { nullable: true })
    async mjBizAppsCommitteesMembership(@Arg('ID', () => String) ID: string, @Ctx() { userPayload, providers }: AppContext): Promise<mjBizAppsCommitteesMembership_ | null> {
        this.CheckUserReadPermissions('Committees: Memberships', userPayload);
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        const sSQL = `SELECT * FROM ${provider.QuoteSchemaAndView('__mj_BizAppsCommittees', 'vwMemberships')} WHERE ${provider.QuoteIdentifier('ID')}=${provider.BuildParameterPlaceholder(0)} ` + this.getRowLevelSecurityWhereClause(provider, 'Committees: Memberships', userPayload, EntityPermissionType.Read, 'AND');
        const rows = await provider.ExecuteSQL(sSQL, [ID], undefined, this.GetUserFromPayload(userPayload));
        const result = await this.MapFieldNamesToCodeNames('Committees: Memberships', rows && rows.length > 0 ? rows[0] : null, this.GetUserFromPayload(userPayload));
        return result as mjBizAppsCommitteesMembership_ | null;
    }

    @Mutation(() => mjBizAppsCommitteesMembership_)
    async CreatemjBizAppsCommitteesMembership(
        @Arg('input', () => CreatemjBizAppsCommitteesMembershipInput) input: CreatemjBizAppsCommitteesMembershipInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.CreateRecord('Committees: Memberships', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesMembership_)
    async UpdatemjBizAppsCommitteesMembership(
        @Arg('input', () => UpdatemjBizAppsCommitteesMembershipInput) input: UpdatemjBizAppsCommitteesMembershipInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.UpdateRecord('Committees: Memberships', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesMembership_)
    async DeletemjBizAppsCommitteesMembership(@Arg('ID', () => String) ID: string, @Arg('options___', () => DeleteOptionsInput) options: DeleteOptionsInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadWriteProvider(providers);
        const key = new CompositeKey([{ FieldName: 'ID', Value: ID }]);
        return this.DeleteRecord('Committees: Memberships', key, options, provider, userPayload, pubSub);
    }
}

//****************************************************************************
// ENTITY CLASS for Committees: Minutes
//****************************************************************************
@ObjectType({ description: "Meeting minutes with approval tracking; stored as markdown Content or linked Artifact" })
export class mjBizAppsCommitteesMinute_ {
    @Field()
    @MaxLength(36)
    ID!: string;

    @Field({ nullable: true })
    @MaxLength(36)
    ArtifactID?: string | null;

    @Field({ nullable: true })
    @MaxLength(36)
    MeetingID?: string | null;

    @Field({ nullable: true })
    Content?: string | null;

    @Field()
    @MaxLength(50)
    ApprovalStatus!: string;

    @Field({ nullable: true })
    ApprovedAt?: Date | null;

    @Field({ nullable: true })
    @MaxLength(36)
    ApprovedByMeetingID?: string | null;

    @Field({ nullable: true })
    Notes?: string | null;

    @Field()
    _mj__CreatedAt!: Date;

    @Field()
    _mj__UpdatedAt!: Date;

    @Field({ nullable: true })
    @MaxLength(36)
    MJArtifactID?: string | null;

    @Field({ nullable: true })
    @MaxLength(36)
    ApprovedArtifactVersionID?: string | null;

    @Field({ nullable: true })
    @MaxLength(255)
    Artifact?: string | null;

    @Field({ nullable: true })
    @MaxLength(255)
    Meeting?: string | null;

    @Field({ nullable: true })
    @MaxLength(255)
    ApprovedByMeeting?: string | null;

    @Field({ nullable: true })
    @MaxLength(255)
    MJArtifact?: string | null;

    @Field({ nullable: true })
    @MaxLength(255)
    ApprovedArtifactVersion?: string | null;

    @Field(() => [String], { nullable: true, description: `Field-level security: when non-null, the fields on this entity the calling user may read. Any other field arriving as null was withheld by the server rather than genuinely empty. Null for callers with no field restrictions.` })
    ReadableFields___?: string[];
}

//****************************************************************************
// INPUT TYPE for Committees: Minutes
//****************************************************************************
@InputType()
export class CreatemjBizAppsCommitteesMinuteInput {
    @Field({ nullable: true })
    ID?: string | null;

    @Field({ nullable: true })
    ArtifactID?: string | null;

    @Field({ nullable: true })
    MeetingID?: string | null;

    @Field({ nullable: true })
    Content?: string | null;

    @Field({ nullable: true })
    ApprovalStatus?: string;

    @Field({ nullable: true })
    ApprovedAt?: Date | null;

    @Field({ nullable: true })
    ApprovedByMeetingID?: string | null;

    @Field({ nullable: true })
    Notes?: string | null;

    @Field({ nullable: true })
    MJArtifactID?: string | null;

    @Field({ nullable: true })
    ApprovedArtifactVersionID?: string | null;

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// INPUT TYPE for Committees: Minutes
//****************************************************************************
@InputType()
export class UpdatemjBizAppsCommitteesMinuteInput {
    @Field()
    ID!: string;

    @Field({ nullable: true })
    ArtifactID?: string | null;

    @Field({ nullable: true })
    MeetingID?: string | null;

    @Field({ nullable: true })
    Content?: string | null;

    @Field({ nullable: true })
    ApprovalStatus?: string | null;

    @Field({ nullable: true })
    ApprovedAt?: Date | null;

    @Field({ nullable: true })
    ApprovedByMeetingID?: string | null;

    @Field({ nullable: true })
    Notes?: string | null;

    @Field({ nullable: true })
    MJArtifactID?: string | null;

    @Field({ nullable: true })
    ApprovedArtifactVersionID?: string | null;

    @Field(() => [KeyValuePairInput], { nullable: true })
    OldValues___?: KeyValuePairInput[];

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// RESOLVER for Committees: Minutes
//****************************************************************************
@ObjectType()
export class RunmjBizAppsCommitteesMinuteViewResult {
    @Field(() => [mjBizAppsCommitteesMinute_])
    Results!: mjBizAppsCommitteesMinute_[];

    @Field(() => String, { nullable: true })
    UserViewRunID?: string;

    @Field(() => Int, { nullable: true })
    RowCount!: number;

    @Field(() => Int, { nullable: true })
    TotalRowCount!: number;

    @Field(() => Int, { nullable: true })
    ExecutionTime!: number;

    @Field({ nullable: true })
    ErrorMessage?: string;

    @Field(() => Boolean, { nullable: false })
    Success!: boolean;
}

@Resolver(mjBizAppsCommitteesMinute_)
export class mjBizAppsCommitteesMinuteResolver extends ResolverBase {
    @Query(() => RunmjBizAppsCommitteesMinuteViewResult)
    async RunmjBizAppsCommitteesMinuteViewByID(@Arg('input', () => RunViewByIDInput) input: RunViewByIDInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByIDGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesMinuteViewResult)
    async RunmjBizAppsCommitteesMinuteViewByName(@Arg('input', () => RunViewByNameInput) input: RunViewByNameInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByNameGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesMinuteViewResult)
    async RunmjBizAppsCommitteesMinuteDynamicView(@Arg('input', () => RunDynamicViewInput) input: RunDynamicViewInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        input.EntityName = 'Committees: Minutes';
        return super.RunDynamicViewGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => mjBizAppsCommitteesMinute_, { nullable: true })
    async mjBizAppsCommitteesMinute(@Arg('ID', () => String) ID: string, @Ctx() { userPayload, providers }: AppContext): Promise<mjBizAppsCommitteesMinute_ | null> {
        this.CheckUserReadPermissions('Committees: Minutes', userPayload);
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        const sSQL = `SELECT * FROM ${provider.QuoteSchemaAndView('__mj_BizAppsCommittees', 'vwMinutes')} WHERE ${provider.QuoteIdentifier('ID')}=${provider.BuildParameterPlaceholder(0)} ` + this.getRowLevelSecurityWhereClause(provider, 'Committees: Minutes', userPayload, EntityPermissionType.Read, 'AND');
        const rows = await provider.ExecuteSQL(sSQL, [ID], undefined, this.GetUserFromPayload(userPayload));
        const result = await this.MapFieldNamesToCodeNames('Committees: Minutes', rows && rows.length > 0 ? rows[0] : null, this.GetUserFromPayload(userPayload));
        return result as mjBizAppsCommitteesMinute_ | null;
    }

    @Mutation(() => mjBizAppsCommitteesMinute_)
    async CreatemjBizAppsCommitteesMinute(
        @Arg('input', () => CreatemjBizAppsCommitteesMinuteInput) input: CreatemjBizAppsCommitteesMinuteInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.CreateRecord('Committees: Minutes', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesMinute_)
    async UpdatemjBizAppsCommitteesMinute(
        @Arg('input', () => UpdatemjBizAppsCommitteesMinuteInput) input: UpdatemjBizAppsCommitteesMinuteInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.UpdateRecord('Committees: Minutes', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesMinute_)
    async DeletemjBizAppsCommitteesMinute(@Arg('ID', () => String) ID: string, @Arg('options___', () => DeleteOptionsInput) options: DeleteOptionsInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadWriteProvider(providers);
        const key = new CompositeKey([{ FieldName: 'ID', Value: ID }]);
        return this.DeleteRecord('Committees: Minutes', key, options, provider, userPayload, pubSub);
    }
}

//****************************************************************************
// ENTITY CLASS for Committees: Motions
//****************************************************************************
@ObjectType({ description: "Formal motions put to vote during committee meetings" })
export class mjBizAppsCommitteesMotion_ {
    @Field()
    @MaxLength(36)
    ID!: string;

    @Field({ nullable: true })
    @MaxLength(36)
    MeetingID?: string | null;

    @Field({ nullable: true })
    @MaxLength(36)
    AgendaItemID?: string | null;

    @Field(() => Int)
    Sequence!: number;

    @Field()
    @MaxLength(255)
    Name!: string;

    @Field({ nullable: true })
    Description?: string | null;

    @Field({ nullable: true })
    @MaxLength(36)
    MovedByMembershipID?: string | null;

    @Field({ nullable: true })
    @MaxLength(36)
    SecondedByMembershipID?: string | null;

    @Field()
    @MaxLength(50)
    Result!: string;

    @Field({ nullable: true })
    @MaxLength(255)
    ResultSummary?: string | null;

    @Field(() => Int, { nullable: true })
    YesCount?: number | null;

    @Field(() => Int, { nullable: true })
    NoCount?: number | null;

    @Field(() => Int, { nullable: true })
    AbstainCount?: number | null;

    @Field({ nullable: true })
    Notes?: string | null;

    @Field()
    _mj__CreatedAt!: Date;

    @Field()
    _mj__UpdatedAt!: Date;

    @Field({ nullable: true })
    @MaxLength(36)
    CommitteeID?: string | null;

    @Field({ nullable: true })
    @MaxLength(36)
    VotingElectionID?: string | null;

    @Field({ nullable: true })
    @MaxLength(255)
    Meeting?: string | null;

    @Field({ nullable: true })
    @MaxLength(500)
    AgendaItem?: string | null;

    @Field({ nullable: true })
    @MaxLength(200)
    Committee?: string | null;

    @Field({ nullable: true })
    @MaxLength(255)
    VotingElection?: string | null;

    @Field(() => [String], { nullable: true, description: `Field-level security: when non-null, the fields on this entity the calling user may read. Any other field arriving as null was withheld by the server rather than genuinely empty. Null for callers with no field restrictions.` })
    ReadableFields___?: string[];
}

//****************************************************************************
// INPUT TYPE for Committees: Motions
//****************************************************************************
@InputType()
export class CreatemjBizAppsCommitteesMotionInput {
    @Field({ nullable: true })
    ID?: string | null;

    @Field({ nullable: true })
    MeetingID?: string | null;

    @Field({ nullable: true })
    AgendaItemID?: string | null;

    @Field(() => Int, { nullable: true })
    Sequence?: number;

    @Field({ nullable: true })
    Name?: string;

    @Field({ nullable: true })
    Description?: string | null;

    @Field({ nullable: true })
    MovedByMembershipID?: string | null;

    @Field({ nullable: true })
    SecondedByMembershipID?: string | null;

    @Field({ nullable: true })
    Result?: string;

    @Field({ nullable: true })
    ResultSummary?: string | null;

    @Field(() => Int, { nullable: true })
    YesCount?: number | null;

    @Field(() => Int, { nullable: true })
    NoCount?: number | null;

    @Field(() => Int, { nullable: true })
    AbstainCount?: number | null;

    @Field({ nullable: true })
    Notes?: string | null;

    @Field({ nullable: true })
    CommitteeID?: string | null;

    @Field({ nullable: true })
    VotingElectionID?: string | null;

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// INPUT TYPE for Committees: Motions
//****************************************************************************
@InputType()
export class UpdatemjBizAppsCommitteesMotionInput {
    @Field()
    ID!: string;

    @Field({ nullable: true })
    MeetingID?: string | null;

    @Field({ nullable: true })
    AgendaItemID?: string | null;

    @Field(() => Int, { nullable: true })
    Sequence?: number | null;

    @Field({ nullable: true })
    Name?: string | null;

    @Field({ nullable: true })
    Description?: string | null;

    @Field({ nullable: true })
    MovedByMembershipID?: string | null;

    @Field({ nullable: true })
    SecondedByMembershipID?: string | null;

    @Field({ nullable: true })
    Result?: string | null;

    @Field({ nullable: true })
    ResultSummary?: string | null;

    @Field(() => Int, { nullable: true })
    YesCount?: number | null;

    @Field(() => Int, { nullable: true })
    NoCount?: number | null;

    @Field(() => Int, { nullable: true })
    AbstainCount?: number | null;

    @Field({ nullable: true })
    Notes?: string | null;

    @Field({ nullable: true })
    CommitteeID?: string | null;

    @Field({ nullable: true })
    VotingElectionID?: string | null;

    @Field(() => [KeyValuePairInput], { nullable: true })
    OldValues___?: KeyValuePairInput[];

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// RESOLVER for Committees: Motions
//****************************************************************************
@ObjectType()
export class RunmjBizAppsCommitteesMotionViewResult {
    @Field(() => [mjBizAppsCommitteesMotion_])
    Results!: mjBizAppsCommitteesMotion_[];

    @Field(() => String, { nullable: true })
    UserViewRunID?: string;

    @Field(() => Int, { nullable: true })
    RowCount!: number;

    @Field(() => Int, { nullable: true })
    TotalRowCount!: number;

    @Field(() => Int, { nullable: true })
    ExecutionTime!: number;

    @Field({ nullable: true })
    ErrorMessage?: string;

    @Field(() => Boolean, { nullable: false })
    Success!: boolean;
}

@Resolver(mjBizAppsCommitteesMotion_)
export class mjBizAppsCommitteesMotionResolver extends ResolverBase {
    @Query(() => RunmjBizAppsCommitteesMotionViewResult)
    async RunmjBizAppsCommitteesMotionViewByID(@Arg('input', () => RunViewByIDInput) input: RunViewByIDInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByIDGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesMotionViewResult)
    async RunmjBizAppsCommitteesMotionViewByName(@Arg('input', () => RunViewByNameInput) input: RunViewByNameInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByNameGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesMotionViewResult)
    async RunmjBizAppsCommitteesMotionDynamicView(@Arg('input', () => RunDynamicViewInput) input: RunDynamicViewInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        input.EntityName = 'Committees: Motions';
        return super.RunDynamicViewGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => mjBizAppsCommitteesMotion_, { nullable: true })
    async mjBizAppsCommitteesMotion(@Arg('ID', () => String) ID: string, @Ctx() { userPayload, providers }: AppContext): Promise<mjBizAppsCommitteesMotion_ | null> {
        this.CheckUserReadPermissions('Committees: Motions', userPayload);
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        const sSQL = `SELECT * FROM ${provider.QuoteSchemaAndView('__mj_BizAppsCommittees', 'vwMotions')} WHERE ${provider.QuoteIdentifier('ID')}=${provider.BuildParameterPlaceholder(0)} ` + this.getRowLevelSecurityWhereClause(provider, 'Committees: Motions', userPayload, EntityPermissionType.Read, 'AND');
        const rows = await provider.ExecuteSQL(sSQL, [ID], undefined, this.GetUserFromPayload(userPayload));
        const result = await this.MapFieldNamesToCodeNames('Committees: Motions', rows && rows.length > 0 ? rows[0] : null, this.GetUserFromPayload(userPayload));
        return result as mjBizAppsCommitteesMotion_ | null;
    }

    @Mutation(() => mjBizAppsCommitteesMotion_)
    async CreatemjBizAppsCommitteesMotion(
        @Arg('input', () => CreatemjBizAppsCommitteesMotionInput) input: CreatemjBizAppsCommitteesMotionInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.CreateRecord('Committees: Motions', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesMotion_)
    async UpdatemjBizAppsCommitteesMotion(
        @Arg('input', () => UpdatemjBizAppsCommitteesMotionInput) input: UpdatemjBizAppsCommitteesMotionInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.UpdateRecord('Committees: Motions', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesMotion_)
    async DeletemjBizAppsCommitteesMotion(@Arg('ID', () => String) ID: string, @Arg('options___', () => DeleteOptionsInput) options: DeleteOptionsInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadWriteProvider(providers);
        const key = new CompositeKey([{ FieldName: 'ID', Value: ID }]);
        return this.DeleteRecord('Committees: Motions', key, options, provider, userPayload, pubSub);
    }
}

//****************************************************************************
// ENTITY CLASS for Committees: Roles
//****************************************************************************
@ObjectType({ description: "Roles that members can hold on committees" })
export class mjBizAppsCommitteesRole_ {
    @Field()
    @MaxLength(36)
    ID!: string;

    @Field()
    @MaxLength(100)
    Name!: string;

    @Field({ nullable: true })
    Description?: string | null;

    @Field(() => Boolean)
    IsOfficer!: boolean;

    @Field(() => Boolean)
    IsVotingRole!: boolean;

    @Field({ nullable: true })
    DefaultPermissionsJSON?: string | null;

    @Field(() => Int)
    Sequence!: number;

    @Field()
    _mj__CreatedAt!: Date;

    @Field()
    _mj__UpdatedAt!: Date;

    @Field(() => [String], { nullable: true, description: `Field-level security: when non-null, the fields on this entity the calling user may read. Any other field arriving as null was withheld by the server rather than genuinely empty. Null for callers with no field restrictions.` })
    ReadableFields___?: string[];
}

//****************************************************************************
// INPUT TYPE for Committees: Roles
//****************************************************************************
@InputType()
export class CreatemjBizAppsCommitteesRoleInput {
    @Field({ nullable: true })
    ID?: string | null;

    @Field({ nullable: true })
    Name?: string;

    @Field({ nullable: true })
    Description?: string | null;

    @Field(() => Boolean, { nullable: true })
    IsOfficer?: boolean;

    @Field(() => Boolean, { nullable: true })
    IsVotingRole?: boolean;

    @Field({ nullable: true })
    DefaultPermissionsJSON?: string | null;

    @Field(() => Int, { nullable: true })
    Sequence?: number;

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// INPUT TYPE for Committees: Roles
//****************************************************************************
@InputType()
export class UpdatemjBizAppsCommitteesRoleInput {
    @Field()
    ID!: string;

    @Field({ nullable: true })
    Name?: string | null;

    @Field({ nullable: true })
    Description?: string | null;

    @Field(() => Boolean, { nullable: true })
    IsOfficer?: boolean | null;

    @Field(() => Boolean, { nullable: true })
    IsVotingRole?: boolean | null;

    @Field({ nullable: true })
    DefaultPermissionsJSON?: string | null;

    @Field(() => Int, { nullable: true })
    Sequence?: number | null;

    @Field(() => [KeyValuePairInput], { nullable: true })
    OldValues___?: KeyValuePairInput[];

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// RESOLVER for Committees: Roles
//****************************************************************************
@ObjectType()
export class RunmjBizAppsCommitteesRoleViewResult {
    @Field(() => [mjBizAppsCommitteesRole_])
    Results!: mjBizAppsCommitteesRole_[];

    @Field(() => String, { nullable: true })
    UserViewRunID?: string;

    @Field(() => Int, { nullable: true })
    RowCount!: number;

    @Field(() => Int, { nullable: true })
    TotalRowCount!: number;

    @Field(() => Int, { nullable: true })
    ExecutionTime!: number;

    @Field({ nullable: true })
    ErrorMessage?: string;

    @Field(() => Boolean, { nullable: false })
    Success!: boolean;
}

@Resolver(mjBizAppsCommitteesRole_)
export class mjBizAppsCommitteesRoleResolver extends ResolverBase {
    @Query(() => RunmjBizAppsCommitteesRoleViewResult)
    async RunmjBizAppsCommitteesRoleViewByID(@Arg('input', () => RunViewByIDInput) input: RunViewByIDInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByIDGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesRoleViewResult)
    async RunmjBizAppsCommitteesRoleViewByName(@Arg('input', () => RunViewByNameInput) input: RunViewByNameInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByNameGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesRoleViewResult)
    async RunmjBizAppsCommitteesRoleDynamicView(@Arg('input', () => RunDynamicViewInput) input: RunDynamicViewInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        input.EntityName = 'Committees: Roles';
        return super.RunDynamicViewGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => mjBizAppsCommitteesRole_, { nullable: true })
    async mjBizAppsCommitteesRole(@Arg('ID', () => String) ID: string, @Ctx() { userPayload, providers }: AppContext): Promise<mjBizAppsCommitteesRole_ | null> {
        this.CheckUserReadPermissions('Committees: Roles', userPayload);
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        const sSQL = `SELECT * FROM ${provider.QuoteSchemaAndView('__mj_BizAppsCommittees', 'vwRoles')} WHERE ${provider.QuoteIdentifier('ID')}=${provider.BuildParameterPlaceholder(0)} ` + this.getRowLevelSecurityWhereClause(provider, 'Committees: Roles', userPayload, EntityPermissionType.Read, 'AND');
        const rows = await provider.ExecuteSQL(sSQL, [ID], undefined, this.GetUserFromPayload(userPayload));
        const result = await this.MapFieldNamesToCodeNames('Committees: Roles', rows && rows.length > 0 ? rows[0] : null, this.GetUserFromPayload(userPayload));
        return result as mjBizAppsCommitteesRole_ | null;
    }

    @Mutation(() => mjBizAppsCommitteesRole_)
    async CreatemjBizAppsCommitteesRole(
        @Arg('input', () => CreatemjBizAppsCommitteesRoleInput) input: CreatemjBizAppsCommitteesRoleInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.CreateRecord('Committees: Roles', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesRole_)
    async UpdatemjBizAppsCommitteesRole(
        @Arg('input', () => UpdatemjBizAppsCommitteesRoleInput) input: UpdatemjBizAppsCommitteesRoleInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.UpdateRecord('Committees: Roles', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesRole_)
    async DeletemjBizAppsCommitteesRole(@Arg('ID', () => String) ID: string, @Arg('options___', () => DeleteOptionsInput) options: DeleteOptionsInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadWriteProvider(providers);
        const key = new CompositeKey([{ FieldName: 'ID', Value: ID }]);
        return this.DeleteRecord('Committees: Roles', key, options, provider, userPayload, pubSub);
    }
}

//****************************************************************************
// ENTITY CLASS for Committees: Terms
//****************************************************************************
@ObjectType({ description: "Committee term cycle: an IsA subtype of __mj_BizAppsCollaboration.Space sharing Space.ID, parented under the Committee Space via Space.ParentID." })
export class mjBizAppsCommitteesTerm_ {
    @Field()
    @MaxLength(36)
    ID!: string;

    @Field()
    @MaxLength(50)
    Status!: string;

    @Field()
    _mj__CreatedAt!: Date;

    @Field()
    _mj__UpdatedAt!: Date;

    @Field()
    @MaxLength(36)
    SpaceTypeID!: string;

    @Field({ nullable: true })
    @MaxLength(36)
    ParentID?: string | null;

    @Field()
    @MaxLength(200)
    Name!: string;

    @Field({ nullable: true })
    Description?: string | null;

    @Field()
    @MaxLength(36)
    OwnerID!: string;

    @Field(() => Boolean)
    InheritsMembership!: boolean;

    @Field()
    @MaxLength(30)
    AgentRetrieval!: string;

    @Field({ nullable: true })
    StartedAt?: Date | null;

    @Field({ nullable: true })
    ClosedAt?: Date | null;

    @Field(() => Boolean)
    AllowParentAssignees!: boolean;

    @Field({ nullable: true })
    PlannedCloseAt?: Date | null;

    @Field({ nullable: true })
    @MaxLength(100)
    IconClass?: string | null;

    @Field({ nullable: true })
    @MaxLength(50)
    Color?: string | null;

    @Field({ nullable: true })
    @MaxLength(1000)
    BackgroundImageURL?: string | null;

    @Field({ nullable: true })
    Configuration?: string | null;

    @Field({ nullable: true })
    @MaxLength(36)
    StatusID?: string | null;

    @Field({ nullable: true })
    ImageURL?: string | null;

    @Field(() => [String], { nullable: true, description: `Field-level security: when non-null, the fields on this entity the calling user may read. Any other field arriving as null was withheld by the server rather than genuinely empty. Null for callers with no field restrictions.` })
    ReadableFields___?: string[];
}

//****************************************************************************
// INPUT TYPE for Committees: Terms
//****************************************************************************
@InputType()
export class CreatemjBizAppsCommitteesTermInput {
    @Field({ nullable: true })
    ID?: string | null;

    @Field({ nullable: true })
    Status?: string;

    @Field({ nullable: true })
    SpaceTypeID?: string;

    @Field({ nullable: true })
    ParentID?: string | null;

    @Field({ nullable: true })
    Name?: string;

    @Field({ nullable: true })
    Description?: string | null;

    @Field({ nullable: true })
    OwnerID?: string;

    @Field(() => Boolean, { nullable: true })
    InheritsMembership?: boolean;

    @Field({ nullable: true })
    AgentRetrieval?: string;

    @Field({ nullable: true })
    StartedAt?: Date | null;

    @Field({ nullable: true })
    ClosedAt?: Date | null;

    @Field(() => Boolean, { nullable: true })
    AllowParentAssignees?: boolean;

    @Field({ nullable: true })
    PlannedCloseAt?: Date | null;

    @Field({ nullable: true })
    IconClass?: string | null;

    @Field({ nullable: true })
    Color?: string | null;

    @Field({ nullable: true })
    BackgroundImageURL?: string | null;

    @Field({ nullable: true })
    Configuration?: string | null;

    @Field({ nullable: true })
    StatusID?: string | null;

    @Field({ nullable: true })
    ImageURL?: string | null;

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// INPUT TYPE for Committees: Terms
//****************************************************************************
@InputType()
export class UpdatemjBizAppsCommitteesTermInput {
    @Field()
    ID!: string;

    @Field({ nullable: true })
    Status?: string | null;

    @Field({ nullable: true })
    SpaceTypeID?: string | null;

    @Field({ nullable: true })
    ParentID?: string | null;

    @Field({ nullable: true })
    Name?: string | null;

    @Field({ nullable: true })
    Description?: string | null;

    @Field({ nullable: true })
    OwnerID?: string | null;

    @Field(() => Boolean, { nullable: true })
    InheritsMembership?: boolean | null;

    @Field({ nullable: true })
    AgentRetrieval?: string | null;

    @Field({ nullable: true })
    StartedAt?: Date | null;

    @Field({ nullable: true })
    ClosedAt?: Date | null;

    @Field(() => Boolean, { nullable: true })
    AllowParentAssignees?: boolean | null;

    @Field({ nullable: true })
    PlannedCloseAt?: Date | null;

    @Field({ nullable: true })
    IconClass?: string | null;

    @Field({ nullable: true })
    Color?: string | null;

    @Field({ nullable: true })
    BackgroundImageURL?: string | null;

    @Field({ nullable: true })
    Configuration?: string | null;

    @Field({ nullable: true })
    StatusID?: string | null;

    @Field({ nullable: true })
    ImageURL?: string | null;

    @Field(() => [KeyValuePairInput], { nullable: true })
    OldValues___?: KeyValuePairInput[];

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// RESOLVER for Committees: Terms
//****************************************************************************
@ObjectType()
export class RunmjBizAppsCommitteesTermViewResult {
    @Field(() => [mjBizAppsCommitteesTerm_])
    Results!: mjBizAppsCommitteesTerm_[];

    @Field(() => String, { nullable: true })
    UserViewRunID?: string;

    @Field(() => Int, { nullable: true })
    RowCount!: number;

    @Field(() => Int, { nullable: true })
    TotalRowCount!: number;

    @Field(() => Int, { nullable: true })
    ExecutionTime!: number;

    @Field({ nullable: true })
    ErrorMessage?: string;

    @Field(() => Boolean, { nullable: false })
    Success!: boolean;
}

@Resolver(mjBizAppsCommitteesTerm_)
export class mjBizAppsCommitteesTermResolver extends ResolverBase {
    @Query(() => RunmjBizAppsCommitteesTermViewResult)
    async RunmjBizAppsCommitteesTermViewByID(@Arg('input', () => RunViewByIDInput) input: RunViewByIDInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByIDGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesTermViewResult)
    async RunmjBizAppsCommitteesTermViewByName(@Arg('input', () => RunViewByNameInput) input: RunViewByNameInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByNameGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesTermViewResult)
    async RunmjBizAppsCommitteesTermDynamicView(@Arg('input', () => RunDynamicViewInput) input: RunDynamicViewInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        input.EntityName = 'Committees: Terms';
        return super.RunDynamicViewGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => mjBizAppsCommitteesTerm_, { nullable: true })
    async mjBizAppsCommitteesTerm(@Arg('ID', () => String) ID: string, @Ctx() { userPayload, providers }: AppContext): Promise<mjBizAppsCommitteesTerm_ | null> {
        this.CheckUserReadPermissions('Committees: Terms', userPayload);
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        const sSQL = `SELECT * FROM ${provider.QuoteSchemaAndView('__mj_BizAppsCommittees', 'vwTerms')} WHERE ${provider.QuoteIdentifier('ID')}=${provider.BuildParameterPlaceholder(0)} ` + this.getRowLevelSecurityWhereClause(provider, 'Committees: Terms', userPayload, EntityPermissionType.Read, 'AND');
        const rows = await provider.ExecuteSQL(sSQL, [ID], undefined, this.GetUserFromPayload(userPayload));
        const result = await this.MapFieldNamesToCodeNames('Committees: Terms', rows && rows.length > 0 ? rows[0] : null, this.GetUserFromPayload(userPayload));
        return result as mjBizAppsCommitteesTerm_ | null;
    }

    @Mutation(() => mjBizAppsCommitteesTerm_)
    async CreatemjBizAppsCommitteesTerm(
        @Arg('input', () => CreatemjBizAppsCommitteesTermInput) input: CreatemjBizAppsCommitteesTermInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.CreateRecord('Committees: Terms', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesTerm_)
    async UpdatemjBizAppsCommitteesTerm(
        @Arg('input', () => UpdatemjBizAppsCommitteesTermInput) input: UpdatemjBizAppsCommitteesTermInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.UpdateRecord('Committees: Terms', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesTerm_)
    async DeletemjBizAppsCommitteesTerm(@Arg('ID', () => String) ID: string, @Arg('options___', () => DeleteOptionsInput) options: DeleteOptionsInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadWriteProvider(providers);
        const key = new CompositeKey([{ FieldName: 'ID', Value: ID }]);
        return this.DeleteRecord('Committees: Terms', key, options, provider, userPayload, pubSub);
    }
}

//****************************************************************************
// ENTITY CLASS for Committees: Types
//****************************************************************************
@ObjectType({ description: "Categories of committees such as Board, Standing, Ad Hoc, Workgroup" })
export class mjBizAppsCommitteesType_ {
    @Field()
    @MaxLength(36)
    ID!: string;

    @Field()
    @MaxLength(100)
    Name!: string;

    @Field({ nullable: true })
    Description?: string | null;

    @Field(() => Boolean)
    IsStandards!: boolean;

    @Field(() => Int, { nullable: true })
    DefaultTermMonths?: number | null;

    @Field({ nullable: true })
    @MaxLength(100)
    IconClass?: string | null;

    @Field()
    _mj__CreatedAt!: Date;

    @Field()
    _mj__UpdatedAt!: Date;

    @Field(() => [String], { nullable: true, description: `Field-level security: when non-null, the fields on this entity the calling user may read. Any other field arriving as null was withheld by the server rather than genuinely empty. Null for callers with no field restrictions.` })
    ReadableFields___?: string[];
}

//****************************************************************************
// INPUT TYPE for Committees: Types
//****************************************************************************
@InputType()
export class CreatemjBizAppsCommitteesTypeInput {
    @Field({ nullable: true })
    ID?: string | null;

    @Field({ nullable: true })
    Name?: string;

    @Field({ nullable: true })
    Description?: string | null;

    @Field(() => Boolean, { nullable: true })
    IsStandards?: boolean;

    @Field(() => Int, { nullable: true })
    DefaultTermMonths?: number | null;

    @Field({ nullable: true })
    IconClass?: string | null;

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// INPUT TYPE for Committees: Types
//****************************************************************************
@InputType()
export class UpdatemjBizAppsCommitteesTypeInput {
    @Field()
    ID!: string;

    @Field({ nullable: true })
    Name?: string | null;

    @Field({ nullable: true })
    Description?: string | null;

    @Field(() => Boolean, { nullable: true })
    IsStandards?: boolean | null;

    @Field(() => Int, { nullable: true })
    DefaultTermMonths?: number | null;

    @Field({ nullable: true })
    IconClass?: string | null;

    @Field(() => [KeyValuePairInput], { nullable: true })
    OldValues___?: KeyValuePairInput[];

    @Field(() => RestoreContextInput, { nullable: true })
    RestoreContext___?: RestoreContextInput;
}

//****************************************************************************
// RESOLVER for Committees: Types
//****************************************************************************
@ObjectType()
export class RunmjBizAppsCommitteesTypeViewResult {
    @Field(() => [mjBizAppsCommitteesType_])
    Results!: mjBizAppsCommitteesType_[];

    @Field(() => String, { nullable: true })
    UserViewRunID?: string;

    @Field(() => Int, { nullable: true })
    RowCount!: number;

    @Field(() => Int, { nullable: true })
    TotalRowCount!: number;

    @Field(() => Int, { nullable: true })
    ExecutionTime!: number;

    @Field({ nullable: true })
    ErrorMessage?: string;

    @Field(() => Boolean, { nullable: false })
    Success!: boolean;
}

@Resolver(mjBizAppsCommitteesType_)
export class mjBizAppsCommitteesTypeResolver extends ResolverBase {
    @Query(() => RunmjBizAppsCommitteesTypeViewResult)
    async RunmjBizAppsCommitteesTypeViewByID(@Arg('input', () => RunViewByIDInput) input: RunViewByIDInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByIDGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesTypeViewResult)
    async RunmjBizAppsCommitteesTypeViewByName(@Arg('input', () => RunViewByNameInput) input: RunViewByNameInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        return super.RunViewByNameGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => RunmjBizAppsCommitteesTypeViewResult)
    async RunmjBizAppsCommitteesTypeDynamicView(@Arg('input', () => RunDynamicViewInput) input: RunDynamicViewInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        input.EntityName = 'Committees: Types';
        return super.RunDynamicViewGeneric(input, provider, userPayload, pubSub);
    }

    @Query(() => mjBizAppsCommitteesType_, { nullable: true })
    async mjBizAppsCommitteesType(@Arg('ID', () => String) ID: string, @Ctx() { userPayload, providers }: AppContext): Promise<mjBizAppsCommitteesType_ | null> {
        this.CheckUserReadPermissions('Committees: Types', userPayload);
        const provider = GetReadOnlyProvider(providers, { allowFallbackToReadWrite: true });
        const sSQL = `SELECT * FROM ${provider.QuoteSchemaAndView('__mj_BizAppsCommittees', 'vwTypes')} WHERE ${provider.QuoteIdentifier('ID')}=${provider.BuildParameterPlaceholder(0)} ` + this.getRowLevelSecurityWhereClause(provider, 'Committees: Types', userPayload, EntityPermissionType.Read, 'AND');
        const rows = await provider.ExecuteSQL(sSQL, [ID], undefined, this.GetUserFromPayload(userPayload));
        const result = await this.MapFieldNamesToCodeNames('Committees: Types', rows && rows.length > 0 ? rows[0] : null, this.GetUserFromPayload(userPayload));
        return result as mjBizAppsCommitteesType_ | null;
    }

    @Mutation(() => mjBizAppsCommitteesType_)
    async CreatemjBizAppsCommitteesType(
        @Arg('input', () => CreatemjBizAppsCommitteesTypeInput) input: CreatemjBizAppsCommitteesTypeInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.CreateRecord('Committees: Types', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesType_)
    async UpdatemjBizAppsCommitteesType(
        @Arg('input', () => UpdatemjBizAppsCommitteesTypeInput) input: UpdatemjBizAppsCommitteesTypeInput,
        @Ctx() { providers, userPayload }: AppContext,
        @PubSub() pubSub: PubSubEngine
    ) {
        const provider = GetReadWriteProvider(providers);
        return this.UpdateRecord('Committees: Types', input, provider, userPayload, pubSub);
    }

    @Mutation(() => mjBizAppsCommitteesType_)
    async DeletemjBizAppsCommitteesType(@Arg('ID', () => String) ID: string, @Arg('options___', () => DeleteOptionsInput) options: DeleteOptionsInput, @Ctx() { providers, userPayload }: AppContext, @PubSub() pubSub: PubSubEngine) {
        const provider = GetReadWriteProvider(providers);
        const key = new CompositeKey([{ FieldName: 'ID', Value: ID }]);
        return this.DeleteRecord('Committees: Types', key, options, provider, userPayload, pubSub);
    }
}
