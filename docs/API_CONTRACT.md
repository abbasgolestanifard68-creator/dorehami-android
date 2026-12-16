# قرارداد API برای کلاینت‌های Android و iOS

پایهٔ همهٔ مسیرها: `{API_BASE}/v1`. بدنه و پاسخ JSON هستند. مسیرهای نیازمند نشست از هدر `Authorization: Bearer <accessToken>` استفاده می‌کنند. اعتبارسنجی DTO در سرور با رد فیلدهای ناشناخته انجام می‌شود؛ این سند جایگزین اعتبارسنجی سمت سرور نیست.

## ثبت‌نام و ورود با نام کاربری

| مسیر | احراز هویت | درخواست | پاسخ موفق |
| --- | --- | --- | --- |
| `POST /auth/register` | ندارد | `firstName`, `lastName`, `username`, `password`, `dateOfBirth`, `installationId`, `termsAccepted`, `termsVersion`; اختیاری: `gender`, `instagramId` | `{status:"registered", userId}` |
| `POST /auth/username/login` | ندارد | `username`, `password`, `installationId` | `status:"authenticated"` به‌همراه `username`, `firstName`, `lastName`, `accessToken`, `refreshToken`, `tokenType`, زمان‌های انقضا و `sessionId` |

قواعد اصلی DTO:
- نام کاربری: ۳ تا ۳۰ نویسهٔ ASCII از حروف انگلیسی، عدد و underscore.
- رمز عبور: ۱۲ تا ۱۲۸ نویسه.
- تاریخ تولد: تاریخ ISO به‌شکل `YYYY-MM-DD`؛ شرط ۱۸ سال تمام فقط در سرور بررسی می‌شود.
- `termsAccepted` باید `true` و `termsVersion` دقیقاً `1.0` باشد.
- `installationId` شناسهٔ تصادفی پایدار برای نصب برنامه است؛ از شناسهٔ سخت‌افزاری یا تبلیغاتی استفاده نشود.
- شمارهٔ تلفن و OTP جزو جریان فعلی ثبت‌نام/ورود با نام کاربری نیستند.

## مدیریت نشست

| مسیر | احراز هویت | درخواست | پاسخ موفق |
| --- | --- | --- | --- |
| `POST /auth/session/refresh` | ندارد؛ توکن در بدنه | `{refreshToken}`؛ هدر اختیاری rollout: `Idempotency-Key` با ۴۳ تا ۱۲۸ نویسهٔ base64url تصادفی | جفت جدید `accessToken` و `refreshToken` در ریشهٔ پاسخ، همراه فرادادهٔ نشست |
| `POST /auth/session/logout` | Bearer | بدون بدنه | ابطال نشست جاری |

Refresh token چرخشی است؛ پس از refresh باید هر دو توکن جدید به‌صورت اتمیک/ایمن جایگزین شوند. در شکست ذخیرهٔ هر یک، نشست محلی نباید به‌عنوان واردشده باقی بماند. اگر کلاینت `Idempotency-Key` می‌فرستد، باید حداقل ۳۲ بایت تصادفی رمزنگارانه تولید کند و آن را همراه refresh token اصلی، پیش از شبکه، در Keychain ذخیره کند. retry همان درخواست باید همان کلید را تا پنج دقیقه دوباره بفرستد؛ کلید جدید برای refresh token چرخیده‌شدهٔ قبلی مجاز نیست. replay نشست logout/منقضی را احیا نمی‌کند و replay ciphertext خراب با 503 پاسخ داده می‌شود.

## ورود زیستی مبتنی بر کلید دستگاه

کلید خصوصی P-256 باید غیرقابل‌استخراج و محافظت‌شده با Face ID/Touch ID در Secure Enclave باشد. هیچ داده یا الگوی زیستی نباید ذخیره یا ارسال شود. الگوریتم امضا ES256 / ECDSA-SHA256 است.

| مسیر | احراز هویت | درخواست | پاسخ موفق |
| --- | --- | --- | --- |
| `POST /auth/device-credentials/challenge` | Bearer | `{installationId}` | `{challengeId, challenge, expiresInSeconds}` |
| `POST /auth/device-credentials/register` | Bearer | `{challengeId, challenge, publicKeyBase64, signatureBase64}` | `{status:"registered"}` |
| `POST /auth/device-credentials/revoke` | Bearer | `{installationId}` | `{status:"credential_revoked"}` |
| `POST /auth/device-login/challenge` | ندارد | `{username, installationId}` | `{challengeId, challenge, expiresInSeconds}` |
| `POST /auth/device-login/verify` | ندارد | `{challengeId, installationId, challenge, signatureBase64}` | پاسخ احراز هویت با توکن‌ها در ریشه، مشابه ورود با نام کاربری |

