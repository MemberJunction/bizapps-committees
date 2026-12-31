import { AsyncLocalStorage } from 'node:async_hooks';
import { type IMetadataProvider, RunView, type UserInfo } from '@memberjunction/core';
import type { EffectiveSpaceRules } from '@mj-biz-apps/collaboration-core';
import type { DriverBaseContext } from '@mj-biz-apps/collaboration-core-entities-server';

export const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const COMMITTEES_ENTITY_ID = 'A5DA88A1-AA21-4A3F-B1C4-42652FB440CE';
export const COMMITTEE_MEMBERSHIP_SYNC_SOURCE = 'committees:membership';

export const MAX_ANCESTOR_DEPTH = 10;
export const MAX_CONTEXT_ROWS = 200;
const IN_CLAUSE_CHUNK_SIZE = 400;

interface SpaceAncestorRow {
    ID: string;
    ParentID: string | null;
    SpaceTypeID: string;
    ClosedAt: string | Date | null;
}

interface CommitteeStatusRow {
    ID: string;
    Status: string;
}

interface TermStatusRow {
    ID: string;
    Status: string;
}

interface MotionElectionRow {
    ID: string;
    Name: string;
    VotingElectionID: string | null;
}

interface MeetingLinkRow {
    MeetingID: string;
}

export interface OpenElectionSummary {
    ID: string;
    Name: string;
}

export interface OpenElectionsCheckResult {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    error: string | null;
    openElections: OpenElectionSummary[];
}

export interface CommitteeReadOnlyState {  // case-violation-ok-legacy-back-compat: Legacy exported type contract (>14d) — renaming breaks consumers
    readOnly: boolean;
    reason: string | null;
}

interface LeafWithStatus {
    Status?: string | null;
}

const syncScopeStorage = new AsyncLocalStorage<Set<string>>();
const activeSyncCounts = new Map<string, number>();

/**
 * Runs a SyncCommitteeSeats callback inside an active per-committee sync scope so
 * ValidateMemberChange can distinguish authorized sync writes from manual SpaceMember edits.
 */
export async function runWithCommitteeSyncScope<T>(  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    committeeId: string,
    fn: () => Promise<T>
): Promise<T> {
    const key = committeeId.toLowerCase();
    const existing = syncScopeStorage.getStore();
    const nextStore = new Set(existing);
    nextStore.add(key);

    activeSyncCounts.set(key, (activeSyncCounts.get(key) ?? 0) + 1);
    try {
        return await syncScopeStorage.run(nextStore, fn);
    } finally {
        const count = (activeSyncCounts.get(key) ?? 1) - 1;
        if (count <= 0) {
            activeSyncCounts.delete(key);
        } else {
            activeSyncCounts.set(key, count);
        }
    }
}

/**
 * Returns true if SyncCommitteeSeats is currently executing for the given committee space.
 */
export function isCommitteeSyncActive(spaceId: string): boolean {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const key = spaceId.toLowerCase();
    const alsStore = syncScopeStorage.getStore();
    if (alsStore?.has(key)) {
        return true;
    }
    return (activeSyncCounts.get(key) ?? 0) > 0;
}

export function chunkArray<T>(items: readonly T[], chunkSize: number = IN_CLAUSE_CHUNK_SIZE): T[][] {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    if (items.length === 0) return [];
    const chunks: T[][] = [];
    for (let i = 0; i < items.length; i += chunkSize) {
        chunks.push(items.slice(i, i + chunkSize));
    }
    return chunks;
}

export function extractValidGuids(ids: Iterable<string | null | undefined>): string[] {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    const seen = new Set<string>();
    const valid: string[] = [];
    for (const raw of ids) {
        if (!raw) continue;
        const trimmed = raw.trim();
        if (!GUID_PATTERN.test(trimmed)) continue;
        const lower = trimmed.toLowerCase();
        if (!seen.has(lower)) {
            seen.add(lower);
            valid.push(trimmed);
        }
    }
    return valid;
}

export function hasSharedViewerBand(viewerBands?: Record<string, 'Team' | 'Shared'>): boolean {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    if (!viewerBands) return false;
    return Object.values(viewerBands).some((band) => band === 'Shared');
}

export function applyReadOnlyChatRules(rules: EffectiveSpaceRules): EffectiveSpaceRules {  // case-violation-ok-legacy-back-compat: Legacy public API (>14d) — preserved for backwards compatibility
    return {
        ...rules,
        Chats: {
            ...rules.Chats,
            WhoCanStart: 'Owners',
        },
    };
}

