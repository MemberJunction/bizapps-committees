import { Component, ChangeDetectionStrategy, ChangeDetectorRef, EventEmitter, Input, OnInit, Output, inject } from '@angular/core';
import { Metadata, RunView } from '@memberjunction/core';
import { MotionService } from '@mj-biz-apps/committees-core';
import { mjBizAppsCommitteesMotionEntity } from '@mj-biz-apps/committees-entities';
import type { VotingSecrecyMode, VotingThresholdKind } from '@mj-biz-apps/voting-entities';

interface CommitteeOption { ID: string; Name: string; }

/**
 * New E-Ballot dialog (UX v2 screen 04): creates a meeting-less `Committees: Motions`
 * record and launches a `MJ_BizApps_Voting: Elections` ballot via `MotionService`.
 */
@Component({
    standalone: false,
    selector: 'committees-e-ballot-dialog',
    templateUrl: './e-ballot-dialog.component.html',
    styleUrls: ['../shared/design-system.css', '../shared/slide-panel.css', './e-ballot-dialog.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EBallotDialogComponent implements OnInit {
    private _committeeID: string | null = null;
    @Output() DialogClosed = new EventEmitter<boolean>();

    Committees: CommitteeOption[] = [];
    IsLoading = true;
    IsSaving = false;
    ErrorMessage = '';

    CommitteeID = '';
    Name = '';
    MotionText = '';
    Threshold: VotingThresholdKind = 'Majority';
    ClosesAtLocal = '';
    IsSealed = true;

    readonly ThresholdOptions: { Value: VotingThresholdKind; Label: string }[] = [
        { Value: 'Majority', Label: 'Simple majority of voting members' },
        { Value: 'TwoThirds', Label: 'Supermajority (2/3 of voting members)' },
        { Value: 'Unanimous', Label: 'Unanimous' },
    ];

    private cdr = inject(ChangeDetectorRef);
    private motionService = new MotionService();

    @Input()
    set PreselectedCommitteeID(value: string | null) {
        this._committeeID = value;
        if (value) this.CommitteeID = value;
    }
    get PreselectedCommitteeID(): string | null { return this._committeeID; }

    async ngOnInit(): Promise<void> {
        const rv = new RunView();
        const result = await rv.RunView<CommitteeOption>({
            EntityName: 'Committees: Committees',
            ExtraFilter: "Status = 'Active'",
            Fields: ['ID', 'Name'],
            OrderBy: 'Name ASC',
            ResultType: 'simple',
        });
        this.Committees = result.Success ? (result.Results ?? []) : [];
        if (this._committeeID) this.CommitteeID = this._committeeID;
        const close = new Date();
        close.setDate(close.getDate() + 7);
        close.setHours(18, 0, 0, 0);
        this.ClosesAtLocal = this.toLocalInputValue(close);
        this.IsLoading = false;
        this.cdr.detectChanges();
    }

    get CanSave(): boolean {
        return !!this.CommitteeID && this.Name.trim().length > 0 && !!this.ClosesAtLocal && !this.IsSaving;
    }

    async OnSave(): Promise<void> {
        if (!this.CanSave) return;
        const closesAt = new Date(this.ClosesAtLocal);
        if (isNaN(closesAt.getTime()) || closesAt <= new Date()) {
            this.ErrorMessage = 'Close date must be in the future';
            this.cdr.detectChanges();
            return;
        }
        this.IsSaving = true;
        this.ErrorMessage = '';
        this.cdr.detectChanges();
        try {
            const md = new Metadata();
            const motion = await md.GetEntityObject<mjBizAppsCommitteesMotionEntity>('Committees: Motions');
            motion.NewRecord();
            motion.CommitteeID = this.CommitteeID;
            motion.Name = this.Name.trim();
            if (this.MotionText.trim()) motion.Description = this.MotionText.trim();
            motion.Result = 'Pending';
            if (!await motion.Save()) throw new Error(motion.LatestResult?.CompleteMessage ?? 'Failed to create motion');

            const secrecyMode: VotingSecrecyMode = this.IsSealed ? 'Secret' : 'Open';
            const launch = await this.motionService.LaunchMotionVote(
                {
                    MotionID: motion.ID,
                    CommitteeID: this.CommitteeID,
                    SecrecyMode: secrecyMode,
                    Threshold: this.Threshold,
                    ClosesAt: closesAt.toISOString(),
                },
                undefined,
                Metadata.Provider
            );
            if (!launch.Success) {
                throw new Error(launch.ErrorMessage ?? 'Failed to launch Voting election for motion');
            }
            this.DialogClosed.emit(true);
            return;
        } catch (err) {
            this.ErrorMessage = err instanceof Error ? err.message : 'Failed to create ballot';
        }
        this.IsSaving = false;
        this.cdr.detectChanges();
    }

    OnCancel(): void { this.DialogClosed.emit(false); }

    private toLocalInputValue(d: Date): string {
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }
}
