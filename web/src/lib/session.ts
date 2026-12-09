export interface Session {
  accessToken: string;
  refreshToken: string;
  username: string;
  firstName: string;
  lastName: string;
}

const KEY = 'dorehami_session';
const INSTALLATION_KEY = 'dorehami_installation_id';

/**
 * نشست فعلاً در sessionStorage (با بستن تب پاک می‌شود). این در برابر XSS کاملاً امن نیست —
 * راه‌حل نهایی: کوکی httpOnly برای توکن تمدید (نیاز به تغییر بک‌اند، مرحله W5 در docs/WEB_IOS_PLAN_FA.md).
 */
export function saveSession(s: Session): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ذخیره‌سازی در دسترس نیست */
  }
}

export function loadSession(): Session | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<Session>;
    if (p.accessToken && p.refreshToken && p.username) {
      return {
        accessToken: p.accessToken,
        refreshToken: p.refreshToken,
        username: p.username,
        firstName: p.firstName ?? '',
        lastName: p.lastName ?? '',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function clearSession(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* نادیده */
  }
}

/** شناسهٔ تصادفی این مرورگر (الگوی مورد قبول بک‌اند: [a-zA-Z0-9_-]{8,64}). */
export function installationId(): string {
  try {
    const existing = localStorage.getItem(INSTALLATION_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) return existing;
    const id = crypto.randomUUID();
    localStorage.setItem(INSTALLATION_KEY, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}
