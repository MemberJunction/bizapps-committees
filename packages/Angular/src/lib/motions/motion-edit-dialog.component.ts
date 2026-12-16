import { Component, EventEmitter, Input, Output, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, inject } from '@angular/core';
import { Metadata, RunView } from '@memberjunction/core';
import { MotionService } from '@mj-biz-apps/committees-core';
import { CommitteesLookupEngine } from '@mj-biz-apps/committees-core/lookup';
import { mjBizAppsCommitteesMotionEntity } from '@mj-biz-apps/committees-entities';

export interface MotionDialogResult {
    Saved: boolean;
    Motion: mjBizAppsCommitteesMotionEntity | null;
}

/**
 * Staff Motion editor backed by `Committees: Motions`, `MJ_BizApps_Tasks: Meeting Agenda Items`,
 * and `MotionService` (`LaunchMotionVote` / `SyncMotionResultsFromVoting` against Voting).
 */
@Component({
    standalone: false,
    selector: 'motion-edit-dialog',
    templateUrl: './motion-edit-dialog.component.html',
    styleUrls: ['../shared/design-system.css', '../shared/slide-panel.css', './motion-edit-dialog.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class MotionEditDialogComponent implements OnInit {
    @Input() MotionID: string | null = null;
    @Input() MeetingID: string | null = null;
    @Input() CommitteeID: string | null = null;
    @Output() DialogClosed = new EventEmitter<MotionDialogResult>();

    Motion: mjBizAppsCommitteesMotionEntity | null = null;
    IsLoading = true;
    IsSaving = false;
    IsSyncingVote = false;
    ErrorMessage = '';

    AgendaItems: { ID: string; Name: string }[] = [];
    Members: { ID: string; Person: string; Role: string; IsVotingRole: boolean }[] = [];

    readonly ResultOptions = ['Pending', 'Passed', 'Failed', 'Tabled', 'Withdrawn'] as const;

    private readonly cdr = inject(ChangeDetectorRef);
    private readonly motionService = new MotionService();

    get IsNew(): boolean { return this.MotionID == null; }
    get DialogTitle(): string { return this.IsNew ? 'New Motion' : 'Edit Motion'; }

    get TallyText(): string {
        if (!this.Motion) return '0 Yes · 0 No · 0 Abstain';
        return `${this.Motion.YesCount ?? 0} Yes · ${this.Motion.NoCount ?? 0} No · ${this.Motion.AbstainCount ?? 0} Abstain`;
    }

    async ngOnInit(): Promise<void> {
        await Promise.all([
            this.loadLookups(),
            this.loadOrCreateMotion()
        ]);
        this.IsLoading = false;
        this.cdr.markForCheck();
    }

    async OnSave(): Promise<void> {
        if (!this.Motion) return;

        const err = this.validate();
        if (err) {
            this.ErrorMessage = err;
            this.cdr.markForCheck();
            return;
        }

        this.IsSaving = true;
        this.ErrorMessage = '';
        this.cdr.markForCheck();

        this.Motion.ResultSummary = this.TallyText;
        const saved = await this.Motion.Save();
        this.IsSaving = false;

        if (!saved) {
            this.ErrorMessage = this.Motion.LatestResult?.CompleteMessage ?? 'Failed to save motion.';
            this.cdr.markForCheck();
            return;
        }

        this.DialogClosed.emit({ Saved: true, Motion: this.Motion });
    }

    async OnLaunchElection(): Promise<void> {
        if (!this.Motion || this.IsSyncingVote) return;
        this.IsSyncingVote = true;
        this.ErrorMessage = '';
        this.cdr.markForCheck();
        try {
            if (this.Motion.Dirty || !this.Motion.IsSaved) {
                const ok = await this.Motion.Save();
                if (!ok) throw new Error(this.Motion.LatestResult?.CompleteMessage ?? 'Failed to save motion before launch.');
            }
            const res = await this.motionService.LaunchMotionVote(
                {
                    MotionID: this.Motion.ID,
                    CommitteeID: this.CommitteeID ?? this.Motion.CommitteeID ?? undefined,
                    SecrecyMode: 'Open',
                    Threshold: 'Majority',
                },
                undefined,
                Metadata.Provider
            );
            if (!res.Success) {
                throw new Error(res.ErrorMessage ?? 'Failed to launch Voting election.');
            }
            await this.Motion.Load(this.Motion.ID);
        } catch (err) {
            this.ErrorMessage = err instanceof Error ? err.message : 'Failed to launch election.';
        } finally {
            this.IsSyncingVote = false;
            this.cdr.markForCheck();
        }
    }

    async OnSyncFromVoting(): Promise<void> {
        if (!this.Motion || !this.Motion.VotingElectionID || this.IsSyncingVote) return;
        this.IsSyncingVote = true;
        this.ErrorMessage = '';
        this.cdr.markForCheck();
        try {
            const res = await this.motionService.SyncMotionResultsFromVoting(
                this.Motion.ID,
                undefined,
                Metadata.Provider,
                { syncWhileRunning: true }
            );
            if (!res.Success) {
                throw new Error(res.ErrorMessage ?? 'Failed to sync results from Voting.');
            }
            await this.Motion.Load(this.Motion.ID);
        } catch (err) {
            this.ErrorMessage = err instanceof Error ? err.message : 'Failed to sync results.';
        } finally {
            this.IsSyncingVote = false;
            this.cdr.markForCheck();
        }
    }

    OnClose(): void {
        this.DialogClosed.emit({ Saved: false, Motion: null });
    }

    private validate(): string | null {
        if (!this.Motion!.Name?.trim()) return 'Title is required.';
        return null;
    }

    private async loadOrCreateMotion(): Promise<void> {
        const md = new Metadata();
        this.Motion = await md.GetEntityObject<mjBizAppsCommitteesMotionEntity>('Committees: Motions');
        if (this.IsNew) {
            this.Motion.NewRecord();
            this.Motion.CommitteeID = this.CommitteeID;
            this.Motion.MeetingID = this.MeetingID!;
            this.Motion.Sequence = 1;
            this.Motion.Result = 'Pending';
        } else {
            await this.Motion.Load(this.MotionID!);
        }
    }

    private async loadLookups(): Promise<void> {
        await CommitteesLookupEngine.Instance.Config();
        const votingRoleIDs = new Set(
            CommitteesLookupEngine.Instance.Roles.filter(r => r.IsVotingRole).map(r => r.ID));

        const rv = new RunView();
        const queries: Parameters<typeof rv.RunViews>[0] = [];
        let agendaIdx = -1;
        let termsIdx = -1;

        if (this.MeetingID) {
            agendaIdx = queries.length;
            queries.push({
                EntityName: 'MJ_BizApps_Tasks: Meeting Agenda Items',
                Fields: ['ID', 'Name'],
                ExtraFilter: `MeetingID = '${this.MeetingID}'`,
                OrderBy: 'Sequence ASC',
                ResultType: 'simple'
            });
        }
        if (this.CommitteeID) {
            termsIdx = queries.length;
            queries.push({
                EntityName: 'Committees: Terms',
                ExtraFilter: `ParentID = '${this.CommitteeID}'`,
                Fields: ['ID'],
                ResultType: 'simple'
            });
        }

        const results = queries.length > 0 ? await rv.RunViews(queries) : [];
        const agendaResult = agendaIdx >= 0 ? results[agendaIdx] : undefined;
        const termsResult = termsIdx >= 0 ? results[termsIdx] : undefined;

        if (agendaResult?.Success) {
            this.AgendaItems = agendaResult.Results as { ID: string; Name: string }[];
        }
        await this.loadMembersForTerms(rv, termsResult, votingRoleIDs);
    }

    private async loadMembersForTerms(
        rv: RunView,
        termsResult: { Success: boolean; Results: unknown[] } | undefined,
        votingRoleIDs: Set<string>
    ): Promise<void> {
        const termRows = (termsResult?.Success ? termsResult.Results : []) as { ID: string }[];
        if (termRows.length === 0) return;
        const termIDs = termRows.map(t => `'${t.ID}'`).join(',');
        const membersResult = await rv.RunView<{ ID: string; PersonID: string; Person: string; RoleID: string; Role: string }>({
            EntityName: 'Committees: Memberships',
            ExtraFilter: `TermID IN (${termIDs}) AND Status = 'Active'`,
            Fields: ['ID', 'PersonID', 'Person', 'RoleID', 'Role'],
            OrderBy: 'Role ASC, Person ASC',
            ResultType: 'simple'
        });
        if (membersResult.Success) {
            this.Members = membersResult.Results.map(m => ({
                ID: m.ID,
                Person: m.Person || 'Unknown',
                Role: m.Role,
                IsVotingRole: votingRoleIDs.has(m.RoleID)
            }));
        }
    }
}

export function LoadMotionEditDialog() { }
