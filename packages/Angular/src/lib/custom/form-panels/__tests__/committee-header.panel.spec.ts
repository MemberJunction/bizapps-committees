// @vitest-environment jsdom
import '@angular/compiler';
import { NO_ERRORS_SCHEMA, ɵresolveComponentResources } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MJGlobal } from '@memberjunction/global';
import { UserInfoEngine } from '@memberjunction/core-entities';
import { BaseFormComponent, BaseFormPanel } from '@memberjunction/ng-base-forms';
import {
    MJMetricComponent,
    MJRowComponent,
    MJSurfaceComponent,
} from '@memberjunction/ui-primitives-core/angular';
import type { mjBizAppsCommitteesCommitteeEntity } from '@mj-biz-apps/committees-entities';

const HERE = dirname(fileURLToPath(import.meta.url));
const LIB_ROOT = resolve(HERE, '../../..');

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
import { CommitteeHeaderPanel } from '../committee-header.panel';

const COMMITTEE_ID = '44444444-4444-4444-8444-444444444444';

function ensureTestEnv(): void {
    try {
        TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
    } catch {
        // TestBed environment already initialized in this worker
    }
}

function makeCommitteeRecord(
    overrides?: Partial<Pick<mjBizAppsCommitteesCommitteeEntity, 'ID' | 'Name' | 'Description' | 'Status'>>,
): mjBizAppsCommitteesCommitteeEntity {
    const stub: Pick<mjBizAppsCommitteesCommitteeEntity, 'ID' | 'Name' | 'Description' | 'Status'> = {
        ID: COMMITTEE_ID,
        Name: 'Standards & Aging Committee',
        Description: 'Oversees international cheese maturity standards.',
        Status: 'Active',
        ...overrides,
    };
    return stub as mjBizAppsCommitteesCommitteeEntity;
}

describe('CommitteeHeaderPanel (ui-primitives-core DOM)', () => {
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
        await TestBed.configureTestingModule({
            imports: [CommitteeHeaderPanel],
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
            'form-panel:Committees:header',
        );
        expect(panelReg).toBeDefined();
        expect(panelReg?.SubClass).toBe(CommitteeHeaderPanel);
        expect(panelReg?.Metadata).toMatchObject({
            entity: 'Committees: Committees',
            slot: 'header',
            sortKey: 10,
        });

        const formReg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseFormComponent,
            'Committees: Committees',
        );
        expect(formReg).toBeDefined();
    });

    it('renders inside bare frameless <mj-surface> with <mj-row>, <mj-metric> order, fa-solid icons, and zero <mj-card>', () => {
        vi.spyOn(UserInfoEngine.Instance, 'GetSetting').mockReturnValue(undefined);
        const setSettingSpy = vi.spyOn(UserInfoEngine.Instance, 'SetSettingDebounced').mockImplementation(() => {});

        const fixture = TestBed.createComponent(CommitteeHeaderPanel);
        fixture.componentInstance.Record = makeCommitteeRecord();
        fixture.detectChanges();

        const root = fixture.nativeElement as HTMLElement;
        const surface = root.querySelector('mj-surface');
        expect(surface).not.toBeNull();
        expect(surface?.classList.contains('mj-surface-bare')).toBe(true);
        expect(surface?.classList.contains('mj-surface-frameless')).toBe(true);
        expect(root.querySelector('mj-card')).toBeNull();

        const row = root.querySelector('mj-row');
        expect(row).not.toBeNull();
        expect(row?.querySelector('h1.mj-hero-title')?.textContent?.trim()).toBe('Standards & Aging Committee');
        expect(row?.querySelector('.mj-hero-subline')?.textContent?.trim()).toBe(
            'Oversees international cheese maturity standards.',
        );

        const faIcons = Array.from(root.querySelectorAll('i'));
        expect(faIcons.length).toBeGreaterThanOrEqual(2);
        for (const icon of faIcons) {
            expect(icon.classList.contains('fa-solid')).toBe(true);
            expect(icon.classList.contains('fa-regular')).toBe(false);
        }

        const metrics = Array.from(root.querySelectorAll('mj-metric'));
        expect(metrics).toHaveLength(2);
        const labels = metrics.map((m) => m.querySelector('.mj-metric-label')?.textContent?.trim());
        const values = metrics.map((m) => m.querySelector('.mj-metric-value')?.textContent?.trim());
        expect(labels).toEqual(['Committee ID', 'Governance Body']);
        expect(values).toEqual(['44444444', 'Board Committee']);

        const toggleBtn = root.querySelector('button.mj-hero-toggle-btn') as HTMLButtonElement | null;
        expect(toggleBtn).not.toBeNull();
        expect(toggleBtn?.getAttribute('aria-expanded')).toBe('true');
        toggleBtn?.click();
        fixture.detectChanges();

        expect(setSettingSpy).toHaveBeenCalledWith('mj.form.committees.headerCollapsed', 'true');
        expect(root.querySelectorAll('mj-metric')).toHaveLength(0);
        expect(toggleBtn?.getAttribute('aria-expanded')).toBe('false');

        // Verify direct primitive imports are present in compiled dependencies
        expect(MJSurfaceComponent).toBeDefined();
        expect(MJRowComponent).toBeDefined();
        expect(MJMetricComponent).toBeDefined();
    });

    it('renders nothing when Record is absent and restores collapsed state from UserInfoEngine', () => {
        vi.spyOn(UserInfoEngine.Instance, 'GetSetting').mockReturnValue('true');

        const fixture = TestBed.createComponent(CommitteeHeaderPanel);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('mj-surface')).toBeNull();

        fixture.componentRef.setInput('Record', makeCommitteeRecord({ Name: '' }));
        fixture.detectChanges();
        expect(root.querySelector('h1.mj-hero-title')?.textContent?.trim()).toBe('Governance Committee');
        expect(root.querySelectorAll('mj-metric')).toHaveLength(0);
    });
});
