# قرارداد API دورهمی — نسخه 1

> **وضعیت جاری (۱۴۰۵/۰۹/۱۴):** قرارداد احراز هویت فعال بر پایه نام کاربری یکتا + رمز عبور و ورود بیومتریک دستگاه است. شماره تلفن و OTP شرط ثبت‌نام یا ورود نیستند. مسیرهای OTP فعلاً پاسخ 503 می‌دهند و مسیرهای قدیمی `/auth/password/setup` و `/auth/password/login` با HTTP 410 غیرفعال شده‌اند. بخش‌های OTP و تلفنی پایین‌تر فقط تاریخچه/نیازمندی قدیمی‌اند و مبنای توسعه جدید نیستند.
>
> وضعیت اجرایی و اولویت‌های فنی در [برنامه آمادگی فنی](TECHNICAL_READINESS_PLAN_FA.md) ثبت شده است.

Base URL: `{API_BASE}/v1`

## مسیرهای احراز هویت فعال در کد

- `POST /auth/register`: ثبت‌نام با `username`، `password`، `dateOfBirth`، `termsAccepted=true`، `termsVersion="1.0"` و `installationId`. سن ۱۸+ و پذیرش قوانین سمت سرور بررسی می‌شوند؛ شماره تلفن لازم نیست.
- `POST /auth/username/login`: ورود با نام کاربری و رمز عبور.
- `POST /auth/device-credentials/challenge` و `/register`: ثبت کلید عمومی دستگاه پس از ورود رمز و اثبات مالکیت کلید.
- `POST /auth/device-login/challenge` و `/verify`: ورود با امضای چالش توسط کلید خصوصی محافظت‌شده در Android Keystore و احراز زیست‌سنجی محلی.
- `POST /auth/device-credentials/revoke`: لغو اعتبارنامه بیومتریک نصب جاری.
- `POST /auth/session/refresh`: چرخش refresh token.
- `POST /auth/session/logout`: لغو نشست جاری با Bearer access token.
- `POST /auth/otp/request` و `/verify`: فعلاً HTTP 503؛ سرویس OTP پیکربندی نشده و این مسیرها نشست ایجاد نمی‌کنند.
- `POST /auth/password/setup` و `/password/login`: مسیرهای قدیمی مبتنی بر تلفن، HTTP 410 و غیرفعال.

## اصول عمومی

- Transport فقط HTTPS؛ JSON با UTF-8.
- احراز هویت مسیرهای محافظت‌شده: `Authorization: Bearer <accessToken>`.
- پاسخ خطا:
  ```json
  {
    "error": {
      "code": "VALIDATION_ERROR",
      "message": "اطلاعات ارسالی معتبر نیست.",
      "requestId": "req_..."
    }
  }
  ```
- تاریخ‌ها در API به ISO-8601 UTC؛ تاریخ تولد به صورت `YYYY-MM-DD`.
- شناسه‌های منابع opaque و غیرقابل حدس باشند.
- endpointهای حساس rate limit داشته باشند؛ پاسخ‌ها نباید وجود/عدم وجود حساب را برای مهاجم افشا کنند.
- همه endpointها باید OpenAPI داشته باشند و schema درخواست/پاسخ در تست قرارداد بررسی شود.

## 1) احراز هویت OTP (تاریخی و غیرفعال — برای توسعه جدید استفاده نشود)

### 1.1 درخواست کد

`POST /auth/otp/request`

درخواست:
```json
{
  "phone": "+989123456789",
  "intent": "sign_in",
  "app": {
    "version": "0.1.0",
    "platform": "android"
  }
}
```

- `intent`: یکی از `sign_in` یا `sign_up`.
- پاسخ موفق:
```json
{
  "challengeId": "opaque_challenge_id",
  "expiresInSeconds": 180,
  "resendAfterSeconds": 60,
  "message": "اگر امکان ارسال کد وجود داشته باشد، کد ارسال می‌شود."
}
```
- پاسخ برای شماره ثبت‌شده/ثبت‌نشده تا جای ممکن یکسان باشد تا account enumeration رخ ندهد.
- OTP فقط یک‌بارمصرف، کوتاه‌عمر، با محدودیت تلاش و resend است. کد OTP هرگز در log، analytics یا پاسخ API ثبت/بازگردانده نشود.
- کانال ارسال پشت abstraction provider باشد؛ انتخاب SMS/Bale یا provider دیگر نیازمند تصمیم و اتصال واقعی سرویس است و در این قرارداد به ارائه‌دهنده خاصی وابسته نیست.

