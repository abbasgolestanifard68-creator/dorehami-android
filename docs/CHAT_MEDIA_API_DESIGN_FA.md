# طراحی فنی API فایل‌های چت دورهمی

وضعیت: سند طراحی؛ هنوز API آپلود/دریافت فایل پیاده‌سازی یا فعال نشده است.

## هدف و دامنه

افزودن ارسال عکس و پیام صوتی به گفت‌وگوهای مستقیم و گروهی، بدون تغییر رفتار فعلی پیام متنی و بدون فعال‌کردن مسیر Production. این تغییر باید افزایشی باشد و پیام‌رسانی متنی، محدودیت لینک‌ها و محدودیت‌های moderation فعلی را حفظ کند.

## یافته‌های بررسی شاخه مبنا

- ماژول پیام‌رسانی فعلی فقط endpointهای گفت‌وگو و پیام متنی دارد.
- سرویس ذخیره‌سازی خصوصی S3-compatible، امضای SigV4، بررسی HEAD و حذف نسخه دقیق شیء در ماژول امنیت/گزارش وجود دارد.
- سرویس ClamAV مبتنی بر INSTREAM موجود است.
- `ChatAttachmentExpiryWorker` در ماژول Messaging ثبت شده و انتظار جدول `chat_attachments` و ستون‌های `id, storage_key, object_version_id, expires_at, expired_at, next_delete_at, deletion_started_at, deletion_attempts, last_delete_error` را دارد.
- در شاخه مبنا، migration ایجادکننده جدول `chat_attachments` و API متناظر attachment پیدا نشد. بنابراین worker فعلی به‌تنهایی به معنی آماده‌بودن قابلیت فایل نیست و باید پیش از اجرا migration و lifecycle کامل به آن اضافه شود.

## قرارداد پیشنهادی API

همه endpointها نیازمند AccessTokenGuard هستند و شناسه کاربر فقط از توکن معتبر استخراج می‌شود.

1. `POST /conversations/:id/attachments`
   - ورودی: `clientAttachmentId`، `kind=image|voice`، `contentType`، `sizeBytes`، نام نمایشی اختیاری و محدودشده.
   - ابتدا عضویت فعال کاربر در گفت‌وگو بررسی شود.
   - محدودیت اندازه و allowlist نوع محتوا بر اساس kind اعمال شود.
   - intent با وضعیت `upload_pending` و کلید تصادفی غیرقابل حدس در مسیر quarantine ایجاد شود.
   - URL آپلود کوتاه‌عمر و هدرهای دقیق امضاشده برگردانده شود.
2. `POST /conversations/:id/attachments/:attachmentId/complete`
   - مالک intent، عضویت در گفت‌وگو، انقضای intent و idempotency بررسی شود.
   - HEAD روی object storage انجام شود؛ اندازه، MIME و version ID واقعی باید با intent تطبیق داشته باشد.
   - نبود version ID یا هر ناسازگاری باید fail-closed باشد.
   - وضعیت به `pending_scan` تغییر کند.
3. `GET /conversations/:id/attachments/:attachmentId/content`
   - عضویت فعلی در همان گفت‌وگو در هر درخواست مجدداً بررسی شود.
   - فقط وضعیت `clean` و نسخه دقیق اسکن‌شده قابل دریافت باشد.
   - URL دانلود کوتاه‌عمر، attachment و private/no-store باشد.
4. `DELETE /conversations/:id/attachments/:attachmentId`
   - حذف منطقی/درخواست حذف فقط طبق مالکیت و سیاست مجاز انجام شود؛ حذف فیزیکی worker با نسخه دقیق انجام می‌شود.
   - حذف نباید نسخه جدید یا نامشخصی از کلید را هدف بگیرد.

## مدل داده و چرخه عمر

Migration جدید باید جدول را با FK به conversations، conversation_members/users و در صورت نیاز chat_messages طراحی کند. حداقل داده‌ها: شناسه، گفت‌وگو، فرستنده، client id یکتا در محدوده گفت‌وگو/فرستنده، نوع رسانه، MIME، اندازه مورد انتظار، object key یکتا، object version ID، وضعیت اسکن، زمان‌های ایجاد/آپلود/اسکن، انقضای intent، درخواست حذف و فیلدهای retry.

