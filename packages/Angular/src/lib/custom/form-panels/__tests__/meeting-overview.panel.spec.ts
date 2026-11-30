// @vitest-environment jsdom
import '@angular/compiler';
import { NO_ERRORS_SCHEMA, ɵresolveComponentResources } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    CompositeKey,
    EntityInfo,
    EntityUserPermissionInfo,
    type IMetadataProvider,
    type RunViewParams,
    type RunViewResult,
    type UserInfo,
} from '@memberjunction/core';
import { MJGlobal } from '@memberjunction/global';
import { BaseFormComponent, BaseFormPanel, type RecordNavigationEvent } from '@memberjunction/ng-base-forms';
import {
    MJBadgeComponent,
    MJCardComponent,
    MJIconComponent,
    MJRowComponent,
    MJSurfaceComponent,
} from '@memberjunction/ui-primitives-core/angular';
import type { mjBizAppsCommitteesMeetingGovernanceEntity } from '@mj-biz-apps/committees-entities';

const H = vi.hoisted(() => ({
    runViews: vi.fn(),
    logError: vi.fn(),
}));

vi.mock('@memberjunction/core', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@memberjunction/core')>();
    return {
        ...actual,
        RunView: {
            FromMetadataProvider: () => ({
                RunViews: H.runViews,
            }),
        },
        LogError: H.logError,
    };
});

vi.mock('@mj-biz-apps/common-ng', () => ({
    AddressEditorComponent: class AddressEditorComponentStub {},
    ContactMethodListComponent: class ContactMethodListComponentStub {},
    RelationshipListComponent: class RelationshipListComponentStub {},
}));
vi.mock('@mj-biz-apps/tasks-ng', () => ({
    BizAppsTasksModule: class BizAppsTasksModuleStub {},
    LoadBizAppsTasksClient: (): void => {},
}));
vi.mock('@mj-biz-apps/voting-ng', () => ({
    VotingExplorerBallotComponent: class VotingExplorerBallotComponentStub {},
    LoadBizAppsVotingClient: (): void => {},
}));
vi.mock('@mj-biz-apps/collaboration-ng', () => ({
    CollabSpaceWorkWorkspaceComponent: class CollabSpaceWorkWorkspaceComponentStub {},
}));
vi.mock('@mj-biz-apps/collaboration-ng-widgets', () => ({
    BaseSpaceTab: class BaseSpaceTabStub {},
    BaseSpaceOverviewCard: class BaseSpaceOverviewCardStub {},
    BaseSpaceTypeUIDriver: class BaseSpaceTypeUIDriverStub {},
    COLLAB_OPEN_ARTIFACT: Symbol('COLLAB_OPEN_ARTIFACT'),
    CollabSpaceMeetingsTabComponent: class {},
    CollabSpaceLibraryComponent: class {},
    SpaceMeetingsTabComponent: class {},
    SpaceLibraryComponent: class {},
    overlayDescriptors: <T>(defaults: readonly T[]) => defaults,
}));

import { LoadCommitteesClient } from '../../../module';
import { LoadCustomFormsModule } from '../../custom-forms.module';
import { MeetingOverviewPanel } from '../meeting-overview.panel';

const HERE = dirname(fileURLToPath(import.meta.url));
const LIB_ROOT = resolve(HERE, '../../..');

const USER_ID = '11111111-1111-4111-8111-111111111111';
const GOVERNANCE_ID = '55555555-5555-4555-8555-555555555555';
const MEETING_ID = '66666666-6666-4666-8666-666666666666';
const AGENDA_ID_1 = '77777777-7777-4777-8777-777777777771';
const AGENDA_ID_2 = '77777777-7777-4777-8777-777777777772';

function indexResourcesByBasename(dir: string, out = new Map<string, string>()): Map<string, string> {
    for (const entry of readdirSync(dir)) {
        if (entry === '__tests__') continue;
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
            indexResourcesByBasename(full, out);
        } else if (entry.endsWith('.html') || entry.endsWith('.css')) {
            out.set(entry, full);
        }
    }
    return out;
}

function ensureTestEnv(): void {
    try {
        TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
    } catch {
        // TestBed environment already initialized in this worker
    }
}

