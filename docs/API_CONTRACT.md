# قرارداد API دورهمی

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
| `/map/nearby` | GET | مرکز جستجو از موقعیت خود کاربر در سرور گرفته می‌شود؛ شعاع پایه ۵۰ کیلومتر با امکان افزایش توسط مالک تا ۲۰۰۰ کیلومتر و حداکثر ۱۰۰ نتیجه. |

- مکان دقیق فقط در دیتابیس سرور نگهداری می‌شود و در پاسخ برای دیگران ارسال نمی‌شود؛ مختصات نمایشی با شبکهٔ ۲۵۰ متری snap می‌شوند و فاصله فقط به‌صورت بازه ارائه می‌شود.
- حضور مکانی پس از ۱۲۰ ثانیه بدون تازه‌سازی منقضی می‌شود؛ خروج از حساب و لغو consent نیز مکان جاری را فوراً پاک می‌کنند.
- فقط حساب فعال و واجد شرط سنی، با consent فعال و مکان تازه قابل نمایش است. هر نوع block در هر یک از دو جهت، نمایش دو طرف را حذف می‌کند.
- پس از بازشدن خرید اشتراک در سیاست سراسری، endpointهای نقشه برای حساب فاقد entitlement فعال رد می‌شوند.
- کلاینت باید به‌روزرسانی مکان را فقط وقتی صفحه نقشه واقعاً در foreground است ارسال کند؛ فیلد `foreground` یک assertion کلاینت است، نه اثبات سخت‌افزاری foreground بودن. TTL کوتاه، قطع ارسال پس از خروج از صفحه را پوشش می‌دهد.
 
### تنظیم شعاع نقشه توسط مالک
| مسیر | روش | مجوز | بدنه/رفتار |
|---|---|---|---|
| `/admin/map-settings/radius` | GET | `map.radius.manage` | دریافت شعاع جاری به متر |
| `/admin/map-settings/radius` | PUT | `map.radius.manage` | `{radiusMeters}`؛ عدد صحیح از ۵۰٬۰۰۰ تا ۲٬۰۰۰٬۰۰۰ متر؛ تغییر همراه با audit ثبت می‌شود. |

شعاع اولیه ۵۰ کیلومتر است. فقط نقش مالک این capability را به‌صورت پیش‌فرض دریافت می‌کند. فاصله‌های بیشتر از ۵۰ کیلومتر در یک گروه «بیش از ۵۰ کیلومتر» نمایش داده می‌شوند. Migration `030_map_runtime_settings.sql` مقدار پایه و مجوز مالک را ایجاد می‌کند.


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

## پیام‌رسانی (وضعیت فعلی)
- API متنی و کنترل عضویت گفتگو در بک‌اند وجود دارد.
- فقط build نوع Debug مجاز است برای طراحی رابط از `FakeChatRepository` استفاده کند؛ build انتشار هرگز داده نمونه را نمایش نمی‌دهد.
- در build انتشار، تا زمان تکمیل HTTPS Staging و E2E، `UnavailableChatRepository` پیام غیرفعال بودن چت را نمایش می‌دهد. اتصال API فقط با `Config.USE_CHAT_API = true` فعال می‌شود.
- پیام‌رسانی بلادرنگ، رسید تحویل/خواندن و اتصال کامل Android به API هنوز نیازمند Staging و E2E است.
- ارسال لینک/دامنه/IP/ایمیل در متن پیام طبق سیاست امنیتی رد می‌شود.

## شکل پاسخ‌های چت (قرارداد فعلی)
- `GET /conversations` ⇒ `{ "conversations": [ { "id", "title", "lastMessage", "lastMessageAt", "unread" } ] }`
- `GET /conversations/{id}/messages?before=` ⇒ `{ "messages": [ { "id", "text", "mine", "createdAt", "status" } ] }`
- `POST /conversations/{id}/messages` با `{ "text" }` ⇒ `{ "message": { ... } }`

اتصال واقعی چت و دوستان فقط پس از HTTPS Staging، دیتابیس ایزوله و موفقیت آزمون‌های E2E فعال می‌شود.


### تنظیم شعاع نقشه توسط مالک
| مسیر | روش | مجوز | بدنه/رفتار |
|---|---|---|---|
| `/admin/map-settings/radius` | GET | `map.radius.manage` | دریافت شعاع جاری به متر |
| `/admin/map-settings/radius` | PUT | `map.radius.manage` | `{radiusMeters}`؛ عدد صحیح از ۵۰٬۰۰۰ تا ۲٬۰۰۰٬۰۰۰ متر؛ تغییر همراه با audit ثبت می‌شود. |

شعاع اولیه ۵۰ کیلومتر است. فقط نقش مالک capability مدیریت شعاع را به‌صورت پیش‌فرض دریافت می‌کند. بازه فاصله‌های نقشه از ۵۰ کیلومتر به بالا در یک گروه «بیش از ۵۰ کیلومتر» نمایش داده می‌شود.
