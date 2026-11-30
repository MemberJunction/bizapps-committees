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
import type { mjBizAppsCommitteesMeetingGovernanceEntity } from '@mj-biz-apps/committees-entities';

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
import { MeetingHeaderPanel } from '../meeting-header.panel';

const HERE = dirname(fileURLToPath(import.meta.url));
const LIB_ROOT = resolve(HERE, '../../..');
const GOVERNANCE_ID = '55555555-5555-4555-8555-555555555555';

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

function makeGovernanceRecord(
    overrides?: Partial<
        Pick<
            mjBizAppsCommitteesMeetingGovernanceEntity,
            'ID' | 'Meeting' | 'Committee' | 'QuorumMet' | 'QuorumRequired' | 'PredictedQuorumRiskBand' | 'HasExecutiveSession'
        >
    >,
): mjBizAppsCommitteesMeetingGovernanceEntity {
    const stub: Pick<
        mjBizAppsCommitteesMeetingGovernanceEntity,
        'ID' | 'Meeting' | 'Committee' | 'QuorumMet' | 'QuorumRequired' | 'PredictedQuorumRiskBand' | 'HasExecutiveSession'
    > = {
        ID: GOVERNANCE_ID,
        Meeting: 'Q4 Maturity Guidelines Review',
        Committee: 'Standards & Aging Committee',
        QuorumMet: true,
        QuorumRequired: 5,
        PredictedQuorumRiskBand: 'Low',
        HasExecutiveSession: false,
        ...overrides,
    };
    return stub as mjBizAppsCommitteesMeetingGovernanceEntity;
}

describe('MeetingHeaderPanel (ui-primitives-core DOM)', () => {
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
            imports: [MeetingHeaderPanel],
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
            'form-panel:MeetingGovernances:header',
        );
        expect(panelReg).toBeDefined();
        expect(panelReg?.SubClass).toBe(MeetingHeaderPanel);
        expect(panelReg?.Metadata).toMatchObject({
            entity: 'Committees: Meeting Governances',
            slot: 'header',
            sortKey: 10,
        });

        expect(
            MJGlobal.Instance.ClassFactory.GetRegistration(BaseFormComponent, 'Committees: Meeting Governances'),
        ).toBeDefined();
    });

    it('renders bare frameless <mj-surface>, <mj-row> hero, 3 <mj-metric> blocks in order, fa-solid icons, and zero <mj-card>', () => {
        vi.spyOn(UserInfoEngine.Instance, 'GetSetting').mockReturnValue(undefined);
        const setSettingSpy = vi.spyOn(UserInfoEngine.Instance, 'SetSettingDebounced').mockImplementation(() => {});

        const fixture = TestBed.createComponent(MeetingHeaderPanel);
        fixture.componentInstance.Record = makeGovernanceRecord();
        fixture.detectChanges();

        const root = fixture.nativeElement as HTMLElement;
        const surface = root.querySelector('mj-surface');
        expect(surface?.classList.contains('mj-surface-bare')).toBe(true);
        expect(surface?.classList.contains('mj-surface-frameless')).toBe(true);
        expect(root.querySelector('mj-card')).toBeNull();

        const row = root.querySelector('mj-row');
        expect(row).not.toBeNull();
        expect(row?.querySelector('h1.mj-hero-title')?.textContent?.trim()).toBe('Q4 Maturity Guidelines Review');
        const sublineText = row?.querySelector('.mj-hero-subline')?.textContent?.replace(/\s+/g, ' ').trim();
        expect(sublineText).toContain('Committee: Standards & Aging Committee');
        expect(sublineText).toContain('Quorum: Met');

        const faIcons = Array.from(root.querySelectorAll('i'));
        expect(faIcons.length).toBeGreaterThanOrEqual(2);
        for (const icon of faIcons) {
            expect(icon.classList.contains('fa-solid')).toBe(true);
            expect(icon.classList.contains('fa-regular')).toBe(false);
        }

        const metrics = Array.from(root.querySelectorAll('mj-metric'));
        expect(metrics).toHaveLength(3);
        expect(metrics.map((m) => m.querySelector('.mj-metric-label')?.textContent?.trim())).toEqual([
            'Governance ID',
            'Quorum Risk',
            'Executive Session',
        ]);
        expect(metrics.map((m) => m.querySelector('.mj-metric-value')?.textContent?.trim())).toEqual([
            '55555555',
            'Low',
            'No',
        ]);

        const toggleBtn = root.querySelector('button.mj-hero-toggle-btn') as HTMLButtonElement | null;
        toggleBtn?.click();
        fixture.detectChanges();
        expect(setSettingSpy).toHaveBeenCalledWith('mj.form.meetingGovernances.headerCollapsed', 'true');
        expect(root.querySelectorAll('mj-metric')).toHaveLength(0);

        expect(MJSurfaceComponent).toBeDefined();
        expect(MJRowComponent).toBeDefined();
        expect(MJMetricComponent).toBeDefined();
    });

    it('renders quorum required count and executive session fallback when QuorumMet is false', () => {
        vi.spyOn(UserInfoEngine.Instance, 'GetSetting').mockReturnValue(undefined);

        const fixture = TestBed.createComponent(MeetingHeaderPanel);
        fixture.componentInstance.Record = makeGovernanceRecord({
            QuorumMet: false,
            QuorumRequired: 7,
            PredictedQuorumRiskBand: 'High',
            HasExecutiveSession: true,
        });
        fixture.detectChanges();

        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('.mj-hero-subline')?.textContent).toContain('Quorum: 7 required');
        const values = Array.from(root.querySelectorAll('mj-metric')).map((m) =>
            m.querySelector('.mj-metric-value')?.textContent?.trim(),
        );
        expect(values).toEqual(['55555555', 'High', 'Yes']);
    });
});
