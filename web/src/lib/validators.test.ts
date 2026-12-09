import { describe, expect, it } from 'vitest';
import {
  checkPassword, isAtLeastAge, isStrongPassword, isValidInstagram, isValidInstallationId, isValidUsername, normalizeDigits, parseIsoDate,
} from './validators';

describe('validators', () => {
  it('normalizes Persian and Arabic digits', () => {
    expect(normalizeDigits('۰۹۱۲۳')).toBe('09123');
    expect(normalizeDigits('٠٩١٢٣')).toBe('09123');
  });

  it('validates usernames like the backend DTO', () => {
    expect(isValidUsername('dorehami_user')).toBe(true);
    expect(isValidUsername('ab')).toBe(false);
    expect(isValidUsername('a'.repeat(31))).toBe(false);
    expect(isValidUsername('ali.reza')).toBe(false);
    expect(isValidUsername('علیعلیعلی')).toBe(false);
  });

  it('validates instagram ids and installation ids', () => {
    expect(isValidInstagram('dorehami.app_1')).toBe(true);
    expect(isValidInstagram('bad id')).toBe(false);
    expect(isValidInstallationId('2f0f8b25-2c7d-4c7f-9f2d-2f7e4c9f8c1a')).toBe(true);
    expect(isValidInstallationId('short')).toBe(false);
  });

  it('enforces 12+ characters and all four classes', () => {
    expect(isStrongPassword('Abcdefghij1!')).toBe(true);
    expect(isStrongPassword('Abcdefg1!')).toBe(false); // too short
    expect(isStrongPassword('abcdefghij1!')).toBe(false); // no uppercase
    expect(isStrongPassword('ABCDEFGHIJ1!')).toBe(false); // no lowercase
    expect(isStrongPassword('Abcdefghijk!')).toBe(false); // no digit
    expect(isStrongPassword('Abcdefghijk1')).toBe(false); // no symbol
    expect(isStrongPassword('Abcdefghij۱1!')).toBe(true); // Persian digit is allowed but ASCII digit is present
    expect(isStrongPassword('Abcdefghij۱!!')).toBe(false); // Persian digit is not an ASCII digit
    expect(isStrongPassword('A'.repeat(129) + 'a1!')).toBe(false); // too long
    expect(checkPassword('abc').hasLower).toBe(true);
  });

  it('parses ISO dates', () => {
    const now = new Date(Date.UTC(2026, 11, 7));
    expect(parseIsoDate('2000-05-21', now)).toBe('2000-05-21');
    expect(parseIsoDate('2000-02-30', now)).toBeNull();
    expect(parseIsoDate('2999-01-01', now)).toBeNull();
    expect(parseIsoDate('abc', now)).toBeNull();
  });

  it('checks the 18+ boundary', () => {
    const now = new Date(2026, 11, 7); // local time, 2026-12-07
    expect(isAtLeastAge('2008-12-07', 18, now)).toBe(true);
    expect(isAtLeastAge('2008-12-08', 18, now)).toBe(false);
    expect(isAtLeastAge('garbage', 18, now)).toBe(false);
  });
});
