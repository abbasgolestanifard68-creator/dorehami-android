# Dorehami Backend - NestJS modular-monolith foundation

این پوشه پایه Backend مصوب پروژه دورهمی است و از prototype قدیمی Fastify مستقل نگه داشته شده است.

## فناوری
- NestJS 12 و TypeScript
- PostgreSQL 16 و pg
- Swagger/OpenAPI
- DTO validation، Helmet، CORS allowlist و request ID
- Rate limit اولیه با Nest Throttler
- Migration runner مستقل

## راه‌اندازی محلی
1. Node.js 22.12+ (پیشنهاد: Node 24) و PostgreSQL 16 نصب کن.
2. در پوشه backend فایل .env.example را به .env کپی و DATABASE_URL را تنظیم کن.
3. npm ci
4. npm run migrate
5. npm run dev

## ماژول‌ها و مسیرهای موجود در main
- Health: `GET /v1/health/live` و `GET /v1/health/ready`
- Swagger UI: `GET /v1/docs`
- App version: `GET /v1/app/version-policy?platform=android&version=0.7.0`
- Auth: `POST /v1/auth/register`، `POST /v1/auth/username/login`، مسیرهای device-credentials و device-login، `POST /v1/auth/session/refresh` و `POST /v1/auth/session/logout`
- Friends: مسیرهای `/v1/friends/*` و `/v1/users/*/block`
- OTP: مسیرهای legacy `/v1/auth/otp/request` و `/v1/auth/otp/verify` با پاسخ 503؛ این مسیرها بخشی از ثبت‌نام جاری نیستند.

ماژول‌های conversation/message، media/story, calls, maps, moderation/report evidence, payments/subscriptions و owner/admin panel در backend main وجود ندارند؛ UI و اسناد طراحی آن‌ها نباید به‌عنوان endpoint عملیاتی تلقی شوند.

## مرزهای عملیاتی
OTP request/verify عمداً با 503 پاسخ می‌دهند. کد OTP ارسال نمی‌شود، challenge در DB ایجاد نمی‌شود، حساب یا نشست ساخته نمی‌شود و هیچ توکنی صادر نمی‌شود. ثبت‌نام جاری با نام کاربری/رمز عبور و بررسی ۱۸+ سمت سرور انجام می‌شود و به شماره تلفن وابسته نیست.

مهاجرت دیتابیس به‌صورت خودکار هنگام startup اجرا نمی‌شود. Migration runner دارای جدول ثبت migration و اجرای transactional است. هرگز روی production بدون backup، review و تأیید مالک اجرا نکن.

## امنیت و محدودیت
- CORS فقط originهای صریح موجود در CORS_ORIGINS را می‌پذیرد؛ مقدار خالی یعنی هیچ browser origin مجاز نیست.
- خطاها در envelope استاندارد با requestId برمی‌گردند؛ خطاهای داخلی جزئیات را افشا نمی‌کنند.
- در development/test می‌توان از حافظه استفاده کرد؛ Production فقط با `RATE_LIMIT_STORAGE=redis` و `REDIS_URL` معتبر راه‌اندازی می‌شود. Redis storage از Lua برای افزایش اتمیک شمارنده استفاده می‌کند و در خطای Redis fail-closed است.
- TRUST_PROXY فقط وقتی true شود که سرویس پشت یک reverse proxy شناخته‌شده باشد؛ تنظیم فعلی یک hop را trusted می‌داند تا rate limit بر اساس IP کاربر محاسبه شود.
- IP سیگنال ریسک و audit است، نه شناسه ثابت کاربر.
- secrets در Git قرار نمی‌گیرند.
- ثبت‌نام نام کاربری، بررسی سن ۱۸+، Argon2id، lockout، یک نشست فعال، refresh rotation و device credentials در سرویس‌های runtime پیاده‌سازی شده‌اند؛ تست‌ها و CI را ببینید. phone columns فقط برای سازگاری حساب‌های قدیمی nullable باقی مانده‌اند.

## تست و build
npm ci
npm run migrate
npm test
npm run typecheck
npm run build

CI فایل package-lock.json را تولید می‌کند، با npm ci آن را راستی‌آزمایی می‌کند و فقط روی همین شاخه توسعه به مخزن commit می‌کند. این رفتار به main دسترسی یا تغییر نمی‌دهد.
