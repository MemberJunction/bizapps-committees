import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserInfo, UserRoleInfo, type IMetadataProvider, type RunViewParams } from '@memberjunction/core';

const ORG_ID = '0a000000-0000-4000-8000-00000000000a';
const OTHER_ORG_ID = '0b000000-0000-4000-8000-00000000000b';
const PERSON_ID = '0c000000-0000-4000-8000-00000000000c';
const USER_ID = '0d000000-0000-4000-8000-00000000000d';
const COMMITTEE_ID = '0e000000-0000-4000-8000-00000000000e';
const DEVELOPER_ROLE_ID = '0f000000-0000-4000-8000-00000000000f';
const UI_ROLE_ID = '1a000000-0000-4000-8000-00000000001a';
const CHAIR_ROLE_ID = '4a000000-0000-4000-8000-00000000004a';
const MEMBER_ROLE_ID = '4b000000-0000-4000-8000-00000000004b';

vi.mock('@memberjunction/generic-database-provider', () => ({
    UserCache: { Instance: { GetSystemUser: () => null } },
}));

/** The person each user resolves to through BizApps Common. */
const personOfUser = new Map<string, string>();
vi.mock('@mj-biz-apps/common-entities', () => ({
    ResolvePersonIDForUser: async (user: { ID: string }) => personOfUser.get(user.ID) ?? null,
}));

const { CommitteeOperationSupport } = await import('../CommitteeOperationSupport.js');
const { CommitteeOrganizationAccess } = await import('../CommitteeOrganizationAccess.js');

/** What the database holds, as the fake reads answer it. */
const db = {
    /** Organizations the person has an Active membership-type relationship to. */
    memberOf: new Set<string>(),
    /** Role IDs the Committee Management application grants CanAdmin. */
    adminRoleIDs: new Set<string>(),
    /** Whether the user has installed the Committee Management application for themselves. */
    installedApp: false,
    /** The roles of the person's Active memberships on the committee's terms. */
    membershipRoleIDs: [] as string[],
};
const reads: RunViewParams[] = [];

function answer(p: RunViewParams): Array<{ ID: string }> {
    const filter = filterOf(p);
    switch (p.EntityName) {
        case 'MJ_BizApps_Common: Relationships': {
            const org = [...db.memberOf].find((o) => filter.includes(`ToOrganizationID = '${o}'`));
            return org != null && filter.includes(`FromPersonID = '${PERSON_ID}'`) ? [{ ID: 'rel' }] : [];
        }
        case 'MJ: Application Roles':
            return [...db.adminRoleIDs].some((id) => filter.includes(`'${id}'`)) && filter.includes('CanAdmin = 1') ? [{ ID: 'app-role' }] : [];
        case 'MJ: User Applications':
            return db.installedApp ? [{ ID: 'install' }] : [];
        case 'Committees: Memberships':
            return filter.includes(`PersonID = '${PERSON_ID}'`) && filter.includes(`ParentID = '${COMMITTEE_ID}'`)
                ? db.membershipRoleIDs.map((RoleID, i) => ({ ID: `membership-${i}`, RoleID }))
                : [];
        case 'Committees: Roles':
            return filter === 'IsOfficer = 1' ? [{ ID: CHAIR_ROLE_ID }] : [];
        default:
            return [];
    }
}

/** A read's filter as text (the tests write no per-platform filters). */
function filterOf(p: RunViewParams): string {
    return typeof p.ExtraFilter === 'string' ? p.ExtraFilter : '';
}

const provider = {} as IMetadataProvider;
/** A provider that knows the Terms entity, for the officer check's term subquery. */
const providerWithEntities = {
    EntityByName: (name: string) => (name === 'Committees: Terms' ? { SchemaName: '__mj_BizAppsCommittees', BaseView: 'vwTerms' } : undefined),
} as Partial<IMetadataProvider> as IMetadataProvider;

function user(...roles: Array<{ ID: string; Name: string }>): UserInfo {
    return new UserInfo(null, {
        ID: USER_ID,
        Email: 'person@example.test',
        UserRoles: roles.map((r) => new UserRoleInfo({ UserID: USER_ID, RoleID: r.ID, Role: r.Name })),
    });
}

const UI = { ID: UI_ROLE_ID, Name: 'UI' };
const DEVELOPER = { ID: DEVELOPER_ROLE_ID, Name: 'Developer' };
const MANAGER = { ID: '2a000000-0000-4000-8000-00000000002a', Name: 'Committees Organization Manager' };
const STAFF = { ID: '3a000000-0000-4000-8000-00000000003a', Name: 'Committees Staff' };

beforeEach(() => {
    reads.length = 0;
    db.memberOf.clear();
    db.adminRoleIDs.clear();
    db.installedApp = false;
    db.membershipRoleIDs = [];
    personOfUser.clear();
    personOfUser.set(USER_ID, PERSON_ID);
    vi.restoreAllMocks();
    vi.spyOn(CommitteeOperationSupport, 'SystemUser').mockReturnValue(new UserInfo(null, { ID: 'system', UserRoles: [] }));
    vi.spyOn(CommitteeOperationSupport, 'Read').mockImplementation(async <T>(params: RunViewParams[]) => {
        reads.push(...params);
        return params.map((p) => answer(p)) as T[][];
    });
});

