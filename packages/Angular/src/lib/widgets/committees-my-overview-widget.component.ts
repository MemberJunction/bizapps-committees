import { ChangeDetectionStrategy, Component } from '@angular/core';
import { LogError, RunView, type RunViewParams } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import { BaseDashboardPart, BuildWidgetDiscoveryFromCompiledClass } from '@memberjunction/ng-dashboard-viewer';
import {
    MJBadgeComponent,
    MJCardBodyDirective,
    MJCardComponent,
    MJCardFooterDirective,
    MJCardHeaderDirective,
    MJIconComponent,
    MJMetricComponent,
    MJRowComponent,
    MJRowContentDirective,
    MJRowLeadingDirective,
    MJRowTrailingDirective,
    MJStatTileComponent,
    MJSurfaceComponent,
} from '@memberjunction/ui-primitives-core/angular';
import { INTENT_ASK_WINDOW_DAYS } from '@mj-biz-apps/committees-core';
import type {
    mjBizAppsCommitteesMembershipEntity,
    mjBizAppsCommitteesTermEntity,
} from '@mj-biz-apps/committees-entities';
import {
    BaseCommitteesWidgetComponent,
    BuildUuidInFilters,
    COMMITTEES_SOURCE_APP,
    COMMITTEES_WIDGET_CATEGORY,
    CanReadWidgetEntity,
    ClampBoundedInteger,
    DEFAULT_WIDGET_MAX_ITEMS,
    ENTITY_COMMITTEES,
    ENTITY_MEMBERSHIPS,
    ENTITY_PEOPLE,
    ENTITY_ROLES,
    ENTITY_TERMS,
    IsNonEmptyValidUuid,
    MAX_SCOPED_FETCH_ROWS,
    MAX_WIDGET_ITEMS_CAP,
    QuoteValidatedUuid,
    ResolveScopedCommittees,
    StripWidgetMarkdown,
    type CommitteesPrimitiveIconName,
    type CommitteesPrimitiveTone,
    type CommitteesWidgetDiscoveryMetadata,
    type CommitteesWidgetSettingsSchema,
    type CommitteesWidgetSurface,
} from './committees-widget-shared';

/** Registered `BaseDashboardPart` ClassFactory key for {@link CommitteesMyOverviewWidgetComponent}. */
export const COMMITTEES_MY_OVERVIEW_WIDGET_CLASS = 'CommitteesMyOverviewWidget' as const;

/** Canonical supported surfaces for {@link CommitteesMyOverviewWidgetComponent}. */
export const COMMITTEES_MY_OVERVIEW_SUPPORTED_SURFACES: readonly CommitteesWidgetSurface[] = [
    'home',
    'dashboard',
    'desktop-widget',
];

const MS_PER_DAY = 86_400_000;

/** Explicit `Fields` requested from `Committees: Memberships` (`ResultType: 'simple'`). */
export const MY_OVERVIEW_MEMBERSHIP_FIELDS = [
    'ID',
    'TermID',
    'PersonID',
    'Person',
    'RoleID',
    'Role',
    'Status',
    'RenewalIntent',
] as const;

/** Narrow projected row for `Committees: Memberships`. */
export interface MyOverviewMembershipRow {
    readonly ID: string;
    readonly TermID: string;
    readonly PersonID: string;
    readonly Person?: string | null;
    readonly RoleID?: string | null;
    readonly Role?: string | null;
    readonly Status: mjBizAppsCommitteesMembershipEntity['Status'];
    readonly RenewalIntent?: mjBizAppsCommitteesMembershipEntity['RenewalIntent'];
}

/** Narrow projected row for `Committees: Terms`. */
export interface MyOverviewTermRow {
    readonly ID: string;
    readonly ParentID?: string | null;
    readonly Status: mjBizAppsCommitteesTermEntity['Status'];
    readonly PlannedCloseAt?: Date | string | null;
    readonly ClosedAt?: Date | string | null;
}