function readLeafStatus(leaf: unknown): string | null {
    if (!leaf || typeof leaf !== 'object') {
        return null;
    }
    const candidate = (leaf as LeafWithStatus).Status;
    return typeof candidate === 'string' ? candidate : null;
}

/**
 * Walks the current space and up to MAX_ANCESTOR_DEPTH parent spaces to determine whether
 * the Committee is Dissolved/Closed or the Term is Completed/Closed. Fails closed when a
 * declared ParentID cannot be verified from the metadata provider.
 */
export async function ResolveEffectiveCommitteeReadOnlyState(
    ctx: DriverBaseContext,
    committeeSpaceTypeId: string,
    termSpaceTypeId: string
): Promise<CommitteeReadOnlyState> {
    if (ctx.space.ClosedAt != null) {
        return {
            readOnly: true,
            reason: 'Space is closed (ClosedAt is set).',
        };
    }

    const leafStatus = readLeafStatus(ctx.space.LeafEntity);
    if (leafStatus === 'Dissolved') {
        return {
            readOnly: true,
            reason: 'Committee status is Dissolved.',
        };
    }
    if (leafStatus === 'Completed') {
        return {
            readOnly: true,
            reason: 'Committee Term status is Completed.',
        };
    }

    let nextParentId = ctx.space.ParentID ?? null;
    if (!nextParentId || !GUID_PATTERN.test(nextParentId)) {
        return { readOnly: false, reason: null };
    }

    const md = ctx.provider as IMetadataProvider | undefined;
    if (!md) {
        return {
            readOnly: true,
            reason: 'Cannot verify parent committee state without a metadata provider (fail-closed).',
        };
    }

    const view = RunView.FromMetadataProvider(md);
    const visited = new Set<string>([ctx.space.ID.toLowerCase()]);

    for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && nextParentId; depth++) {
        const cleanParentId = nextParentId.trim();
        if (!GUID_PATTERN.test(cleanParentId)) {
            return {
                readOnly: true,
                reason: 'Invalid ancestor space reference encountered (fail-closed).',
            };
        }
        const lower = cleanParentId.toLowerCase();
        if (visited.has(lower)) {
            return {
                readOnly: true,
                reason: 'Cycle detected in space ancestor chain (fail-closed).',
            };
        }
        visited.add(lower);

        const spaceRes = await view.RunView<SpaceAncestorRow>(
            {
                EntityName: 'MJ_BizApps_Collaboration: Spaces',
                ExtraFilter: `ID = '${cleanParentId}'`,
                Fields: ['ID', 'ParentID', 'SpaceTypeID', 'ClosedAt'],
                MaxRows: 1,
                ResultType: 'simple',
            },
            ctx.actingUser
        );
        if (!spaceRes.Success || !spaceRes.Results || spaceRes.Results.length === 0) {
            return {
                readOnly: true,
                reason: 'Unable to load ancestor committee space (fail-closed).',
            };
        }
        const ancestor = spaceRes.Results[0];
        if (ancestor.ClosedAt != null) {
            return {
                readOnly: true,
                reason: 'Parent committee space is closed.',
            };
        }

        if (ancestor.SpaceTypeID.toLowerCase() === committeeSpaceTypeId.toLowerCase()) {
            const commRes = await view.RunView<CommitteeStatusRow>(
                {
                    EntityName: 'Committees: Committees',
                    ExtraFilter: `ID = '${ancestor.ID}'`,
                    Fields: ['ID', 'Status'],
                    MaxRows: 1,
                    ResultType: 'simple',
                },
                ctx.actingUser
            );
            if (!commRes.Success) {
                return {
                    readOnly: true,
                    reason: 'Unable to verify parent committee status (fail-closed).',
                };
            }
            if (commRes.Results?.[0]?.Status === 'Dissolved') {
                return {
                    readOnly: true,
                    reason: 'Parent committee status is Dissolved.',
                };
            }
        } else if (ancestor.SpaceTypeID.toLowerCase() === termSpaceTypeId.toLowerCase()) {
            const termRes = await view.RunView<TermStatusRow>(
                {
                    EntityName: 'Committees: Terms',
                    ExtraFilter: `ID = '${ancestor.ID}'`,
                    Fields: ['ID', 'Status'],
                    MaxRows: 1,
                    ResultType: 'simple',
                },
                ctx.actingUser
            );
            if (!termRes.Success) {
                return {
                    readOnly: true,
                    reason: 'Unable to verify ancestor term status (fail-closed).',
                };
            }
            if (termRes.Results?.[0]?.Status === 'Completed') {
                return {
                    readOnly: true,
                    reason: 'Parent term status is Completed.',
                };
            }
        }

        nextParentId = ancestor.ParentID;
    }

    if (nextParentId) {
        return {
            readOnly: true,
            reason: `Committee space ancestor chain exceeded maximum depth of ${MAX_ANCESTOR_DEPTH} (fail-closed).`,
        };
    }

    return { readOnly: false, reason: null };
}

