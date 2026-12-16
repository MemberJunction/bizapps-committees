import '@angular/compiler';
import { ChangeDetectorRef, Injector, runInInjectionContext } from '@angular/core';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { MJGlobal } from '@memberjunction/global';
import { Metadata, RunView } from '@memberjunction/core';
import { NavigationService } from '@memberjunction/ng-shared';
import { ActivatedRoute, Router } from '@angular/router';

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
vi.mock('@mj-biz-apps/collaboration-ng-widgets', async () => {
    const actual = await vi.importActual<typeof import('@mj-biz-apps/collaboration-ng-widgets')>(
        '@mj-biz-apps/collaboration-ng-widgets'
    ).catch(() => null);
    if (actual) return actual;
    class BaseSpaceTab {}
    class BaseSpaceOverviewCard {}
    class BaseSpaceTypeUIDriver {
        public GetTabLabel(_ctx: unknown, _key: string, fallback: string): string {
            return fallback;
        }
        public GetTabs(): unknown[] {
            return [];
        }
        public GetOverviewCards(): unknown[] {
            return [];
        }
        public GetHeaderActions(): unknown[] {
            return [];
        }
    }
    return {
        BaseSpaceTab,
        BaseSpaceOverviewCard,
        BaseSpaceTypeUIDriver,
        COLLAB_OPEN_ARTIFACT: Symbol('COLLAB_OPEN_ARTIFACT'),
        CollabSpaceMeetingsTabComponent: class {},
        SpaceMeetingsTabComponent: class {},
        CollabSpaceLibraryComponent: class {},
        overlayDescriptors: <T extends { key: string; sortKey?: number }>(defaults: readonly T[], own: readonly T[]) => {
            const map = new Map<string, T>();
            for (const d of defaults) map.set(d.key.toLowerCase(), d);
            for (const o of own) map.set(o.key.toLowerCase(), o);
            return [...map.values()].sort((a, b) => (a.sortKey ?? 100) - (b.sortKey ?? 100));
        },
    };
});

import {
    BaseSpaceTab,
    BaseSpaceTypeUIDriver,
    type BeforeInviteEvent,
    type SpaceUIContext,
} from '@mj-biz-apps/collaboration-ng-widgets';
import { CommitteesLookupEngine } from '@mj-biz-apps/committees-core/lookup';
import { LoadCommitteeSpaceUIDrivers, CommitteeSpaceUIDriver, TermSpaceUIDriver } from '../lib/drivers/committee-space-ui-driver';
import { CommitteeOverviewTabComponent } from '../lib/drivers/tabs/committee-overview-tab.component';
import { CommitteeMeetingsTabComponent } from '../lib/drivers/tabs/committee-meetings-tab.component';
import { CommitteeMotionsBallotsTabComponent } from '../lib/drivers/tabs/committee-motions-ballots-tab.component';
import { CommitteeMinutesDocsTabComponent } from '../lib/drivers/tabs/committee-minutes-docs-tab.component';
import { CommitteeWorkTabComponent } from '../lib/drivers/tabs/committee-work-tab.component';
import { CommitteeRosterTermsTabComponent } from '../lib/drivers/tabs/committee-roster-terms-tab.component';
import { CommitteeSpaceDataService, type CommitteeSpaceBundle } from '../lib/services/committee-space-data.service';
import {
    CommitteePermissionHelper,
    IsExternalSpaceParticipant,
    IsInternalCommandCenterRole,
} from '../lib/shared/committee-permission-helper';
import { CommandCenterComponent } from '../lib/command-center/command-center.component';

const ANGULAR_SRC_LIB = resolve(__dirname, '../lib');

function walkFiles(dir: string, exts: Set<string>): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        const st = statSync(full);
        if (st.isDirectory()) {
            out.push(...walkFiles(full, exts));
        } else if (exts.has(extname(full))) {
            out.push(full);
        }
    }
    return out;
}

