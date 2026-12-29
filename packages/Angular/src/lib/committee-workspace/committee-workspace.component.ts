import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, Input, inject } from '@angular/core';
import { RegisterClass } from '@memberjunction/global';
import { BaseResourceComponent, NavigationService } from '@memberjunction/ng-shared';
import { ResourceData } from '@memberjunction/core-entities';
import { RunView } from '@memberjunction/core';
import { CommitteesLookupEngine } from '@mj-biz-apps/committees-core/lookup';
import {
    CommitteeArtifactBridgeInput,
    CommitteeHealthService,
    CommitteeTaskService,
    CommitteeTaskRow,
    MinuteArtifactBridgeService,
    MotionService,
    MotionRegisterRow,
    ResolvedCommitteeArtifact,
    TermHygiene,
} from '@mj-biz-apps/committees-core';
import { OpenExternalUrl } from '../shared/open-external-url';
import { NormalizeValidUuid } from '../minutes/minute-dual-read.model';

export type WorkspaceTab = 'overview' | 'roster' | 'meetings' | 'motions' | 'actions' | 'documents';

const COMMITTEES_ENTITY_ID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';

interface RawCommitteeRow {
    ID: string;
    Name: string;
    Status: string;
    IsPublic: boolean;
    Type: string;
    MissionStatement: string | null;
    StartedAt: string | null;
    Parent: string | null;
}

interface CommitteeRow {
    ID: string;
    Name: string;
    Status: string;
    IsPublic: boolean;
    Type: string;
    MissionStatement: string | null;
    FormationDate: string | null;
    ParentCommittee: string | null;
}

interface RawTermRow {
    ID: string;
    ParentID: string;
    Name: string;
    Status: string;
    StartedAt: string | null;
    PlannedCloseAt: string | null;
    ClosedAt: string | null;
}

interface TermRow {
    ID: string;
    CommitteeID: string;
    Name: string;
    Status: string;
    StartDate: string;
    EndDate: string | null;
}

interface MembershipRow { ID: string; TermID: string; PersonID: string; RoleID: string; Status: string; Role: string; Person: string; StartDate: string; }
interface RoleRow { ID: string; Name: string; IsVotingRole: boolean; IsOfficer: boolean; }
interface MeetingLinkRow { MeetingID: string; }
interface RawMeetingRow {
    ID: string;
    Name: string;
    StartsAt: string;
    EndsAt: string | null;
    LocationType: string | null;
    Location: string | null;
    Status: string;
}
interface MeetingRow { ID: string; Name: string; StartDateTime: string; EndDateTime: string | null; LocationType: string | null; LocationText: string | null; Status: string; }
interface WorkspaceArtifactRow extends CommitteeArtifactBridgeInput { ArtifactType: string | null; }
interface MotionElectionRef { ID: string; VotingElectionID: string | null; }
interface ElectionSummaryRow { ID: string; Status: string; }

/**
 * Committee Workspace — one coherent surface per committee (UX v2 screen 02).
 * Migrated to C4 IsA Space fields (`ParentID`, `StartedAt`, `PlannedCloseAt`,
 * `ClosedAt`), `MJ_BizApps_Tasks: Meetings`, and `MJ_BizApps_Voting: Elections`.
 */
