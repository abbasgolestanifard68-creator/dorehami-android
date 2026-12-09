import { describe, expect, it } from 'vitest';
import { errorMessage } from './api';

describe('errorMessage', () => {
  it('translates known codes case-insensitively', () => {
    expect(errorMessage('username_taken', 409, 'x')).toBe('این نام کاربری قبلاً گرفته شده است.');
    expect(errorMessage('AGE_RESTRICTED', 403, '')).toBe('ثبت‌نام فقط برای افراد ۱۸ سال به بالا امکان‌پذیر است.');
  });

  it('falls back by status, then server message, then a default', () => {
    expect(errorMessage('whatever', 429, 'x')).toContain('تعداد درخواست');
    expect(errorMessage('whatever', 503, '')).toContain('سرویس موقتاً');
    expect(errorMessage('whatever', 400, 'پیام سرور')).toBe('پیام سرور');
    expect(errorMessage('whatever', 400, '  ')).toBe('خطایی رخ داد؛ دوباره تلاش کنید.');
  });
});