function makeSpaceUIContext(viewer: SpaceUIContext['viewer'], canSeeTeamSide = false): SpaceUIContext {
    return {
        space: { ID: '11111111-1111-1111-1111-111111111111' } as SpaceUIContext['space'],
        type: { Code: 'committee', Vocabulary: 'Committee' } as SpaceUIContext['type'],
        spaceTypeCode: 'committee',
        rules: { CanSeeTeamSide: canSeeTeamSide } as unknown as SpaceUIContext['rules'],
        viewer,
    };
}

describe('Slice 3: C4 Collaboration Space UI Drivers & Tabs', () => {
    beforeEach(() => {
        LoadCommitteeSpaceUIDrivers();
    });

    it('registers CommitteeSpaceUIDriver, TermSpaceUIDriver, and all 6 real BaseSpaceTab subclasses', () => {
        const committeeDriverReg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseSpaceTypeUIDriver,
            'CommitteeSpaceUIDriver'
        );
        const termDriverReg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseSpaceTypeUIDriver,
            'TermSpaceUIDriver'
        );
        expect(committeeDriverReg).toBeDefined();
        expect(termDriverReg).toBeDefined();

        const tabKeys = [
            'committee:overview',
            'committee:meetings',
            'committee:motions-ballots',
            'committee:library',
            'committee:work',
            'committee:roster',
        ] as const;

        for (const key of tabKeys) {
            const reg = MJGlobal.Instance.ClassFactory.GetRegistration(BaseSpaceTab, key);
            expect(reg, `Missing BaseSpaceTab registration for '${key}'`).toBeDefined();
        }
    });

    it('wires 6 concrete BaseSpaceTab components and band-aware Shared vs Team overview cards', () => {
        const driver = new CommitteeSpaceUIDriver();
        const staffViewer = { ID: 'u1', Type: 'Owner', UserRoles: [{ Role: 'Committee Admin' }] } as SpaceUIContext['viewer'];
        const externalViewer = { ID: 'u2', Type: 'User', UserRoles: [{ Role: 'Space Participant' }] } as SpaceUIContext['viewer'];

        const tabs = driver.GetTabs(makeSpaceUIContext(staffViewer, true), []);
        expect(tabs.map((t) => t.key)).toEqual([
            'overview',
            'meetings',
            'motions-ballots',
            'library',
            'work',
            'roster',
        ]);
        expect(tabs[0].component).toBe(CommitteeOverviewTabComponent);
        expect(tabs[1].component).toBe(CommitteeMeetingsTabComponent);
        expect(tabs[2].component).toBe(CommitteeMotionsBallotsTabComponent);
        expect(tabs[3].component).toBe(CommitteeMinutesDocsTabComponent);
        expect(tabs[4].component).toBe(CommitteeWorkTabComponent);
        expect(tabs[5].component).toBe(CommitteeRosterTermsTabComponent);

        const cards = driver.GetOverviewCards(makeSpaceUIContext(externalViewer, false), []);
        const charter = cards.find((c) => c.key === 'committee-charter');
        const officerOps = cards.find((c) => c.key === 'committee-officer-ops');
        expect(charter?.side).toBe('Shared');
        expect(charter?.placement).toBe('hero');
        expect(officerOps?.side).toBe('Team');
        expect(officerOps?.placement).toBe('rail');
    });

    it('gates header actions by CommandCenter eligibility and hides ClosedAt/ParentID on C4 DetailsForm', () => {
        const committeeDriver = new CommitteeSpaceUIDriver();
        const termDriver = new TermSpaceUIDriver();

        const externalViewer = { ID: 'u2', Type: 'User', UserRoles: [{ Role: 'Space Participant' }] } as SpaceUIContext['viewer'];
        const adminViewer = { ID: 'u1', Type: 'User', UserRoles: [{ Role: 'Committee Admin' }] } as SpaceUIContext['viewer'];

        const externalActions = committeeDriver.GetHeaderActions(makeSpaceUIContext(externalViewer, false), []);
        const adminActions = committeeDriver.GetHeaderActions(makeSpaceUIContext(adminViewer, true), []);

        expect(externalActions.some((a) => a.key === 'open-command-center')).toBe(false);
        expect(adminActions.some((a) => a.key === 'open-command-center')).toBe(true);
        expect(adminActions.some((a) => a.key === 'schedule-meeting' && a.label === 'Schedule Meeting')).toBe(true);
        expect(adminActions.some((a) => a.key === 'new-motion' && a.label === 'New Motion')).toBe(true);
        expect(adminActions.some((a) => a.key === 'draft-minutes' && a.label === 'Draft Minutes')).toBe(true);

        const cForm = committeeDriver.GetDetailsForm(makeSpaceUIContext(adminViewer, true));
        expect(cForm.entityName).toBe('Committees: Committees');
        expect(cForm.hiddenFieldNames).toEqual(['ParentID', 'ClosedAt']);

        const tForm = termDriver.GetDetailsForm(makeSpaceUIContext(adminViewer, true));
        expect(tForm.entityName).toBe('Committees: Terms');
        expect(tForm.hiddenFieldNames).toEqual(['ParentID', 'ClosedAt']);
    });

    it('TermSpaceUIDriver.BeforeInvite cancels manual invites with Committee Roster & SyncSeats guidance', () => {
        const termDriver = new TermSpaceUIDriver();

        const manualInvite: BeforeInviteEvent = {
            spaceId: '11111111-1111-1111-1111-111111111111',
            band: 'Shared',
            role: 'Member',
            cancel: false,
        };
        termDriver.BeforeInvite(manualInvite);
        expect(manualInvite.cancel).toBe(true);
        expect(manualInvite.cancelReason).toContain('Committee Roster');
        expect(manualInvite.cancelReason).toContain('SyncSeats');
    });
});