### 1.2 تأیید کد و ایجاد نشست

`POST /auth/otp/verify`

درخواست:
```json
{
  "challengeId": "opaque_challenge_id",
  "code": "123456",
  "device": {
    "installationId": "random-app-installation-id",
    "platform": "android",
    "appVersion": "0.1.0"
  }
}
```

پاسخ موفق برای حساب موجود:
```json
{
  "user": {
    "id": "usr_opaque",
    "firstName": "نام",
    "lastName": "نام خانوادگی",
    "profileComplete": true
  },
  "session": {
    "id": "ses_opaque",
    "expiresAt": "2026-12-01T10:00:00Z"
  },
  "tokens": {
    "accessToken": "opaque-or-jwt-access-token",
    "accessTokenExpiresInSeconds": 900,
    "refreshToken": "opaque-rotating-refresh-token",
    "refreshTokenExpiresInSeconds": 2592000
  }
}
```

- اگر شماره برای اولین بار تأیید شده باشد، سرور می‌تواند پاسخ `profileComplete: false` و access token محدود به تکمیل پروفایل صادر کند.
- کد اشتباه، منقضی یا مصرف‌شده نباید نشست ایجاد کند.
- هر شماره تلفن verified فقط به یک user متصل شود؛ unique constraint روی canonical phone الزامی است.
- برای تلاش‌های ناموفق، پاسخ عمومی و محدودیت نرخ اعمال شود.

### 1.3 تکمیل پروفایل اولیه

`POST /auth/profile/complete`

نیازمند onboarding access token:
```json
{
  "firstName": "نام",
  "lastName": "نام خانوادگی",
  "username": "unique_username",
  "birthDate": "1990-01-15",
  "gender": "unspecified",
  "acceptTerms": true,
  "instagramId": "optional_handle"
}
```

- سن ۱۸ سال یا بیشتر باید سمت سرور محاسبه و enforce شود؛ صرفاً به مقدار ارسالی کلاینت اعتماد نشود.
- `username` در صورت الزام محصول یکتا باشد.
- `instagramId` اختیاری است؛ در صورت ورود، uniqueness طبق تصمیم محصول enforce شود، اما مالکیت آن بدون فرایند تأیید ادعا نشود.
- `acceptTerms` باید همراه نسخه و زمان پذیرش ثبت شود.
- تکمیل موفق، نشست عادی و دسترسی کامل مجاز را فعال می‌کند.

### 1.4 تمدید نشست

`POST /auth/refresh`

درخواست:
```json
{ "refreshToken": "opaque-rotating-refresh-token" }
```

پاسخ:
```json
{
  "tokens": {
    "accessToken": "new-access-token",
    "accessTokenExpiresInSeconds": 900,
    "refreshToken": "new-refresh-token",
    "refreshTokenExpiresInSeconds": 2592000
  }
}
```

- refresh token باید rotate شود؛ توکن قبلی پس از استفاده نامعتبر شود.
- reuse توکن قدیمی باید به‌عنوان رخداد مشکوک ثبت و خانواده توکن/نشست مربوط revoke شود.
- کلاینت در صورت refresh ناموفق، نشست را پاک و کاربر را به ورود هدایت کند.

### 1.5 خروج

`POST /auth/logout`

درخواست با Bearer token:
```json
{ "allDevices": false }
```

- نشست فعلی revoke شود؛ خروج از همه دستگاه‌ها فقط در صورت `allDevices: true` و مجوز معتبر.
- پاسخ: `204 No Content`.
- بعد از logout، access/refresh مربوط به نشست دیگر نباید پذیرفته شود.

## 2) سیاست نشست و IP

- تصمیم محصول: یک نشست فعال برای هر حساب؛ ورود جدید تا خروج موفق از نشست قبلی مسدود شود.
- سیاست IP باید قبل از production با توجه به IPهای متغیر اپراتورهای موبایل، NAT و شبکه‌های سازمانی ارزیابی شود. IP را می‌توان به‌عنوان سیگنال ریسک و audit نگه داشت؛ قفل‌کردن سخت‌گیرانه IP ممکن است کاربران مشروع را از حساب خارج کند.
- تشخیص VPN/Proxy قطعی نیست؛ از آن به‌عنوان سیگنال ریسک استفاده شود، نه ادعای تشخیص صددرصدی.
- تغییر دستگاه/ورود جدید/ریسک بالا می‌تواند OTP مجدد بخواهد.
- IP خام فقط در صورت نیاز عملیاتی، با دسترسی محدود و retention مشخص ذخیره شود.

