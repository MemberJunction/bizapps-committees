import { RegisterClass } from '@memberjunction/global';
import {
    BaseSpaceTypeUIDriver,
    overlayDescriptors,
    type AfterSpaceOpenedEvent,
    type BeforeInviteEvent,
    type SpaceDetailsFormDescriptor,
    type SpaceHeaderActionDescriptor,
    type SpaceHeaderChipDescriptor,
    type SpaceOverviewCardDescriptor,
    type SpaceTabDescriptor,
    type SpaceUIContext,
} from '@mj-biz-apps/collaboration-ng-widgets';
import {
    getActiveCommitteeSpaceDataService,
    type CommitteeSpaceBundle,
} from '../services/committee-space-data.service';
import { IsInternalCommandCenterRole } from '../shared/committee-permission-helper';
import { CommitteeCharterCardComponent } from './cards/committee-charter-card.component';
import { CommitteeOfficerOpsCardComponent } from './cards/committee-officer-ops-card.component';
import { CommitteeOverviewTabComponent } from './tabs/committee-overview-tab.component';
import { CommitteeMeetingsTabComponent } from './tabs/committee-meetings-tab.component';
import { CommitteeMotionsBallotsTabComponent } from './tabs/committee-motions-ballots-tab.component';
import { CommitteeMinutesDocsTabComponent } from './tabs/committee-minutes-docs-tab.component';
import { CommitteeWorkTabComponent } from './tabs/committee-work-tab.component';
import { CommitteeRosterTermsTabComponent } from './tabs/committee-roster-terms-tab.component';

export const COMMITTEE_SPACE_TYPE_CODE = 'committee';
export const TERM_SPACE_TYPE_CODE = 'committee-term';

function resolveSpaceBundle(ctx: SpaceUIContext): CommitteeSpaceBundle | null {
    const spaceId = ctx.space?.ID;
    if (!spaceId) return null;
    return getActiveCommitteeSpaceDataService()?.PeekBundleSync(spaceId) ?? null;
}

function canSeeTeamFeatures(ctx: SpaceUIContext, bundle: CommitteeSpaceBundle | null): boolean {
    if (bundle) return bundle.canSeeTeamSide;
    return IsInternalCommandCenterRole(ctx.viewer);
}

function buildCommitteeTabs(
    ctx: SpaceUIContext,
    defaultTabs: SpaceTabDescriptor[],
    driver: BaseSpaceTypeUIDriver
): SpaceTabDescriptor[] {
    const bundle = resolveSpaceBundle(ctx);
    const openElectionsCount = bundle?.openElectionsCount ?? 0;
    const meetingCount = bundle?.meetings.length ?? 0;
    const docsCount = (bundle?.minutes.length ?? 0) + (bundle?.artifacts.length ?? 0);
    const taskCount = bundle?.tasks.filter((t) => t.Status === 'Open' || t.Status === 'InProgress').length ?? 0;
    const memberCount = bundle?.memberships.length ?? 0;

    const customTabs: SpaceTabDescriptor[] = [
        {
            key: 'overview',
            label: driver.GetTabLabel(ctx, 'overview', 'Overview'),
            icon: 'fa-solid fa-landmark',
            sortKey: 10,
            component: CommitteeOverviewTabComponent,
        },
        {
            key: 'meetings',
            label: driver.GetTabLabel(ctx, 'meetings', 'Meetings'),
            icon: 'fa-solid fa-calendar-days',
            badgeCount: meetingCount > 0 ? meetingCount : undefined,
            sortKey: 20,
            component: CommitteeMeetingsTabComponent,
        },
        {
            key: 'motions-ballots',
            label: driver.GetTabLabel(ctx, 'motions-ballots', 'Motions & Ballots'),
            icon: 'fa-solid fa-gavel',
            badgeCount: openElectionsCount > 0 ? openElectionsCount : undefined,
            sortKey: 30,
            component: CommitteeMotionsBallotsTabComponent,
        },
        {
            key: 'library',
            label: driver.GetTabLabel(ctx, 'library', 'Minutes & Docs'),
            icon: 'fa-solid fa-file-signature',
            badgeCount: docsCount > 0 ? docsCount : undefined,
            sortKey: 40,
            component: CommitteeMinutesDocsTabComponent,
        },
        {
            key: 'work',
            label: driver.GetTabLabel(ctx, 'work', 'Action Items'),
            icon: 'fa-solid fa-list-check',
            badgeCount: taskCount > 0 ? taskCount : undefined,
            sortKey: 50,
            component: CommitteeWorkTabComponent,
        },
        {
            key: 'roster',
            label: driver.GetTabLabel(ctx, 'roster', 'Roster & Terms'),
            icon: 'fa-solid fa-users',
            badgeCount: memberCount > 0 ? memberCount : undefined,
            sortKey: 60,
            component: CommitteeRosterTermsTabComponent,
        },
    ];

    return overlayDescriptors(defaultTabs, customTabs);
}

