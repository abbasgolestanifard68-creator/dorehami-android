/** اعتبارسنجی ورودی‌های فرم — مطابق DTO ثبت‌نام بک‌اند (سرور همه را دوباره بررسی می‌کند). */

export const TERMS_VERSION = '1.0';

export function normalizeDigits(s: string): string {
  return s
    .replace(/[\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660));
}

export function isValidUsername(u: string): boolean {
  return /^[A-Za-z0-9_]{3,30}$/.test(u);
}

export function isValidInstagram(u: string): boolean {
  return /^[A-Za-z0-9._]{1,30}$/.test(u);
}

export function isValidInstallationId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{8,64}$/.test(id);
}

export interface PasswordCheck {
  longEnough: boolean;
  hasLower: boolean;
  hasUpper: boolean;
  hasDigit: boolean;
  hasSymbol: boolean;
  ok: boolean;
}

/** حداقل ۱۲ نویسه (قانون سرور) و از هر کلاس ASCII یکی: کوچک، بزرگ، عدد، علامت (خواسته مالک). */
export function checkPassword(p: string): PasswordCheck {
  const codes = Array.from(p, (ch) => ch.codePointAt(0) as number);
  const any = (f: (c: number) => boolean): boolean => codes.some(f);
  const longEnough = p.length >= 12 && p.length <= 128;
  const hasLower = any((c) => c >= 97 && c <= 122);
  const hasUpper = any((c) => c >= 65 && c <= 90);
  const hasDigit = any((c) => c >= 48 && c <= 57);
  const hasSymbol = any((c) => (c >= 33 && c <= 47) || (c >= 58 && c <= 64) || (c >= 91 && c <= 96) || (c >= 123 && c <= 126));
  return { longEnough, hasLower, hasUpper, hasDigit, hasSymbol, ok: longEnough && hasLower && hasUpper && hasDigit && hasSymbol };
}

export function isStrongPassword(p: string): boolean {
  return checkPassword(p).ok;
}

/** تاریخ میلادی YYYY-MM-DD معتبر و نه در آینده؛ در غیر این صورت null. */
export function parseIsoDate(iso: string, now: Date = new Date()): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1900) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  if (dt.getTime() > now.getTime()) return null;
  return iso;
}

/** فقط برای تجربه کاربر؛ سرور شرط ۱۸ سال را با تقویم تهران اعمال می‌کند. */
export function isAtLeastAge(iso: string, minAge: number, now: Date = new Date()): boolean {
  const parsed = parseIsoDate(iso, now);
  if (!parsed) return false;
  const [y, mo, d] = parsed.split('-').map(Number);
  let age = now.getFullYear() - y;
  const nm = now.getMonth() + 1;
  if (nm < mo || (nm === mo && now.getDate() < d)) age -= 1;
  return age >= minAge;
}