وضعیت‌های موردنیاز: `upload_pending`, `pending_scan`, `scanning`, `clean`, `rejected`, `delete_pending`, `expired`.

- فایل تا پایان اسکن در quarantine خصوصی می‌ماند.
- worker با `FOR UPDATE SKIP LOCKED` کار را claim می‌کند؛ stale scanها باید قابل بازیابی باشند.
- اسکنر در دسترس نبود یا نتیجه نامشخص بود، فایل نباید clean تلقی شود.
- دانلود فقط پس از اسکن موفق و روی همان object version مجاز است.
- حذف فیزیکی فقط با object version ID دقیق مجاز است.
- `expires_at` برای فایل‌های چت تا زمان تصویب retention policy نباید به‌صورت پیش‌فرض مقداردهی شود؛ worker نباید سیاست نگهداری اختراع کند. انقضای intent آپلود از retention فایل نهایی جداست.

## کنترل‌های امنیتی

- بررسی عضویت و مجوز در تمام endpointها، نه صرفاً هنگام ایجاد intent.
- محدودیت نرخ و سهمیه per-user/per-conversation، حداکثر اندازه، تعداد intentهای باز و تعداد درخواست complete.
- کلید ذخیره‌سازی تصادفی و غیرقابل حدس؛ عدم افشای object key یا URL دائمی.
- allowlist جداگانه برای عکس و صوت؛ تطبیق MIME، اندازه و امضای فایل واقعی؛ رد فایل ناشناخته.
- اسکن ClamAV برای عکس و صوت؛ هر خطا یا timeout برابر عدم تأیید است.
- جلوگیری از replay، دوبار complete، race condition و دسترسی عضو حذف‌شده.
- پیام‌های متنی فعلی و قانون ممنوعیت لینک در چت تغییر نکند. فایل نباید مسیر دورزدن لینک‌ها یا moderation شود.
- bucket خصوصی، versioning و encryption باید پیش از فعال‌سازی واقعی تأیید شوند.

## تست‌های اجباری

- عضو و غیرعضو؛ عضو حذف‌شده؛ حدس شناسه attachment متعلق به گفت‌وگوی دیگر.
- intent منقضی، upload تکراری، complete تکراری و race هم‌زمان.
- اندازه/MIME/امضای ناسازگار، فایل بیش از حد، فایل مخرب، ClamAV unavailable/timeout/unknown.
- نبود version ID، version mismatch، نسخه جدید جایگزین‌شده و دانلود نسخه دقیق clean.
- دانلود pending/rejected/expired باید رد شود.
- حذف و retry، شکست storage، شکست ثبت نتیجه در DB، بازیابی worker پس از restart.
- آزمون یکپارچه Android/backend و بررسی اینکه feature flag تا تکمیل staging خاموش بماند.

## معیار پذیرش و انتشار

- migration از دیتابیس خالی و اجرای مجدد migrationها موفق باشد.
- backend typecheck/build/test و تست‌های integration سبز باشند.
- bucket خصوصی versioned و ClamAV واقعی در محیط staging آزمایش شوند.
- Android بتواند intent، upload، complete، وضعیت اسکن و دریافت عکس/صوت را end-to-end انجام دهد.
- تا پیش از تحقق تمام موارد، قابلیت پشت feature flag خاموش بماند؛ `Config.USE_FAKE_CHAT` و مسیرهای Production تغییر نکنند.
- هیچ migration روی دیتابیس واقعی و هیچ Production deployment بدون مجوز جداگانه انجام نشود.

## تصمیم‌های باز

- مدت نگهداری فایل‌های چت و شرایط حذف خودکار نیازمند تصمیم مالک است؛ این تصمیم از retention مدارک تخلف جداست.
- سقف‌های نهایی اندازه/تعداد فایل صوتی و تصویری باید در طراحی ظرفیت و تجربه کاربری تثبیت شوند؛ سقف اولیه 10 MiB می‌تواند صرفاً حد محافظتی نسخه اول باشد، نه تصمیم دائمی.
