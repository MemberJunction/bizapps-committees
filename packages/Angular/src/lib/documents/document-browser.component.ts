import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, inject } from '@angular/core';
import { RegisterClass , UUIDsEqual } from '@memberjunction/global';
import { BaseResourceComponent } from '@memberjunction/ng-shared';
import { ResourceData } from '@memberjunction/core-entities';
import { EntityInfo, Metadata, RunView } from '@memberjunction/core';
import { DocumentDialogResult } from './document-edit-dialog.component';
import { DocumentPreviewClosedEvent } from './document-preview-panel.component';
import { CommitteePermissionHelper } from '../shared/committee-permission-helper';
import { OpenExternalUrl } from '../shared/open-external-url';
import { CommitteeTaskService } from '@mj-biz-apps/committees-core';

type DateRangeFilter = 'all' | '7d' | '30d' | '90d' | 'year';

interface CommitteeOption {
    ID: string;
    Name: string;
}

type LinkRow = { FileID: string; EntityID: string; RecordID: string };
interface BatchResult { Success: boolean; Results: Record<string, unknown>[]; }
interface LinkableEntities {
    committee: EntityInfo | undefined;
    meeting: EntityInfo | undefined;
    agenda: EntityInfo | undefined;
    task: EntityInfo | undefined;
}
interface LinkBatch {
    linksResult: BatchResult; categoriesResult: BatchResult; committeesResult: BatchResult;
    meetingsResult: BatchResult; agendasResult: BatchResult; taskCommittees: Map<string, string>;
}
interface CommitteeLinkMaps {
    meetingToCommittee: Map<string, string>;
    agendaToCommittee: Map<string, string>;
    taskToCommittee: Map<string, string>;
}

