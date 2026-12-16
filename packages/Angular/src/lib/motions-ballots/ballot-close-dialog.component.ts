import { Component, ChangeDetectionStrategy, ChangeDetectorRef, EventEmitter, Input, OnInit, Output, inject } from '@angular/core';
import { Metadata } from '@memberjunction/core';
import { MotionService, type MotionVoteTally } from '@mj-biz-apps/committees-core';
import {
    VotingCancelElectionOperation,
    VotingCloseElectionOperation,
} from '@mj-biz-apps/voting-entities';
import { BallotView, BallotVoterChip } from './motions-ballots.component';

/** What Voting revealed when closing the election. */
export interface RevealedTally {
    Tally: MotionVoteTally;
    RequiredYes: number;
    VotingMemberCount: number;
}

/**
 * Ballot-close ceremony: closes or cancels a `MJ_BizApps_Voting: Elections` ballot
 * via `VotingCloseElectionOperation` / `VotingCancelElectionOperation`, then syncs
 * the tally and outcome back onto `Committees: Motions` via `MotionService`.
 */
@Component({
    standalone: false,
    selector: 'committees-ballot-close-dialog',
    templateUrl: './ballot-close-dialog.component.html',
    styleUrls: ['./ballot-close-dialog.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BallotCloseDialogComponent implements OnInit {
    @Input() View!: BallotView;
    @Output() Exited = new EventEmitter<boolean>();

    Phase: 'confirm' | 'reveal' = 'confirm';
    Mode: 'close' | 'cancel' = 'close';
    Notes = '';
    IsSaving = false;
    ErrorMessage = '';
    FinalResult: 'Passed' | 'Failed' | 'Cancelled' = 'Failed';
    Revealed: RevealedTally | null = null;

    private readonly cdr = inject(ChangeDetectorRef);
    private readonly motionService = new MotionService();

    ngOnInit(): void {
        this.Notes = '';
    }

    get NonVoters(): BallotVoterChip[] {
        return this.View.Voters.filter(v => v.IsVoting && !v.HasVoted);
    }

    get IsEarly(): boolean {
        return !this.View.Countdown.IsOverdue;
    }

    get IsRisky(): boolean {
        return this.IsEarly && this.View.Tally.Outstanding > 0;
    }

    get YesPct(): number {
        const tally = this.Revealed?.Tally;
        if (!tally) return 0;
        return (tally.Yes / Math.max(tally.Cast, 1)) * 100;
    }

    get NoPct(): number {
        const tally = this.Revealed?.Tally;
        if (!tally) return 0;
        return (tally.No / Math.max(tally.Cast, 1)) * 100;
    }

    ThresholdLabel(): string {
        switch (this.View.Ballot.ThresholdType) {
            case 'TwoThirds': return 'two-thirds';
            case 'Unanimous': return 'unanimous';
            default: return 'simple majority';
        }
    }

    SetMode(mode: 'close' | 'cancel'): void {
        this.Mode = mode;
        this.Notes = '';
        this.ErrorMessage = '';
        this.cdr.markForCheck();
    }

    get ConfirmDisabled(): boolean {
        return this.IsSaving || (this.Mode === 'cancel' && this.Notes.trim().length === 0);
    }

    async OnConfirm(): Promise<void> {
        if (this.ConfirmDisabled) return;
        this.IsSaving = true;
        this.ErrorMessage = '';
        this.cdr.detectChanges();
        try {
            if (this.Mode === 'cancel') {
                const res = await new VotingCancelElectionOperation().Execute(
                    { ElectionID: this.View.Ballot.ID, Reason: this.Notes.trim() },
                    { provider: Metadata.Provider }
                );
                if (!res.Success || !res.Output?.Success) {
                    throw new Error(res.Output?.Message ?? res.ErrorMessage ?? 'Failed to cancel election');
                }
                this.FinalResult = 'Cancelled';
                this.Revealed = null;
                this.Phase = 'reveal';
            } else {
                const closeRes = await new VotingCloseElectionOperation().Execute(
                    { ElectionID: this.View.Ballot.ID },
                    { provider: Metadata.Provider }
                );
                if (!closeRes.Success || !closeRes.Output?.Success) {
                    throw new Error(closeRes.Output?.Message ?? closeRes.ErrorMessage ?? 'Failed to close election');
                }

                const syncRes = await this.motionService.SyncMotionResultsFromVoting(
                    this.View.Ballot.MotionID,
                    undefined,
                    Metadata.Provider,
                    { syncWhileRunning: true }
                );
                const yes = syncRes.YesCount ?? 0;
                const no = syncRes.NoCount ?? 0;
                const abstain = syncRes.AbstainCount ?? 0;
                const cast = yes + no + abstain;
                this.FinalResult = syncRes.Result === 'Passed' ? 'Passed' : 'Failed';
                this.Revealed = {
                    Tally: {
                        Yes: yes,
                        No: no,
                        Abstain: abstain,
                        Cast: cast,
                        Outstanding: Math.max(0, this.View.VotingMemberCount - cast),
                    },
                    RequiredYes: this.View.Forecast.RequiredYes,
                    VotingMemberCount: this.View.VotingMemberCount,
                };
                this.Phase = 'reveal';
            }
        } catch (err) {
            this.ErrorMessage = err instanceof Error ? err.message : 'Failed to update election';
        }
        this.IsSaving = false;
        this.cdr.detectChanges();
    }

    Done(): void { this.Exited.emit(true); }
    Cancel(): void { if (!this.IsSaving) this.Exited.emit(this.Phase === 'reveal'); }
}