function buildCommitteeOverviewCards(
    _ctx: SpaceUIContext,
    defaultCards: SpaceOverviewCardDescriptor[]
): SpaceOverviewCardDescriptor[] {
    const customCards: SpaceOverviewCardDescriptor[] = [
        {
            key: 'committee-charter',
            title: 'Committee Charter & Governance Snapshot',
            subtitle: 'Mission, active term, next meeting, open ballots, and approved minutes',
            side: 'Shared',
            placement: 'hero',
            sortKey: 5,
            component: CommitteeCharterCardComponent,
        },
        {
            key: 'committee-officer-ops',
            title: 'Officer Operations & Risk Radar',
            subtitle: 'Quorum prediction, renewal pipeline, and executive sessions',
            side: 'Team',
            placement: 'rail',
            sortKey: 10,
            component: CommitteeOfficerOpsCardComponent,
        },
    ];
    return overlayDescriptors(defaultCards, customCards);
}

function buildCommitteeHeaderChips(
    ctx: SpaceUIContext,
    defaultChips: SpaceHeaderChipDescriptor[]
): SpaceHeaderChipDescriptor[] {
    const bundle = resolveSpaceBundle(ctx);
    const seeTeam = canSeeTeamFeatures(ctx, bundle);
    const chips: SpaceHeaderChipDescriptor[] = [];

    if (bundle?.activeTerm) {
        chips.push({
            key: 'active-term',
            label: `Term: ${bundle.activeTerm.Name}`,
            icon: 'fa-solid fa-calendar-check',
            variant: 'info',
            sortKey: 10,
        });
    }

    if ((bundle?.openElectionsCount ?? 0) > 0) {
        chips.push({
            key: 'open-ballots',
            label: `${bundle!.openElectionsCount} Open Ballot${bundle!.openElectionsCount === 1 ? '' : 's'}`,
            icon: 'fa-solid fa-check-to-slot',
            variant: 'ok',
            sortKey: 20,
        });
    }

    if (seeTeam && bundle) {
        chips.push({
            key: 'quorum-forecast',
            label: bundle.quorumForecast.Level === 'Low' ? 'Quorum Likely' : `Quorum Risk: ${bundle.quorumForecast.Level}`,
            icon: 'fa-solid fa-gauge-high',
            variant: bundle.quorumForecast.Level === 'Low' ? 'ok' : 'warn',
            sortKey: 30,
        });
    }

    return overlayDescriptors(defaultChips, chips);
}