/** Narrow projected row for `Committees: Roles`. */
export interface MyOverviewRoleRow {
    readonly ID: string;
    readonly Name: string;
    readonly IsVotingRole: boolean;
    readonly IsOfficer: boolean;
}

interface RawPersonIdRow {
    readonly ID: string;
}

/** Presentation view model for one committee seat row. */
export interface MyCommitteeSeatViewModel {
    readonly MembershipID: string;
    readonly CommitteeID: string;
    readonly CommitteeName: string;
    readonly RoleName: string;
    readonly IsVoting: boolean;
    readonly IsOfficer: boolean;
    readonly TermEndLabel: string;
    readonly RenewalNeeded: boolean;
    readonly StatusLabel: string;
    readonly Tone: CommitteesPrimitiveTone;
    readonly IconName: CommitteesPrimitiveIconName;
}

/** Input accepted by {@link BuildMyCommitteesOverviewSummary}. */
export interface MyCommitteesOverviewComputationInput {
    readonly memberships: readonly MyOverviewMembershipRow[];
    readonly terms: readonly MyOverviewTermRow[];
    readonly roles?: readonly MyOverviewRoleRow[];
    readonly committeeNamesById?: ReadonlyMap<string, string>;
    readonly maxItems?: number;
    readonly nowMs?: number;
    readonly hasLoadedOnce?: boolean;
}

/** Deterministic view model rendered by {@link CommitteesMyOverviewWidgetComponent}. */
export interface CommitteesMyOverviewSummary {
    readonly HasLoadedOnce: boolean;
    readonly TotalSeats: number;
    readonly VotingSeatCount: number;
    readonly OfficerSeatCount: number;
    readonly RenewalNeededCount: number;
    readonly ShowingCount: number;
    readonly StatusTone: CommitteesPrimitiveTone;
    readonly StatusLabel: string;
    readonly VisibleSeats: readonly MyCommitteeSeatViewModel[];
}

const MY_OVERVIEW_SETTINGS_SCHEMA: CommitteesWidgetSettingsSchema = {
    type: 'object',
    title: 'My Committees Settings',
    properties: {
        committeeId: {
            type: 'string',
            title: 'Committee ID',
            description: 'Optional Committee UUID to scope displayed committee seats.',
        },
        maxItems: {
            type: 'integer',
            title: 'Maximum Seats Shown',
            description: 'Caps the number of committee seat rows displayed.',
            minimum: 1,
            maximum: MAX_WIDGET_ITEMS_CAP,
            default: DEFAULT_WIDGET_MAX_ITEMS,
        },
    },
    additionalProperties: false,
};

const BASE_MY_OVERVIEW_DISCOVERY = BuildWidgetDiscoveryFromCompiledClass(
    COMMITTEES_MY_OVERVIEW_WIDGET_CLASS,
    {
        Name: COMMITTEES_MY_OVERVIEW_WIDGET_CLASS,
        Title: 'My Committees',
        Description:
            'Active committee seats with role, voting status, term end dates, and renewal intent prompts.',
        Icon: 'fa-solid fa-users',
        SupportedSurfaces: COMMITTEES_MY_OVERVIEW_SUPPORTED_SURFACES,
        DefaultSizeClass: 'md',
        DefaultColSpan: 6,
        DefaultRowSpan: 2,
        Properties: [
            {
                name: 'committeeId',
                type: 'string',
                required: false,
                description: 'Optional Committee UUID to filter committee seats.',
            },
            {
                name: 'maxItems',
                type: 'number',
                required: false,
                defaultValue: DEFAULT_WIDGET_MAX_ITEMS,
                description: 'Maximum number of committee seats shown.',
            },
        ],
        SettingsSchema: MY_OVERVIEW_SETTINGS_SCHEMA,
    },
);

