import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, inject } from '@angular/core';
import { CompositeKey, LogError, Metadata, type EntityInfo, type IMetadataProvider } from '@memberjunction/core';
import { BaseFormsModule } from '@memberjunction/ng-base-forms';
import { NavigationService } from '@memberjunction/ng-shared';
import { AgendaRecordLink } from './agenda-record-link';

/**
 * Shows the outside record an agenda item names (`AgendaItem.EntityID` + `RecordID`) as a link:
 * the entity's name and the record's name, with MJ's record hover preview, opening the record in
 * Explorer on click. Renders nothing when the agenda item names no record. Whether the user can
 * open the record is decided by that record's own entity permissions, as for any MJ record link.
 */
@Component({
    standalone: true,
    selector: 'committees-agenda-record-link',
    imports: [BaseFormsModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (Entity && Key) {
            <button type="button" class="agenda-record-link"
                mjRecordLink
                [EntityName]="Entity.Name"
                [PrimaryKey]="Key"
                [DisplayName]="Label"
                [Provider]="Provider"
                [HandleClick]="false"
                (click)="Open($event)"
                [title]="'Open ' + Label">
                <i class="fa-solid fa-link"></i>
                <span class="agenda-record-entity">{{ EntityLabel }}:</span>
                <span class="agenda-record-name">{{ Label }}</span>
            </button>
        }
    `,
    styles: [`
        .agenda-record-link { display: inline-flex; align-items: center; gap: 6px; padding: 2px 8px; border: 1px solid var(--mj-border-default); border-radius: 12px; background: var(--mj-bg-surface); color: var(--mj-text-link, var(--mj-brand-primary)); font-size: var(--mj-text-xs, 12px); cursor: pointer; max-width: 100%; }
        .agenda-record-link:hover { background: var(--mj-bg-surface-hover, var(--mj-bg-surface)); }
        .agenda-record-entity { color: var(--mj-text-secondary); }
        .agenda-record-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    `],
})
export class AgendaRecordLinkComponent {
    private cdr = inject(ChangeDetectorRef);
    private navigation = inject(NavigationService);
    private _entityID: string | null = null;
    private _recordID: string | null = null;
    private loadVersion = 0;

    /** `AgendaItem.EntityID`. */
    @Input()
    set EntityID(value: string | null) {
        this._entityID = value;
        this.refresh();
    }
    get EntityID(): string | null { return this._entityID; }

    /** `AgendaItem.RecordID`. */
    @Input()
    set RecordID(value: string | null) {
        this._recordID = value;
        this.refresh();
    }
    get RecordID(): string | null { return this._recordID; }

    /** The data provider to resolve the record through; the default provider when null. */
    @Input() Provider: IMetadataProvider | null = null;

    Entity: EntityInfo | null = null;
    Key: CompositeKey | null = null;
    Label = '';

    get EntityLabel(): string {
        return this.Entity?.DisplayName || this.Entity?.Name || '';
    }

    Open(event: MouseEvent): void {
        event.stopPropagation();
        if (this.Entity && this.Key) {
            this.navigation.OpenEntityRecord(this.Entity.Name, this.Key);
        }
    }

    private get providerToUse(): IMetadataProvider {
        return this.Provider ?? Metadata.Provider;
    }

    /** Resolves the entity and key, then reads the record's name (the latest inputs win). */
    private refresh(): void {
        const version = ++this.loadVersion;
        const reference = { EntityID: this._entityID, RecordID: this._recordID };
        if (!AgendaRecordLink.HasLink(reference)) {
            this.Entity = null;
            this.Key = null;
            this.cdr.markForCheck();
            return;
        }
        this.Entity = this.providerToUse.EntityByID(reference.EntityID!) ?? null;
        this.Key = this.Entity ? AgendaRecordLink.KeyFor(this.Entity, reference.RecordID!) : null;
        this.Label = AgendaRecordLink.FallbackLabel(this.Entity);
        this.cdr.markForCheck();
        void this.loadName(version);
    }

    private async loadName(version: number): Promise<void> {
        if (!this.Entity || !this.Key) return;
        try {
            const name = await this.providerToUse.GetEntityRecordName(this.Entity.Name, this.Key);
            if (version !== this.loadVersion) return;
            this.Label = AgendaRecordLink.Label(this.Entity, name);
            this.cdr.markForCheck();
        } catch (e) {
            LogError(`[Committees] Could not read the name of the agenda item's linked record: ${e instanceof Error ? e.message : String(e)}`);
        }
    }
}