function createProvider(options?: {
    readonly userId?: string | null;
    readonly omitCurrentUser?: boolean;
    readonly deniedEntities?: ReadonlySet<string>;
}): IMetadataProvider {
    const userId = options?.userId === undefined ? USER_ID : options.userId;
    const currentUser = options?.omitCurrentUser
        ? undefined
        : ({ ID: userId ?? '', Name: 'Committee Chair' } as UserInfo);
    const denied = options?.deniedEntities ?? new Set<string>();

    const stub: Pick<IMetadataProvider, 'CurrentUser' | 'EntityByName'> = {
        CurrentUser: currentUser as UserInfo,
        EntityByName: (name: string) => {
            const entity = new EntityInfo({ Name: name });
            entity.GetUserPermisions = (user: UserInfo): EntityUserPermissionInfo => {
                const perm = new EntityUserPermissionInfo();
                perm.ID = name;
                perm.Entity = entity;
                perm.User = user;
                perm.CanRead = !denied.has(name);
                return perm;
            };
            return entity;
        },
    };
    return stub as IMetadataProvider;
}

function makeFormComponent(provider: IMetadataProvider, onNavigate = vi.fn()): BaseFormComponent {
    const stub: Pick<BaseFormComponent, 'ProviderToUse' | 'OnFormNavigate'> = {
        ProviderToUse: provider,
        OnFormNavigate: onNavigate,
    };
    return stub as BaseFormComponent;
}

function makeGovernanceRecord(
    overrides?: Partial<Pick<mjBizAppsCommitteesMeetingGovernanceEntity, 'ID' | 'MeetingID' | 'Meeting'>>,
): mjBizAppsCommitteesMeetingGovernanceEntity {
    const stub: Pick<mjBizAppsCommitteesMeetingGovernanceEntity, 'ID' | 'MeetingID' | 'Meeting'> = {
        ID: GOVERNANCE_ID,
        MeetingID: MEETING_ID,
        Meeting: 'Q4 Maturity Guidelines Review',
        ...overrides,
    };
    return stub as mjBizAppsCommitteesMeetingGovernanceEntity;
}

function okResult(results: readonly object[]): RunViewResult<object> {
    const res: Pick<RunViewResult<object>, 'Success' | 'Results' | 'RowCount' | 'TotalRowCount' | 'ExecutionTime' | 'ErrorMessage'> = {
        Success: true,
        Results: [...results],
        RowCount: results.length,
        TotalRowCount: results.length,
        ExecutionTime: 1,
        ErrorMessage: '',
    };
    return res as RunViewResult<object>;
}