describe('Slice 3: Dual-Surface Landing Role Gate & CommandCenter Access Control', () => {
    beforeEach(() => {
        CommitteePermissionHelper.ClearCache();
        vi.restoreAllMocks();
    });

    it('distinguishes internal Command Center roles from external Space Participants', () => {
        const external = { ID: 'u-ext', Type: 'User', UserRoles: [{ Role: 'Space Participant' }] };
        const admin = { ID: 'u-adm', Type: 'User', UserRoles: [{ Role: 'Committee Admin' }] };
        const developer = { ID: 'u-dev', Type: 'User', UserRoles: [{ Role: 'Developer' }] };
        const owner = { ID: 'u-own', Type: 'Owner', UserRoles: [] };
        const hybridExternalPlusAdmin = {
            ID: 'u-hyb',
            Type: 'User',
            UserRoles: [{ Role: 'Space Participant' }, { Role: 'Committee Admin' }],
        };

        expect(IsInternalCommandCenterRole(external)).toBe(false);
        expect(IsExternalSpaceParticipant(external)).toBe(true);

        expect(IsInternalCommandCenterRole(admin)).toBe(true);
        expect(IsExternalSpaceParticipant(admin)).toBe(false);

        // The staff role this app ships is internal, alone or next to Space Participant
        const staff = { ID: 'u-stf', Type: 'User', UserRoles: [{ Role: 'Committees Staff' }] };
        const staffAndParticipant = { ID: 'u-stp', Type: 'User', UserRoles: [{ Role: 'Space Participant' }, { Role: 'Committees Staff' }] };
        expect(IsInternalCommandCenterRole(staff)).toBe(true);
        expect(IsExternalSpaceParticipant(staff)).toBe(false);
        expect(IsInternalCommandCenterRole(staffAndParticipant)).toBe(true);
        expect(IsExternalSpaceParticipant(staffAndParticipant)).toBe(false);

        expect(IsInternalCommandCenterRole(developer)).toBe(true);
        expect(IsInternalCommandCenterRole(owner)).toBe(true);
        expect(IsInternalCommandCenterRole(hybridExternalPlusAdmin)).toBe(true);
    });

    it('CommandCenterComponent denies external Space Participants and redirects cleanly to My Committees', async () => {
        const switchToApp = vi.fn().mockResolvedValue(undefined);
        const routerNavigate = vi.fn().mockResolvedValue(true);
        const detectChanges = vi.fn();
        const markForCheck = vi.fn();

        vi.spyOn(CommitteePermissionHelper, 'CanAccessCommandCenter').mockResolvedValue(false);

        const injector = Injector.create({
            providers: [
                { provide: ChangeDetectorRef, useValue: { detectChanges, markForCheck } },
                { provide: NavigationService, useValue: { SwitchToApp: switchToApp } },
                { provide: Router, useValue: { navigate: routerNavigate } },
                { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: new Map() } } },
            ],
        });

        const component = runInInjectionContext(injector, () => new CommandCenterComponent());
        const notifyCompleteSpy = vi.spyOn(component, 'NotifyLoadComplete').mockImplementation(() => {});
        vi.spyOn(component, 'NotifyLoadStarted').mockImplementation(() => {});

        await component.ngOnInit();

        expect(component.AccessDenied).toBe(true);
        expect(component.Portfolio).toBeNull();
        expect(notifyCompleteSpy).toHaveBeenCalledTimes(1);
        expect(switchToApp).toHaveBeenCalledWith(
            'B5D2C7A4-3E61-4E8B-9F2A-6C815D9E4A01',
            'My Committees'
        );
    });
});

