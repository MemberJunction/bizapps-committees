import { describe, it, expect } from 'vitest';
import { BaseEntity } from '@memberjunction/core';
import { MJGlobal } from '@memberjunction/global';
import {
    CommitteeEntityCustom,
    MembershipEntityCustom,
    MinuteEntityCustom,
    TermEntityCustom,
} from '@mj-biz-apps/committees-entities';

/**
 * The class factory hands out entity classes by the entity's full name ("Committees: Memberships"), which is
 * what `Metadata.GetEntityObject` asks for. A subclass registered under the bare table name ('Memberships') is
 * never found, so its validation rules never run. These tests pin the keys the custom classes register under.
 */
describe('custom entity registrations', () => {
    it('Committees: Committees resolves to the custom IsA committee class', () => {
        const registration = MJGlobal.Instance.ClassFactory.GetRegistration(BaseEntity, 'Committees: Committees');
        expect(registration?.SubClass).toBe(CommitteeEntityCustom);
    });

    it('Committees: Terms resolves to the custom IsA term class', () => {
        const registration = MJGlobal.Instance.ClassFactory.GetRegistration(BaseEntity, 'Committees: Terms');
        expect(registration?.SubClass).toBe(TermEntityCustom);
    });

    it('Committees: Memberships resolves to the custom membership class', () => {
        const registration = MJGlobal.Instance.ClassFactory.GetRegistration(BaseEntity, 'Committees: Memberships');
        expect(registration?.SubClass).toBe(MembershipEntityCustom);
    });

    it('Committees: Minutes resolves to the custom minute class', () => {
        const registration = MJGlobal.Instance.ClassFactory.GetRegistration(BaseEntity, 'Committees: Minutes');
        expect(registration?.SubClass).toBe(MinuteEntityCustom);
    });

    it('dropped legacy Committees: Meetings is not registered', () => {
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseEntity, 'Committees: Meetings')).toBeNull();
    });

    it('the bare table names are not registration keys', () => {
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseEntity, 'Committees')?.SubClass).not.toBe(CommitteeEntityCustom);
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseEntity, 'Terms')?.SubClass).not.toBe(TermEntityCustom);
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseEntity, 'Memberships')?.SubClass).not.toBe(MembershipEntityCustom);
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseEntity, 'Minutes')?.SubClass).not.toBe(MinuteEntityCustom);
    });
});