## 3) وضعیت نسخه اجباری اپ

`GET /app/version-policy?platform=android&version=0.1.0`

پاسخ:
```json
{
  "minimumSupportedVersion": "0.1.0",
  "latestVersion": "0.1.0",
  "updateRequired": false,
  "storeUrl": null,
  "message": null
}
```

سرور منبع حقیقت برای حداقل نسخه مجاز است. کلاینت نباید تنها به مقدار hard-coded اعتماد کند.

## 4) گفتگو و پیام — قرارداد اولیه

- `GET /conversations?cursor=`
- `GET /conversations/{conversationId}/messages?before=&limit=`
- `POST /conversations/{conversationId}/messages`

درخواست ارسال پیام:
```json
{
  "clientMessageId": "uuid-generated-by-client",
  "type": "text",
  "text": "سلام"
}
```

- `clientMessageId` برای idempotency الزامی است.
- سرور باید عضویت/مجوز گفتگو را بررسی کند؛ شناسه گفتگو به‌تنهایی مجوز دسترسی نیست.
- محدودیت ممنوعیت لینک در چت خصوصی و گروهی باید سمت سرور enforce شود.
- سیاست moderation گروه/فضای عمومی مطابق نیازمندی محصول است؛ چت خصوصی از فیلتر محتوایی توهین مستثناست، اما ضداسپم و کنترل سوءاستفاده جداگانه قابل اعمال است.
- رسانه ابتدا با flow مجوزدار Object Storage طراحی می‌شود؛ ارسال فایل مستقیم به API پیام بدون محدودیت حجم/نوع مجاز نیست.

## 5) WebSocket — قرارداد پیشنهادی

مسیر: `/v1/ws`

- احراز هویت با access token کوتاه‌عمر؛ توکن در query string قرار نگیرد.
- event envelope:
```json
{
  "eventId": "evt_opaque",
  "type": "message.created",
  "occurredAt": "2026-11-30T10:00:00Z",
  "payload": {}
}
```
- eventهای اولیه: `message.created`, `message.delivered`, `message.read`, `conversation.updated`.
- reconnect، duplicate delivery، ترتیب پیام و offline queue باید در تست integration پوشش داده شوند.

## 6) کدهای خطای استاندارد

- `VALIDATION_ERROR`
- `OTP_INVALID`
- `OTP_EXPIRED`
- `OTP_RATE_LIMITED`
- `SESSION_ALREADY_ACTIVE`
- `SESSION_REVOKED`
- `TOKEN_EXPIRED`
- `TOKEN_REUSE_DETECTED`
- `PROFILE_COMPLETION_REQUIRED`
- `AGE_RESTRICTED`
- `FORBIDDEN`
- `NOT_FOUND`
- `APP_UPDATE_REQUIRED`

## 7) وضعیت کلاینت و شکاف‌های واقعی

- Android از `POST /auth/username/login` استفاده می‌کند و ثبت‌نام با `POST /auth/register` انجام می‌شود.
- کلید دستگاه پس از ورود رمز از مسیرهای `/auth/device-credentials/challenge` و `/register` ثبت می‌شود؛ ورود بیومتریک از `/auth/device-login/challenge` و `/verify` استفاده می‌کند.
- Refresh کلاینت از `POST /auth/session/refresh` استفاده می‌کند؛ خروج از نشست از `POST /auth/session/logout` است.
- `Config.USE_FAKE_CHAT` فعلاً `true` است؛ API متنی چت فقط پس از میزبانی HTTPS، اجرای migrationها و تست end-to-end فعال خواهد شد.
- APIهای OTP پاسخ 503 می‌دهند؛ مسیرهای قدیمی `/auth/password/setup` و `/auth/password/login` با HTTP 410 غیرفعال‌اند. مسیرهای جاری فقط username/password و device-signature هستند.
- ورود بیومتریک به معنی ارسال یا ذخیره اثر انگشت/چهره نیست؛ فقط امضای چالش با کلید خصوصی Keystore انجام می‌شود.
- تست روی دستگاه واقعی و E2E staging هنوز معیار پذیرش باز هستند.

