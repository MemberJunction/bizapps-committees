import { CompositeKey, type EntityInfo } from '@memberjunction/core';
import { IsValidUUID } from '@memberjunction/global';

/** The outside record an agenda item names: `AgendaItem.EntityID` + `AgendaItem.RecordID`. */
export interface AgendaRecordReference {
    EntityID: string | null;
    RecordID: string | null;
}

/**
 * The pure rules of an agenda item's record link (`AgendaItem.EntityID` + `RecordID`, as MJ's own
 * record links): whether there is one, the key of the record, and the label shown before its name
 * is known. Kept apart from the component so they can be tested without Angular.
 */
export class AgendaRecordLink {
    /** True when the agenda item names an outside record (both halves set, the entity a UUID). */
    public static HasLink(reference: AgendaRecordReference | null | undefined): boolean {
        return reference != null && IsValidUUID(reference.EntityID) && (reference.RecordID ?? '').trim().length > 0;
    }

    /**
     * The record's key: `RecordID` is a bare primary-key value (single-column key) or MJ's
     * `Field|Value||Field|Value` form (any key), read against the entity's own key columns.
     */
    public static KeyFor(entity: EntityInfo | null | undefined, recordID: string): CompositeKey {
        return CompositeKey.FromURLSegment(entity, recordID.trim());
    }

    /** What the link says until the record's name is read: the entity's display name, else its name. */
    public static FallbackLabel(entity: EntityInfo | null | undefined): string {
        const name = entity?.DisplayName || entity?.Name;
        return name ? `${name} record` : 'Linked record';
    }

    /** The link text: the record's name when known, else the fallback. */
    public static Label(entity: EntityInfo | null | undefined, recordName: string | null | undefined): string {
        const trimmed = (recordName ?? '').trim();
        return trimmed.length > 0 ? trimmed : AgendaRecordLink.FallbackLabel(entity);
    }
}
