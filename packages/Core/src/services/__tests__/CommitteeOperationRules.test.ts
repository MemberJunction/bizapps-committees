import { describe, expect, it } from 'vitest';
import { CommitteeOperationRules } from '../../operations/CommitteeOperationRules';
import { CommitteesOperation } from '../../operations/CommitteesOperationKeys';
import { CreateCommitteeOperation } from '../../operations/CreateCommitteeOperation';
import { SetCommitteeMemberOperation } from '../../operations/SetCommitteeMemberOperation';

describe('CommitteeOperationRules', () => {
    describe('NameLikePattern', () => {
        it('puts % around and between the normalized words', () => {
            expect(CommitteeOperationRules.NameLikePattern('  Finance \t and   Audit ')).toBe('%Finance%and%Audit%');
        });

        it('escapes LIKE wildcards and the escape character with a backslash', () => {
            expect(CommitteeOperationRules.NameLikePattern('100%_[a]\\b')).toBe('%100\\%\\_\\[a]\\\\b%');
        });

        it('leaves quotes for SQL-string escaping', () => {
            expect(CommitteeOperationRules.NameLikePattern("O'Brien")).toBe("%O'Brien%");
        });

        it('matches every name SameName accepts, as a LIKE would', () => {
            const pattern = CommitteeOperationRules.NameLikePattern('Finance  Audit');
            const regex = new RegExp(`^${pattern.split('%').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'is');
            for (const stored of ['finance audit', ' FINANCE\tAUDIT ', 'Finance   Audit']) {
                expect(CommitteeOperationRules.SameName(stored, 'Finance  Audit')).toBe(true);
                expect(regex.test(stored)).toBe(true);
            }
        });
    });

    describe('refusal sentences', () => {
        it('explains an officer role and a person outside the organization', () => {
            expect(CommitteeOperationRules.OfficerRoleReason).toMatch(/officer role/);
            expect(CommitteeOperationRules.PersonOutsideOrganizationReason).toMatch(/does not belong/);
        });
    });

    describe('names', () => {
        it('normalizes by trimming and collapsing inner whitespace', () => {
            expect(CommitteeOperationRules.NormalizeName('  Finance \t  and   Audit ')).toBe('Finance and Audit');
            expect(CommitteeOperationRules.NormalizeName(null)).toBe('');
        });

        it('refuses an empty name and an over-long one', () => {
            expect(CommitteeOperationRules.NameReason('   ')).toBe(CommitteeOperationRules.NameRequiredReason);
            expect(CommitteeOperationRules.NameReason('x'.repeat(256))).toContain('255');
            expect(CommitteeOperationRules.NameReason('Board')).toBeNull();
        });

        it('treats names that differ only in case and spacing as the same', () => {
            expect(CommitteeOperationRules.SameName('Finance  Committee', ' finance committee')).toBe(true);
            expect(CommitteeOperationRules.NameTaken('FINANCE committee', ['Board', 'Finance Committee'])).toBe(true);
            expect(CommitteeOperationRules.NameTaken('Audit', ['Board', 'Finance Committee'])).toBe(false);
        });

        it('states the duplicate with the normalized name', () => {
            expect(CommitteeOperationRules.DuplicateNameReason('  Board  ')).toBe('A committee named Board already exists for this organization.');
        });
    });

    describe('DefaultTermDates', () => {
        const today = new Date('2026-11-23T18:45:00Z');

        it('starts today (UTC) and is open-ended when the type sets no length', () => {
            const dates = CommitteeOperationRules.DefaultTermDates(today, null);
            expect(CommitteeOperationRules.IsoDay(dates.StartDate)).toBe('2026-11-23');
            expect(dates.EndDate).toBeNull();
            expect(CommitteeOperationRules.DefaultTermDates(today, 0).EndDate).toBeNull();
        });

        it('ends the day before the same date the type length later', () => {
            const dates = CommitteeOperationRules.DefaultTermDates(today, 12);
            expect(CommitteeOperationRules.IsoDay(dates.EndDate!)).toBe('2027-11-22');
            const twoYears = CommitteeOperationRules.DefaultTermDates(new Date('2026-01-01T00:00:00Z'), 24);
            expect(CommitteeOperationRules.IsoDay(twoYears.EndDate!)).toBe('2027-12-31');
        });
    });

    describe('DefaultTermName', () => {
        it('names the term for the years it spans', () => {
            const spanning = CommitteeOperationRules.DefaultTermDates(new Date('2026-11-23T00:00:00Z'), 12);
            expect(CommitteeOperationRules.DefaultTermName(spanning, [])).toBe('2026-2027');
            const oneYear = CommitteeOperationRules.DefaultTermDates(new Date('2026-01-01T00:00:00Z'), 12);
            expect(CommitteeOperationRules.DefaultTermName(oneYear, [])).toBe('2026');
            const open = CommitteeOperationRules.DefaultTermDates(new Date('2026-11-23T00:00:00Z'), null);
            expect(CommitteeOperationRules.DefaultTermName(open, [])).toBe('2026');
        });

        it('adds a number when the committee already has a term of that name', () => {
            const open = CommitteeOperationRules.DefaultTermDates(new Date('2026-11-23T00:00:00Z'), null);
            expect(CommitteeOperationRules.DefaultTermName(open, ['2026'])).toBe('2026 (2)');
            expect(CommitteeOperationRules.DefaultTermName(open, ['2026', '2026 (2)'])).toBe('2026 (3)');
        });
    });
});

describe('Committees operation contracts', () => {
    it('carry the stable keys a client routes by', () => {
        expect(new CreateCommitteeOperation().OperationKey).toBe('Committees.CreateCommittee');
        expect(new SetCommitteeMemberOperation().OperationKey).toBe('Committees.SetCommitteeMember');
        expect(CommitteesOperation.CreateCommittee).toBe('Committees.CreateCommittee');
    });
});
