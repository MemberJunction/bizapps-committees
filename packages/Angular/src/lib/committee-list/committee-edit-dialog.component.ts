import { Component, EventEmitter, Input, Output, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, inject } from '@angular/core';
import { Metadata, RunView, type IMetadataProvider } from '@memberjunction/core';
import { CreateCommitteeOperation } from '@mj-biz-apps/committees-core';
import { CommitteesLookupEngine } from '@mj-biz-apps/committees-core/lookup';
import { mjBizAppsCommitteesCommitteeEntity } from '@mj-biz-apps/committees-entities';
import { CommitteeEditOptions, type CommitteeLookupOption, type CommitteeParentCandidate } from './committee-edit-options';

export interface CommitteeDialogResult {
    Saved: boolean;
    Committee: mjBizAppsCommitteesCommitteeEntity | null;
    /** The saved committee's ID, or null when the dialog closed without saving. */
    CommitteeID: string | null;
}

/**
 * Creates or edits a committee.
 *
 * A host application can embed it for a user confined to one organization:
 * - `FixedOrganizationID` sets the owning organization, hides the organization picker, limits the
 *   parent-committee choices to that organization, and refuses to edit a committee of another one.
 *   A new committee is then created through the `Committees.CreateCommittee` operation, so a user
 *   who holds no Create permission on committees can create one for an organization they may act
 *   for (see `docs/committee-operations.md`). The operation creates it Active with no charter URL, owned
 *   by the system user. A later edit is an edit of the committee's space, which Collaboration allows to a
 *   holder of 'Configure Spaces' with an owner seat: a Committees staff caller holds the authorization and
 *   is given the seat, an organization's manager is not;
 * - `AllowedTypeIDs` limits the committee types offered, `DefaultTypeID` preselects one;
 * - `Provider` is the data provider every load and save goes through (the default provider
 *   otherwise);
 * - `DefaultIsPublic` sets `IsPublic` on a new committee (hosts that isolate organizations pass false);
 * - `CommitteeCreated` emits the new committee's ID once it is saved.
 */