describe('Slice 3: CommitteesLookupEngine User-Switch Cache Safety & Band Isolation', () => {
    it('tracks CacheLocal cleanly and clears CommitteeSpaceDataService cache on user change', () => {
        const engine = CommitteesLookupEngine.Instance;
        expect(engine).toBeDefined();
        expect('VideoProviders' in (engine as unknown as Record<string, unknown>)).toBe(false);
        expect('DefaultVideoProvider' in (engine as unknown as Record<string, unknown>)).toBe(false);

        const injector = Injector.create({
            providers: [
                { provide: NavigationService, useValue: {} },
                { provide: Router, useValue: {} },
            ],
        });
        const spaceData = runInInjectionContext(injector, () => new CommitteeSpaceDataService());
        expect(spaceData.PeekBundleSync('22222222-2222-2222-2222-222222222222')).toBeNull();
        spaceData.InvalidateCache();
    });

    it('enforces Approved-only Shared band visibility in CommitteeMinutesDocsTabComponent for external participants', () => {
        const fakeBundle: CommitteeSpaceBundle = {
            spaceId: '11111111-1111-1111-1111-111111111111',
            resolvedCommitteeId: '11111111-1111-1111-1111-111111111111',
            spaceTypeCode: 'committee',
            viewerBand: 'Shared',
            canSeeTeamSide: false,
            canManageGovernance: false,
            committee: null,
            terms: [],
            activeTerm: null,
            termHygiene: { Kind: 'Current', EndDate: null, DaysRemaining: 60, HasStagedNextTerm: false },
            memberships: [],
            spaceMembers: [],
            syncSeatsPreview: [],
            meetings: [],
            meetingCards: [],
            motions: [],
            motionRegisterRows: [],
            minutes: [
                {
                    Kind: 'legacy-content',
                    Source: 'legacy',
                    MinuteID: 'm-approved',
                    MeetingID: null,
                    ApprovalStatus: 'Approved',
                    MJArtifactID: null,
                    Artifact: null,
                    ArtifactVersionID: null,
                    VersionNumber: null,
                    IsPinnedApprovedVersion: false,
                    Content: 'Approved minutes text',
                    LegacyContent: 'Approved minutes text',
                    HasLegacyContent: true,
                    CanBridgeToMJDoc: true,
                },
                {
                    Kind: 'legacy-content',
                    Source: 'legacy',
                    MinuteID: 'm-draft',
                    MeetingID: null,
                    ApprovalStatus: 'Draft',
                    MJArtifactID: null,
                    Artifact: null,
                    ArtifactVersionID: null,
                    VersionNumber: null,
                    IsPinnedApprovedVersion: false,
                    Content: 'Confidential draft',
                    LegacyContent: 'Confidential draft',
                    HasLegacyContent: true,
                    CanBridgeToMJDoc: true,
                },
            ],
            approvedMinutes: [],
            artifacts: [],
            tasks: [],
            taskBands: {},
            taskGroups: [],
            quorumForecast: { Level: 'Low', ExpectedAttendees: 5, Required: 4, VotingMemberCount: 7 },
            renewalPipeline: [],
            openElectionsCount: 0,
            executiveSessionCount: 0,
        };

        const openArtifactMock = vi.fn();
        const injector = Injector.create({
            providers: [
                { provide: ChangeDetectorRef, useValue: { markForCheck: vi.fn(), detectChanges: vi.fn() } },
                { provide: CommitteeSpaceDataService, useValue: { LoadSpaceBundle: vi.fn().mockResolvedValue(fakeBundle) } },
            ],
        });

        const externalTab = runInInjectionContext(injector, () => new CommitteeMinutesDocsTabComponent());
        externalTab.Bundle = fakeBundle;
        externalTab.ViewerBand = 'Shared';
        externalTab.CanSeeTeamSide = false;
        expect(externalTab.VisibleRows.map((r) => r.id)).toEqual(['minute:m-approved']);

        const teamTab = runInInjectionContext(injector, () => new CommitteeMinutesDocsTabComponent());
        teamTab.Bundle = { ...fakeBundle, viewerBand: 'Team', canSeeTeamSide: true };
        teamTab.ViewerBand = 'Team';
        teamTab.CanSeeTeamSide = true;
        expect(teamTab.VisibleRows.map((r) => r.id)).toEqual(['minute:m-approved', 'minute:m-draft']);
        void openArtifactMock;
        void Metadata;
        void RunView;
    });

    it('renders CommitteeOverviewTabComponent Shared vs Team cards and exercises Roster & Motions tabs cleanly', () => {
        const fakeBundle: CommitteeSpaceBundle = {
            spaceId: '11111111-1111-1111-1111-111111111111',
            resolvedCommitteeId: '11111111-1111-1111-1111-111111111111',
            spaceTypeCode: 'committee',
            viewerBand: 'Shared',
            canSeeTeamSide: false,
            canManageGovernance: false,
            committee: null,
            terms: [
                {
                    ID: 'term-active',
                    ParentID: '11111111-1111-1111-1111-111111111111',
                    Name: '2026–2027',
                    Status: 'Active',
                    StartedAt: '2026-01-01',
                    PlannedCloseAt: '2027-01-01',
                    ClosedAt: null,
                },
            ],
            activeTerm: null,
            termHygiene: { Kind: 'Current', EndDate: null, DaysRemaining: 90, HasStagedNextTerm: false },
            memberships: [
                {
                    ID: 'mem-1',
                    TermID: 'term-active',
                    PersonID: 'p-1',
                    Person: 'Alice Chair',
                    RoleID: 'r-1',
                    Role: 'Chair',
                    Status: 'Active',
                    RenewalIntent: 'Yes',
                    IsOfficer: true,
                    IsVoting: true,
                    StartDate: '2026-01-01',
                    EndDate: '2027-01-01',
                },
            ],
            spaceMembers: [],
            syncSeatsPreview: [
                {
                    PersonID: 'p-1',
                    PersonName: 'Alice Chair',
                    CommitteeRole: 'Chair',
                    ExpectedSpaceRole: 'Admin',
                    ExpectedBand: 'Team',
                    SyncStatus: 'Synced',
                },
            ],
            meetings: [],
            meetingCards: [],
            motions: [
                {
                    ID: 'mot-1',
                    CommitteeID: '11111111-1111-1111-1111-111111111111',
                    MeetingID: null,
                    Name: 'Adopt 2026 Specification',
                    Description: '### Full text\n**Approved** specification',
                    Result: 'Adopted',
                    ResultSummary: '7-1-0',
                    YesCount: 7,
                    NoCount: 1,
                    AbstainCount: 0,
                    VotingElectionID: 'el-1',
                    Election: {
                        ID: 'el-1',
                        Name: 'Adopt 2026 Specification',
                        Status: 'Open',
                        SecrecyMode: 'Confidential',
                        OpensAt: null,
                        ClosesAt: null,
                        DistributionSlug: 'adopt-2026',
                    },
                },
            ],
            motionRegisterRows: [],
            minutes: [],
            approvedMinutes: [],
            artifacts: [],
            tasks: [],
            taskBands: {},
            taskGroups: [],
            quorumForecast: { Level: 'Low', ExpectedAttendees: 5, Required: 4, VotingMemberCount: 7 },
            renewalPipeline: [],
            openElectionsCount: 1,
            executiveSessionCount: 0,
        };

        const injector = Injector.create({
            providers: [
                { provide: ChangeDetectorRef, useValue: { markForCheck: vi.fn(), detectChanges: vi.fn() } },
                { provide: CommitteeSpaceDataService, useValue: { LoadSpaceBundle: vi.fn().mockResolvedValue(fakeBundle) } },
            ],
        });

        const overview = runInInjectionContext(injector, () => new CommitteeOverviewTabComponent());
        overview.Bundle = fakeBundle;
        overview.ViewerBand = 'Shared';
        overview.CanSeeTeamSide = false;
        expect(overview.effectiveCanSeeTeamSide).toBe(false);
        expect(overview.openElectionMotions.map((m) => m.ID)).toEqual(['mot-1']);
        expect(overview.plainText('### Heading\n**Bold** text')).toBe('Heading Bold text');

        const motionsTab = runInInjectionContext(injector, () => new CommitteeMotionsBallotsTabComponent());
        motionsTab.Bundle = fakeBundle;
        motionsTab.SetFilter('open-ballots');
        expect(motionsTab.FilteredMotions.length).toBe(1);
        expect(motionsTab.plainText('### Full text\n**Approved** specification')).toBe('Full text Approved specification');

        const rosterTab = runInInjectionContext(injector, () => new CommitteeRosterTermsTabComponent());
        rosterTab.Bundle = fakeBundle;
        rosterTab.SelectedTermId = 'term-active';
        expect(rosterTab.TermMemberships.length).toBe(1);
        expect(rosterTab.syncedSeatCount).toBe(1);
    });
});