/** Canonical WidgetDiscoveryMetadata descriptor for {@link CommitteesMyOverviewWidgetComponent}. */
export const COMMITTEES_MY_OVERVIEW_WIDGET_METADATA: CommitteesWidgetDiscoveryMetadata = {
    ...BASE_MY_OVERVIEW_DISCOVERY,
    id: COMMITTEES_MY_OVERVIEW_WIDGET_CLASS,
    title: 'My Committees',
    description:
        'Active committee seats with role, voting status, term end dates, and renewal intent prompts.',
    category: COMMITTEES_WIDGET_CATEGORY,
    icon: 'fa-solid fa-users',
    kind: 'compiled-angular',
    classRegistrationKey: COMMITTEES_MY_OVERVIEW_WIDGET_CLASS,
    supportedSurfaces: COMMITTEES_MY_OVERVIEW_SUPPORTED_SURFACES,
    defaultSizeClass: 'md',
    defaultSpan: {
        colSpan: 6,
        rowSpan: 2,
    },
    sourceApp: COMMITTEES_SOURCE_APP,
};

function parseMs(raw: Date | string | null | undefined): number | null {
    if (raw instanceof Date) {
        const ms = raw.getTime();
        return Number.isFinite(ms) ? ms : null;
    }
    if (typeof raw === 'string' && raw.trim().length > 0) {
        const ms = new Date(raw).getTime();
        return Number.isFinite(ms) ? ms : null;
    }
    return null;
}

function formatUtcDate(ms: number): string {
    return new Date(ms).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
    });
}

/**
 * Pure deterministic summary computation for {@link CommitteesMyOverviewWidgetComponent}.
 */
export function BuildMyCommitteesOverviewSummary(
    input: MyCommitteesOverviewComputationInput,
): CommitteesMyOverviewSummary {
    const maxItems = ClampBoundedInteger(
        input.maxItems,
        DEFAULT_WIDGET_MAX_ITEMS,
        1,
        MAX_WIDGET_ITEMS_CAP,
    );
    const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();

    const termsById = new Map<string, MyOverviewTermRow>();
    for (const t of input.terms) {
        termsById.set(t.ID.trim().toLowerCase(), t);
    }

    const rolesById = new Map<string, MyOverviewRoleRow>();
    for (const r of input.roles ?? []) {
        rolesById.set(r.ID.trim().toLowerCase(), r);
    }

    let votingSeatCount = 0;
    let officerSeatCount = 0;
    let renewalNeededCount = 0;

    const seats: MyCommitteeSeatViewModel[] = [];
    for (const membership of input.memberships) {
        if (membership.Status !== 'Active') continue;
        const term = termsById.get(membership.TermID.trim().toLowerCase());
        if (!term || !term.ParentID) continue;
        const committeeId = term.ParentID.trim();
        const committeeName =
            input.committeeNamesById?.get(committeeId.toLowerCase()) ?? 'Committee';

        const role = membership.RoleID ? rolesById.get(membership.RoleID.trim().toLowerCase()) : undefined;
        const roleName = StripWidgetMarkdown(membership.Role ?? role?.Name, 50) || 'Member';
        const isVoting = role?.IsVotingRole === true;
        const isOfficer = role?.IsOfficer === true;
        if (isVoting) votingSeatCount += 1;
        if (isOfficer) officerSeatCount += 1;

        const endMs = parseMs(term.ClosedAt ?? term.PlannedCloseAt);
        const daysLeft = endMs !== null ? Math.ceil((endMs - nowMs) / MS_PER_DAY) : null;
        const renewalNeeded =
            daysLeft !== null &&
            daysLeft > 0 &&
            daysLeft <= INTENT_ASK_WINDOW_DAYS &&
            membership.RenewalIntent == null;
        if (renewalNeeded) renewalNeededCount += 1;

        const termEndLabel =
            endMs !== null ? `Term ends ${formatUtcDate(endMs)}` : 'Ongoing term';

        let tone: CommitteesPrimitiveTone = 'neutral';
        let statusLabel = isVoting ? 'Voting' : 'Active';
        let iconName: CommitteesPrimitiveIconName = isOfficer ? 'activity' : 'user';
        if (renewalNeeded) {
            tone = 'warning';
            statusLabel = 'Renewal Due';
            iconName = 'alert-triangle';
        } else if (isOfficer) {
            tone = 'info';
            statusLabel = 'Officer';
        } else if (isVoting) {
            tone = 'success';
        }

        seats.push({
            MembershipID: membership.ID,
            CommitteeID: committeeId,
            CommitteeName: committeeName,
            RoleName: roleName,
            IsVoting: isVoting,
            IsOfficer: isOfficer,
            TermEndLabel: termEndLabel,
            RenewalNeeded: renewalNeeded,
            StatusLabel: statusLabel,
            Tone: tone,
            IconName: iconName,
        });
    }

    seats.sort(
        (a, b) =>
            Number(b.RenewalNeeded) - Number(a.RenewalNeeded) ||
            Number(b.IsOfficer) - Number(a.IsOfficer) ||
            a.CommitteeName.localeCompare(b.CommitteeName),
    );

    const visible = seats.slice(0, maxItems);
    let statusTone: CommitteesPrimitiveTone = 'neutral';
    let statusLabel = 'No seats';
    if (renewalNeededCount > 0) {
        statusTone = 'warning';
        statusLabel = `${renewalNeededCount} renewal${renewalNeededCount === 1 ? '' : 's'} due`;
    } else if (seats.length > 0) {
        statusTone = 'success';
        statusLabel = `${seats.length} active`;
    }

    return {
        HasLoadedOnce: input.hasLoadedOnce ?? true,
        TotalSeats: seats.length,
        VotingSeatCount: votingSeatCount,
        OfficerSeatCount: officerSeatCount,
        RenewalNeededCount: renewalNeededCount,
        ShowingCount: visible.length,
        StatusTone: statusTone,
        StatusLabel: statusLabel,
        VisibleSeats: visible,
    };
}

