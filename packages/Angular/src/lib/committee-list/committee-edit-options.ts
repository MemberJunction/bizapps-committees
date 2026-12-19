import { IsValidUUID, UUIDSet, UUIDsEqual } from '@memberjunction/global';
import type { CreateCommitteeInput } from '@mj-biz-apps/committees-core';

/** An ID and display name, as the dialog's dropdowns list them. */
export interface CommitteeLookupOption {
    ID: string;
    Name: string;
}

/** A committee as the parent-committee dropdown reads it. */
export interface CommitteeParentCandidate extends CommitteeLookupOption {
    OrganizationID: string | null;
}

/** The fields of a new committee the dialog sends to `Committees.CreateCommittee`. */
export interface CommitteeCreateFields {
    Name: string | null;
    TypeID: string | null;
    Description: string | null;
    MissionStatement: string | null;
    /** The parent committee (a committee is a Collaboration Space, so its parent is `ParentID`). */
    ParentID: string | null;
    IsPublic: boolean;
}

/**
 * The constraints a host application puts on `committee-edit-dialog`, and the pure rules that apply
 * them. Kept apart from the component so they can be tested without Angular.
 */
export class CommitteeEditOptions {
    /**
     * The committee types the dialog offers: every type when `allowedTypeIDs` is null or empty,
     * otherwise only the listed ones. Sorted by name.
     */
    public static FilterTypes(types: readonly CommitteeLookupOption[], allowedTypeIDs: readonly string[] | null): CommitteeLookupOption[] {
        const allowed = CommitteeEditOptions.allowedSet(allowedTypeIDs);
        return types
            .filter((t) => allowed == null || allowed.Has(t.ID))
            .map((t) => ({ ID: t.ID, Name: t.Name }))
            .sort((a, b) => a.Name.localeCompare(b.Name));
    }

    /**
     * The type a new committee starts with: `defaultTypeID` when it is one of the offered types,
     * else the only offered type when there is exactly one, else none.
     */
    public static InitialTypeID(offered: readonly CommitteeLookupOption[], defaultTypeID: string | null): string | null {
        if (defaultTypeID != null) {
            const match = offered.find((t) => UUIDsEqual(t.ID, defaultTypeID));
            if (match) return match.ID;
        }
        return offered.length === 1 ? offered[0].ID : null;
    }

    /** True when the type is one of the offered types. */
    public static IsOfferedType(offered: readonly CommitteeLookupOption[], typeID: string | null | undefined): boolean {
        return typeID != null && offered.some((t) => UUIDsEqual(t.ID, typeID));
    }

    /**
     * The committees that may be chosen as the parent: never the committee itself, and, when the
     * organization is fixed, only committees of that organization.
     */
    public static FilterParents(
        committees: readonly CommitteeParentCandidate[],
        currentCommitteeID: string | null,
        fixedOrganizationID: string | null,
    ): CommitteeLookupOption[] {
        return committees
            .filter((c) => !UUIDsEqual(c.ID, currentCommitteeID))
            .filter((c) => fixedOrganizationID == null || UUIDsEqual(c.OrganizationID, fixedOrganizationID))
            .map((c) => ({ ID: c.ID, Name: c.Name }));
    }

    /**
     * The RunView filter for parent-committee candidates: the fixed organization's committees, or
     * every committee when none is fixed. A value that is not a UUID matches nothing.
     */
    public static ParentFilter(fixedOrganizationID: string | null): string {
        if (fixedOrganizationID == null) return '';
        return IsValidUUID(fixedOrganizationID) ? `OrganizationID = '${fixedOrganizationID}'` : '1 = 0';
    }

    /**
     * Why an existing committee cannot be edited in a dialog fixed to an organization, or null when
     * it can: a committee of another organization (or of none) is refused.
     */
    public static OrganizationMismatchReason(fixedOrganizationID: string | null, committeeOrganizationID: string | null): string | null {
        if (fixedOrganizationID == null) return null;
        return UUIDsEqual(fixedOrganizationID, committeeOrganizationID) ? null : 'This committee does not belong to this organization.';
    }

    /**
     * Why the committee cannot be saved as it stands, or null when it can. The name must hold text
     * and the type must be one the dialog offers.
     */
    public static ValidationReason(name: string | null | undefined, typeID: string | null | undefined, offered: readonly CommitteeLookupOption[]): string | null {
        if (!name?.trim()) return 'Committee name is required.';
        if (!CommitteeEditOptions.IsOfferedType(offered, typeID)) return 'Choose a committee type.';
        return null;
    }

    /**
     * True when the dialog creates the committee through the `Committees.CreateCommittee` operation
     * rather than saving the entity as the signed-in user: a new committee of a fixed organization.
     * A host fixes the organization for a user confined to it, who usually holds no Create permission
     * on committees; the operation decides whether that user may act for the organization and applies
     * Committees' rules (the name unique within the organization). Without a fixed organization the
     * dialog serves the Committees app's own users, who may create a committee with no organization.
     */
    public static CreatesThroughOperation(isNew: boolean, fixedOrganizationID: string | null): boolean {
        return isNew && fixedOrganizationID != null;
    }

    /**
     * True when the organization can still be chosen. A committee is a Collaboration Space, and a space's
     * organization is set when it is created and fixed afterwards (Collaboration refuses the change), so the
     * picker is read-only on a saved committee.
     */
    public static CanChooseOrganization(isNew: boolean): boolean {
        return isNew;
    }

    /**
     * The `Committees.CreateCommittee` input for a new committee of `organizationID`: blank optional
     * text is sent as null; the operation trims and normalizes the name itself.
     */
    public static CreateInput(organizationID: string, fields: CommitteeCreateFields): CreateCommitteeInput {
        return {
            OrganizationID: organizationID,
            Name: fields.Name ?? '',
            TypeID: fields.TypeID ?? '',
            Description: CommitteeEditOptions.textOrNull(fields.Description),
            MissionStatement: CommitteeEditOptions.textOrNull(fields.MissionStatement),
            ParentID: fields.ParentID ?? null,
            IsPublic: fields.IsPublic,
        };
    }

    private static textOrNull(value: string | null): string | null {
        const trimmed = value?.trim() ?? '';
        return trimmed.length > 0 ? trimmed : null;
    }

    private static allowedSet(allowedTypeIDs: readonly string[] | null): UUIDSet | null {
        if (allowedTypeIDs == null || allowedTypeIDs.length === 0) return null;
        return new UUIDSet(allowedTypeIDs);
    }
}