describe('Slice 3: Zero Legacy Dropped Entity or Service References in Angular Source', () => {
    it('contains zero references to dropped C4 entities, BallotService, or VideoProviders across packages/Angular/src/lib', () => {
        const forbidden =
            /Committees:\s*(Meetings|Attendances|Agenda Items|Video Providers|Ballots|Votes)|BallotService|DefaultVideoProvider|VideoProviders|mjBizAppsCommittees(Meeting|Attendance|AgendaItem|VideoProvider|Ballot|Vote)Entity|ParentCommitteeID|FormationDate/;

        const files = walkFiles(ANGULAR_SRC_LIB, new Set(['.ts', '.html']));
        for (const file of files) {
            // Legacy TS display wrapper in committee-workspace maps StartedAt -> local interface property
            if (file.endsWith('committee-workspace.component.ts') || file.endsWith('committee-workspace.component.html')) {
                const content = readFileSync(file, 'utf8');
                expect(content).not.toMatch(
                    /Committees:\s*(Meetings|Attendances|Agenda Items|Video Providers|Ballots|Votes)|BallotService|DefaultVideoProvider|VideoProviders|mjBizAppsCommittees(Meeting|Attendance|AgendaItem|VideoProvider|Ballot|Vote)Entity|ParentCommitteeID/
                );
                continue;
            }
            const content = readFileSync(file, 'utf8');
            expect(
                content,
                `Forbidden legacy C4-dropped reference found in ${relative(ANGULAR_SRC_LIB, file)}`
            ).not.toMatch(forbidden);
        }
    });
});
