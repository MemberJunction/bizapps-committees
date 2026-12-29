import { describe, expect, it } from 'vitest';
import { HoldsCommitteesRole, IsCommitteesStaffByRole } from '../committees-staff-rule';

const APP_ID = 'A2000000-0000-4000-8000-000000000002';
const ROLE_ID = 'B2000000-0000-4000-8000-000000000002';
const apps = [{ ID: APP_ID, Name: 'Committee Management' }, { ID: 'other-app', Name: 'Committees' }];

describe('IsCommitteesStaffByRole', () => {
    it('admits Committees Staff whatever the application grants', () => {
        expect(IsCommitteesStaffByRole([{ RoleID: 'x', Role: ' committees staff ' }], [], [])).toBe(true);
    });

    it('admits a role Committee Management grants CanAdmin', () => {
        expect(IsCommitteesStaffByRole([{ RoleID: ROLE_ID.toLowerCase(), Role: 'Developer' }], apps, [{ ApplicationID: APP_ID, RoleID: ROLE_ID, CanAdmin: true }])).toBe(true);
    });

    it('refuses a role granted only CanAccess, or CanAdmin on another application', () => {
        expect(IsCommitteesStaffByRole([{ RoleID: ROLE_ID, Role: 'UI' }], apps, [{ ApplicationID: APP_ID, RoleID: ROLE_ID, CanAdmin: false }])).toBe(false);
        expect(IsCommitteesStaffByRole([{ RoleID: ROLE_ID, Role: 'UI' }], apps, [{ ApplicationID: 'other-app', RoleID: ROLE_ID, CanAdmin: true }])).toBe(false);
    });

    it('refuses a user with no roles, or when the application is not loaded', () => {
        expect(IsCommitteesStaffByRole(null, apps, [{ ApplicationID: APP_ID, RoleID: ROLE_ID, CanAdmin: true }])).toBe(false);
        expect(IsCommitteesStaffByRole([{ RoleID: ROLE_ID, Role: 'Developer' }], [], [{ ApplicationID: APP_ID, RoleID: ROLE_ID, CanAdmin: true }])).toBe(false);
    });
});

describe('HoldsCommitteesRole', () => {
    it('compares role names trimmed and ignoring case', () => {
        expect(HoldsCommitteesRole([{ RoleID: 'r', Role: 'Committees Organization Manager' }], 'committees organization manager')).toBe(true);
        expect(HoldsCommitteesRole([{ RoleID: 'r', Role: null }], 'UI')).toBe(false);
    });
});
