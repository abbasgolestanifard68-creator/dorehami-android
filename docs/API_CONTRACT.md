# قرارداد API دورهمی

> **وضعیت اعتبارسنجی ۲۰۲۶-۱۲-۲۶:** بخش احراز هویت، نقشه و دوستان با کد فعلی main تطبیق داده شده است. بخش پیام‌رسانی کاربران در پایین صرفاً طرح پیشنهادی/قرارداد هدف است و در بک‌اند فعلی پیاده‌سازی نشده؛ تا زمان ایجاد ماژول، جداول، کنترل دسترسی و تست‌های PostgreSQL، آن را API قابل استفاده تلقی نکنید.

پایه همه مسیرها: `{API_BASE}/v1`. بدنه JSON و پاسخ‌های خطا با شکل `{ "code": "...", "message": "..." }` هستند. مسیرهای محافظت‌شده از `Authorization: Bearer <accessToken>` استفاده می‌کنند.

## احراز هویت جاری

| مسیر | بدنه | پاسخ موفق |
|---|---|---|
| `POST /auth/register` | `firstName,lastName,username,password,dateOfBirth,installationId,termsAccepted,termsVersion` و `gender?`, `instagramId?`, `bio?`, `interests?` | `{status:"registered", userId}` |
| `POST /auth/username/login` | `username,password,installationId` | `{status,username,firstName,lastName,sessionId,accessToken,refreshToken,tokenType,accessExpiresAt,refreshExpiresAt}` |
| `POST /auth/device-credentials/challenge` | `installationId` (Bearer لازم) | challenge ثبت کلید دستگاه |
| `POST /auth/device-credentials/register` | `challengeId,challenge,publicKeyBase64,signatureBase64` (Bearer لازم) | `{status:"registered"}` |
| `POST /auth/device-credentials/revoke` | `installationId` (Bearer لازم) | `{status:"credential_revoked"}` |
| `POST /auth/device-login/challenge` | `username,installationId` | challenge یک‌بارمصرف سه‌دقیقه‌ای |
| `POST /auth/device-login/verify` | `challengeId,installationId,challenge,signatureBase64` | پاسخ نشست با توکن‌های جدید |
| `POST /auth/session/refresh` | `refreshToken` | `{status:"authenticated",accessToken,refreshToken,...}` |
| `POST /auth/session/logout` | بدون بدنه (Bearer لازم) | ابطال نشست جاری |

### قواعد ثبت‌نام
- شماره تلفن و OTP برای حساب جدید لازم نیست.
- نام کاربری یکتا و رمز عبور حداقل ۱۲ نویسه است.
- تاریخ تولد از تقویم شمسی کلاینت به تاریخ ISO میلادی `YYYY-MM-DD` تبدیل می‌شود؛ شرط ۱۸ سال در سرور و با تاریخ تقویمی تهران محاسبه می‌شود.
- `instagramId` اختیاری، یکتا به‌صورت case-insensitive و بدون تأیید مالکیت است.
- `gender` در صورت ارسال باید `male` یا `female` باشد.
- `bio` اختیاری و حداکثر ۳۰۰ نویسه است.
- `interests` آرایه اختیاری از حداکثر ۱۰ کد یکتای علاقه‌مندی فعال است؛ فهرست اولیه شامل ورزش، موسیقی، فیلم، کتاب، سفر، فناوری، آشپزی، هنر، بازی، تناسب اندام، طبیعت، عکاسی، کسب‌وکار، آموزش، خودرو، حیوانات، مد، کافه، کارآفرینی و فعالیت اجتماعی است.
- انتخاب علاقه‌مندی‌ها در جدول رابطه‌ای ذخیره می‌شود و کاتالوگ سمت سرور قابلیت مدیریت بعدی دارد.
- `termsAccepted=true` و `termsVersion="1.0"` الزامی‌اند.

مسیرهای قدیمی `/auth/otp/request`، `/auth/otp/verify`، `/auth/password/setup` و `/auth/password/login` فقط برای پاسخ سازگاری باقی مانده‌اند و همگی با `410 LEGACY_PHONE_AUTH_DISABLED` رد می‌شوند. مسیر ورود معتبر فقط `/auth/username/login` است.

## نقشه و اشتراک موقعیت

| مسیر | روش | بدنه/رفتار |
|---|---|---|
| `/map/status` | GET | وضعیت consent، تازه‌بودن location و مجازبودن دسترسی نقشه؛ بدون مختصات. |
| `/map/consent` | PATCH | `{enabled, consentVersion?}`؛ فعال‌سازی نیازمند پذیرش صریح نسخه `1.0` است؛ غیرفعال‌سازی فوراً حضور فعلی را حذف می‌کند. |
| `/map/location` | PUT | `{latitude,longitude,accuracyMeters,observedAt,foreground:true}`؛ فقط مختصات تازه و ارسال‌شده هنگام نمایش foreground نقشه پذیرفته می‌شود. |
| `/map/location` | DELETE | حذف فوری مکان جاری؛ consent را نگه می‌دارد. |
| `/map/nearby` | GET | مرکز جستجو از موقعیت خود کاربر در سرور گرفته می‌شود؛ شعاع ثابت ۲۵ کیلومتر و حداکثر ۱۰۰ نتیجه. |