@RegisterClass(BaseResourceComponent, 'DocumentBrowserComponent')
@Component({
    standalone: false,
    selector: 'committees-documents',
    templateUrl: './document-browser.component.html',
    styleUrls: ['../shared/design-system.css', './document-browser.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class DocumentBrowserComponent extends BaseResourceComponent implements OnInit {
    Files: Record<string, unknown>[] = [];
    FilteredFiles: Record<string, unknown>[] = [];
    Categories: Record<string, unknown>[] = [];
    IsLoading = true;

    /** Filter state */
    SearchText = '';
    CategoryFilter = 'All';
    CategoryFilterOptions: string[] = ['All'];
    CommitteeFilter: string = 'all';
    Committees: CommitteeOption[] = [];
    DateRangeFilter: DateRangeFilter = 'all';

    /** Dialog state */
    ShowEditDialog = false;
    EditingFileID: string | null = null;

    /** Preview panel state */
    ShowPreviewPanel = false;
    PreviewFileID: string | null = null;

    /** Permission state */
    IsStaff = false;
    /** True when the user can upload/edit documents — staff or any officer.
     *  Documents are participation-level (chairs share materials), unlike other CRUD which is staff-only. */
    CanManageDocuments = false;

    /** Whether to show the committee filter dropdown — only useful when 2+ committees are visible. */
    get ShowCommitteeDropdown(): boolean {
        return this.Committees.length > 1;
    }

    private cdr = inject(ChangeDetectorRef);

    async ngOnInit(): Promise<void> {
        this.NotifyLoadStarted();
        await Promise.all([
            this.loadFiles(),
            this.loadPermissions()
        ]);
        this.IsLoading = false;
        this.NotifyLoadComplete();
        this.cdr.markForCheck();
    }

    async GetResourceDisplayName(_data: ResourceData): Promise<string> {
        return 'Documents';
    }

    async GetResourceIconClass(_data: ResourceData): Promise<string> {
        return 'fa-solid fa-folder-open';
    }

    OnSearchChanged(text: string): void {
        this.SearchText = text;
        this.applyFilters();
    }

    OnCategoryFilterChanged(category: string): void {
        this.CategoryFilter = category;
        this.applyFilters();
    }

    OnCommitteeFilterChanged(committeeID: string): void {
        this.CommitteeFilter = committeeID;
        this.applyFilters();
    }

    OnDateRangeChanged(range: DateRangeFilter): void {
        this.DateRangeFilter = range;
        this.applyFilters();
    }

    OnCreateDocument(): void {
        this.EditingFileID = null;
        this.ShowEditDialog = true;
        this.cdr.markForCheck();
    }

    OnOpenDocument(url: string, event: MouseEvent): void {
        event.stopPropagation();
        // SECURITY: ProviderKey is a user-set field — only http(s) may open (see OpenExternalUrl).
        OpenExternalUrl(url);
    }

    /** Card click → open the inline preview panel (anyone can view). */
    OnPreviewDocument(fileID: string): void {
        this.PreviewFileID = fileID;
        this.ShowPreviewPanel = true;
        this.cdr.markForCheck();
    }

    /** Preview panel closed. If user clicked Edit, transition to the edit dialog. */
    OnPreviewClosed(event: DocumentPreviewClosedEvent): void {
        this.ShowPreviewPanel = false;
        if (event.OpenEdit && this.CanManageDocuments && event.FileID) {
            this.EditingFileID = event.FileID;
            this.ShowEditDialog = true;
        }
        this.PreviewFileID = null;
        this.cdr.markForCheck();
    }

    async OnDialogClosed(result: DocumentDialogResult): Promise<void> {
        this.ShowEditDialog = false;
        if (result.Saved) {
            await this.loadFiles();
        }
        this.cdr.markForCheck();
    }

    GetDocIcon(categoryName: string): string {
        switch (categoryName) {
            case 'Agenda': return 'fa-solid fa-list-ol';
            case 'Minutes': return 'fa-solid fa-file-lines';
            case 'Recording': return 'fa-solid fa-video';
            case 'Transcript': return 'fa-solid fa-closed-captioning';
            case 'Spreadsheet': return 'fa-solid fa-file-excel';
            case 'Presentation': return 'fa-solid fa-file-powerpoint';
            case 'Image': return 'fa-solid fa-file-image';
            case 'Document': return 'fa-solid fa-file-word';
            default: return 'fa-solid fa-file';
        }
    }

    private async loadPermissions(): Promise<void> {
        const [isStaff, isOfficer] = await Promise.all([
            CommitteePermissionHelper.IsStaffUser(),
            CommitteePermissionHelper.IsOfficerInAny()
        ]);
        this.IsStaff = isStaff;
        this.CanManageDocuments = isStaff || isOfficer;
    }

    private applyFilters(): void {
        let result = this.Files;

        if (this.CategoryFilter !== 'All') {
            result = result.filter(f => f['Category'] === this.CategoryFilter);
        }

        if (this.CommitteeFilter !== 'all') {
            result = result.filter(f => {
                const committeeIDs = (f['CommitteeIDs'] as string[]) ?? [];
                return committeeIDs.some(id => UUIDsEqual(id, this.CommitteeFilter));
            });
        }

        const cutoff = this.getDateRangeCutoff();
        if (cutoff) {
            result = result.filter(f => {
                const created = f['__mj_CreatedAt'] as string | Date | null;
                if (!created) return false;
                return new Date(created).getTime() >= cutoff;
            });
        }

        if (this.SearchText.trim()) {
            const term = this.SearchText.toLowerCase();
            result = result.filter(f =>
                (f['Name'] as string || '').toLowerCase().includes(term) ||
                (f['Description'] as string || '').toLowerCase().includes(term)
            );
        }

        this.FilteredFiles = result;
        this.cdr.markForCheck();
    }

    /** Returns timestamp ms for "files created on/after this", or null for "all time". */
    private getDateRangeCutoff(): number | null {
        if (this.DateRangeFilter === 'all') return null;
        const now = new Date();
        const cutoff = new Date(now);
        switch (this.DateRangeFilter) {
            case '7d': cutoff.setDate(now.getDate() - 7); break;
            case '30d': cutoff.setDate(now.getDate() - 30); break;
            case '90d': cutoff.setDate(now.getDate() - 90); break;
            case 'year': cutoff.setMonth(0, 1); cutoff.setHours(0, 0, 0, 0); break;
        }
        return cutoff.getTime();
    }

    private async loadFiles(): Promise<void> {
        const rv = new RunView();
        const md = new Metadata();

        // Resolve scoping up front so we can filter committees/files appropriately.
        const isStaff = await CommitteePermissionHelper.IsStaffUser();
        const memberCommitteeIDs = isStaff
            ? null  // null = no scoping (staff sees all)
            : await CommitteePermissionHelper.GetMemberCommitteeIDs();

        const entities = this.resolveLinkableEntities(md);
        const entityInfos = [entities.committee, entities.meeting, entities.agenda, entities.task].filter(e => e != null);
        // Non-staff users with no memberships see no documents.
        if (entityInfos.length === 0 || (memberCommitteeIDs && memberCommitteeIDs.size === 0)) {
            this.Files = [];
            this.Committees = [];
            this.applyFilters();
            return;
        }

        const batch = await this.loadLinkBatch(rv, entityInfos.map(e => e!.ID));
        this.applyCategories(batch.categoriesResult);
        this.applyCommittees(batch.committeesResult, memberCommitteeIDs);

        const maps = this.buildCommitteeLinkMaps(batch);
        if (!batch.linksResult.Success || batch.linksResult.Results.length === 0) {
            this.Files = [];
            this.applyFilters();
            return;
        }
        const fileToCommittees = this.resolveFileCommittees(batch.linksResult.Results as LinkRow[], entities, maps);
        const visibleFileIDs = this.scopeVisibleFiles(batch.linksResult.Results as LinkRow[], fileToCommittees, memberCommitteeIDs);
        if (visibleFileIDs.length === 0) {
            this.Files = [];
            this.applyFilters();
            return;
        }
        await this.loadAndMapFiles(rv, visibleFileIDs, fileToCommittees, memberCommitteeIDs);
        this.applyFilters();
    }

    private resolveLinkableEntities(md: Metadata): LinkableEntities {
        return {
            committee: md.EntityByName('Committees: Committees'),
            meeting: md.EntityByName('MJ_BizApps_Tasks: Meetings'),
            agenda: md.EntityByName('MJ_BizApps_Tasks: Meeting Agenda Items'),
            task: md.EntityByName('MJ_BizApps_Tasks: Tasks'),
        };
    }

    private async loadLinkBatch(rv: RunView, entityIDs: string[]): Promise<LinkBatch> {
        const entityIDFilter = entityIDs.map(id => `'${id}'`).join(', ');
        const tasksPromise = new CommitteeTaskService().GetTasks({ IncludeCompleted: true });
        const committeeEntityId = new Metadata().EntityByName('Committees: Committees')?.ID ?? 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';
        const [linksResult, categoriesResult, committeesResult, meetingsResult, agendasResult] = await rv.RunViews([
            { EntityName: 'MJ: File Entity Record Links', Fields: ['FileID', 'EntityID', 'RecordID'], ExtraFilter: `EntityID IN (${entityIDFilter})`, ResultType: 'simple' },
            { EntityName: 'MJ: File Categories', Fields: ['ID', 'Name'], OrderBy: 'Name ASC', ResultType: 'simple' },
            { EntityName: 'Committees: Committees', Fields: ['ID', 'Name'], ExtraFilter: '', OrderBy: 'Name ASC', ResultType: 'simple' },
            { EntityName: 'MJ_BizApps_Tasks: Meeting Links', Fields: ['MeetingID', 'RecordID'], ExtraFilter: `EntityID = '${committeeEntityId}' AND MeetingID IS NOT NULL`, ResultType: 'simple' },
            { EntityName: 'MJ_BizApps_Tasks: Meeting Agenda Items', Fields: ['ID', 'MeetingID'], ResultType: 'simple' },
        ]);
        const taskCommittees = new Map<string, string>();
        for (const t of await tasksPromise) {
            if (t.CommitteeIDs.length > 0) taskCommittees.set(t.ID.trim().toLowerCase(), t.CommitteeIDs[0].trim().toLowerCase());
        }
        const mappedMeetingsResult = {
            Success: meetingsResult.Success,
            Results: (meetingsResult.Success ? (meetingsResult.Results as Array<{ MeetingID: string | null; RecordID: string | null }>) : [])
                .filter((l): l is { MeetingID: string; RecordID: string } => typeof l.MeetingID === 'string' && typeof l.RecordID === 'string')
                .map(l => {
                    const rawRecordId = l.RecordID.trim();
                    const normalizedRecordId = rawRecordId.toUpperCase().startsWith('ID|')
                        ? rawRecordId.slice(3).trim()
                        : rawRecordId;
                    return { ID: l.MeetingID, CommitteeID: normalizedRecordId };
                })
                .filter(m => m.ID.trim().length > 0 && m.CommitteeID.length > 0),
        };
        return {
            linksResult, categoriesResult, committeesResult, meetingsResult: mappedMeetingsResult, agendasResult, taskCommittees,
        } as unknown as LinkBatch;
    }

    private applyCategories(categoriesResult: LinkBatch['categoriesResult']): void {
        if (!categoriesResult.Success) return;
        this.Categories = categoriesResult.Results;
        this.CategoryFilterOptions = ['All', ...categoriesResult.Results.map(c => String(c['Name'] || ''))];
    }

    private applyCommittees(committeesResult: LinkBatch['committeesResult'], memberCommitteeIDs: Set<string> | null): void {
        if (!committeesResult.Success) return;
        const normalizedMembers = memberCommitteeIDs
            ? new Set([...memberCommitteeIDs].map(id => id.trim().toLowerCase()))
            : null;
        const allCommittees = (committeesResult.Results as { ID: string; Name: string }[])
            .map(c => ({ ID: c.ID, Name: c.Name }));
        // Members/officers see only committees they belong to; staff sees all.
        this.Committees = normalizedMembers
            ? allCommittees.filter(c => normalizedMembers.has(c.ID.trim().toLowerCase()))
            : allCommittees;
    }

    /** Lookup maps for resolving indirect committee links (meeting/agenda/task → committee). */
    private buildCommitteeLinkMaps(batch: LinkBatch): CommitteeLinkMaps {
        const meetingToCommittee = new Map<string, string>();
        if (batch.meetingsResult.Success) {
            for (const m of batch.meetingsResult.Results as Array<{ ID: string | null; CommitteeID: string | null }>) {
                if (typeof m.ID !== 'string' || typeof m.CommitteeID !== 'string') continue;
                const meetingKey = m.ID.trim().toLowerCase();
                const committeeKey = m.CommitteeID.trim().toLowerCase();
                if (meetingKey && committeeKey) {
                    meetingToCommittee.set(meetingKey, committeeKey);
                }
            }
        }
        const agendaToCommittee = new Map<string, string>();
        if (batch.agendasResult.Success) {
            for (const a of batch.agendasResult.Results as Array<{ ID: string | null; MeetingID: string | null }>) {
                if (typeof a.ID !== 'string' || typeof a.MeetingID !== 'string') continue;
                const cid = meetingToCommittee.get(a.MeetingID.trim().toLowerCase());
                if (cid) agendaToCommittee.set(a.ID.trim().toLowerCase(), cid);
            }
        }
        return { meetingToCommittee, agendaToCommittee, taskToCommittee: batch.taskCommittees };
    }

    /** For each file, resolve all linked committees (direct and indirect). */
    private resolveFileCommittees(links: LinkRow[], entities: LinkableEntities, maps: CommitteeLinkMaps): Map<string, Set<string>> {
        const fileToCommittees = new Map<string, Set<string>>();
        for (const link of links) {
            const recordKey = link.RecordID.trim().toLowerCase();
            let committeeID: string | undefined;
            if (UUIDsEqual(link.EntityID, entities.committee?.ID ?? null)) {
                committeeID = recordKey;
            } else if (UUIDsEqual(link.EntityID, entities.meeting?.ID ?? null)) {
                committeeID = maps.meetingToCommittee.get(recordKey);
            } else if (UUIDsEqual(link.EntityID, entities.agenda?.ID ?? null)) {
                committeeID = maps.agendaToCommittee.get(recordKey);
            } else if (UUIDsEqual(link.EntityID, entities.task?.ID ?? null)) {
                committeeID = maps.taskToCommittee.get(recordKey);
            }
            if (committeeID) {
                const fileKey = String(link.FileID).trim().toLowerCase();
                let set = fileToCommittees.get(fileKey);
                if (!set) {
                    set = new Set();
                    fileToCommittees.set(fileKey, set);
                }
                set.add(committeeID);
            }
        }
        return fileToCommittees;
    }

    /** Scope to user's committees: only files linked to at least one of them. */
    private scopeVisibleFiles(links: LinkRow[], fileToCommittees: Map<string, Set<string>>, memberCommitteeIDs: Set<string> | null): string[] {
        const allFileIDs = [...new Set(links.map(l => String(l.FileID)))];
        if (!memberCommitteeIDs) return allFileIDs;
        const normalizedMembers = new Set([...memberCommitteeIDs].map(id => id.trim().toLowerCase()));
        return allFileIDs.filter(fid => {
            const fileCommittees = fileToCommittees.get(fid.trim().toLowerCase());
            if (!fileCommittees) return false;
            for (const cid of fileCommittees) {
                if (normalizedMembers.has(cid.trim().toLowerCase())) return true;
            }
            return false;
        });
    }

    private async loadAndMapFiles(
        rv: RunView, visibleFileIDs: string[],
        fileToCommittees: Map<string, Set<string>>, memberCommitteeIDs: Set<string> | null
    ): Promise<void> {
        const committeeNameByID = new Map<string, string>();
        for (const c of this.Committees) {
            committeeNameByID.set(c.ID.trim().toLowerCase(), c.Name);
        }
        const normalizedMembers = memberCommitteeIDs
            ? new Set([...memberCommitteeIDs].map(id => id.trim().toLowerCase()))
            : null;
        const fileIDFilter = visibleFileIDs.map(id => `'${id}'`).join(', ');
        const filesResult = await rv.RunView<Record<string, unknown>>({
            EntityName: 'MJ: Files',
            Fields: ['ID', 'Name', 'Description', 'Category', 'Provider', 'ContentType', 'Status', 'ProviderKey', '__mj_CreatedAt'],
            ExtraFilter: `ID IN (${fileIDFilter}) AND Status != 'Deleted'`,
            OrderBy: '__mj_CreatedAt DESC',
            MaxRows: 200,
            ResultType: 'simple'
        });
        if (!filesResult.Success) return;
        this.Files = filesResult.Results.map(f => {
            const fileID = f['ID'] as string;
            const allCommitteeIDs = [...(fileToCommittees.get(fileID.trim().toLowerCase()) ?? new Set<string>())];
            // Non-staff: only surface committee names the user belongs to.
            const visibleCommitteeIDs = normalizedMembers
                ? allCommitteeIDs.filter(id => normalizedMembers.has(id.trim().toLowerCase()))
                : allCommitteeIDs;
            const committeeNames = visibleCommitteeIDs
                .map(id => committeeNameByID.get(id.trim().toLowerCase()))
                .filter((n): n is string => !!n);
            return { ...f, CommitteeIDs: visibleCommitteeIDs, CommitteeNames: committeeNames };
        });
    }
}

export function LoadDocumentBrowser() { }
