/** The dates of a term Committees creates for a committee that has no Active term. */
export interface DefaultTermDates {
    /** UTC midnight of the start day. */
    StartDate: Date;
    /** UTC midnight of the last day, or null when the committee type sets no term length. */
    EndDate: Date | null;
}

const NAME_REQUIRED_REASON = "Enter the committee's name.";
const TYPE_REQUIRED_REASON = 'Choose a committee type.';
const ORGANIZATION_REQUIRED_REASON = 'Choose the organization that owns the committee.';
const NOT_FOUND_REASON = 'Record not found.';
const PARENT_ORGANIZATION_REASON = 'The parent committee must belong to the same organization.';
const PERSON_REQUIRED_REASON = 'Choose the person to add to the committee.';
const ROLE_REQUIRED_REASON = 'Choose a committee role.';
const DISSOLVED_REASON = 'This committee is dissolved; its members cannot change.';
const OFFICER_ROLE_REASON = "Only Committees staff or a manager of the committee's organization can give a member an officer role.";
const ORGANIZATION_FORBIDDEN_REASON = 'You cannot create committees for this organization.';
const OFFICER_REMOVAL_REASON = "Only Committees staff or a manager of the committee's organization can end an officer's membership.";
const OFFICER_ROLE_CHANGE_REASON = "Only Committees staff or a manager of the committee's organization can change an officer's role.";
const PERSON_OUTSIDE_ORGANIZATION_REASON = "This person does not belong to the committee's organization.";
const NAME_MAX_LENGTH = 255;

/**
 * The rules BizApps Committees applies when its operations create a committee or change a committee's
 * members. Pure, so the browser and the server apply the same ones and they can be tested alone.
 *
 * Decisions (see `docs/committee-operations.md` in the repository):
 * - a committee's name is unique among the committees of its organization that are not Dissolved,
 *   compared trimmed, with inner whitespace collapsed, ignoring case;
 * - a committee created for another app is private (`IsPublic` false) unless the caller asks otherwise;
 * - a committee with no Active term gets one starting today (UTC), as long as its type's
 *   `DefaultTermMonths` (open-ended when the type sets none), named for the years it spans.
 */
export class CommitteeOperationRules {
    public static readonly NameRequiredReason: string = NAME_REQUIRED_REASON;
    public static readonly TypeRequiredReason: string = TYPE_REQUIRED_REASON;
    public static readonly OrganizationRequiredReason: string = ORGANIZATION_REQUIRED_REASON;
    public static readonly NotFoundReason: string = NOT_FOUND_REASON;
    public static readonly ParentOrganizationReason: string = PARENT_ORGANIZATION_REASON;
    public static readonly PersonRequiredReason: string = PERSON_REQUIRED_REASON;
    public static readonly RoleRequiredReason: string = ROLE_REQUIRED_REASON;
    public static readonly DissolvedReason: string = DISSOLVED_REASON;
    public static readonly OfficerRoleReason: string = OFFICER_ROLE_REASON;
    public static readonly OfficerRemovalReason: string = OFFICER_REMOVAL_REASON;
    /** Why a caller who may not assign officer roles cannot move an officer to another role. */
    public static readonly OfficerRoleChangeReason: string = OFFICER_ROLE_CHANGE_REASON;
    public static readonly OrganizationForbiddenReason: string = ORGANIZATION_FORBIDDEN_REASON;
    public static readonly PersonOutsideOrganizationReason: string = PERSON_OUTSIDE_ORGANIZATION_REASON;
    /** The name of the committee role a new membership gets when the caller names none. */
    public static readonly DefaultRoleName: string = 'Member';

    /** The name as it is stored: trimmed, with every run of inner whitespace collapsed to one space. */
    public static NormalizeName(name: string | null | undefined): string {
        return (name ?? '').trim().replace(/\s+/g, ' ');
    }

    /** Why the name cannot be used as a committee name, or null when it can. */
    public static NameReason(name: string | null | undefined): string | null {
        const normalized = CommitteeOperationRules.NormalizeName(name);
        if (normalized.length === 0) return NAME_REQUIRED_REASON;
        if (normalized.length > NAME_MAX_LENGTH) return `A committee's name can be at most ${NAME_MAX_LENGTH} characters.`;
        return null;
    }

    /** The refusal given when the organization already has a committee of this name. */
    public static DuplicateNameReason(name: string): string {
        return `A committee named ${CommitteeOperationRules.NormalizeName(name)} already exists for this organization.`;
    }

    /** True when the two names are the same committee name (normalized, ignoring case). */
    public static SameName(a: string | null | undefined, b: string | null | undefined): boolean {
        return CommitteeOperationRules.comparable(a) === CommitteeOperationRules.comparable(b);
    }

    /**
     * A SQL `LIKE` pattern (written for `ESCAPE '\'`) that every stored name {@link SameName} as `name`
     * matches: its words in order, `%` around and between them, with `\`, `%`, `_` and `[` escaped. A
     * filter narrows the candidates with it, compared case-insensitively, and {@link NameTaken} decides.
     * The value still needs SQL-string escaping before it is interpolated.
     */
    public static NameLikePattern(name: string | null | undefined): string {
        const words = CommitteeOperationRules.NormalizeName(name).split(' ').filter((w) => w.length > 0);
        return `%${words.map((w) => w.replace(/[\\%_[]/g, (c) => `\\${c}`)).join('%')}%`;
    }

    /** True when any of the names is the same committee name as `name`. */
    public static NameTaken(name: string, existingNames: readonly string[]): boolean {
        return existingNames.some((existing) => CommitteeOperationRules.SameName(existing, name));
    }

    /**
     * The start and end of a term created today for a committee whose type sets `defaultTermMonths`.
     * The end is the day before the same date `defaultTermMonths` later; no length gives no end.
     */
    public static DefaultTermDates(today: Date, defaultTermMonths: number | null | undefined): DefaultTermDates {
        const start = CommitteeOperationRules.utcDay(today);
        if (defaultTermMonths == null || !Number.isInteger(defaultTermMonths) || defaultTermMonths <= 0) {
            return { StartDate: start, EndDate: null };
        }
        const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + defaultTermMonths, start.getUTCDate()));
        end.setUTCDate(end.getUTCDate() - 1);
        return { StartDate: start, EndDate: end };
    }

    /**
     * The name of a created term: the years it spans (`2026-2027`, or `2026` when it starts and ends
     * in one year or has no end), with ` (2)`, ` (3)`, … added when the committee already has a term
     * of that name.
     */
    public static DefaultTermName(dates: DefaultTermDates, existingTermNames: readonly string[]): string {
        const startYear = dates.StartDate.getUTCFullYear();
        const endYear = dates.EndDate?.getUTCFullYear() ?? startYear;
        const base = endYear === startYear ? `${startYear}` : `${startYear}-${endYear}`;
        let name = base;
        for (let n = 2; CommitteeOperationRules.NameTaken(name, existingTermNames); n++) {
            name = `${base} (${n})`;
        }
        return name;
    }

    /** A date as `YYYY-MM-DD` (UTC), the form a SQL filter compares a DATE column with. */
    public static IsoDay(date: Date): string {
        return CommitteeOperationRules.utcDay(date).toISOString().slice(0, 10);
    }

    private static utcDay(date: Date): Date {
        return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    }

    private static comparable(name: string | null | undefined): string {
        return CommitteeOperationRules.NormalizeName(name).toLowerCase();
    }
}
