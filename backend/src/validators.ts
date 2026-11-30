/** Input validation and normalization. Same rules as the mobile apps; the server never trusts the client. */

export function normalizeDigits(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0) as number;
    if (c >= 0x06f0 && c <= 0x06f9) out += String(c - 0x06f0);
    else if (c >= 0x0660 && c <= 0x0669) out += String(c - 0x0660);
    else out += ch;
  }
  return out.trim();
}

/** Iranian mobile number as 09123456789, or null. */
export function normalizePhone(raw: string): string | null {
  const d = normalizeDigits(raw).replace(/[\s-]/g, '');
  let p: string;
  if (d.startsWith('+98')) p = '0' + d.slice(3);
  else if (d.startsWith('0098')) p = '0' + d.slice(4);
  else if (d.startsWith('98') && d.length === 12) p = '0' + d.slice(2);
  else if (d.length === 10 && d.startsWith('9')) p = '0' + d;
  else p = d;
  return /^09[0-9]{9}$/.test(p) ? p : null;
}

export interface PasswordCheck {
  longEnough: boolean;
  hasLower: boolean;
  hasUpper: boolean;
  hasDigit: boolean;
  hasSymbol: boolean;
  ok: boolean;
}

/** 8+ characters with an ASCII lowercase letter, uppercase letter, digit and symbol. */
export function checkPassword(p: string): PasswordCheck {
  const codes = Array.from(p, (ch) => ch.codePointAt(0) as number);
  const any = (f: (c: number) => boolean): boolean => codes.some(f);
  const longEnough = p.length >= 8;
  const hasLower = any((c) => c >= 97 && c <= 122);
  const hasUpper = any((c) => c >= 65 && c <= 90);
  const hasDigit = any((c) => c >= 48 && c <= 57);
  const hasSymbol = any((c) => (c >= 33 && c <= 47) || (c >= 58 && c <= 64) || (c >= 91 && c <= 96) || (c >= 123 && c <= 126));
  return { longEnough, hasLower, hasUpper, hasDigit, hasSymbol, ok: longEnough && hasLower && hasUpper && hasDigit && hasSymbol };
}

export function isValidUsername(u: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_]{2,19}$/.test(u);
}

/** Instagram id without the leading @, or null if invalid. */
export function normalizeInstagram(raw: string): string | null {
  const s = raw.trim().replace(/^@/, '');
  return /^[A-Za-z0-9._]{1,30}$/.test(s) ? s : null;
}

/** Gregorian YYYY-MM-DD, not in the future, and at least minAge years old; otherwise null. */
export function parseBirthDate(raw: string, now: Date, minAge: number): string | null {
  const s = normalizeDigits(raw).replace(/\//g, '-');
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1900) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  if (dt.getTime() > now.getTime()) return null;
  let age = now.getUTCFullYear() - y;
  const nowMonth = now.getUTCMonth() + 1;
  if (nowMonth < mo || (nowMonth === mo && now.getUTCDate() < d)) age--;
  return age >= minAge ? s : null;
}