## 8) معیار پذیرش Backend

- تست ثبت‌نام با نام کاربری یکتا، پذیرش قوانین و سن ۱۸+ سمت سرور.
- تست Argon2id، قفل سه تلاش ناموفق برای پنج ساعت و پاسخ عمومی خطای ورود.
- تست ثبت/لغو کلید P-256، چالش یک‌بارمصرف، انقضا، replay و race condition.
- تست HTTP 410 برای مسیرهای قدیمی password/setup و password/login و HTTP 503 برای OTP.
- تست refresh rotation، reuse detection و logout revocation.
- تست session single-active و ثبت رخدادهای مشکوک.
- OpenAPI به‌روز و تست contract در CI.
- تا قبل از این تست‌ها و تست end-to-end، endpointها عملیاتی اعلام نشوند.


## 9) وضعیت پیاده‌سازی فعلی پیام‌رسانی (Backend PR)
Base path: `/v1` و همه مسیرها نیازمند Bearer access token معتبر هستند.

### گفتگوها
- `POST /conversations`
  ```json
  {"kind":"direct","usernames":["other_user"]}
  ```
  یا برای گروه:
  ```json
  {"kind":"group","title":"دوستان","usernames":["user_a","user_b"]}
  ```
  شناسه کاربر جاری به‌صورت خودکار عضو گفتگو می‌شود. در گفت‌وگوی مستقیم دقیقاً یک کاربر دیگر و در گروه حداکثر ۹۹ عضو دیگر مجاز است.
- `GET /conversations` — فهرست گفتگوهای کاربر عضو؛ هر مورد شامل `kind` با مقدار `direct` یا `group` است تا کلاینت بتواند تب‌های چت خصوصی و گروه‌ها را جدا نمایش دهد.
- `GET /conversations/:id/messages?before=ISO-8601&limit=50` — دریافت پیام‌ها؛ حد limit در سرور ۱۰۰ است و مشاهده پیام‌ها زمان آخرین خواندن را به‌روزرسانی می‌کند.
- `POST /conversations/:id/messages`
  ```json
  {"clientMessageId":"UUID","text":"سلام"}
  ```
  شناسه پیام کلاینت برای جلوگیری از درج تکراری یکتا است. ارسال لینک رد می‌شود. عضویت و محدودیت ارسال در سمت سرور بررسی می‌شود.

### محدودیت‌ها و وضعیت ناتمام
- Migration `011_messaging_core.sql` باید پس از migrations قبلی اجرا شود؛ هیچ migration در دیتابیس Production اجرا نشده است.
- نسخه فعلی فقط پیام متنی دارد؛ رسانه، رسید تحویل/خواندن، WebSocket پیام‌رسانی، حذف/ویرایش و فیلتر واژگان گروهی در این مرحله عملیاتی نیستند.
- Repository اندروید برای API واقعی اضافه شده و در MainActivity پشت feature flag قرار دارد؛ مقدار `Config.USE_FAKE_CHAT` فعلاً `true` است تا سرور HTTPS و دیتابیس آماده و تست end-to-end انجام شود.
- محدودیت پیام‌رسانی با advisory lock مشترک با تصمیم moderation در همان تراکنش بررسی می‌شود؛ آزمون رقابتی و end-to-end پیش از ادعای آمادگی production الزامی است.
- ماندگاری پیام‌های گروهی: ۲۴ ساعت از زمان ارسال. API فهرست/خواندن پیام، پیام‌های گروهی قدیمی‌تر از ۲۴ ساعت را نمایش نمی‌دهد و worker پس‌زمینه آن‌ها را در batchهای حداکثر ۵۰۰تایی حذف می‌کند. این سیاست فقط برای گروه‌هاست و سیاست چت خصوصی را تغییر نمی‌دهد. رسانه‌های گروهی نیز باید با TTL برابر ۲۴ ساعت از زمان ارسال/ایجاد پیام تنظیم شوند؛ API رسانه هنوز در دست توسعه است.
- گفت‌وگوی زنده پشتیبانی از SSE در مسیرهای `GET /support/tickets/:id/stream` و `GET /staff/support/tickets/:id/stream` استفاده می‌کند. نسخه آزمایشی هر ۲ ثانیه PostgreSQL را poll می‌کند؛ برای بار بالا باید به pub/sub منتقل شود.
- مدارک گزارش از migrationهای `012_report_evidence.sql`، `013_report_evidence_scanning.sql` و `014_report_evidence_versioning.sql` برای ذخیره metadata، قرنطینه، retry اسکن و وضعیت clean/rejected استفاده می‌کنند. Storage و ClamAV باید در محیط واقعی provision و آزمایش شوند.


