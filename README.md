# دورهمی | Dorehami

اپلیکیشن اندرویدی دورهمی با Kotlin و Jetpack Compose و بک‌اند NestJS.

> **وضعیت انتشار:** پروژه در مرحله توسعه و آزمون است؛ هنوز محیط Staging یا Production عملیاتی و تأییدشده ندارد. APKهای CI از نوع Debug هستند و نسخه انتشار عمومی محسوب نمی‌شوند.

## فناوری‌ها

### Android
- Kotlin و Jetpack Compose / Material 3
- حداقل Android API 26؛ Compile/Target SDK 35
- JDK 17 و Gradle 8.10.2 در CI
- نگهداری امن اطلاعات نشست با Android Keystore

### Backend
- NestJS و TypeScript
- PostgreSQL
- Redis برای محدودسازی نرخ توزیع‌شده
- Migrationهای نسخه‌بندی‌شده در `backend/database/migrations/`

## معماری احراز هویت مصوب

- ثبت‌نام و ورود اصلی با نام کاربری یکتا و رمز عبور
- تاریخ تولد فقط برای بررسی سمت سرور شرط سنی ۱۸ سال
- هش رمز عبور با Argon2id
- ورود بیومتریک اختیاری با AndroidX BiometricPrompt و کلید P-256 در Android Keystore
- کلید خصوصی دستگاه غیرقابل‌استخراج و به‌ازای هر نام کاربری مستقل است؛ داده خام اثر انگشت/چهره ذخیره یا ارسال نمی‌شود
- یک نشست فعال برای هر حساب، چرخش Refresh Token و ابطال نشست
- مسیرهای قدیمی OTP صرفاً برای سازگاری تاریخی باقی مانده‌اند و سرویس ارسال/تأیید کد در این محیط پیکربندی نشده است؛ OTP الزام ثبت‌نام جدید نیست.

جزئیات: [سند معماری احراز هویت](docs/AUTH_USERNAME_PASSWORD_DEVICE_SESSION_DESIGN.md)

## وضعیت قابلیت‌ها

> درخت فعلی `backend/src/modules` در main شامل health، app-version، auth، database و friends است. وجود قرارداد، UI یا شاخه توسعه به معنی وجود endpoint عملیاتی در main نیست.

| قابلیت | وضعیت فعلی |
|---|---|
| بک‌اند پایه و احراز هویت | در main؛ CI بک‌اند و تست مهاجرت موفق |
| رابط ثبت‌نام و ورود اندروید | در main؛ نام کاربری/رمز عبور، بیومتریک اختیاری و بدون الزام تلفن/OTP |
| API دوستان و حریم خصوصی | در main؛ تست‌های واحد و PostgreSQL concurrency موفق |
| رابط اندروید دوستان | در main؛ API دوستان تا آماده‌شدن Staging غیرفعال است |
| گفت‌وگو و پیام متنی | رابط و API client اندروید موجود؛ ماژول conversation در بک‌اند main وجود ندارد و کلاینت Fake پیش‌فرض است |
| پیام‌رسانی بلادرنگ، رسید تحویل/خواندن | پیاده‌سازی نشده؛ نیازمند backend، realtime transport و E2E |
| استوری، نقشه، تماس صوتی/تصویری و اشتراک | UI placeholder و اسناد طراحی؛ ماژول عملیاتی backend در main وجود ندارد |
| ذخیره‌سازی خصوصی رسانه و اسکن بدافزار | اسناد طراحی موجود؛ ماژول upload/scan و اتصال Object Storage در backend main وجود ندارد |
| پنل مالک و مدیریت کامل | پنل عملیاتی در main موجود نیست؛ نیازمند پیاده‌سازی و آزمون مستقل |

## ساخت و آزمون اندروید

نیازمندی‌ها: Android SDK، JDK 17 و Gradle 8.10.2.

```bash
gradle :app:testDebugUnitTest --no-daemon
gradle :app:assembleDebug --no-daemon
```

خروجی Debug در مسیر زیر قرار می‌گیرد:

```text
app/build/outputs/apk/debug/
```

GitHub Actions تست‌های واحد و ساخت APK را اجرا می‌کند. Artifact خروجی، Debug و صرفاً برای آزمون است.

## ساخت و آزمون بک‌اند

نیازمندی‌ها: Node.js 24، PostgreSQL 16 و Redis 7 برای آزمون CI.

```bash
cd backend
npm ci
npm run typecheck
npm test
npm run build
```

اجرای Migration فقط روی دیتابیس توسعه/آزمایشی ایزوله مجاز است:

```bash
npm run migrate
```

Migrationها باید از دیتابیس خالی و با اجرای مجدد برای بررسی idempotency آزمایش شوند. هیچ Migration روی دیتابیس زنده اجرا نشده است.

## اصول امنیت و انتشار

- هیچ Secret، کلید امضا یا رمز عملیاتی در Git قرار نگیرد.
- محیط‌های Development، Staging و Production باید جدا باشند.
- اتصال کلاینت به API فقط پس از تأیید HTTPS، قرارداد API و آزمون E2E فعال شود.
- Feature Flagهای چت و دوستان تا تکمیل Staging خاموش/روی حالت آزمایشی باقی می‌مانند.
- کلید امضای Release خارج از مخزن و در محل امن نگهداری شود.
- ادغام کد به main به معنی استقرار Production یا آماده‌بودن انتشار نیست.
- خرید، پرداخت، provision زیرساخت و استقرار Production نیازمند تأیید مالک است.

## مستندات

- [نقشه راه](docs/ROADMAP.md)
- [قرارداد API](docs/API_CONTRACT.md)
- [معماری احراز هویت](docs/AUTH_USERNAME_PASSWORD_DEVICE_SESSION_DESIGN.md)
- [طراحی API دوستان](docs/FRIENDSHIP_API_DESIGN_FA.md)
- [برنامه آزمون E2E دوستان در Staging](docs/FRIENDS_E2E_STAGING_TEST_PLAN_FA.md)
- [بازبینی امنیت](docs/SECURITY_REVIEW.md)
- [قوانین و مقررات نسخه ۱.۰ (پیش‌نویس نیازمند بازبینی حقوقی)](docs/TERMS_OF_SERVICE_FA.md)