- مکان دقیق فقط در دیتابیس سرور نگهداری می‌شود و در پاسخ برای دیگران ارسال نمی‌شود؛ مختصات نمایشی با شبکهٔ ۲۵۰ متری snap می‌شوند و فاصله فقط به‌صورت بازه ارائه می‌شود.
- حضور مکانی پس از ۱۲۰ ثانیه بدون تازه‌سازی منقضی می‌شود؛ خروج از حساب و لغو consent نیز مکان جاری را فوراً پاک می‌کنند.
- فقط حساب فعال و واجد شرط سنی، با consent فعال و مکان تازه قابل نمایش است. هر نوع block در هر یک از دو جهت، نمایش دو طرف را حذف می‌کند.
- پس از بازشدن خرید اشتراک در سیاست سراسری، endpointهای نقشه برای حساب فاقد entitlement فعال رد می‌شوند.
- کلاینت باید به‌روزرسانی مکان را فقط وقتی صفحه نقشه واقعاً در foreground است ارسال کند؛ فیلد `foreground` یک assertion کلاینت است، نه اثبات سخت‌افزاری foreground بودن. TTL کوتاه، قطع ارسال پس از خروج از صفحه را پوشش می‌دهد.

## دوستان و حریم خصوصی

| مسیر | روش | توضیح |
|---|---|---|
| `/friends` | GET | فهرست دوستان پذیرفته‌شده |
| `/friends/requests/incoming` | GET | درخواست‌های دریافتی |
| `/friends/requests/outgoing` | GET | درخواست‌های ارسالی |
| `/friends/requests` | POST | ارسال درخواست با `username` |
| `/friends/requests/:id/accept` | POST | پذیرش درخواست |
| `/friends/requests/:id/reject` | POST | رد درخواست |
| `/friends/requests/:id/cancel` | POST | لغو درخواست ارسالی |
| `/friends/:userId` | DELETE | حذف دوستی |
| `/users/:userId/block` | POST | مسدودسازی |
| `/users/:userId/block` | DELETE | رفع مسدودی |
| `/users/blocked` | GET | فهرست مسدودها |
| `/friends/privacy` | GET/PATCH | تنظیم دریافت درخواست: `everyone`, `friends_of_friends`, `nobody` |

هویت درخواست‌کننده از AccessTokenGuard استخراج می‌شود و شناسه کاربر ارسالی از کلاینت مبنای مجوز نیست.

## پیام‌رسانی کاربران — وضعیت واقعی در main

- ماژول پیام‌رسانی کاربران در `backend/src/app.module.ts` ثبت نشده است؛ جداول مستقل گفتگوها، اعضای گفتگو و پیام‌های کاربران نیز در migrationهای بررسی‌شده وجود ندارند.
- ماژول و جداول `support_tickets` و `support_ticket_messages` فقط برای پشتیبانی هستند و نباید به‌عنوان پیام‌رسانی خصوصی/گروهی کاربران استفاده شوند.
- `ApiChatRepository` و مدل‌های چت در Android وجود دارند، اما `Config.USE_FAKE_CHAT = true` است و کلاینت پیش‌فرض از داده نمونه استفاده می‌کند.
- بنابراین مسیرهای زیر فقط شکل پیشنهادی قرارداد آینده‌اند؛ فعلاً endpoint قابل اتکایی برای چت کاربران محسوب نمی‌شوند.
- سیاست مصوب محصول: لینک داخلی دورهمی برای پروفایل، دعوت، گروه و کانال مجاز؛ لینک خارجی ممنوع. اعتبارسنجی parser در PR #109 فقط لایه کلاینت است و جای کنترل سرور را نمی‌گیرد.

## شکل پیشنهادی API چت — هنوز پیاده‌سازی نشده

- `GET /conversations` ⇒ `{ "conversations": [ { "id", "title", "lastMessage", "lastMessageAt", "unread" } ] }`
- `GET /conversations/{id}/messages?before=` ⇒ `{ "messages": [ { "id", "text", "mine", "createdAt", "status" } ] }`
- `POST /conversations/{id}/messages` با `{ "text" }` ⇒ `{ "message": { ... } }`

پیش از فعال‌سازی، پیاده‌سازی جداول و API، احراز عضویت در هر درخواست، کنترل block/privacy، idempotency ارسال، صفحه‌بندی cursor-based، rate limit، سیاست لینک‌های داخلی/خارجی، تست‌های مجوز و PostgreSQL E2E و سپس اتصال Android در Staging لازم است.