function buildCommitteeHeaderActions(
    ctx: SpaceUIContext,
    defaultActions: SpaceHeaderActionDescriptor[],
    spaceType: 'committee' | 'committee-term'
): SpaceHeaderActionDescriptor[] {
    const bundle = resolveSpaceBundle(ctx);
    const canManage = bundle ? bundle.canManageGovernance : canSeeTeamFeatures(ctx, bundle);
    const actions: SpaceHeaderActionDescriptor[] = [];
    const spaceId = ctx.space?.ID;

    if (canManage) {
        actions.push(
            {
                key: 'schedule-meeting',
                label: 'Schedule Meeting',
                icon: 'fa-solid fa-calendar-plus',
                primary: true,
                sortKey: 10,
                action: () => {
                    getActiveCommitteeSpaceDataService()?.OpenNewEntityRecord('MJ_BizApps_Tasks: Meetings');
                },
            },
            {
                key: 'new-motion',
                label: 'New Motion',
                icon: 'fa-solid fa-gavel',
                sortKey: 15,
                action: () => {
                    getActiveCommitteeSpaceDataService()?.OpenNewEntityRecord('Committees: Motions');
                },
            },
            {
                key: 'draft-minutes',
                label: 'Draft Minutes',
                icon: 'fa-solid fa-file-signature',
                sortKey: 20,
                action: () => {
                    getActiveCommitteeSpaceDataService()?.OpenNewEntityRecord('Committees: Minutes');
                },
            },
        );
    }

    if (spaceId) {
        actions.push({
            key: 'refresh-governance-bundle',
            label: 'Refresh Governance',
            icon: 'fa-solid fa-rotate',
            sortKey: 25,
            action: async () => {
                const svc = getActiveCommitteeSpaceDataService();
                if (svc) {
                    await svc.LoadSpaceBundle(spaceId, spaceType, true);
                }
            },
        });
    }

    if (IsInternalCommandCenterRole(ctx.viewer)) {
        actions.push({
            key: 'open-command-center',
            label: 'Command Center',
            icon: 'fa-solid fa-tower-observation',
            sortKey: 30,
            action: () => {
                getActiveCommitteeSpaceDataService()?.NavigateToCommandCenter();
            },
        });
    }

    return overlayDescriptors(defaultActions, actions);
}

/**
 * Collaboration Space UI Driver registered for `Committees: Committees` (`committee` space type).
 */
@RegisterClass(BaseSpaceTypeUIDriver, 'CommitteeSpaceUIDriver')
export class CommitteeSpaceUIDriver extends BaseSpaceTypeUIDriver {
    public override GetTabs(ctx: SpaceUIContext, defaultTabs: SpaceTabDescriptor[]): SpaceTabDescriptor[] {
        return buildCommitteeTabs(ctx, defaultTabs, this);
    }

    public override GetOverviewCards(
        ctx: SpaceUIContext,
        defaultCards: SpaceOverviewCardDescriptor[]
    ): SpaceOverviewCardDescriptor[] {
        return buildCommitteeOverviewCards(ctx, defaultCards);
    }

    public override GetHeaderChips(
        ctx: SpaceUIContext,
        defaultChips: SpaceHeaderChipDescriptor[]
    ): SpaceHeaderChipDescriptor[] {
        return buildCommitteeHeaderChips(ctx, defaultChips);
    }

    public override GetHeaderActions(
        ctx: SpaceUIContext,
        defaultActions: SpaceHeaderActionDescriptor[]
    ): SpaceHeaderActionDescriptor[] {
        return buildCommitteeHeaderActions(ctx, defaultActions, 'committee');
    }

    public override GetDetailsForm(
        _ctx: SpaceUIContext,
        _defaultForm?: SpaceDetailsFormDescriptor
    ): SpaceDetailsFormDescriptor {
        return {
            entityName: 'Committees: Committees',
            hiddenFieldNames: ['ParentID', 'ClosedAt'],
        };
    }

    public override GetVocabulary(ctx: SpaceUIContext, defaultVocabulary?: string): string {
        return ctx.type?.Vocabulary || defaultVocabulary || 'Committee';
    }

