# قرارداد API دورهمی

پایه همه مسیرها: `{API_BASE}/v1`. بدنه JSON و پاسخ‌های خطا با شکل `{ "code": "...", "message": "..." }` هستند. مسیرهای محافظت‌شده از `Authorization: Bearer <accessToken>` استفاده می‌کنند.

## احراز هویت جاری

| مسیر | بدنه | پاسخ موفق |
|---|---|---|
| `POST /auth/register` | `firstName,lastName,username,password,dateOfBirth,installationId,termsAccepted,termsVersion` و `gender?`, `instagramId?` | `{status:"registered", userId}` |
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
- `termsAccepted=true` و `termsVersion="1.0"` الزامی‌اند.

مسیرهای قدیمی `/auth/otp/request` و `/auth/otp/verify` برای سازگاری تاریخی وجود دارند، اما در این محیط غیرفعال‌اند و پاسخ 503 می‌دهند. آن‌ها روش ثبت‌نام جاری نیستند.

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
- در شاخه اصلی فعلی (`main`) ماژول backend برای conversations/messages وجود ندارد؛ مسیرهای چت در این سند صرفاً قرارداد پیشنهادی برای پیاده‌سازی بعدی هستند.
- `ApiChatRepository` در اندروید وجود دارد، اما `Config.USE_FAKE_CHAT = true` باقی می‌ماند و درخواست شبکه‌ای چت به سرویس عملیاتی متصل نیست.
- پیام‌رسانی بلادرنگ، رسید تحویل/خواندن، ذخیره‌سازی پیام، کنترل عضویت و E2E هنوز باید در backend پیاده‌سازی و آزمون شوند.
- سیاست رد لینک/دامنه/IP/ایمیل در پیام‌ها باید هنگام پیاده‌سازی سمت سرور enforce شود؛ در وضعیت فعلی main ادعای اجرای آن نمی‌شود.

## شکل پاسخ‌های چت (قرارداد پیشنهادی؛ هنوز در backend main پیاده‌سازی نشده)
- `GET /conversations` ⇒ `{ "conversations": [ { "id", "title", "lastMessage", "lastMessageAt", "unread" } ] }`
- `GET /conversations/{id}/messages?before=` ⇒ `{ "messages": [ { "id", "text", "mine", "createdAt", "status" } ] }`
- `POST /conversations/{id}/messages` با `{ "text" }` ⇒ `{ "message": { ... } }`

اتصال واقعی دوستان فقط پس از HTTPS Staging و E2E فعال می‌شود. اتصال چت علاوه بر این موارد، نیازمند پیاده‌سازی کامل ماژول conversation/message در backend است.