/**
 * Standalone compiled Angular `BaseDashboardPart` widget presenting active committee memberships
 * with voting/officer badges and term renewal prompts across `home`, `dashboard`, and
 * `desktop-widget` surfaces using `@memberjunction/ui-primitives-core/angular` exclusively.
 */
@RegisterClass(BaseDashboardPart, COMMITTEES_MY_OVERVIEW_WIDGET_CLASS)
@Component({
    standalone: true,
    selector: 'committees-my-overview-widget',
    templateUrl: './committees-my-overview-widget.component.html',
    styleUrls: ['./committees-my-overview-widget.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        MJSurfaceComponent,
        MJCardComponent,
        MJCardHeaderDirective,
        MJCardBodyDirective,
        MJCardFooterDirective,
        MJStatTileComponent,
        MJMetricComponent,
        MJBadgeComponent,
        MJRowComponent,
        MJRowLeadingDirective,
        MJRowContentDirective,
        MJRowTrailingDirective,
        MJIconComponent,
    ],
})
export class CommitteesMyOverviewWidgetComponent extends BaseCommitteesWidgetComponent {
    /** Canonical WidgetDiscoveryMetadata descriptor. */
    public static readonly WidgetDiscoveryMetadata: CommitteesWidgetDiscoveryMetadata =
        COMMITTEES_MY_OVERVIEW_WIDGET_METADATA;

    public Summary: CommitteesMyOverviewSummary = BuildMyCommitteesOverviewSummary({
        memberships: [],
        terms: [],
        hasLoadedOnce: false,
    });

    public HasResolvedScope = false;

    protected override get widgetClassKey(): string {
        return COMMITTEES_MY_OVERVIEW_WIDGET_CLASS;
    }

    protected override get defaultSettingsSchema(): CommitteesWidgetSettingsSchema {
        return MY_OVERVIEW_SETTINGS_SCHEMA;
    }

