import { describe, expect, it } from 'vitest';
import { checkPassword, isValidUsername, normalizeDigits, normalizeInstagram, normalizePhone, parseBirthDate } from '../src/validators';

describe('validators', () => {
  it('normalizes Persian and Arabic digits', () => {
    expect(normalizeDigits('۰۹۱۲۳۴۵۶۷۸۹')).toBe('09123456789');
    expect(normalizeDigits('٠٩١٢٣٤٥٦٧٨٩')).toBe('09123456789');
  });

  it('accepts common phone formats', () => {
    for (const p of ['09123456789', '+989123456789', '00989123456789', '9123456789', '۰۹۱۲ ۳۴۵ ۶۷۸۹', '0912-345-6789']) {
      expect(normalizePhone(p), p).toBe('09123456789');
    }
  });

  it('rejects invalid phones', () => {
    expect(normalizePhone('12345')).toBeNull();
    expect(normalizePhone('08123456789')).toBeNull();
    expect(normalizePhone('abc')).toBeNull();
  });

  it('enforces the password rule', () => {
    expect(checkPassword('Abcdef1!').ok).toBe(true);
    expect(checkPassword('dorehami_Ok9').ok).toBe(true);
    expect(checkPassword('abcdefg1!').ok).toBe(false); // no uppercase
    expect(checkPassword('ABCDEFG1!').ok).toBe(false); // no lowercase
    expect(checkPassword('Abcdefgh!').ok).toBe(false); // no digit
    expect(checkPassword('Abcdefg12').ok).toBe(false); // no symbol
    expect(checkPassword('Ab1!').ok).toBe(false); // too short
    expect(checkPassword('Abcdef۱!').ok).toBe(false); // Persian digit is not an ASCII digit
    expect(checkPassword('Abcdef1 ').ok).toBe(false); // a space is not a symbol
  });

  it('validates usernames', () => {
    expect(isValidUsername('ali_123')).toBe(true);
    expect(isValidUsername('ab')).toBe(false);
    expect(isValidUsername('1ali')).toBe(false);
    expect(isValidUsername('ali-reza')).toBe(false);
    expect(isValidUsername('a'.repeat(21))).toBe(false);
  });

  it('normalizes instagram ids', () => {
    expect(normalizeInstagram('@dorehami.app')).toBe('dorehami.app');
    expect(normalizeInstagram('bad id')).toBeNull();
  });

  it('checks birth date format, future dates and minimum age', () => {
    const now = new Date(Date.UTC(2026, 10, 29)); // 2026-11-29
    expect(parseBirthDate('2000-05-21', now, 18)).toBe('2000-05-21');
    expect(parseBirthDate('۲۰۰۰/۰۵/۲۱', now, 18)).toBe('2000-05-21');
    expect(parseBirthDate('2008-11-30', now, 18)).toBeNull(); // 17 years old
    expect(parseBirthDate('2008-11-29', now, 18)).toBe('2008-11-29'); // exactly 18 today
    expect(parseBirthDate('2999-01-01', now, 18)).toBeNull();
    expect(parseBirthDate('2000-02-30', now, 18)).toBeNull();
    expect(parseBirthDate('abc', now, 18)).toBeNull();
  });
});