describe('CommitteeOrganizationAccess', () => {
    describe('IsCommitteesStaff (F2: staff by role, not by an app install)', () => {
        it('is not staff for a UI user who installed the Committee Management application', async () => {
            db.installedApp = true;
            expect(await new CommitteeOrganizationAccess().IsCommitteesStaff(user(UI), provider)).toBe(false);
            expect(reads.some((r) => r.EntityName === 'MJ: User Applications')).toBe(false);
        });

        it('is staff for a holder of Committees Staff, without a read', async () => {
            expect(await new CommitteeOrganizationAccess().IsCommitteesStaff(user(UI, STAFF), provider)).toBe(true);
            expect(reads).toHaveLength(0);
        });

        it('is staff for a role the Committee Management application grants CanAdmin', async () => {
            db.adminRoleIDs.add(DEVELOPER_ROLE_ID);
            expect(await new CommitteeOrganizationAccess().IsCommitteesStaff(user(UI, DEVELOPER), provider)).toBe(true);
            const read = reads.find((r) => r.EntityName === 'MJ: Application Roles');
            expect(read?.ExtraFilter).toContain("Application = 'Committee Management'");
        });

        it('is not staff when none of the user\'s roles is granted CanAdmin', async () => {
            db.adminRoleIDs.add(DEVELOPER_ROLE_ID);
            expect(await new CommitteeOrganizationAccess().IsCommitteesStaff(user(UI), provider)).toBe(false);
        });
    });

    describe('CanActForOrganization (F1: a write grant on top of belonging)', () => {
        it('refuses a plain member of the organization (no manager role)', async () => {
            db.memberOf.add(ORG_ID);
            expect(await new CommitteeOrganizationAccess().CanActForOrganization(ORG_ID, user(UI), provider)).toBe(false);
        });

        it('admits a Committees Organization Manager who belongs to the organization', async () => {
            db.memberOf.add(ORG_ID);
            expect(await new CommitteeOrganizationAccess().CanActForOrganization(ORG_ID, user(UI, MANAGER), provider)).toBe(true);
        });

        it('refuses a Committees Organization Manager of another organization', async () => {
            db.memberOf.add(OTHER_ORG_ID);
            expect(await new CommitteeOrganizationAccess().CanActForOrganization(ORG_ID, user(MANAGER), provider)).toBe(false);
        });

        it('admits staff for any organization', async () => {
            expect(await new CommitteeOrganizationAccess().CanActForOrganization(ORG_ID, user(STAFF), provider)).toBe(true);
        });

        it('refuses an ID that is not a UUID', async () => {
            expect(await new CommitteeOrganizationAccess().CanActForOrganization("x' OR 1=1 --", user(STAFF), provider)).toBe(false);
        });
    });

    describe('IsCommitteeOfficer', () => {
        it('is true for an Active membership in an officer role, whatever the case of the IDs', async () => {
            db.membershipRoleIDs = [MEMBER_ROLE_ID, CHAIR_ROLE_ID.toUpperCase()];
            expect(await new CommitteeOrganizationAccess().IsCommitteeOfficer(COMMITTEE_ID, user(UI), providerWithEntities)).toBe(true);
        });

        it('is false for a plain member, and for a user with no person', async () => {
            db.membershipRoleIDs = [MEMBER_ROLE_ID];
            expect(await new CommitteeOrganizationAccess().IsCommitteeOfficer(COMMITTEE_ID, user(UI), providerWithEntities)).toBe(false);
            db.membershipRoleIDs = [CHAIR_ROLE_ID];
            personOfUser.clear();
            expect(await new CommitteeOrganizationAccess().IsCommitteeOfficer(COMMITTEE_ID, user(UI), providerWithEntities)).toBe(false);
        });

        it('compares IsOfficer only on the Roles entity itself, which both databases accept', async () => {
            db.membershipRoleIDs = [CHAIR_ROLE_ID];
            await new CommitteeOrganizationAccess().IsCommitteeOfficer(COMMITTEE_ID, user(UI), providerWithEntities);
            const memberships = reads.find((r) => r.EntityName === 'Committees: Memberships');
            const roles = reads.find((r) => r.EntityName === 'Committees: Roles');
            expect(filterOf(memberships!)).not.toMatch(/IsOfficer/);
            expect(filterOf(roles!)).toBe('IsOfficer = 1');
        });
    });

    describe('CanAssignOfficerRoles', () => {
        it('refuses a committee officer who does not act for the organization', async () => {
            db.memberOf.add(ORG_ID);
            const access = new CommitteeOrganizationAccess();
            vi.spyOn(access, 'IsCommitteeOfficer').mockResolvedValue(true);
            expect(await access.CanAssignOfficerRoles({ ID: COMMITTEE_ID, OrganizationID: ORG_ID }, user(UI), provider)).toBe(false);
        });

        it('admits a manager of the organization', async () => {
            db.memberOf.add(ORG_ID);
            expect(await new CommitteeOrganizationAccess().CanAssignOfficerRoles({ ID: COMMITTEE_ID, OrganizationID: ORG_ID }, user(MANAGER), provider)).toBe(true);
        });

        it('admits only staff on a committee with no organization', async () => {
            const access = new CommitteeOrganizationAccess();
            expect(await access.CanAssignOfficerRoles({ ID: COMMITTEE_ID, OrganizationID: null }, user(MANAGER), provider)).toBe(false);
            expect(await access.CanAssignOfficerRoles({ ID: COMMITTEE_ID, OrganizationID: null }, user(STAFF), provider)).toBe(true);
        });

        it('defers to a host override of CanActForOrganization', async () => {
            class HostAccess extends CommitteeOrganizationAccess {
                public override async CanActForOrganization(): Promise<boolean> {
                    return true;
                }
            }
            expect(await new HostAccess().CanAssignOfficerRoles({ ID: COMMITTEE_ID, OrganizationID: ORG_ID }, user(UI), provider)).toBe(true);
        });
    });

    describe('PersonBelongsToOrganization counts only a current relationship of a membership type', () => {
        interface RelationshipRow {
            Status: string;
            StartDate: string | null;
            EndDate: string | null;
            RelationshipType: string;
        }
        const day = (offset: number): string => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
        const current: RelationshipRow = { Status: 'Active', StartDate: day(-30), EndDate: null, RelationshipType: 'Member' };

        /** Evaluates the read's filter against one relationship row, clause by clause, the way the database would. */
        function matches(row: RelationshipRow, filter: string): boolean {
            const status = /Status = '([^']+)'/.exec(filter)?.[1];
            const startedBy = /StartDate IS NULL OR StartDate <= '([^']+)'/.exec(filter)?.[1];
            const notEndedBy = /EndDate IS NULL OR EndDate >= '([^']+)'/.exec(filter)?.[1];
            const types = /RelationshipType IN \(([^)]*)\)/.exec(filter)?.[1].split(',').map((t) => t.trim().replace(/^'|'$/g, ''));
            // A clause the filter does not carry restricts nothing, so a row it should have excluded is returned.
            if (status != null && row.Status !== status) return false;
            if (startedBy != null && row.StartDate != null && row.StartDate > startedBy) return false;
            if (notEndedBy != null && row.EndDate != null && row.EndDate < notEndedBy) return false;
            if (types != null && !types.includes(row.RelationshipType)) return false;
            return true;
        }

        async function belongs(row: RelationshipRow): Promise<boolean> {
            vi.spyOn(CommitteeOperationSupport, 'Read').mockImplementation(async <T>(params: RunViewParams[]) =>
                params.map((p) => (p.EntityName === 'MJ_BizApps_Common: Relationships' && matches(row, filterOf(p)) ? [{ ID: 'rel' }] : [])) as T[][]);
            return new CommitteeOrganizationAccess().PersonBelongsToOrganization(PERSON_ID, ORG_ID, provider);
        }

        it('counts an Active membership that has started and has not ended', async () => {
            expect(await belongs(current)).toBe(true);
            expect(await belongs({ ...current, StartDate: null })).toBe(true);
            expect(await belongs({ ...current, EndDate: day(30) })).toBe(true);
        });

        it('does not count one that has not started', async () => {
            expect(await belongs({ ...current, StartDate: day(5) })).toBe(false);
        });

        it('does not count one whose end date has passed', async () => {
            expect(await belongs({ ...current, EndDate: day(-5) })).toBe(false);
        });

        it('does not count one that is not Active', async () => {
            expect(await belongs({ ...current, Status: 'Inactive' })).toBe(false);
        });

        it('does not count a relationship of another type', async () => {
            expect(await belongs({ ...current, RelationshipType: 'Customer' })).toBe(false);
            expect(await belongs({ ...current, RelationshipType: 'Volunteer' })).toBe(true);
        });
    });

    describe('MaySeatPerson', () => {
        it('refuses a person with no relationship to the committee\'s organization', async () => {
            db.memberOf.add(OTHER_ORG_ID);
            expect(await new CommitteeOrganizationAccess().MaySeatPerson(PERSON_ID, { ID: COMMITTEE_ID, OrganizationID: ORG_ID }, user(STAFF), provider)).toBe(false);
        });

        it('admits a person who belongs to the committee\'s organization', async () => {
            db.memberOf.add(ORG_ID);
            expect(await new CommitteeOrganizationAccess().MaySeatPerson(PERSON_ID, { ID: COMMITTEE_ID, OrganizationID: ORG_ID }, user(STAFF), provider)).toBe(true);
        });

        it('admits anyone on a committee with no organization', async () => {
            expect(await new CommitteeOrganizationAccess().MaySeatPerson(PERSON_ID, { ID: COMMITTEE_ID, OrganizationID: null }, user(STAFF), provider)).toBe(true);
        });
    });
});
