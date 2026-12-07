import { Component, ChangeDetectionStrategy, ChangeDetectorRef, EventEmitter, Input, OnInit, Output, inject } from '@angular/core';
import { Metadata, RunView } from '@memberjunction/core';
import { mjBizAppsTasksMeetingAgendaItemEntity } from '@mj-biz-apps/tasks-entities';

/** One agenda row in the builder, flattened from the view for display + edit. */
interface BuilderRow {
    ID: string;
    Sequence: number;
    Name: string;
    Description: string | null;
    TypeID: string | null;
    ItemType: string;
    DurationMinutes: number | null;
    PresenterPersonID: string | null;
    PresenterName: string | null;
    Notes: string | null;
    PersistedSequence: number;
    Editing: boolean;
    ConfirmingDelete: boolean;
}

interface MemberOption { PersonID: string; PersonName: string; }
interface AgendaItemTypeOption { ID: string; Name: string; }

/**
 * Agenda Builder — edits `MJ_BizApps_Tasks: Meeting Agenda Items` for a scheduled
 * meeting while reading presenters from active `Committees: Memberships` (`Terms.ParentID`).
 */
@Component({
    standalone: false,
    selector: 'committees-agenda-builder',
    templateUrl: './agenda-builder.component.html',
    styleUrls: ['./agenda-builder.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AgendaBuilderComponent implements OnInit {
    @Input() MeetingID!: string;
    @Input() CommitteeID: string | null = null;
    @Input() MeetingStart: Date | null = null;
    @Input() MeetingEnd: Date | null = null;
    @Output() Changed = new EventEmitter<void>();

    Rows: BuilderRow[] = [];
    Members: MemberOption[] = [];
    ItemTypes: AgendaItemTypeOption[] = [];
    IsLoading = true;
    IsSaving = false;
    ErrorMessage = '';

    NewName = '';
    NewTypeId = '';

    private cdr = inject(ChangeDetectorRef);

    async ngOnInit(): Promise<void> {
        await this.Load();
    }

    async Load(): Promise<void> {
        this.IsLoading = true;
        this.cdr.detectChanges();
        try {
            const rv = new RunView();
            const [itemsR, typesR, termsR, membersR] = await rv.RunViews([
                {
                    EntityName: 'MJ_BizApps_Tasks: Meeting Agenda Items',
                    ExtraFilter: `MeetingID = '${this.MeetingID}'`,
                    Fields: ['ID', 'Sequence', 'Name', 'Description', 'TypeID', 'Type', 'DurationMinutes', 'PresenterPersonID', 'PresenterPerson', 'Outcome'],
                    OrderBy: 'Sequence ASC',
                    ResultType: 'simple',
                    BypassCache: true,
                },
                {
                    EntityName: 'MJ_BizApps_Tasks: Meeting Agenda Item Types',
                    Fields: ['ID', 'Name'],
                    OrderBy: 'Name ASC',
                    ResultType: 'simple',
                },
                {
                    EntityName: 'Committees: Terms',
                    ExtraFilter: this.CommitteeID ? `ParentID = '${this.CommitteeID}' AND Status = 'Active'` : '1=0',
                    Fields: ['ID', 'ParentID', 'Status'],
                    ResultType: 'simple',
                },
                {
                    EntityName: 'Committees: Memberships',
                    ExtraFilter: this.CommitteeID ? "Status = 'Active'" : '1=0',
                    Fields: ['ID', 'TermID', 'PersonID', 'Person'],
                    OrderBy: 'Person ASC',
                    ResultType: 'simple',
                },
            ]);
            this.ItemTypes = typesR.Success ? (typesR.Results as AgendaItemTypeOption[]) : [];
            if (!this.NewTypeId && this.ItemTypes.length > 0) {
                const disc = this.ItemTypes.find(t => t.Name.toLowerCase().includes('discussion')) ?? this.ItemTypes[0];
                this.NewTypeId = disc.ID;
            }
            const items = (itemsR.Success ? itemsR.Results : []) as Array<{
                ID: string; Sequence: number; Name: string; Description: string | null;
                TypeID: string | null; Type: string | null;
                DurationMinutes: number | null; PresenterPersonID: string | null;
                PresenterPerson: string | null; Outcome: string | null;
            }>;
            this.Rows = items.map(i => ({
                ID: i.ID,
                Sequence: i.Sequence,
                Name: i.Name,
                Description: i.Description,
                TypeID: i.TypeID,
                ItemType: i.Type ?? 'Discussion',
                DurationMinutes: i.DurationMinutes,
                PresenterPersonID: i.PresenterPersonID,
                PresenterName: i.PresenterPerson,
                Notes: i.Outcome,
                PersistedSequence: i.Sequence,
                Editing: false,
                ConfirmingDelete: false,
            }));
            const termIDs = new Set(((termsR.Success ? termsR.Results : []) as Array<{ ID: string }>)
                .map(t => t.ID.toLowerCase()));
            const members = (membersR.Success ? membersR.Results : []) as Array<{ TermID: string; PersonID: string; Person: string }>;
            const seen = new Set<string>();
            this.Members = members
                .filter(m => termIDs.has(m.TermID.toLowerCase()))
                .filter(m => !seen.has(m.PersonID.toLowerCase()) && seen.add(m.PersonID.toLowerCase()) !== undefined)
                .map(m => ({ PersonID: m.PersonID, PersonName: m.Person }));
        } catch (err) {
            this.ErrorMessage = err instanceof Error ? err.message : 'Failed to load agenda';
        }
        this.IsLoading = false;
        this.cdr.detectChanges();
    }

    get PlannedMinutes(): number {
        return this.Rows.reduce((sum, r) => sum + (r.DurationMinutes ?? 0), 0);
    }

    get WindowMinutes(): number | null {
        if (!this.MeetingStart || !this.MeetingEnd) return null;
        return Math.round((new Date(this.MeetingEnd).getTime() - new Date(this.MeetingStart).getTime()) / 60_000);
    }

    get BudgetDelta(): number | null {
        return this.WindowMinutes == null ? null : this.WindowMinutes - this.PlannedMinutes;
    }

    get VoteCount(): number {
        return this.Rows.filter(r => r.ItemType.toLowerCase().includes('vote')).length;
    }

    SharePct(row: BuilderRow): number {
        const window = this.WindowMinutes ?? Math.max(this.PlannedMinutes, 1);
        if (!row.DurationMinutes || window <= 0) return 0;
        return Math.min(100, (row.DurationMinutes / window) * 100);
    }

    async OnAdd(): Promise<void> {
        const name = this.NewName.trim();
        if (!name || this.IsSaving) return;
        await this.write(async (md) => {
            const item = await md.GetEntityObject<mjBizAppsTasksMeetingAgendaItemEntity>('MJ_BizApps_Tasks: Meeting Agenda Items');
            item.NewRecord();
            item.MeetingID = this.MeetingID;
            item.Name = name;
            if (this.NewTypeId) item.TypeID = this.NewTypeId;
            item.Sequence = (this.Rows[this.Rows.length - 1]?.Sequence ?? 0) + 1;
            item.Status = 'Planned';
            if (!await item.Save()) throw new Error(item.LatestResult?.CompleteMessage ?? 'Add failed');
            this.NewName = '';
        });
    }

    ToggleEdit(row: BuilderRow): void {
        this.Rows.forEach(r => { if (r !== row) r.Editing = false; });
        row.Editing = !row.Editing;
        row.ConfirmingDelete = false;
        this.cdr.markForCheck();
    }

    async OnSaveRow(row: BuilderRow): Promise<void> {
        if (!row.Name.trim() || this.IsSaving) return;
        await this.write(async (md) => {
            const item = await md.GetEntityObject<mjBizAppsTasksMeetingAgendaItemEntity>('MJ_BizApps_Tasks: Meeting Agenda Items');
            if (!await item.Load(row.ID)) throw new Error('Agenda item not found');
            item.Name = row.Name.trim();
            if (row.TypeID) item.TypeID = row.TypeID;
            item.DurationMinutes = row.DurationMinutes || null;
            item.PresenterPersonID = row.PresenterPersonID || null;
            item.Outcome = row.Notes?.trim() || null;
            if (!await item.Save()) throw new Error(item.LatestResult?.CompleteMessage ?? 'Save failed');
        });
    }

    async Move(row: BuilderRow, direction: -1 | 1): Promise<void> {
        const index = this.Rows.indexOf(row);
        const target = index + direction;
        if (index < 0 || target < 0 || target >= this.Rows.length || this.IsSaving) return;
        [this.Rows[index], this.Rows[target]] = [this.Rows[target], this.Rows[index]];
        this.Rows.forEach((r, i) => r.Sequence = i + 1);
        this.cdr.markForCheck();
        await this.resequence();
    }

    async OnDelete(row: BuilderRow): Promise<void> {
        if (this.IsSaving) return;
        await this.write(async (md) => {
            const item = await md.GetEntityObject<mjBizAppsTasksMeetingAgendaItemEntity>('MJ_BizApps_Tasks: Meeting Agenda Items');
            if (!await item.Load(row.ID)) throw new Error('Agenda item not found');
            if (!await item.Delete()) throw new Error(item.LatestResult?.CompleteMessage ?? 'Delete failed');
            this.Rows = this.Rows.filter(r => r !== row);
            await this.saveSequences(new Metadata());
        });
    }

    private async resequence(): Promise<void> {
        await this.write(async (md) => this.saveSequences(md));
    }

    private async saveSequences(md: Metadata): Promise<void> {
        for (let i = 0; i < this.Rows.length; i++) {
            const wanted = i + 1;
            if (this.Rows[i].PersistedSequence === wanted) continue;
            const item = await md.GetEntityObject<mjBizAppsTasksMeetingAgendaItemEntity>('MJ_BizApps_Tasks: Meeting Agenda Items');
            if (!await item.Load(this.Rows[i].ID)) throw new Error('Agenda item not found');
            item.Sequence = wanted;
            if (!await item.Save()) throw new Error(item.LatestResult?.CompleteMessage ?? 'Reorder failed');
            this.Rows[i].Sequence = wanted;
            this.Rows[i].PersistedSequence = wanted;
        }
    }

    private async write(work: (md: Metadata) => Promise<void>): Promise<void> {
        this.IsSaving = true;
        this.ErrorMessage = '';
        this.cdr.detectChanges();
        try {
            await work(new Metadata());
            await this.Load();
            this.Changed.emit();
        } catch (err) {
            this.ErrorMessage = err instanceof Error ? err.message : 'Save failed';
        }
        this.IsSaving = false;
        this.cdr.detectChanges();
    }

    TypeIcon(type: string): string {
        switch ((type ?? '').toLowerCase()) {
            case 'vote': return 'fa-solid fa-gavel';
            case 'report': return 'fa-solid fa-file-lines';
            case 'action': return 'fa-solid fa-square-check';
            case 'information': return 'fa-solid fa-circle-info';
            case 'other': return 'fa-solid fa-ellipsis';
            default: return 'fa-solid fa-comments';
        }
    }
}