@RegisterClass(BaseResourceComponent, 'CommitteeWorkspaceComponent')
@Component({
    standalone: false,
    selector: 'committee-workspace',
    templateUrl: './committee-workspace.component.html',
    styleUrls: ['../shared/design-system.css', '../command-center/command-center-shared.css', './committee-workspace.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommitteeWorkspaceComponent extends BaseResourceComponent implements OnInit {
    IsLoading = true;
    ActiveTab: WorkspaceTab = 'overview';

    Committee: CommitteeRow | null = null;
    Term: TermHygiene | null = null;
    Terms: TermRow[] = [];
    Members: MembershipRow[] = [];
    Officers: MembershipRow[] = [];
    VotingCount = 0;
    Meetings: MeetingRow[] = [];
    OpenActions: CommitteeTaskRow[] = [];
    Artifacts: WorkspaceArtifactRow[] = [];
    ResolvedArtifacts: ResolvedCommitteeArtifact[] = [];
    ArtifactTypeById = new Map<string, string>();
    PreviewArtifact: ResolvedCommitteeArtifact | null = null;
    MotionCount = 0;
    MotionRows: MotionRegisterRow[] = [];
    OpenBallotCount = 0;
    ShowEBallotDialog = false;
    LiveMeetingID: string | null = null;

    private _committeeID: string | null = null;
    @Input()
    set CommitteeID(value: string | null) {
        const prev = this._committeeID;
        this._committeeID = value;
        if (value && value !== prev && !this.IsLoading) void this.reload();
    }
    get CommitteeID(): string | null { return this._committeeID; }

    private readonly cdr = inject(ChangeDetectorRef);
    private readonly navigation = inject(NavigationService);
    private readonly bridgeService = new MinuteArtifactBridgeService();
    private initialized = false;

    private static readonly COMMITTEE_MGMT_APP_ID = 'B5D2C7A4-3E61-4E8B-9F2A-6C815D9E4A02';

    async ngOnInit(): Promise<void> {
        queueMicrotask(() => this.NotifyLoadStarted());
        const fromConfig = this.readCommitteeIdFromConfig();
        if (!this._committeeID && fromConfig) {
            this._committeeID = fromConfig;
        }
        // Only subscribe to BaseResourceComponent query-param streams when scoped to a tab;
        // embedded instances without a tabId would otherwise match cross-tab QueryParamChanged$ events.
        if (this.navigation?.QueryParamChanged$ && this.getTabId()) {
            super.ngOnInit();
        }
        this.initialized = true;
        await this.reload();
        this.NotifyLoadComplete();
    }

    protected override OnQueryParamsChanged(params: Record<string, string>, _source: 'popstate' | 'deeplink'): void {
        const nextId = params['committeeId'] ?? null;
        if (nextId && nextId !== this._committeeID) {
            this._committeeID = nextId;
            if (this.initialized) {
                void this.reload();
            }
        }
    }

    private readCommitteeIdFromConfig(): string | null {
        const queryParams = this.GetQueryParams();
        const fromQuery = queryParams['committeeId'];
        if (typeof fromQuery === 'string' && fromQuery.trim().length > 0) {
            return fromQuery;
        }
        const fromConfig = this.Data?.Configuration?.['committeeId'];
        if (typeof fromConfig === 'string' && fromConfig.trim().length > 0) {
            return fromConfig;
        }
        return null;
    }

    async GetResourceDisplayName(_data: ResourceData): Promise<string> {
        return this.Committee?.Name ?? 'Committee';
    }

    async GetResourceIconClass(_data: ResourceData): Promise<string> {
        return 'fa-solid fa-users-rectangle';
    }

    SelectTab(tab: WorkspaceTab): void {
        this.ActiveTab = tab;
    }

    OpenLiveMeeting(meetingID: string): void {
        this.LiveMeetingID = meetingID;
    }

    OnLiveMeetingExited(): void {
        this.LiveMeetingID = null;
        void this.reload();
    }

    OnPreviewArtifact(artifact: ResolvedCommitteeArtifact): void {
        this.PreviewArtifact = artifact;
        this.cdr.markForCheck();
    }

    OnCloseArtifactPreview(): void {
        this.PreviewArtifact = null;
        this.cdr.markForCheck();
    }

    OnOpenExternalArtifact(url: string): void {
        OpenExternalUrl(url);
    }

    GetArtifactTypeLabel(artifactId: string): string {
        return this.ArtifactTypeById.get(artifactId) ?? 'Document';
    }

    get TermLapsed(): boolean {
        return this.Term?.Kind === 'NoActiveTerm';
    }

    get NextMeeting(): MeetingRow | null {
        const now = new Date();
        return this.Meetings.find(m => new Date(m.StartDateTime) >= now && m.Status !== 'Cancelled') ?? null;
    }

    get LastMeeting(): MeetingRow | null {
        const now = new Date();
        const past = this.Meetings.filter(m => new Date(m.StartDateTime) < now);
        return past.length > 0 ? past[past.length - 1] : null;
    }

    BackToCommandCenter(): void {
        if (typeof this.navigation?.SwitchToApp === 'function') {
            void this.navigation.SwitchToApp(
                CommitteeWorkspaceComponent.COMMITTEE_MGMT_APP_ID,
                'Command Center',
            );
            return;
        }
        if (typeof this.navigation?.OpenNavItemByName === 'function') {
            void this.navigation.OpenNavItemByName(
                'Command Center',
                undefined,
                CommitteeWorkspaceComponent.COMMITTEE_MGMT_APP_ID,
            );
        }
    }

    IsOverdue(a: CommitteeTaskRow): boolean {
        return a.DueAt !== null && new Date(a.DueAt) < new Date() && a.Status !== 'Completed';
    }

    private async reload(): Promise<void> {
        try {
            const committeeId = NormalizeValidUuid(this._committeeID);
            if (!committeeId) {
                this.resetWorkspaceState();
                this.IsLoading = false;
                this.cdr.markForCheck();
                return;
            }
            this.IsLoading = true;
            this.cdr.markForCheck();
            await this.loadWorkspaceData(committeeId);
            this.IsLoading = false;
            this.cdr.markForCheck();
        } finally {
            this.IsLoading = false;
            this.cdr.detectChanges();
        }
    }

    private resetWorkspaceState(): void {
        this.Committee = null;
        this.Term = null;
        this.Terms = [];
        this.Members = [];
        this.Officers = [];
        this.VotingCount = 0;
        this.Meetings = [];
        this.OpenActions = [];
        this.Artifacts = [];
        this.ResolvedArtifacts = [];
        this.ArtifactTypeById = new Map<string, string>();
        this.PreviewArtifact = null;
        this.MotionCount = 0;
        this.MotionRows = [];
        this.OpenBallotCount = 0;
    }

    private async loadWorkspaceData(rawId: string): Promise<void> {
        const id = NormalizeValidUuid(rawId);
        if (!id) {
            this.resetWorkspaceState();
            return;
        }
        const rv = new RunView();
        await CommitteesLookupEngine.Instance.Config();
        const tasksPromise = new CommitteeTaskService().GetTasks({});
        const registerPromise = new MotionService().GetRegister();
        const [committee, terms, meetingLinks, artifacts, motions] = await rv.RunViews([
            {
                EntityName: 'Committees: Committees',
                ExtraFilter: `ID='${id}'`,
                Fields: ['ID', 'Name', 'Status', 'IsPublic', 'Type', 'MissionStatement', 'StartedAt', 'Parent'],
                ResultType: 'simple',
            },
            {
                EntityName: 'Committees: Terms',
                ExtraFilter: `ParentID='${id}'`,
                Fields: ['ID', 'ParentID', 'Name', 'Status', 'StartedAt', 'PlannedCloseAt', 'ClosedAt'],
                OrderBy: 'StartedAt DESC',
                ResultType: 'simple',
            },
            {
                EntityName: 'MJ_BizApps_Tasks: Meeting Links',
                ExtraFilter: `EntityID='${COMMITTEES_ENTITY_ID}' AND RecordID='${id}'`,
                Fields: ['MeetingID'],
                ResultType: 'simple',
            },
            {
                EntityName: 'Committees: Artifacts',
                ExtraFilter: `CommitteeID='${id}'`,
                Fields: [
                    'ID', 'Name', 'Description', 'CommitteeID', 'MeetingID', 'AgendaItemID',
                    'TaskID', 'ArtifactTypeID', 'Provider', 'ExternalID', 'URL', 'MimeType',
                    'FileSize', 'MJArtifactID', 'ArtifactType',
                ],
                ResultType: 'simple',
            },
            {
                EntityName: 'Committees: Motions',
                ExtraFilter: `CommitteeID = '${id}' AND VotingElectionID IS NOT NULL`,
                Fields: ['ID', 'VotingElectionID'],
                ResultType: 'simple',
            },
        ]);

        const meetingIdList = meetingLinks.Success
            ? [...new Set((meetingLinks.Results as MeetingLinkRow[]).map(l => l.MeetingID).filter(Boolean))]
            : [];
        const motionElectionRefs = motions.Success ? (motions.Results as MotionElectionRef[]) : [];
        const electionIdList = [...new Set(motionElectionRefs.map(m => m.VotingElectionID).filter((e): e is string => Boolean(e)))];

        const [meetingsResult, electionsResult] = await rv.RunViews([
            meetingIdList.length > 0
                ? {
                    EntityName: 'MJ_BizApps_Tasks: Meetings',
                    ExtraFilter: `ID IN (${meetingIdList.map(mid => `'${mid}'`).join(',')})`,
                    Fields: ['ID', 'Name', 'StartsAt', 'EndsAt', 'LocationType', 'Location', 'Status'],
                    OrderBy: 'StartsAt ASC',
                    ResultType: 'simple',
                }
                : { EntityName: 'MJ_BizApps_Tasks: Meetings', ExtraFilter: '1=0', Fields: ['ID'], ResultType: 'simple' },
            electionIdList.length > 0
                ? {
                    EntityName: 'MJ_BizApps_Voting: Elections',
                    ExtraFilter: `ID IN (${electionIdList.map(eid => `'${eid}'`).join(',')})`,
                    Fields: ['ID', 'Status'],
                    ResultType: 'simple',
                }
                : { EntityName: 'MJ_BizApps_Voting: Elections', ExtraFilter: '1=0', Fields: ['ID'], ResultType: 'simple' },
        ]);

        const [allTasks, register] = await Promise.all([tasksPromise, registerPromise]);
        const committeeKey = id.toLowerCase();
        const rawCommitteeRows = committee.Success ? (committee.Results as RawCommitteeRow[]) : [];
        const rawTermRows = terms.Success ? (terms.Results as RawTermRow[]) : [];
        const rawMeetingRows = meetingsResult.Success ? (meetingsResult.Results as RawMeetingRow[]) : [];
        const artifactRows: WorkspaceArtifactRow[] = artifacts.Success ? (artifacts.Results as WorkspaceArtifactRow[]) : [];
        const electionRows: ElectionSummaryRow[] = electionsResult.Success ? (electionsResult.Results as ElectionSummaryRow[]) : [];

        const firstCommittee = rawCommitteeRows[0] ?? null;
        this.Committee = firstCommittee
            ? {
                ID: firstCommittee.ID,
                Name: firstCommittee.Name,
                Status: firstCommittee.Status,
                IsPublic: firstCommittee.IsPublic,
                Type: firstCommittee.Type,
                MissionStatement: firstCommittee.MissionStatement,
                FormationDate: firstCommittee.StartedAt,
                ParentCommittee: firstCommittee.Parent,
            }
            : null;
        this.Terms = rawTermRows.map(t => ({
            ID: t.ID,
            CommitteeID: t.ParentID,
            Name: t.Name,
            Status: t.Status,
            StartDate: t.StartedAt ?? '',
            EndDate: t.ClosedAt ?? t.PlannedCloseAt,
        }));
        this.Meetings = rawMeetingRows.map(m => ({
            ID: m.ID,
            Name: m.Name,
            StartDateTime: m.StartsAt,
            EndDateTime: m.EndsAt,
            LocationType: m.LocationType,
            LocationText: m.Location,
            Status: m.Status,
        }));
        this.OpenActions = allTasks.filter(t => t.CommitteeIDs.some(cid => cid.toLowerCase() === committeeKey));
        this.Artifacts = artifactRows;
        this.ArtifactTypeById = new Map(artifactRows.map(a => [a.ID, a.ArtifactType ?? 'Document']));
        this.ResolvedArtifacts = await this.bridgeService.LoadAndResolveCommitteeArtifacts(artifactRows);

        const ballotMotionIDs = new Set(motionElectionRefs.map(m => m.ID.toLowerCase()));
        this.OpenBallotCount = electionRows.filter(e => e.Status === 'Open').length;
        const meetingMotions = register.Rows.filter(r => r.CommitteeID != null && r.CommitteeID.toLowerCase() === committeeKey);
        this.MotionCount = meetingMotions.length;
        this.MotionRows = register.Rows.filter(r =>
            (r.CommitteeID != null && r.CommitteeID.toLowerCase() === committeeKey)
            || ballotMotionIDs.has(r.MotionID.toLowerCase()));

        this.Term = CommitteeHealthService.ComputeTermHygiene(
            this.Terms.map(t => ({ ID: t.ID, CommitteeID: t.CommitteeID, Status: t.Status, StartDate: t.StartDate, EndDate: t.EndDate })),
            new Date()
        );
        await this.loadMembers(CommitteesLookupEngine.Instance.Roles.map(r => ({ ID: r.ID, Name: r.Name, IsVotingRole: r.IsVotingRole, IsOfficer: r.IsOfficer })));
    }

    OnEBallotDialogClosed(created: boolean): void {
        this.ShowEBallotDialog = false;
        if (created) void this.reload();
        else this.cdr.markForCheck();
    }

    private async loadMembers(roles: RoleRow[]): Promise<void> {
        const activeTermIDs = this.Terms
            .filter(t => t.Status === 'Active')
            .map(t => NormalizeValidUuid(t.ID))
            .filter((termId): termId is string => termId !== null)
            .map(termId => `'${termId}'`);
        const fallbackTermIDs = this.Terms
            .slice(0, 1)
            .map(t => NormalizeValidUuid(t.ID))
            .filter((termId): termId is string => termId !== null)
            .map(termId => `'${termId}'`);
        const termIDs = activeTermIDs.length > 0 ? activeTermIDs : fallbackTermIDs;
        if (termIDs.length === 0) { this.Members = []; this.Officers = []; this.VotingCount = 0; return; }

        const rv = new RunView();
        const result = await rv.RunView<MembershipRow>({
            EntityName: 'Committees: Memberships',
            ExtraFilter: `TermID IN (${termIDs.join(',')}) AND Status = 'Active'`,
            Fields: ['ID', 'TermID', 'PersonID', 'RoleID', 'Status', 'Role', 'Person', 'StartDate'],
            ResultType: 'simple',
        });
        this.Members = result.Success ? (result.Results ?? []) : [];
        const officerRoleIDs = new Set(roles.filter(r => r.IsOfficer).map(r => r.ID));
        const votingRoleIDs = new Set(roles.filter(r => r.IsVotingRole).map(r => r.ID));
        this.Officers = this.Members
            .filter(m => officerRoleIDs.has(m.RoleID))
            .sort((a, b) => this.officerRank(a.Role) - this.officerRank(b.Role));
        this.VotingCount = this.Members.filter(m => votingRoleIDs.has(m.RoleID)).length;
    }

    private officerRank(roleName: string): number {
        const order = ['chair', 'vice chair', 'secretary', 'treasurer'];
        const idx = order.indexOf((roleName ?? '').toLowerCase());
        return idx === -1 ? order.length : idx;
    }

    get ChairName(): string | null {
        const chair = this.Officers.find(o => (o.Role ?? '').toLowerCase() === 'chair');
        return chair?.Person ?? null;
    }
}

export function LoadCommitteeWorkspace(): void { }
