import { describe, expect, it } from 'vitest';
import { CommitteeEditOptions, type CommitteeLookupOption, type CommitteeParentCandidate } from '../committee-edit-options';

const STANDING = 'A1B2C3D4-0000-4000-8000-000000000001';
const AD_HOC = 'A1B2C3D4-0000-4000-8000-000000000002';
const WORKGROUP = 'A1B2C3D4-0000-4000-8000-000000000003';
const ORG_A = 'B1B2C3D4-0000-4000-8000-00000000000A';
const ORG_B = 'B1B2C3D4-0000-4000-8000-00000000000B';

const TYPES: CommitteeLookupOption[] = [
    { ID: WORKGROUP, Name: 'Workgroup' },
    { ID: STANDING, Name: 'Standing' },
    { ID: AD_HOC, Name: 'Ad Hoc' },
];

describe('CommitteeEditOptions', () => {
    describe('FilterTypes', () => {
        it('offers every type, sorted by name, when no limit is given', () => {
            expect(CommitteeEditOptions.FilterTypes(TYPES, null).map((t) => t.Name)).toEqual(['Ad Hoc', 'Standing', 'Workgroup']);
            expect(CommitteeEditOptions.FilterTypes(TYPES, []).length).toBe(3);
        });

        it('offers only the allowed types, matching IDs regardless of case', () => {
            const offered = CommitteeEditOptions.FilterTypes(TYPES, [STANDING.toLowerCase(), WORKGROUP]);
            expect(offered.map((t) => t.Name)).toEqual(['Standing', 'Workgroup']);
        });
    });

    describe('InitialTypeID', () => {
        it('preselects the default type when it is offered', () => {
            expect(CommitteeEditOptions.InitialTypeID(TYPES, AD_HOC.toLowerCase())).toBe(AD_HOC);
        });

        it('ignores a default type that is not offered', () => {
            const offered = CommitteeEditOptions.FilterTypes(TYPES, [STANDING, WORKGROUP]);
            expect(CommitteeEditOptions.InitialTypeID(offered, AD_HOC)).toBeNull();
        });

        it('preselects the only offered type when there is exactly one', () => {
            const offered = CommitteeEditOptions.FilterTypes(TYPES, [STANDING]);
            expect(CommitteeEditOptions.InitialTypeID(offered, null)).toBe(STANDING);
        });
    });

    describe('FilterParents', () => {
        const committees: CommitteeParentCandidate[] = [
            { ID: 'C0000000-0000-4000-8000-000000000001', Name: 'Board', OrganizationID: ORG_A },
            { ID: 'C0000000-0000-4000-8000-000000000002', Name: 'Finance', OrganizationID: ORG_B },
            { ID: 'C0000000-0000-4000-8000-000000000003', Name: 'Orphan', OrganizationID: null },
        ];

        it('excludes the committee itself', () => {
            const parents = CommitteeEditOptions.FilterParents(committees, 'c0000000-0000-4000-8000-000000000001', null);
            expect(parents.map((p) => p.Name)).toEqual(['Finance', 'Orphan']);
        });

        it('keeps only the fixed organization\'s committees', () => {
            expect(CommitteeEditOptions.FilterParents(committees, null, ORG_B).map((p) => p.Name)).toEqual(['Finance']);
        });
    });

    describe('ParentFilter', () => {
        it('is empty without a fixed organization', () => {
            expect(CommitteeEditOptions.ParentFilter(null)).toBe('');
        });

        it('filters to the organization, and matches nothing for a non-UUID', () => {
            expect(CommitteeEditOptions.ParentFilter(ORG_A)).toBe(`OrganizationID = '${ORG_A}'`);
            expect(CommitteeEditOptions.ParentFilter("x' OR 1=1 --")).toBe('1 = 0');
        });
    });

    describe('OrganizationMismatchReason', () => {
        it('allows any committee when no organization is fixed', () => {
            expect(CommitteeEditOptions.OrganizationMismatchReason(null, ORG_B)).toBeNull();
        });

        it('allows a committee of the fixed organization and refuses others', () => {
            expect(CommitteeEditOptions.OrganizationMismatchReason(ORG_A, ORG_A.toLowerCase())).toBeNull();
            expect(CommitteeEditOptions.OrganizationMismatchReason(ORG_A, ORG_B)).not.toBeNull();
            expect(CommitteeEditOptions.OrganizationMismatchReason(ORG_A, null)).not.toBeNull();
        });
    });

    describe('ValidationReason', () => {
        it('requires a name with text', () => {
            expect(CommitteeEditOptions.ValidationReason('  ', STANDING, TYPES)).toBe('Committee name is required.');
        });

        it('requires an offered type', () => {
            const offered = CommitteeEditOptions.FilterTypes(TYPES, [STANDING]);
            expect(CommitteeEditOptions.ValidationReason('Board', null, offered)).toBe('Choose a committee type.');
            expect(CommitteeEditOptions.ValidationReason('Board', AD_HOC, offered)).toBe('Choose a committee type.');
            expect(CommitteeEditOptions.ValidationReason('Board', STANDING, offered)).toBeNull();
        });
    });

    describe('CreatesThroughOperation', () => {
        it('creates through the operation only for a new committee of a fixed organization', () => {
            expect(CommitteeEditOptions.CreatesThroughOperation(true, ORG_A)).toBe(true);
            expect(CommitteeEditOptions.CreatesThroughOperation(true, null)).toBe(false);
            expect(CommitteeEditOptions.CreatesThroughOperation(false, ORG_A)).toBe(false);
            expect(CommitteeEditOptions.CreatesThroughOperation(false, null)).toBe(false);
        });
    });

    describe('CanChooseOrganization', () => {
        it('offers the organization on a new committee only: a saved committee keeps the one it was created with', () => {
            expect(CommitteeEditOptions.CanChooseOrganization(true)).toBe(true);
            expect(CommitteeEditOptions.CanChooseOrganization(false)).toBe(false);
        });
    });

    describe('CreateInput', () => {
        it('sends the fixed organization and the form fields, blank optional text as null', () => {
            const input = CommitteeEditOptions.CreateInput(ORG_A, {
                Name: '  Standards Board ',
                TypeID: STANDING,
                Description: '   ',
                MissionStatement: ' Keep standards current. ',
                ParentID: null,
                IsPublic: false,
            });
            expect(input).toEqual({
                OrganizationID: ORG_A,
                Name: '  Standards Board ',
                TypeID: STANDING,
                Description: null,
                MissionStatement: 'Keep standards current.',
                ParentID: null,
                IsPublic: false,
            });
        });

        it('sends an empty name and type as empty text, for the operation to refuse with its sentence', () => {
            const input = CommitteeEditOptions.CreateInput(ORG_B, {
                Name: null,
                TypeID: null,
                Description: null,
                MissionStatement: null,
                ParentID: AD_HOC,
                IsPublic: true,
            });
            expect(input.Name).toBe('');
            expect(input.TypeID).toBe('');
            expect(input.ParentID).toBe(AD_HOC);
            expect(input.IsPublic).toBe(true);
        });
    });
});
