import { describe, expect, it } from 'vitest';
import {
  firstWeekday, format, fromGregorian, isAfter, isLeap, monthLength, toGregorian, toGregorianString, toPersianDigits,
} from './jalali';

describe('jalali', () => {
  it('converts known dates to Gregorian', () => {
    expect(toGregorian(1379, 3, 1)).toEqual({ y: 2000, m: 5, d: 21 });
    expect(toGregorian(1403, 1, 1)).toEqual({ y: 2024, m: 3, d: 20 });
    expect(toGregorian(1403, 12, 30)).toEqual({ y: 2025, m: 3, d: 20 });
  });

  it('converts known dates from Gregorian', () => {
    expect(fromGregorian(2000, 5, 21)).toEqual({ y: 1379, m: 3, d: 1 });
    expect(fromGregorian(2025, 3, 21)).toEqual({ y: 1404, m: 1, d: 1 });
    expect(fromGregorian(2000, 1, 1)).toEqual({ y: 1378, m: 10, d: 11 });
  });

  it('knows leap years and month lengths', () => {
    for (const y of [1395, 1399, 1403, 1408]) expect(isLeap(y), String(y)).toBe(true);
    for (const y of [1400, 1401, 1402, 1404]) expect(isLeap(y), String(y)).toBe(false);
    expect(monthLength(1403, 1)).toBe(31);
    expect(monthLength(1403, 7)).toBe(30);
    expect(monthLength(1403, 12)).toBe(30);
    expect(monthLength(1404, 12)).toBe(29);
  });

  it('round-trips every day over a century', () => {
    const end = Date.UTC(2030, 0, 1);
    for (let t = Date.UTC(1930, 0, 1); t < end; t += 86400000) {
      const d = new Date(t);
      const g = { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
      const j = fromGregorian(g.y, g.m, g.d);
      expect(toGregorian(j.y, j.m, j.d)).toEqual(g);
    }
  });

  it('formats dates', () => {
    expect(toGregorianString(1379, 3, 1)).toBe('2000-05-21');
    expect(format(1379, 3, 1)).toBe('1379/03/01');
    expect(toPersianDigits('1379/03/01')).toBe('۱۳۷۹/۰۳/۰۱');
  });

  it('starts weeks on Saturday', () => {
    expect(firstWeekday(1403, 1)).toBe(4); // ۱ فروردین ۱۴۰۳ = چهارشنبه
  });

  it('compares dates', () => {
    const t = { y: 1405, m: 9, d: 6 };
    expect(isAfter({ y: 1405, m: 9, d: 7 }, t)).toBe(true);
    expect(isAfter({ y: 1405, m: 9, d: 6 }, t)).toBe(false);
    expect(isAfter({ y: 1404, m: 12, d: 29 }, t)).toBe(false);
  });
});