## 10) پیوست امن مدارک گزارش تخلف (quarantine)
- `POST /safety/reports/:id/evidence/upload-url`
  ```json
  {"contentType":"image/jpeg","sizeBytes":245760}
  ```
  فقط ثبت‌کننده گزارش می‌تواند درخواست کند. نوع‌های مجاز `image/jpeg`, `image/png`, `image/webp`, `application/pdf` و سقف فایل ۱۰ MiB است. پاسخ شامل `evidenceId`, `uploadUrl`, `method=PUT`, headerهای دقیق `content-type` و `content-length` و انقضای ۳۰۰ ثانیه‌ای است.
- کلاینت فایل را مستقیماً با PUT به URL امضاشده می‌فرستد و باید headerهای برگشتی را عیناً استفاده کند.
- `POST /safety/reports/:id/evidence/:evidenceId/complete` — مالکیت گزارش/مدرک بررسی می‌شود؛ سرور با HEAD اندازه و MIME ذخیره‌شده را با انتظار تطبیق می‌دهد و مدرک را فقط به `pending_scan` می‌برد.
- Storage settings: `OBJECT_STORAGE_ENDPOINT`, `OBJECT_STORAGE_BUCKET`, `OBJECT_STORAGE_ACCESS_KEY`, `OBJECT_STORAGE_SECRET_KEY`; اختیاری `OBJECT_STORAGE_REGION` و `OBJECT_STORAGE_SESSION_TOKEN`.
- بدون تنظیم کامل storage، endpoint با 503 fail-closed است. در Production، endpoint باید HTTPS باشد.
- Worker پس‌زمینه با ClamAV INSTREAM فایل‌ها را اسکن می‌کند. در Production، اگر Object Storage فعال باشد، `CLAMAV_HOST` نیز الزامی است؛ `CLAMAV_PORT` پیش‌فرض 3310 است. worker هر ۱۰ ثانیه به‌طور پیش‌فرض یک مدرک را claim می‌کند، خطاها را پس از ۵ دقیقه retry می‌کند و رکوردهای scanning مانده را پس از ۱۰ دقیقه بازیابی می‌کند.
- `GET /staff/safety/reports/:reportId/evidence/:evidenceId/download-url` فقط برای moderator/owner و فقط وقتی وضعیت مدرک `clean` است URL امضاشده ۶۰ ثانیه‌ای صادر می‌کند. support_agent به محتوای فایل دسترسی ندارد.
- پاکسازی زمان‌دار اشیای منقضی/ردشده و سیاست retention هنوز پیاده نشده‌اند؛ بدون bucket خصوصی و scanner واقعی، این API Production-ready نیست.

- فیلد `evidenceReference` در ساخت گزارش جدید از ورودی کاربر حذف شده است؛ گزارش جدید فقط از مسیر upload-url مدرک دریافت می‌کند. مراجع قدیمی فقط برای سازگاری تاریخی خوانده می‌شوند.
- صف گزارش کارکنان فهرست metadata مدارک (شناسه، وضعیت، نوع و اندازه) را برمی‌گرداند؛ object key یا URL ذخیره‌سازی هرگز به پنل ارسال نمی‌شود.
- cursor کانال SSE تیکت به‌صورت `ISO-8601|UUID` است و مقایسه مرتب‌سازی مرکب `(created_at,id)` برای جلوگیری از جاافتادن پیام‌ها به‌کار می‌رود.

- برای دانلود، صف کارکنان فقط metadata بی‌خطر می‌دهد؛ object key و URL دائمی هرگز از API گزارش برگردانده نمی‌شوند. دانلود فقط از endpoint کوتاه‌عمر و پس از اسکن clean انجام می‌شود.

- Bucket خصوصی باید object versioning را فعال داشته باشد. تکمیل آپلود بدون `x-amz-version-id` معتبر fail-closed می‌شود؛ worker و لینک دانلود هر دو فقط همان نسخه ثبت‌شده را می‌خوانند تا overwrite بعدی، نتیجه اسکن را بی‌اعتبار نکند.