    public override AfterSpaceOpened(event: AfterSpaceOpenedEvent): void {
        if (!event.spaceId) return;
        const svc = getActiveCommitteeSpaceDataService();
        if (svc) {
            void svc.LoadSpaceBundle(event.spaceId, 'committee', false);
        }
    }
}

/**
 * Collaboration Space UI Driver registered for `Committees: Terms` (`committee-term` space type).
 * Enforces term closure & band safety rules on `BeforeInvite`.
 */
@RegisterClass(BaseSpaceTypeUIDriver, 'TermSpaceUIDriver')
export class TermSpaceUIDriver extends BaseSpaceTypeUIDriver {
    public override GetTabs(ctx: SpaceUIContext, defaultTabs: SpaceTabDescriptor[]): SpaceTabDescriptor[] {
        return buildCommitteeTabs(ctx, defaultTabs, this);
    }

    public override GetOverviewCards(
        ctx: SpaceUIContext,
        defaultCards: SpaceOverviewCardDescriptor[]
    ): SpaceOverviewCardDescriptor[] {
        return buildCommitteeOverviewCards(ctx, defaultCards);
    }

    public override GetHeaderChips(
        ctx: SpaceUIContext,
        defaultChips: SpaceHeaderChipDescriptor[]
    ): SpaceHeaderChipDescriptor[] {
        return buildCommitteeHeaderChips(ctx, defaultChips);
    }

    public override GetHeaderActions(
        ctx: SpaceUIContext,
        defaultActions: SpaceHeaderActionDescriptor[]
    ): SpaceHeaderActionDescriptor[] {
        return buildCommitteeHeaderActions(ctx, defaultActions, 'committee-term');
    }

    public override GetDetailsForm(
        _ctx: SpaceUIContext,
        _defaultForm?: SpaceDetailsFormDescriptor
    ): SpaceDetailsFormDescriptor {
        return {
            entityName: 'Committees: Terms',
            hiddenFieldNames: ['ParentID', 'ClosedAt'],
        };
    }

    public override GetVocabulary(ctx: SpaceUIContext, defaultVocabulary?: string): string {
        return ctx.type?.Vocabulary || defaultVocabulary || 'Committee Term';
    }

    public override BeforeInvite(event: BeforeInviteEvent): void {
        const bundle = getActiveCommitteeSpaceDataService()?.PeekBundleSync(event.spaceId) ?? null;
        const matchingTerm =
            bundle?.terms.find((t) => t.ID.toLowerCase() === event.spaceId.toLowerCase()) ??
            bundle?.activeTerm ??
            null;

        if (matchingTerm && (matchingTerm.Status === 'Completed' || matchingTerm.Status === 'Archived' || matchingTerm.ClosedAt)) {
            event.cancel = true;
            event.cancelReason = `Cannot manually invite seats to "${matchingTerm.Name}" (term is ${matchingTerm.Status}). Manage term assignments from the Committee Roster and run SyncSeats instead.`;
            return;
        }

        event.cancel = true;
        event.cancelReason = 'Committee term seats are governed by Committee Memberships. Add or update the member in the Committee Roster and run SyncSeats to provision their Collaboration seat.';
    }

    public override AfterSpaceOpened(event: AfterSpaceOpenedEvent): void {
        if (!event.spaceId) return;
        const svc = getActiveCommitteeSpaceDataService();
        if (svc) {
            void svc.LoadSpaceBundle(event.spaceId, 'committee-term', false);
        }
    }
}

export function LoadCommitteeSpaceUIDrivers(): void {
    void CommitteeSpaceUIDriver;
    void TermSpaceUIDriver;
    void CommitteeCharterCardComponent;
    void CommitteeOfficerOpsCardComponent;
    void CommitteeOverviewTabComponent;
    void CommitteeMeetingsTabComponent;
    void CommitteeMotionsBallotsTabComponent;
    void CommitteeMinutesDocsTabComponent;
    void CommitteeWorkTabComponent;
    void CommitteeRosterTermsTabComponent;
}