    public async loadContent(): Promise<void> {
        const requestId = ++this.activeRequestId;
        const maxItems = this.EffectiveMaxItems;
        this.ErrorMessage = null;

        const scope = this.resolveCurrentScope();
        if (!scope.Valid) {
            this.HasResolvedScope = false;
            this.Summary = BuildMyCommitteesOverviewSummary({
                memberships: [],
                terms: [],
                maxItems,
                hasLoadedOnce: true,
            });
            this.IsLoading = false;
            this.cdr.markForCheck();
            return;
        }

        const provider = this.ProviderToUse;
        if (
            !provider ||
            !CanReadWidgetEntity(provider, ENTITY_MEMBERSHIPS) ||
            !CanReadWidgetEntity(provider, ENTITY_TERMS)
        ) {
            this.HasResolvedScope = false;
            this.Summary = BuildMyCommitteesOverviewSummary({
                memberships: [],
                terms: [],
                maxItems,
                hasLoadedOnce: true,
            });
            this.IsLoading = false;
            this.cdr.markForCheck();
            return;
        }

        this.IsLoading = true;
        this.cdr.markForCheck();

        try {
            const rv = RunView.FromMetadataProvider(provider);
            const scopeRes = await ResolveScopedCommittees(
                'CommitteesMyOverviewWidget.loadContent',
                provider,
                rv,
                scope,
            );
            if (requestId !== this.activeRequestId) return;

            if (scopeRes.Failed) {
                this.HasResolvedScope = false;
                this.ErrorMessage = scopeRes.ErrorMessage ?? 'Unable to resolve committee scope.';
                this.Summary = BuildMyCommitteesOverviewSummary({
                    memberships: [],
                    terms: [],
                    maxItems,
                    hasLoadedOnce: true,
                });
                return;
            }

            if (scopeRes.CommitteeIds.length === 0) {
                this.HasResolvedScope = false;
                this.Summary = BuildMyCommitteesOverviewSummary({
                    memberships: [],
                    terms: [],
                    maxItems,
                    hasLoadedOnce: true,
                });
                return;
            }

            this.HasResolvedScope = true;
            const stage1Queries: RunViewParams[] = [];
            const termIndices: number[] = [];
            for (const filter of BuildUuidInFilters('ParentID', scopeRes.CommitteeIds)) {
                termIndices.push(
                    stage1Queries.push({
                        EntityName: ENTITY_TERMS,
                        ExtraFilter: filter,
                        Fields: ['ID', 'ParentID', 'Status', 'PlannedCloseAt', 'ClosedAt'],
                        MaxRows: MAX_SCOPED_FETCH_ROWS,
                        ResultType: 'simple',
                    }) - 1,
                );
            }

            const roleIndices: number[] = [];
            if (CanReadWidgetEntity(provider, ENTITY_ROLES)) {
                roleIndices.push(
                    stage1Queries.push({
                        EntityName: ENTITY_ROLES,
                        Fields: ['ID', 'Name', 'IsVotingRole', 'IsOfficer'],
                        MaxRows: MAX_SCOPED_FETCH_ROWS,
                        ResultType: 'simple',
                    }) - 1,
                );
            }

            let personIndex: number | null = null;
            if (scope.Kind === 'user' && CanReadWidgetEntity(provider, ENTITY_PEOPLE)) {
                personIndex =
                    stage1Queries.push({
                        EntityName: ENTITY_PEOPLE,
                        ExtraFilter: `LinkedUserID = ${QuoteValidatedUuid(scope.UserId)}`,
                        Fields: ['ID'],
                        MaxRows: 1,
                        ResultType: 'simple',
                    }) - 1;
            }

            const stage1Results = await rv.RunViews(stage1Queries, provider.CurrentUser);
            if (requestId !== this.activeRequestId) return;

            const terms: MyOverviewTermRow[] = [];
            for (const idx of termIndices) {
                const res = stage1Results[idx];
                if (!res?.Success) {
                    const msg = res?.ErrorMessage || 'Failed to load committee terms.';
                    LogError('CommitteesMyOverviewWidget.loadContent', undefined, msg);
                    this.ErrorMessage = msg;
                    this.Summary = BuildMyCommitteesOverviewSummary({
                        memberships: [],
                        terms: [],
                        maxItems,
                        hasLoadedOnce: true,
                    });
                    return;
                }
                terms.push(...((res.Results ?? []) as MyOverviewTermRow[]));
            }

            const roles: MyOverviewRoleRow[] = [];
            for (const idx of roleIndices) {
                const res = stage1Results[idx];
                if (res?.Success) {
                    roles.push(...((res.Results ?? []) as MyOverviewRoleRow[]));
                }
            }

            let personFilter = '';
            if (personIndex !== null) {
                const personRes = stage1Results[personIndex];
                const personRows = personRes?.Success ? ((personRes.Results ?? []) as RawPersonIdRow[]) : [];
                const personId = personRows[0]?.ID;
                if (!IsNonEmptyValidUuid(personId)) {
                    this.Summary = BuildMyCommitteesOverviewSummary({
                        memberships: [],
                        terms,
                        roles,
                        committeeNamesById: scopeRes.CommitteeNamesById,
                        maxItems,
                        hasLoadedOnce: true,
                    });
                    return;
                }
                personFilter = ` AND PersonID = ${QuoteValidatedUuid(personId)}`;
            }

            const termFilters = BuildUuidInFilters(
                'TermID',
                terms.map((t) => t.ID),
            );
            if (termFilters.length === 0) {
                this.Summary = BuildMyCommitteesOverviewSummary({
                    memberships: [],
                    terms,
                    roles,
                    committeeNamesById: scopeRes.CommitteeNamesById,
                    maxItems,
                    hasLoadedOnce: true,
                });
                return;
            }

            const memResults = await rv.RunViews(
                termFilters.map(
                    (filter): RunViewParams => ({
                        EntityName: ENTITY_MEMBERSHIPS,
                        ExtraFilter: `${filter} AND Status = 'Active'${personFilter}`,
                        Fields: [...MY_OVERVIEW_MEMBERSHIP_FIELDS],
                        MaxRows: MAX_SCOPED_FETCH_ROWS,
                        ResultType: 'simple',
                    }),
                ),
                provider.CurrentUser,
            );
            if (requestId !== this.activeRequestId) return;

            const memberships: MyOverviewMembershipRow[] = [];
            for (const mr of memResults) {
                if (!mr?.Success) {
                    const msg = mr?.ErrorMessage || 'Failed to load committee memberships.';
                    LogError('CommitteesMyOverviewWidget.loadContent', undefined, msg);
                    this.ErrorMessage = msg;
                    this.Summary = BuildMyCommitteesOverviewSummary({
                        memberships: [],
                        terms: [],
                        maxItems,
                        hasLoadedOnce: true,
                    });
                    return;
                }
                memberships.push(...((mr.Results ?? []) as MyOverviewMembershipRow[]));
            }

            this.Summary = BuildMyCommitteesOverviewSummary({
                memberships,
                terms,
                roles,
                committeeNamesById: scopeRes.CommitteeNamesById,
                maxItems,
                hasLoadedOnce: true,
            });
        } catch (err) {
            if (requestId !== this.activeRequestId) return;
            const msg = err instanceof Error ? err.message : 'Unable to load committee seats.';
            LogError('CommitteesMyOverviewWidget.loadContent', undefined, err);
            this.ErrorMessage = msg;
            this.Summary = BuildMyCommitteesOverviewSummary({
                memberships: [],
                terms: [],
                maxItems,
                hasLoadedOnce: true,
            });
        } finally {
            if (requestId === this.activeRequestId) {
                this.IsLoading = false;
                this.cdr.markForCheck();
            }
        }
    }

    public OnOpenCommittee(seat: MyCommitteeSeatViewModel): void {
        void this.onOpenRecord({
            entityName: ENTITY_COMMITTEES,
            primaryKey: [{ fieldName: 'ID', value: seat.CommitteeID }],
            openMode: 'default',
        });
    }
}