/**
 * Checks whether a committee has any linked MJ_BizApps_Voting: Elections in Status='Open'
 * via Committees: Motions (either directly via Motion.CommitteeID or via Meeting Links).
 * Uses RLS-safe two-step reads (Rule 5) and fails closed on query errors.
 */
export async function FindOpenLinkedElectionsForCommittee(
    committeeId: string,
    provider: IMetadataProvider,
    actingUser: UserInfo
): Promise<OpenElectionsCheckResult> {
    if (!GUID_PATTERN.test(committeeId)) {
        return { error: 'Invalid committee ID.', openElections: [] };
    }

    const view = RunView.FromMetadataProvider(provider);
    const [directMotionsRes, meetingLinksRes] = await view.RunViews(
        [
            {
                EntityName: 'Committees: Motions',
                ExtraFilter: `CommitteeID = '${committeeId}' AND VotingElectionID IS NOT NULL`,
                Fields: ['ID', 'Name', 'VotingElectionID'],
                MaxRows: MAX_CONTEXT_ROWS,
                ResultType: 'simple',
            },
            {
                EntityName: 'MJ_BizApps_Tasks: Meeting Links',
                ExtraFilter: `EntityID = '${COMMITTEES_ENTITY_ID}' AND RecordID = '${committeeId}'`,
                Fields: ['MeetingID'],
                MaxRows: MAX_CONTEXT_ROWS,
                ResultType: 'simple',
            },
        ],
        actingUser
    );

    if (!directMotionsRes.Success) {
        return {
            error: `Failed to verify committee motions for open elections: ${directMotionsRes.ErrorMessage ?? 'unknown error'}`,
            openElections: [],
        };
    }

    const directMotions = (directMotionsRes.Results ?? []) as MotionElectionRow[];
    const electionIds: Array<string | null | undefined> = directMotions.map((m) => m.VotingElectionID);

    if (meetingLinksRes.Success) {
        const meetingIds = extractValidGuids(
            ((meetingLinksRes.Results ?? []) as MeetingLinkRow[]).map((l) => l.MeetingID)
        );
        if (meetingIds.length > 0) {
            const motionChunks = chunkArray(meetingIds);
            const meetingMotionsResults = await view.RunViews(
                motionChunks.map((chunk) => ({
                    EntityName: 'Committees: Motions',
                    ExtraFilter: `MeetingID IN (${chunk.map((id) => `'${id}'`).join(',')}) AND VotingElectionID IS NOT NULL`,
                    Fields: ['ID', 'Name', 'VotingElectionID'],
                    MaxRows: MAX_CONTEXT_ROWS,
                    ResultType: 'simple' as const,
                })),
                actingUser
            );
            for (const res of meetingMotionsResults) {
                if (!res.Success) {
                    return {
                        error: `Failed to verify meeting motions for open elections: ${res.ErrorMessage ?? 'unknown error'}`,
                        openElections: [],
                    };
                }
                const rows = (res.Results ?? []) as MotionElectionRow[];
                for (const row of rows) {
                    electionIds.push(row.VotingElectionID);
                }
            }
        }
    } else if (meetingLinksRes.ErrorMessage) {
        return {
            error: `Failed to check committee meeting links for open elections: ${meetingLinksRes.ErrorMessage}`,
            openElections: [],
        };
    }

    const validElectionIds = extractValidGuids(electionIds);
    if (validElectionIds.length === 0) {
        return { error: null, openElections: [] };
    }

    const electionChunks = chunkArray(validElectionIds);
    const electionResults = await view.RunViews(
        electionChunks.map((chunk) => ({
            EntityName: 'MJ_BizApps_Voting: Elections',
            ExtraFilter: `ID IN (${chunk.map((id) => `'${id}'`).join(',')}) AND Status = 'Open'`,
            Fields: ['ID', 'Name'],
            MaxRows: 10,
            ResultType: 'simple' as const,
        })),
        actingUser
    );

    const openElections: OpenElectionSummary[] = [];
    for (const res of electionResults) {
        if (!res.Success) {
            return {
                error: `Failed to check linked voting elections: ${res.ErrorMessage ?? 'unknown error'}`,
                openElections: [],
            };
        }
        const rows = (res.Results ?? []) as OpenElectionSummary[];
        for (const row of rows) {
            openElections.push(row);
        }
    }

    return { error: null, openElections };
}
