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
import type { mjBizAppsCommitteesCommitteeEntity } from '@mj-biz-apps/committees-entities';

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
import { CommitteeOverviewPanel } from '../committee-overview.panel';

const HERE = dirname(fileURLToPath(import.meta.url));
const LIB_ROOT = resolve(HERE, '../../..');

const USER_ID = '11111111-1111-4111-8111-111111111111';
const COMMITTEES_ENTITY_ID = '22222222-2222-4222-8222-222222222222';
const COMMITTEE_ID = '44444444-4444-4444-8444-444444444444';
const MEETING_ID_1 = '55555555-5555-4555-8555-555555555555';
const MEETING_ID_2 = '66666666-6666-4666-8666-666666666666';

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
    readonly omitCommitteesEntity?: boolean;
    readonly deniedEntities?: ReadonlySet<string>;
}): IMetadataProvider {
    const userId = options?.userId === undefined ? USER_ID : options.userId;
    const currentUser = options?.omitCurrentUser
        ? undefined
        : ({ ID: userId ?? '', Name: 'Staff Reviewer' } as UserInfo);
    const denied = options?.deniedEntities ?? new Set<string>();

    const stub: Pick<IMetadataProvider, 'CurrentUser' | 'EntityByName'> = {
        CurrentUser: currentUser as UserInfo,
        EntityByName: (name: string) => {
            if (options?.omitCommitteesEntity && name === 'Committees: Committees') {
                return new EntityInfo({ Name: name });
            }
            const entity = new EntityInfo({
                ID: name === 'Committees: Committees' ? COMMITTEES_ENTITY_ID : undefined,
                Name: name,
            });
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

function makeCommitteeRecord(
    overrides?: Partial<Pick<mjBizAppsCommitteesCommitteeEntity, 'ID' | 'Name' | 'Status'>>,
): mjBizAppsCommitteesCommitteeEntity {
    const stub: Pick<mjBizAppsCommitteesCommitteeEntity, 'ID' | 'Name' | 'Status'> = {
        ID: COMMITTEE_ID,
        Name: 'Standards & Aging Committee',
        Status: 'Active',
        ...overrides,
    };
    return stub as mjBizAppsCommitteesCommitteeEntity;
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

describe('CommitteeOverviewPanel (ui-primitives-core DOM & fail-closed RunView)', () => {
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
            imports: [CommitteeOverviewPanel],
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
            'form-panel:Committees:overview',
        );
        expect(panelReg).toBeDefined();
        expect(panelReg?.SubClass).toBe(CommitteeOverviewPanel);
        expect(panelReg?.Metadata).toMatchObject({
            entity: 'Committees: Committees',
            slot: 'before-fields',
            sortKey: 10,
        });
        expect(
            MJGlobal.Instance.ClassFactory.GetRegistration(BaseFormComponent, 'Committees: Committees'),
        ).toBeDefined();
    });

    it('renders bare frameless <mj-surface>, two <mj-card> panels, <mj-badge> chips, <mj-row> items in exact order, and forwards navigation', async () => {
        const provider = createProvider();
        const onNavigate = vi.fn();
        H.runViews
            .mockResolvedValueOnce([okResult([{ MeetingID: MEETING_ID_1 }, { MeetingID: MEETING_ID_2 }])])
            .mockResolvedValueOnce([
                okResult([
                    {
                        ID: MEETING_ID_1,
                        Name: 'Q4 Maturity Guidelines Review',
                        StartsAt: '2026-12-03T15:00:00Z',
                        LocationType: 'Virtual',
                    },
                    {
                        ID: MEETING_ID_2,
                        Name: 'Annual Alpine Calibration',
                        StartsAt: '2026-12-10T15:00:00Z',
                        LocationType: null,
                    },
                ]),
            ]);

        const fixture = TestBed.createComponent(CommitteeOverviewPanel);
        fixture.componentInstance.Record = makeCommitteeRecord();
        fixture.componentInstance.FormComponent = makeFormComponent(provider, onNavigate);
        fixture.detectChanges();
        await flushAsync();
        fixture.detectChanges();

        expect(H.runViews).toHaveBeenCalledTimes(2);
        const firstBatch = H.runViews.mock.calls[0][0] as RunViewParams[];
        expect(firstBatch[0].ResultType).toBe('simple');
        expect(firstBatch[0].Fields).toEqual(['MeetingID']);
        const secondBatch = H.runViews.mock.calls[1][0] as RunViewParams[];
        expect(secondBatch[0].ResultType).toBe('simple');
        expect(secondBatch[0].Fields).toEqual(['ID', 'Name', 'StartsAt', 'LocationType']);

        const root = fixture.nativeElement as HTMLElement;
        const surface = root.querySelector('mj-surface');
        expect(surface?.classList.contains('mj-surface-bare')).toBe(true);
        expect(surface?.classList.contains('mj-surface-frameless')).toBe(true);

        const cards = Array.from(root.querySelectorAll('mj-card'));
        expect(cards).toHaveLength(2);

        const cardTitles = cards.map((c) => c.querySelector('.mj-card-title')?.textContent?.trim());
        expect(cardTitles).toEqual(['Scheduled Meetings', 'Committee Charter']);

        const headerBadges = cards.map((c) =>
            c.querySelector('[mjCardHeader] mj-badge')?.textContent?.trim(),
        );
        expect(headerBadges).toEqual(['2 Sessions', 'Charter']);

        const meetingRows = Array.from(cards[0].querySelectorAll('mj-row'));
        expect(meetingRows).toHaveLength(2);
        expect(meetingRows.map((r) => r.querySelector('.mj-metric-label')?.textContent?.trim())).toEqual([
            'Q4 Maturity Guidelines Review',
            'Annual Alpine Calibration',
        ]);
        expect(meetingRows.map((r) => r.querySelector('mj-badge')?.textContent?.trim())).toEqual([
            'Virtual',
            'Hybrid',
        ]);

        const charterRows = Array.from(cards[1].querySelectorAll('mj-row'));
        expect(charterRows).toHaveLength(2);
        expect(charterRows.map((r) => r.querySelector('.mj-metric-label')?.textContent?.trim())).toEqual([
            'Committee Name',
            'Quorum Status',
        ]);
        expect(charterRows[0].querySelector('.mj-metric-val')?.textContent?.trim()).toBe(
            'Standards & Aging Committee',
        );
        expect(charterRows[1].querySelector('mj-badge')?.textContent?.trim()).toBe('Active');
        expect(charterRows[1].querySelector('mj-badge')?.classList.contains('mj-badge-subtle')).toBe(true);

        const faIcons = Array.from(root.querySelectorAll('i'));
        expect(faIcons.length).toBeGreaterThanOrEqual(2);
        for (const icon of faIcons) {
            expect(icon.classList.contains('fa-solid')).toBe(true);
            expect(icon.classList.contains('fa-regular')).toBe(false);
        }

        const navEvent: RecordNavigationEvent = {
            Kind: 'record',
            EntityName: 'MJ_BizApps_Tasks: Meetings',
            PrimaryKey: CompositeKey.FromKeyValuePair('ID', MEETING_ID_1),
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

    it('fails closed with zero RunView calls on absent user, invalid Record ID, missing entity metadata, or denied CanRead', async () => {
        const cases: Array<{ record?: mjBizAppsCommitteesCommitteeEntity; provider: IMetadataProvider }> = [
            { record: undefined, provider: createProvider() },
            { record: makeCommitteeRecord({ ID: 'not-a-uuid' }), provider: createProvider() },
            { record: makeCommitteeRecord(), provider: createProvider({ omitCurrentUser: true }) },
            { record: makeCommitteeRecord(), provider: createProvider({ userId: 'bad-user-id' }) },
            { record: makeCommitteeRecord(), provider: createProvider({ omitCommitteesEntity: true }) },
            {
                record: makeCommitteeRecord(),
                provider: createProvider({ deniedEntities: new Set(['MJ_BizApps_Tasks: Meeting Links']) }),
            },
            {
                record: makeCommitteeRecord(),
                provider: createProvider({ deniedEntities: new Set(['MJ_BizApps_Tasks: Meetings']) }),
            },
        ];

        for (const testCase of cases) {
            TestBed.resetTestingModule();
            await TestBed.configureTestingModule({
                imports: [CommitteeOverviewPanel],
                schemas: [NO_ERRORS_SCHEMA],
            }).compileComponents();

            const fixture = TestBed.createComponent(CommitteeOverviewPanel);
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
            expect(emptyRow?.textContent).toContain('No upcoming meetings scheduled.');
            expect(emptyRow?.querySelector('mj-icon[data-icon-name="info"]')).not.toBeNull();
        }
    });

    it('calls LogError and renders error state when RunViews fails or throws', async () => {
        const provider = createProvider();
        H.runViews.mockResolvedValueOnce([
            { Success: false, Results: [], ErrorMessage: 'Meeting Links query denied' },
        ]);

        const fixture = TestBed.createComponent(CommitteeOverviewPanel);
        fixture.componentInstance.Record = makeCommitteeRecord();
        fixture.componentInstance.FormComponent = makeFormComponent(provider);
        fixture.detectChanges();
        await flushAsync();
        fixture.detectChanges();

        expect(H.logError).toHaveBeenCalledWith(
            'CommitteeOverviewPanel.LoadUpcomingMeetings',
            undefined,
            'Meeting Links query denied',
        );
        const root = fixture.nativeElement as HTMLElement;
        const errorRow = root.querySelector('mj-row[data-state="error"]');
        expect(errorRow?.textContent).toContain('Meeting Links query denied');
        expect(errorRow?.querySelector('mj-icon[data-icon-name="alert-triangle"]')).not.toBeNull();

        TestBed.resetTestingModule();
        H.logError.mockReset();
        await TestBed.configureTestingModule({
            imports: [CommitteeOverviewPanel],
            schemas: [NO_ERRORS_SCHEMA],
        }).compileComponents();
        H.runViews.mockRejectedValueOnce(new Error('Transport unavailable'));

        const fixture2 = TestBed.createComponent(CommitteeOverviewPanel);
        fixture2.componentInstance.Record = makeCommitteeRecord();
        fixture2.componentInstance.FormComponent = makeFormComponent(provider);
        fixture2.detectChanges();
        await flushAsync();
        fixture2.detectChanges();

        expect(H.logError).toHaveBeenCalledTimes(1);
        expect(H.logError.mock.calls[0]?.[0]).toBe('CommitteeOverviewPanel.LoadUpcomingMeetings');
        expect(H.logError.mock.calls[0]?.[2]).toBeInstanceOf(Error);
        const errorRow2 = (fixture2.nativeElement as HTMLElement).querySelector('mj-row[data-state="error"]');
        expect(errorRow2?.textContent).toContain('Transport unavailable');
    });
});
