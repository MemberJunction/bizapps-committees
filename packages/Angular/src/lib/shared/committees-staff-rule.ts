import { UUIDsEqual } from '@memberjunction/global';

/** The staff application: a role it grants `CanAdmin` makes its holders Committees staff. */
export const COMMITTEES_STAFF_APPLICATION = 'Committee Management';
/** The role that makes its holders Committees staff. */
export const COMMITTEES_STAFF_ROLE = 'Committees Staff';
/** The role that lets a user manage the committees of the organizations they belong to. */
export const COMMITTEES_ORGANIZATION_MANAGER_ROLE = 'Committees Organization Manager';

/** A user's role assignment, as `UserInfo.UserRoles` carries it. */
export interface StaffRuleUserRole {
    RoleID: string;
    Role: string | null;
}

/** An application, as the client's metadata carries it. */
export interface StaffRuleApplication {
    ID: string;
    Name: string;
}

/** An application-role grant, as `UserInfoEngine.ApplicationRoles` carries it. */
export interface StaffRuleApplicationRole {
    ApplicationID: string;
    RoleID: string;
    CanAdmin: boolean;
}

/** True when the roles include the role named `roleName` (trimmed, ignoring case). */
export function HoldsCommitteesRole(roles: readonly StaffRuleUserRole[] | null | undefined, roleName: string): boolean {
    const wanted = roleName.trim().toLowerCase();
    return (roles ?? []).some((r) => (r.Role ?? '').trim().toLowerCase() === wanted);
}

/**
 * Committees staff, the rule the server applies (`CommitteeOrganizationAccess.IsCommitteesStaff`): the user
 * holds `Committees Staff`, or a role the `Committee Management` application grants `CanAdmin`. A user's own
 * install of the application (`MJ: User Applications`) is never consulted: any UI user can create one.
 */
export function IsCommitteesStaffByRole(
    roles: readonly StaffRuleUserRole[] | null | undefined,
    applications: readonly StaffRuleApplication[],
    applicationRoles: readonly StaffRuleApplicationRole[],
): boolean {
    if (HoldsCommitteesRole(roles, COMMITTEES_STAFF_ROLE)) return true;
    const wanted = COMMITTEES_STAFF_APPLICATION.toLowerCase();
    const app = applications.find((a) => (a.Name ?? '').trim().toLowerCase() === wanted);
    if (app == null) return false;
    return (roles ?? []).some((ur) =>
        applicationRoles.some((ar) => ar.CanAdmin && UUIDsEqual(ar.ApplicationID, app.ID) && UUIDsEqual(ar.RoleID, ur.RoleID)));
}