async function flushAsync(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('MeetingOverviewPanel (ui-primitives-core DOM & fail-closed RunView)', () => {
    beforeAll(async () => {
        ensureTestEnv();
        const resourceIndex = indexResourcesByBasename(LIB_ROOT);
        await ɵresolveComponentResources(async (url: string) => {
            const name = url.split('/').pop() ?? '';
            const fullPath = resourceIndex.get(name);
            return fullPath ? readFileSync(fullPath, 'utf8') : '';
        });
    });

    beforeEach(async () => {
        LoadCommitteesClient();
        LoadCustomFormsModule();
        H.runViews.mockReset();
        H.logError.mockReset();
        await TestBed.configureTestingModule({
            imports: [MeetingOverviewPanel],
            schemas: [NO_ERRORS_SCHEMA],
        }).compileComponents();
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    it('preserves BaseFormPanel registration, slot/sortKey metadata, and BaseFormComponent parity', () => {
        const panelReg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseFormPanel,
            'form-panel:MeetingGovernances:overview',
        );
        expect(panelReg).toBeDefined();
        expect(panelReg?.SubClass).toBe(MeetingOverviewPanel);
        expect(panelReg?.Metadata).toMatchObject({
            entity: 'Committees: Meeting Governances',
            slot: 'before-fields',
            sortKey: 10,
        });
        expect(
            MJGlobal.Instance.ClassFactory.GetRegistration(BaseFormComponent, 'Committees: Meeting Governances'),
        ).toBeDefined();
    });

    it('renders bare frameless <mj-surface>, two <mj-card> panels, <mj-row> & <mj-badge> in exact order, and forwards navigation', async () => {
        const provider = createProvider();
        const onNavigate = vi.fn();
        H.runViews.mockResolvedValueOnce([
            okResult([
                { ID: AGENDA_ID_1, Title: 'Call to Order & Roll Call', Sequence: 1, DurationMinutes: 10 },
                { ID: AGENDA_ID_2, Title: 'Cave Humidity Threshold Vote', Sequence: 2, DurationMinutes: null },
            ]),
            okResult([
                {
                    ID: MEETING_ID,
                    Name: 'Q4 Maturity Guidelines Review',
                    LocationType: 'Virtual',
                    TimeZone: 'America/Chicago',
                },
            ]),
        ]);

        const fixture = TestBed.createComponent(MeetingOverviewPanel);
        fixture.componentInstance.Record = makeGovernanceRecord();
        fixture.componentInstance.FormComponent = makeFormComponent(provider, onNavigate);
        fixture.detectChanges();
        await flushAsync();
        fixture.detectChanges();

        expect(H.runViews).toHaveBeenCalledTimes(1);
        const batch = H.runViews.mock.calls[0][0] as RunViewParams[];
        expect(batch).toHaveLength(2);
        expect(batch[0].EntityName).toBe('MJ_BizApps_Tasks: Meeting Agenda Items');
        expect(batch[0].ResultType).toBe('simple');
        expect(batch[0].Fields).toEqual(['ID', 'Title', 'Sequence', 'DurationMinutes']);
        expect(batch[1].EntityName).toBe('MJ_BizApps_Tasks: Meetings');
        expect(batch[1].ResultType).toBe('simple');
        expect(batch[1].Fields).toEqual(['ID', 'Name', 'LocationType', 'TimeZone']);

        const root = fixture.nativeElement as HTMLElement;
        const surface = root.querySelector('mj-surface');
        expect(surface?.classList.contains('mj-surface-bare')).toBe(true);
        expect(surface?.classList.contains('mj-surface-frameless')).toBe(true);

        const cards = Array.from(root.querySelectorAll('mj-card'));
        expect(cards).toHaveLength(2);
        expect(cards.map((c) => c.querySelector('.mj-card-title')?.textContent?.trim())).toEqual([
            'Meeting Agenda',
            'Meeting Logistics',
        ]);
        expect(
            cards.map((c) => c.querySelector('[mjCardHeader] mj-badge')?.textContent?.trim()),
        ).toEqual(['2 Topics', 'Details']);

        const agendaRows = Array.from(cards[0].querySelectorAll('mj-row'));
        expect(agendaRows).toHaveLength(2);
        expect(agendaRows.map((r) => r.querySelector('.mj-metric-label')?.textContent?.trim())).toEqual([
            '1. Call to Order & Roll Call',
            '2. Cave Humidity Threshold Vote',
        ]);
        expect(agendaRows.map((r) => r.querySelector('mj-badge')?.textContent?.trim())).toEqual([
            '10m',
            '15m',
        ]);

        const logisticsRows = Array.from(cards[1].querySelectorAll('mj-row'));
        expect(logisticsRows).toHaveLength(3);
        expect(logisticsRows.map((r) => r.querySelector('.mj-metric-label')?.textContent?.trim())).toEqual([
            'Meeting Name',
            'Location Type',
            'Time Zone',
        ]);
        expect(logisticsRows[0].querySelector('.mj-metric-val')?.textContent?.trim()).toBe(
            'Q4 Maturity Guidelines Review',
        );
        expect(logisticsRows[1].querySelector('mj-badge')?.textContent?.trim()).toBe('Virtual');
        expect(logisticsRows[2].querySelector('.mj-metric-val')?.textContent?.trim()).toBe('America/Chicago');

        const faIcons = Array.from(root.querySelectorAll('i'));
        expect(faIcons.length).toBeGreaterThanOrEqual(2);
        for (const icon of faIcons) {
            expect(icon.classList.contains('fa-solid')).toBe(true);
            expect(icon.classList.contains('fa-regular')).toBe(false);
        }

        const navEvent: RecordNavigationEvent = {
            Kind: 'record',
            EntityName: 'MJ_BizApps_Tasks: Meeting Agenda Items',
            PrimaryKey: CompositeKey.FromKeyValuePair('ID', AGENDA_ID_1),
            OpenInNewTab: false,
        };
        fixture.componentInstance.OnNavigate(navEvent);
        expect(onNavigate).toHaveBeenCalledWith(navEvent);

        expect(MJSurfaceComponent).toBeDefined();
        expect(MJCardComponent).toBeDefined();
        expect(MJBadgeComponent).toBeDefined();
        expect(MJRowComponent).toBeDefined();
        expect(MJIconComponent).toBeDefined();
    });

    it('fails closed with zero RunView calls when MeetingID, CurrentUser, or CanRead permissions are absent', async () => {
        const cases: Array<{ record?: mjBizAppsCommitteesMeetingGovernanceEntity; provider: IMetadataProvider }> = [
            { record: undefined, provider: createProvider() },
            { record: makeGovernanceRecord({ MeetingID: '' }), provider: createProvider() },
            { record: makeGovernanceRecord({ MeetingID: 'not-a-uuid' }), provider: createProvider() },
            { record: makeGovernanceRecord(), provider: createProvider({ omitCurrentUser: true }) },
            { record: makeGovernanceRecord(), provider: createProvider({ userId: 'bad-user-id' }) },
            {
                record: makeGovernanceRecord(),
                provider: createProvider({
                    deniedEntities: new Set([
                        'MJ_BizApps_Tasks: Meeting Agenda Items',
                        'MJ_BizApps_Tasks: Meetings',
                    ]),
                }),
            },
        ];

        for (const testCase of cases) {
            TestBed.resetTestingModule();
            await TestBed.configureTestingModule({
                imports: [MeetingOverviewPanel],
                schemas: [NO_ERRORS_SCHEMA],
            }).compileComponents();

            const fixture = TestBed.createComponent(MeetingOverviewPanel);
            if (testCase.record) {
                fixture.componentInstance.Record = testCase.record;
            }
            fixture.componentInstance.FormComponent = makeFormComponent(testCase.provider);
            fixture.detectChanges();
            await flushAsync();
            fixture.detectChanges();

            expect(H.runViews).not.toHaveBeenCalled();
            const root = fixture.nativeElement as HTMLElement;
            const emptyRow = root.querySelector('mj-row[data-state="empty"]');
            expect(emptyRow).not.toBeNull();
            expect(emptyRow?.textContent).toContain('No agenda items published for this meeting.');
            expect(emptyRow?.querySelector('mj-icon[data-icon-name="info"]')).not.toBeNull();
        }
    });

    it('calls LogError and renders error state when RunViews fails or throws', async () => {
        const provider = createProvider();
        H.runViews.mockResolvedValueOnce([
            { Success: false, Results: [], ErrorMessage: 'Agenda query failed' },
            okResult([]),
        ]);

        const fixture = TestBed.createComponent(MeetingOverviewPanel);
        fixture.componentInstance.Record = makeGovernanceRecord();
        fixture.componentInstance.FormComponent = makeFormComponent(provider);
        fixture.detectChanges();
        await flushAsync();
        fixture.detectChanges();

        expect(H.logError).toHaveBeenCalledWith(
            'MeetingOverviewPanel.LoadDetails',
            undefined,
            'Agenda query failed',
        );
        const errorRow = (fixture.nativeElement as HTMLElement).querySelector('mj-row[data-state="error"]');
        expect(errorRow?.textContent).toContain('Agenda query failed');
        expect(errorRow?.querySelector('mj-icon[data-icon-name="alert-triangle"]')).not.toBeNull();

        TestBed.resetTestingModule();
        H.logError.mockReset();
        await TestBed.configureTestingModule({
            imports: [MeetingOverviewPanel],
            schemas: [NO_ERRORS_SCHEMA],
        }).compileComponents();
        H.runViews.mockRejectedValueOnce(new Error('Network offline'));

        const fixture2 = TestBed.createComponent(MeetingOverviewPanel);
        fixture2.componentInstance.Record = makeGovernanceRecord();
        fixture2.componentInstance.FormComponent = makeFormComponent(provider);
        fixture2.detectChanges();
        await flushAsync();
        fixture2.detectChanges();

        expect(H.logError).toHaveBeenCalledTimes(1);
        expect(H.logError.mock.calls[0]?.[0]).toBe('MeetingOverviewPanel.LoadDetails');
        expect(H.logError.mock.calls[0]?.[2]).toBeInstanceOf(Error);
        const errorRow2 = (fixture2.nativeElement as HTMLElement).querySelector('mj-row[data-state="error"]');
        expect(errorRow2?.textContent).toContain('Network offline');
    });
});
