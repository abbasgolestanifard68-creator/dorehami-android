import { TERMS_VERSION } from './validators';

export const API_BASE: string = (import.meta.env.VITE_API_BASE as string | undefined) ?? 'https://api.dorehami405.ir/v1';

export class ApiException extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'ApiException';
    this.code = code;
    this.status = status;
  }
}

/** تبدیل کد خطای سرور به متن فارسی. کدهای ناشناخته از پیام خود سرور استفاده می‌کنند. */
export function errorMessage(code: string, status: number, serverMessage: string): string {
  switch (code.toUpperCase()) {
    case 'VALIDATION_ERROR':
      return 'اطلاعات واردشده را بررسی کنید.';
    case 'USERNAME_TAKEN':
      return 'این نام کاربری قبلاً گرفته شده است.';
    case 'INSTAGRAM_TAKEN':
      return 'این آیدی اینستاگرام قبلاً استفاده شده است.';
    case 'AGE_RESTRICTED':
      return 'ثبت‌نام فقط برای افراد ۱۸ سال به بالا امکان‌پذیر است.';
    case 'INVALID_CREDENTIALS':
      return 'نام کاربری یا رمز عبور اشتباه است.';
    case 'ACCOUNT_LOCKED':
      return 'حساب شما موقتاً قفل شده است؛ بعداً دوباره تلاش کنید.';
    case 'SESSION_ALREADY_ACTIVE':
      return 'نشست فعال دیگری وجود دارد؛ ابتدا از دستگاه دیگر خارج شوید.';
    default:
      if (status === 429) return 'تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید.';
      if (status === 503) return 'سرویس موقتاً در دسترس نیست؛ کمی بعد دوباره تلاش کنید.';
      return serverMessage.trim() ? serverMessage : 'خطایی رخ داد؛ دوباره تلاش کنید.';
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  token?: string;
}

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;

  let res: Response;
  try {
    res = await fetch(API_BASE + path, {
      method: opts.method ?? 'POST',
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch {
    throw new ApiException('network', 'اتصال به سرور برقرار نشد.', 0);
  }

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = {};
  }

  if (!res.ok) {
    // هم‌شکل {"code","message"} (قرارداد فعلی) و {"error":{"code","message"}}
    const nested = (json.error ?? null) as { code?: unknown; message?: unknown } | null;
    const code = String(nested?.code ?? json.code ?? 'error');
    const message = String(nested?.message ?? json.message ?? '');
    throw new ApiException(code, errorMessage(code, res.status, message), res.status);
  }
  return json as T;
}

export interface RegisterInput {
  firstName: string;
  lastName: string;
  username: string;
  password: string;
  /** میلادی YYYY-MM-DD */
  dateOfBirth: string;
  installationId: string;
  gender?: 'male' | 'female';
  instagramId?: string;
}

export function register(input: RegisterInput): Promise<{ status: string; userId: string }> {
  return request('/auth/register', { body: { ...input, termsAccepted: true, termsVersion: TERMS_VERSION } });
}

export interface LoginResponse {
  status: string;
  username: string;
  firstName: string;
  lastName: string;
  sessionId: string;
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  accessExpiresAt: string;
  refreshExpiresAt: string;
}

export function login(username: string, password: string, installationId: string): Promise<LoginResponse> {
  return request('/auth/username/login', { body: { username, password, installationId } });
}

export function refreshSession(refreshToken: string): Promise<Partial<LoginResponse>> {
  return request('/auth/session/refresh', { body: { refreshToken } });
}

export function logout(accessToken: string): Promise<unknown> {
  return request('/auth/session/logout', { token: accessToken });
}
