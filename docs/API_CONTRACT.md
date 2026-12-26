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

## پیام‌رسانی (وضعیت فعلی)

- API اولیه پیام‌رسانی خصوصی متنی در شاخه توسعه پیاده‌سازی شده است؛ هنوز ادغام یا Deploy نشده و کلاینت Android همچنان با `Config.USE_FAKE_CHAT = true` کار می‌کند.
- مسیرهای واقعی این شاخه زیر `/v1/messaging` هستند و همگی Bearer access token می‌خواهند:
  - `GET /messaging/privacy` و `PATCH /messaging/privacy` برای مشاهده/تغییر دسترسی پیام خصوصی: `everyone`، `friends_only`، `nobody`؛ پیش‌فرض `everyone`.
  - `POST /messaging/direct` با `recipientUserId` برای ایجاد/بازیابی گفت‌وگوی خصوصی یکتا.
  - `GET /messaging/conversations` برای فهرست گفت‌وگوهای خصوصی فعال.
  - `GET /messaging/conversations/{conversationId}/messages?after=0&limit=50` برای صفحه‌بندی صعودی با cursor؛ limit بین ۱ تا ۱۰۰.
  - `POST /messaging/conversations/{conversationId}/messages` با `clientMessageId` و `body` برای ارسال متن.
  - `POST /messaging/conversations/{conversationId}/read` با `sequence` برای جلو بردن نشانگر خواندن خود کاربر.
- پاسخ فهرست گفتگوها شامل `id`، نام طرف مقابل در `title`، `lastMessage`، `lastMessageAt`، `lastMessageSequence`، `lastReadSequence` و `unread` است. پاسخ تاریخچه و ارسال پیام شامل `conversationId`، `sequence`، `senderUserId`، `text`، `mine` و `createdAt` است.
- هویت فرستنده فقط از نشست احراز هویت‌شده استخراج می‌شود. حساب هر دو طرف باید فعال و واجد شرط سنی باشد.
- هرگونه مسدودسازی در هر یک از دو جهت، ایجاد، ارسال و مشاهده تاریخچه گفت‌وگوی خصوصی را مسدود می‌کند.
- حریم خصوصی گیرنده در زمان ایجاد گفتگو و هر ارسال مجدداً بررسی می‌شود: `everyone`، `friends_only` و `nobody`. حالت دوستان فقط با رابطه پذیرفته‌شده مجاز است.
- قفل جفت کاربران، عملیات ایجاد گفتگو/ارسال/خواندن تاریخچه را با block/unblock همگام می‌کند. شناسه پیام کلاینت در هر گفت‌وگو و فرستنده idempotent است؛ ارسال مجدد یکسان همان پیام را برمی‌گرداند و استفاده مجدد با متن متفاوت conflict می‌دهد.
- پیام متنی حداکثر ۴۰۰۰ نویسه است. URLهای صریح `http://`، `https://` و `www.`، دامنه‌های بدون scheme، لینک IP و نشانی ایمیل دارای دامنه و schemeهای غیرمجاز رد می‌شوند؛ parser لینک داخلی فقط قالب‌های مجاز دورهمی را می‌پذیرد. تشخیص URI به‌تنهایی مجوز مشاهده پیش‌نمایش یا مقصد نیست.
- API این مرحله فقط گفت‌وگوی خصوصی را پشتیبانی می‌کند. گروه و کانال در این مرحله endpoint عملیاتی ندارند.
- پیام‌رسانی بلادرنگ، push، رسید تحویل به طرف مقابل، فایل/رسانه، تماس، اتصال Android/iOS و E2E روی Staging هنوز پیاده‌سازی/تأیید نشده‌اند.

اتصال کلاینت و خاموش‌کردن Fake Chat فقط پس از تکمیل آزمون‌های یکپارچه PostgreSQL، بررسی مجوزها و تست دستگاه در Staging انجام می‌شود.

## قرارداد قدیمی چت (غیرفعال)

مسیرهای قدیمی `/conversations` و `/conversations/{id}/messages` و شکل پاسخ نمونه زیر، قرارداد پیشنهادی قبلی‌اند و در این شاخه API اجرایی محسوب نمی‌شوند. مسیرهای فعلی همین مرحله فقط `/messaging/...` هستند و در بخش قبل فهرست شده‌اند.

