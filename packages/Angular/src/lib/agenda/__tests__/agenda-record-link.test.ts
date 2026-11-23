import { describe, expect, it } from 'vitest';
import { EntityInfo } from '@memberjunction/core';
import { AgendaRecordLink } from '../agenda-record-link';

const ENTITY_ID = 'A0000000-0000-4000-8000-000000000001';
const RECORD_ID = 'B0000000-0000-4000-8000-000000000002';

function entity(): EntityInfo {
    return new EntityInfo({
        ID: ENTITY_ID,
        Name: 'MJ_BizApps_Credentialing: Applications',
        DisplayName: 'Applications',
        EntityFields: [{ ID: 'C0000000-0000-4000-8000-000000000003', EntityID: ENTITY_ID, Name: 'ID', IsPrimaryKey: true, Type: 'uniqueidentifier', Sequence: 1 }],
    });
}

describe('AgendaRecordLink', () => {
    it('has a link only when both halves are set and the entity is a UUID', () => {
        expect(AgendaRecordLink.HasLink({ EntityID: ENTITY_ID, RecordID: RECORD_ID })).toBe(true);
        expect(AgendaRecordLink.HasLink({ EntityID: ENTITY_ID, RecordID: '  ' })).toBe(false);
        expect(AgendaRecordLink.HasLink({ EntityID: null, RecordID: RECORD_ID })).toBe(false);
        expect(AgendaRecordLink.HasLink({ EntityID: 'not-a-uuid', RecordID: RECORD_ID })).toBe(false);
        expect(AgendaRecordLink.HasLink(null)).toBe(false);
    });

    it('reads a bare primary-key value against the entity\'s key column', () => {
        const key = AgendaRecordLink.KeyFor(entity(), ` ${RECORD_ID} `);
        expect(key.KeyValuePairs).toEqual([{ FieldName: 'ID', Value: RECORD_ID }]);
    });

    it('reads the Field|Value form MJ stores for record links', () => {
        const key = AgendaRecordLink.KeyFor(entity(), `ID|${RECORD_ID}`);
        expect(key.KeyValuePairs).toEqual([{ FieldName: 'ID', Value: RECORD_ID }]);
    });

    it('labels the link with the record name, else the entity', () => {
        expect(AgendaRecordLink.Label(entity(), 'Acme Accreditation 2026')).toBe('Acme Accreditation 2026');
        expect(AgendaRecordLink.Label(entity(), '  ')).toBe('Applications record');
        expect(AgendaRecordLink.FallbackLabel(null)).toBe('Linked record');
    });
});