@Component({
    standalone: false,
    selector: 'committee-edit-dialog',
    templateUrl: './committee-edit-dialog.component.html',
    styleUrls: ['../shared/design-system.css', '../shared/slide-panel.css', './committee-edit-dialog.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class CommitteeEditDialogComponent implements OnInit {
    @Input() CommitteeID: string | null = null;
    @Input() ReadOnly = false;
    /** The organization that owns the committee. When set, the organization picker is hidden. */
    @Input() FixedOrganizationID: string | null = null;
    /** The committee types offered; null or empty offers every type. */
    @Input() AllowedTypeIDs: string[] | null = null;
    /** The type a new committee starts with, when it is offered. */
    @Input() DefaultTypeID: string | null = null;
    /** The data provider to load and save through; the default provider when null. */
    @Input() Provider: IMetadataProvider | null = null;
    /** `IsPublic` of a new committee. */
    @Input() DefaultIsPublic = true;
    @Output() DialogClosed = new EventEmitter<CommitteeDialogResult>();
    /** The ID of a committee this dialog created, emitted after it is saved. */
    @Output() CommitteeCreated = new EventEmitter<string>();

    Committee: mjBizAppsCommitteesCommitteeEntity | null = null;
    IsLoading = true;
    IsSaving = false;
    ErrorMessage = '';
    /** True when the committee cannot be edited here (another organization's committee). */
    IsLocked = false;

    /** Lookup data for dropdowns */
    Types: CommitteeLookupOption[] = [];
    Organizations: CommitteeLookupOption[] = [];
    ParentCommittees: CommitteeLookupOption[] = [];

    readonly StatusOptions: ('Active' | 'Inactive' | 'Pending' | 'Dissolved')[] = ['Active', 'Inactive', 'Pending', 'Dissolved'];

    private cdr = inject(ChangeDetectorRef);

    get IsNew(): boolean {
        return this.CommitteeID == null;
    }

    get DialogTitle(): string {
        return this.IsNew ? 'New Committee' : 'Edit Committee';
    }

    /** True when the organization picker is shown. */
    get ShowOrganizationPicker(): boolean {
        return this.FixedOrganizationID == null;
    }

    /** True when the organization can still be chosen: it is set at creation and fixed afterwards. */
    get CanChooseOrganization(): boolean {
        return CommitteeEditOptions.CanChooseOrganization(this.IsNew);
    }

    /** True when a new committee is created through `Committees.CreateCommittee`. */
    get CreatesThroughOperation(): boolean {
        return CommitteeEditOptions.CreatesThroughOperation(this.IsNew, this.FixedOrganizationID);
    }

    /** True when the form is read-only: asked for, or locked. */
    get IsReadOnly(): boolean {
        return this.ReadOnly || this.IsLocked;
    }

    async ngOnInit(): Promise<void> {
        try {
            await this.loadLookups();
            await this.loadOrCreateCommittee();
        } catch (e) {
            this.ErrorMessage = e instanceof Error ? e.message : 'Failed to load the committee.';
        }
        this.IsLoading = false;
        this.cdr.markForCheck();
    }

    async OnSave(): Promise<void> {
        if (!this.Committee || this.IsReadOnly) return;
        this.enforceFixedOrganization();

        const reason = CommitteeEditOptions.ValidationReason(this.Committee.Name, this.Committee.TypeID, this.Types);
        if (reason != null) {
            this.ErrorMessage = reason;
            this.cdr.markForCheck();
            return;
        }
        if (this.CreatesThroughOperation) {
            await this.createThroughOperation('Failed to create committee. Please try again.');
            return;
        }
        await this.save('Failed to save committee. Please try again.');
    }

    async OnDissolve(): Promise<void> {
        if (!this.Committee || this.IsNew || this.IsReadOnly) return;
        this.Committee.Status = 'Dissolved';
        await this.save('Failed to dissolve committee. Please try again.');
    }

    ShowDissolveConfirm = false;

    OnCancel(): void {
        this.DialogClosed.emit({ Saved: false, Committee: null, CommitteeID: null });
    }

    OnTypeChanged(typeID: string | null): void {
        if (this.Committee) {
            this.Committee.TypeID = typeID!;
        }
    }

    OnOrganizationChanged(orgID: string | null): void {
        if (this.Committee && this.ShowOrganizationPicker && this.CanChooseOrganization) {
            this.Committee.OrganizationID = orgID ?? null;
        }
    }

    OnParentCommitteeChanged(parentID: string | null): void {
        if (this.Committee) {
            this.Committee.ParentID = parentID ?? null;
        }
    }

    private get providerToUse(): IMetadataProvider {
        return this.Provider ?? Metadata.Provider;
    }

    /** Saves the committee, then emits the result (and `CommitteeCreated` for a new one). */
    private async save(failureMessage: string): Promise<void> {
        const committee = this.Committee!;
        const wasNew = !committee.IsSaved;
        this.IsSaving = true;
        this.ErrorMessage = '';
        this.cdr.markForCheck();

        const success = await committee.Save();
        this.IsSaving = false;
        if (!success) {
            this.ErrorMessage = committee.LatestResult?.CompleteMessage || failureMessage;
            this.cdr.markForCheck();
            return;
        }
        if (wasNew) {
            this.CommitteeCreated.emit(committee.ID);
        }
        this.DialogClosed.emit({ Saved: true, Committee: committee, CommitteeID: committee.ID });
    }

    /**
     * Creates the committee through `Committees.CreateCommittee` on the provider in use, then emits the
     * new ID and the result. The committee is loaded for the result when the user can read it, else the
     * result carries only its ID.
     */
    private async createThroughOperation(failureMessage: string): Promise<void> {
        const committee = this.Committee;
        const organizationID = this.FixedOrganizationID;
        if (committee == null || organizationID == null) return;
        this.IsSaving = true;
        this.ErrorMessage = '';
        this.cdr.markForCheck();

        const input = CommitteeEditOptions.CreateInput(organizationID, committee);
        const result = await new CreateCommitteeOperation().Execute(input, { provider: this.providerToUse });
        if (!result.Success || result.Output == null) {
            this.IsSaving = false;
            this.ErrorMessage = result.ErrorMessage || failureMessage;
            this.cdr.markForCheck();
            return;
        }
        const committeeID = result.Output.CommitteeID;
        const created = await this.providerToUse.GetEntityObject<mjBizAppsCommitteesCommitteeEntity>('Committees: Committees');
        const loaded = await created.Load(committeeID);
        this.IsSaving = false;
        this.CommitteeCreated.emit(committeeID);
        this.DialogClosed.emit({ Saved: true, Committee: loaded ? created : null, CommitteeID: committeeID });
    }

    /** A fixed organization always owns the committee, whatever the form holds. */
    private enforceFixedOrganization(): void {
        if (this.Committee && this.FixedOrganizationID != null && this.IsNew) {
            this.Committee.OrganizationID = this.FixedOrganizationID;
        }
    }

    private async loadOrCreateCommittee(): Promise<void> {
        const committee = await this.providerToUse.GetEntityObject<mjBizAppsCommitteesCommitteeEntity>('Committees: Committees');
        if (this.IsNew) {
            committee.Status = 'Active';
            committee.IsPublic = this.DefaultIsPublic;
            committee.OrganizationID = this.FixedOrganizationID;
            const typeID = CommitteeEditOptions.InitialTypeID(this.Types, this.DefaultTypeID);
            if (typeID != null) committee.TypeID = typeID;
        } else {
            const loaded = await committee.Load(this.CommitteeID!);
            if (!loaded) throw new Error('Committee not found.');
            const mismatch = CommitteeEditOptions.OrganizationMismatchReason(this.FixedOrganizationID, committee.OrganizationID);
            if (mismatch != null) {
                this.IsLocked = true;
                this.ErrorMessage = mismatch;
            }
        }
        this.Committee = committee;
    }

    private async loadLookups(): Promise<void> {
        await Promise.all([this.loadTypes(), this.loadOrganizationsAndParents()]);
    }

    /** Types come from the lookup engine, configured for the provider in use — no per-open query. */
    private async loadTypes(): Promise<void> {
        const engine = CommitteesLookupEngine.Instance;
        await engine.Config(false, undefined, this.providerToUse);
        this.Types = CommitteeEditOptions.FilterTypes(engine.CommitteeTypes, this.AllowedTypeIDs);
    }

    /**
     * Parent-committee candidates, and the organizations for the picker. With a fixed organization
     * only that organization's committees are read and organizations are not read at all.
     */
    private async loadOrganizationsAndParents(): Promise<void> {
        const rv = RunView.FromMetadataProvider(this.providerToUse);
        const [committeesResult, orgsResult] = await rv.RunViews([
            {
                EntityName: 'Committees: Committees',
                ExtraFilter: CommitteeEditOptions.ParentFilter(this.FixedOrganizationID),
                Fields: ['ID', 'Name', 'OrganizationID'],
                OrderBy: 'Name ASC',
                ResultType: 'simple'
            },
            ...(this.ShowOrganizationPicker ? [{
                EntityName: 'MJ_BizApps_Common: Organizations',
                Fields: ['ID', 'Name'],
                OrderBy: 'Name ASC',
                ResultType: 'simple' as const
            }] : [])
        ]);
        if (committeesResult?.Success) {
            const candidates = committeesResult.Results as CommitteeParentCandidate[];
            this.ParentCommittees = CommitteeEditOptions.FilterParents(candidates, this.CommitteeID, this.FixedOrganizationID);
        }
        if (orgsResult?.Success) {
            this.Organizations = orgsResult.Results as CommitteeLookupOption[];
        }
    }
}

export function LoadCommitteeEditDialog() { }