قواعد باینری و امنیتی:
- چالش سرور Base64URL است؛ کلاینت باید دقیقاً بایت‌های decodeشدهٔ همان مقدار را امضا کند، نه رشتهٔ Base64URL را.
- کلید عمومی در قالب X.509 SubjectPublicKeyInfo DER و سپس Base64 استاندارد ارسال می‌شود.
- امضای ECDSA-SHA256 در قالب DER و سپس Base64 استاندارد ارسال می‌شود.
- `publicKeyBase64` و `signatureBase64` دادهٔ Base64 استاندارد هستند؛ چالش و شناسهٔ چالش باید عیناً به سرور بازگردانده شوند.
- چالش ثبت به نشست و نصب جاری متصل است؛ چالش ورود کوتاه‌عمر و یک‌بارمصرف است. کلید باید فقط برای همان `installationId` معتبر باشد.
- لغو credential فقط برای نصب و نشست احراز‌شدهٔ جاری انجام می‌شود. کلید محلی را فقط پس از پاسخ معتبر `credential_revoked` حذف کنید.
- در شکست proof یا نامعتبرشدن کلید محلی، کاربر باید امکان ورود با رمز عبور و ثبت مجدد داشته باشد.

## خطاهای شناخته‌شده

| کد | معنا |
| --- | --- |
| `USERNAME_UNAVAILABLE` | نام کاربری قبلاً استفاده شده است |
| `INSTAGRAM_ID_UNAVAILABLE` | آیدی اینستاگرام قبلاً استفاده شده است |
| `TERMS_ACCEPTANCE_REQUIRED` | پذیرش نسخهٔ جاری قوانین لازم است |
| `AGE_REQUIREMENT_NOT_MET` | شرط سنی ۱۸ سال احراز نشده است |
| `ACCOUNT_TEMPORARILY_LOCKED` | محدودیت موقت پس از تلاش‌های ناموفق |
| `SESSION_ALREADY_ACTIVE` | حساب نشست فعال دیگری دارد |
| `INVALID_DEVICE_PROOF` | اثبات کلید دستگاه معتبر، تازه یا قابل‌استفاده نیست |
| `DEVICE_SESSION_MISMATCH` | نشست با نصب اعلام‌شده مطابقت ندارد |
| `DEVICE_CREDENTIAL_NOT_FOUND` | credential فعالی برای نصب جاری پیدا نشد |
| `INVALID_REFRESH_TOKEN` | refresh token معتبر نیست یا قبلاً مصرف شده است |
| `REFRESH_TOKEN_REUSE_DETECTED` | استفادهٔ مجدد از refresh token چرخش‌یافته شناسایی شده است |
| `REFRESH_REPLAY_UNAVAILABLE` | پاسخ ذخیره‌شدهٔ refresh قابل بازیابی امن نیست؛ نشست را حفظ کنید و بعداً retry کنید |

## یادداشت پیاده‌سازی

- پیشوند `/v1` فقط یک بار در لایهٔ API client اضافه شود.
- در پاسخ ورود و refresh، توکن‌ها در ریشهٔ JSON قرار دارند؛ آن‌ها را از شیء تو‌در‌توی `tokens` نخوانید.
- محیط فعلی مستندات، قرارداد کد بک‌اند موجود در شاخهٔ اصلی را توصیف می‌کند؛ تغییر قرارداد باید هم‌زمان در DTO بک‌اند، آزمون‌های بک‌اند و هر دو کلاینت ثبت شود.
- اجرای XCTest و ساخت iOS با Xcode/macOS هنوز باید جداگانه انجام شود؛ مرور این سند به‌تنهایی تأیید کامپایل یا اجرای دستگاه واقعی نیست.

## بازیابی امن پاسخ Refresh — ۹ دسامبر ۲۰۲۶

- کلاینت iOS اکنون پیش از درخواست Refresh، جفت `refreshToken + idempotencyKey` را در یک Keychain item واحد با سطح دسترسی `WhenUnlockedThisDeviceOnly` ذخیره می‌کند. کلید ۳۲ بایت تصادفی با base64url ساخته می‌شود.
- retry برای همان refresh token از همان Idempotency-Key استفاده می‌کند؛ کلید pending فقط پس از ذخیره و readback موفق جفت توکن جدید پاک می‌شود. Logout و پاک‌سازی نشست نیز کلید pending را حذف می‌کنند.
- اگر pending item قابل decode نباشد، کلاینت کلید جدید تولید نمی‌کند؛ این مسیر fail-closed است تا retry اشتباه موجب reuse detection نشود.
- درخواست `POST /v1/auth/session/refresh` هدر `Idempotency-Key` را می‌فرستد. خطاهای شبکه/408/429/5xx از جمله `REFRESH_REPLAY_UNAVAILABLE` نشست محلی را حفظ می‌کنند و pending key باقی می‌ماند.
- آزمون‌های policy برای reuse همان کلید، ایجاد کلید جدید پس از تغییر توکن، کلید malformed و پاک‌سازی محدود به توکن اصلی اضافه شدند. XCTest واقعی و Keychain روی دستگاه هنوز به macOS نیاز دارد.
- پیاده‌سازی Backend در PR #71 با migration `006_refresh_token_replays.sql` در `main` ادغام شده است. migration هنوز در Staging/Production اعمال نشده؛ قبل از اتصال کلاینت واقعی باید در Staging با تست response-loss، retry هم‌زمان، logout race و انقضای پنجره replay تأیید شود. API base iOS همچنان خالی است.
