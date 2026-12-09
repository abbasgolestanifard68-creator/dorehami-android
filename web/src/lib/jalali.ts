export interface Ymd {
  y: number;
  m: number;
  d: number;
}

export const MONTH_NAMES = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
];

/** تبدیل شمسی به میلادی (همان الگوریتم نسخه‌های اندروید و iOS که با تاریخ‌های مشخص آزموده شده). */
export function toGregorian(jy: number, jm: number, jd: number): Ymd {
  const y = jy + 1595;
  let days = -355668 + 365 * y;
  days += Math.trunc(y / 33) * 8;
  days += Math.trunc(((y % 33) + 3) / 4);
  days += jd;
  days += jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186;
  let gy = 400 * Math.trunc(days / 146097);
  days %= 146097;
  if (days > 36524) {
    days -= 1;
    gy += 100 * Math.trunc(days / 36524);
    days %= 36524;
    if (days >= 365) days += 1;
  }
  gy += 4 * Math.trunc(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.trunc((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const leap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
  const sal = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  while (gm < 13) {
    const v = sal[gm];
    if (gd <= v) break;
    gd -= v;
    gm += 1;
  }
  return { y: gy, m: gm, d: gd };
}

export function fromGregorian(gy: number, gm: number, gd: number): Ymd {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days = 355666 + 365 * gy;
  days += Math.trunc((gy2 + 3) / 4);
  days -= Math.trunc((gy2 + 99) / 100);
  days += Math.trunc((gy2 + 399) / 400);
  days += gd + gdm[gm - 1];
  let jy = -1595 + 33 * Math.trunc(days / 12053);
  days %= 12053;
  jy += 4 * Math.trunc(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.trunc((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let jm: number;
  let jd: number;
  if (days < 186) {
    jm = 1 + Math.trunc(days / 31);
    jd = 1 + (days % 31);
  } else {
    jm = 7 + Math.trunc((days - 186) / 30);
    jd = 1 + ((days - 186) % 30);
  }
  return { y: jy, m: jm, d: jd };
}

/** سال کبیسه یعنی ۳۰ اسفند وجود دارد: تبدیل رفت‌وبرگشتی همان تاریخ را برمی‌گرداند. */
export function isLeap(jy: number): boolean {
  const g = toGregorian(jy, 12, 30);
  const j = fromGregorian(g.y, g.m, g.d);
  return j.y === jy && j.m === 12 && j.d === 30;
}

export function monthLength(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isLeap(jy) ? 30 : 29;
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

/** برای ارسال به سرور: میلادی YYYY-MM-DD با ارقام انگلیسی. */
export function toGregorianString(jy: number, jm: number, jd: number): string {
  const g = toGregorian(jy, jm, jd);
  return `${pad(g.y, 4)}-${pad(g.m, 2)}-${pad(g.d, 2)}`;
}

export function today(now: Date = new Date()): Ymd {
  return fromGregorian(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** روز هفتهٔ اولین روز ماه؛ 0 = شنبه ... 6 = جمعه. */
export function firstWeekday(jy: number, jm: number): number {
  const g = toGregorian(jy, jm, 1);
  const sundayBased = new Date(Date.UTC(g.y, g.m - 1, g.d)).getUTCDay(); // 0 = یکشنبه
  return (sundayBased + 1) % 7;
}

export function isAfter(a: Ymd, b: Ymd): boolean {
  if (a.y !== b.y) return a.y > b.y;
  if (a.m !== b.m) return a.m > b.m;
  return a.d > b.d;
}

export function format(jy: number, jm: number, jd: number): string {
  return `${pad(jy, 4)}/${pad(jm, 2)}/${pad(jd, 2)}`;
}

export function toPersianDigits(s: string): string {
  return s.replace(/[0-9]/g, (c) => String.fromCharCode(0x06f0 + (c.charCodeAt(0) - 0x30)));
}
