# طرح اجرایی امنیت رسانه Stories — دورهمی

> وضعیت: سند طراحی/پیاده‌سازی؛ هیچ provider، bucket، scanner، credential یا worker عملیاتی در این PR ایجاد یا فعال نمی‌شود.

## 1. دامنه و تصمیم‌های ثابت محصول

- نسخه اول فقط تصویر است: JPEG، PNG و WebP؛ حداکثر ۱۰ MiB.
- هر Story دقیقاً ۲۴ ساعت پس از انتشار موفق منقضی می‌شود.
- فقط حساب فعال و احراز‌شده ۱۸+ می‌تواند منتشر کند یا Story ببیند.
- خواندن رسانه فقط برای دوستی پذیرفته‌شده دوطرفه مجاز است؛ block در هر جهت، دسترسی را فوراً می‌بندد.
- هیچ bucket عمومی، URL دائمی یا object key در API موبایل افشا نمی‌شود.
- Stories باید تا عبور از تمام gateها خاموش بماند.

## 2. وضعیت واقعی repository در ۲۸ دسامبر ۲۰۲۶

- Draft PR #162 شامل migration هسته Stories و feed metadata API است؛ merge نشده است.
- migration 028_stories_core.sql upload intent پنج‌دقیقه‌ای، محدودیت MIME/size، object version، view یکتا و cleanup queue را مدل می‌کند.
- در backend فعلی dependency برای AWS S3 SDK، S3Client، getSignedUrl، object-storage adapter، malware scanner، scheduler/worker یا queue consumer پیدا نشد.
- جدول support_attachments.scan_status صرفاً داده وضعیت اسکن را ذخیره می‌کند؛ وجود اسکنر واقعی را ثابت نمی‌کند و نباید به‌عنوان کنترل امنیتی Stories استفاده شود.
- در این مرحله هیچ آپلود، publish یا media read endpoint عملیاتی وجود ندارد.

## 3. معماری پیشنهادی provider-neutral

مرزهای برنامه باید مستقل از vendor بمانند:

- StoryObjectStorage: ایجاد upload grant محدود، خواندن metadata یک نسخه دقیق، خواندن stream یک نسخه دقیق، حذف یک نسخه دقیق.
- StoryContentScanner: دریافت stream یک نسخه دقیق و بازگرداندن فقط clean | infected | unavailable؛ هر خطا یا timeout برابر unavailable است.
- StoriesPublicationService: هماهنگ‌سازی intent، verify، scan، publish و audit.
- StoriesExpiryWorker: انقضا، enqueue حذف، حذف دقیق object version و retry.
- پیاده‌سازی provider باید S3-compatible و با AWS Signature V4 باشد؛ SDK رسمی و نسخه pin‌شده به‌جای امضای دستی درخواست‌ها ترجیح داده می‌شود. هیچ وابستگی جدیدی تا انتخاب provider و بررسی package-lock اضافه نشود.

## 4. چرخه آپلود و انتشار

1. Create intent — endpoint احراز هویت‌شده؛ قفل/بررسی حساب فعال و ۱۸+؛ validate MIME allowlist و size؛ تولید UUID تصادفی و object key سمت سرور؛ ایجاد story در upload_pending و intent یکتا با عمر حداکثر پنج دقیقه.
2. Upload grant — فقط PUT به یک object key مشخص، با content-length دقیق، MIME مورد انتظار، checksum در صورت پشتیبانی provider، و expiry کوتاه. grant یک‌بارمصرف از دید state برنامه است؛ تکرار completion یا تغییر owner/key رد می‌شود.
3. Quarantine — مقصد upload فقط private quarantine prefix/bucket است؛ public access و ACL عمومی ممنوع. Versioning باید فعال و قابل‌اثبات باشد. client نمی‌تواند key یا version را انتخاب کند.
4. Complete/verify — سرور metadata همان key را می‌خواند، version ID واقعی را pin می‌کند، size و checksum را بررسی می‌کند و object را به‌عنوان نسخه immutable ثبت می‌کند. mismatch یا نبود versioning موجب رد و عدم انتشار می‌شود.
5. Scan — scanner همان version ID را از storage می‌خواند؛ MIME واقعی با magic bytes تشخیص داده می‌شود، decode امن تصویر و محدودیت ابعاد/پیکسل اجرا می‌شود. infected به rejected و quarantine؛ unavailable، timeout یا خطای scanner هرگز به clean تبدیل نمی‌شود و انتشار متوقف می‌ماند.
6. Publish — فقط پس از نتیجه clean، در transaction دیتابیس با row lock و بررسی intent منقضی‌نشده/مصرف‌نشده، owner، version و state، published_at=now() و expires_at=published_at + 24 hours ثبت می‌شود. intent هم‌زمان مصرف می‌شود. هر completion تکراری idempotent است یا conflict می‌گیرد؛ هیچ مسیر bypass ندارد.

## 5. تحویل رسانه و مجوز دیدن

- GET /stories/:id/media باید قبل از امضای URL در هر درخواست دوباره بررسی کند: story published و unexpired، owner active/age-eligible، viewer active/age-eligible، friendship status accepted، و نبود block در هر دو جهت.
- فقط object key و version ثبت‌شده در دیتابیس به storage adapter داده می‌شود؛ هیچ پارامتر key/version از client پذیرفته نمی‌شود.
- signed GET URL کوتاه‌عمر (هدف اولیه حداکثر ۶۰ ثانیه)، فقط برای GET همان version و فقط private object. لینک در log، analytics یا crash report ثبت نمی‌شود.
- چون signed URL تا پایان TTL قابل استفاده است، revoke فوری در بازه TTL ممکن نیست؛ TTL کوتاه باید این پنجره را محدود کند. برای نیاز به revoke فوری، proxy-stream احراز هویت‌شده لازم است.
- ثبت view فقط پس از authorization موفق و در همان مسیر کنترل‌شده؛ unique constraint مانع view تکراری می‌شود.
- endpoint فهرست بینندگان فقط برای مالک Story است؛ هیچ API عمومی شمارنده/هویت بینندگان را افشا نمی‌کند.
- حذف دستی مالک، status را در transaction به deleted می‌برد و همان exact version را در cleanup queue قرار می‌دهد.

## 6. انقضا و پاک‌سازی قابل‌بازیابی

- worker باید due rows را با FOR UPDATE SKIP LOCKED و batch محدود claim کند.
- ابتدا story به وضعیت expired تغییر می‌کند و exact (story_id, object_key, object_version_id) به queue منتقل می‌شود؛ metadata پاک نمی‌شود تا حذف storage تأیید شود.
- حذف فقط با version ID دقیق؛ حذف key بدون version ID ممنوع است.
- حذف موفق queue را complete و object metadata را پاک/نشان‌گذاری می‌کند.
- خطاها با exponential backoff + jitter، سقف retry، error code غیرحساس و alert قابل مشاهده مدیریت می‌شوند. retry باید idempotent باشد.
- intentهای منقضی یا uploadهای نیمه‌کاره نیز با سیاست grace period و exact version پاک‌سازی می‌شوند؛ orphan sweep فقط با inventory امن و محدوده prefix اختصاصی انجام می‌شود.
- worker چند replica را با lock/lease یا SKIP LOCKED ایمن می‌کند؛ دو بار اجرا شدن نباید حذف اشتباه یا انتشار دوباره بسازد.

## 7. تنظیمات و secretها (فقط نام‌های پیشنهادی)

- STORIES_STORAGE_ENDPOINT, STORIES_STORAGE_REGION, STORIES_STORAGE_BUCKET
- STORIES_STORAGE_ACCESS_KEY_ID, STORIES_STORAGE_SECRET_ACCESS_KEY
- STORIES_STORAGE_FORCE_PATH_STYLE, STORIES_STORAGE_VERSIONING_REQUIRED=true
- STORIES_UPLOAD_GRANT_TTL_SECONDS (حداکثر 300)
- STORIES_MEDIA_URL_TTL_SECONDS (حداکثر 60)
- STORIES_SCANNER_ENDPOINT, STORIES_SCANNER_AUTH_SECRET, STORIES_SCANNER_TIMEOUT_MS
- STORIES_ENABLED باید پیش‌فرض false بماند.

مقادیر واقعی فقط در secret manager محیط مقصد ثبت می‌شوند؛ هرگز در Git، Paper، log یا چت ذخیره نمی‌شوند. Health/readiness باید storage versioning و scanner availability را جداگانه گزارش دهد، بدون افشای endpoint یا credential.

## 8. تست‌های اجباری پیش از staging

- Provider contract tests: private ACL/public access، versioning، exact-version HEAD/GET/DELETE، signed URL method/key/version/TTL، checksum و size.
- Adversarial upload tests: MIME spoofing، polyglot، malformed image، decompression bomb/pixel cap، oversized body، checksum mismatch، expired/replayed intent، wrong owner/key/version.
- Scanner tests: clean، infected، timeout، unavailable، malformed scanner response؛ تمام حالت‌های غیر-clean باید fail closed باشند.
- Authorization integration: stranger، pending/removed friendship، block از هر سمت، suspended/under-18 viewer/owner، expiry، owner-only viewers.
- Concurrency: duplicate completion، simultaneous publish، duplicate expiry worker، deletion retry، orphan sweep.
- Privacy: هیچ object key/version/signed URL یا viewer identity در feed و logهای عمومی نیست.
- End-to-end روی staging private bucket و scanner واقعی؛ با synthetic files فقط، نه محتوای کاربران.

## 9. Release gates

1. انتخاب provider و تأیید قابلیت versioning/private access در free/approved budget.
2. افزودن SDK رسمی و lockfile، adapter و contract tests.
3. provision کردن bucket و scanner در staging توسط مالک/با هزینه صفر یا اعتبار رایگان؛ هیچ پرداخت خودکار.
4. upload intent + completion + quarantine + scan + publication.
5. media authorization + owner-only viewers + delete + expiry worker.
6. staging E2E، abuse/security tests، restore/cleanup drill، monitoring/alerts.
7. بازبینی مستقل و تأیید مالک برای merge/feature flag/deployment.
8. اتصال Android فقط پس از عبور backend و staging از gateها.

## 10. موارد ممنوع تا عبور از gateها

- فعال‌کردن STORIES_ENABLED.
- نمایش دکمه آپلود یا نمایش feed واقعی در Android.
- استفاده از public bucket یا long-lived URLs.
- اعتماد به Content-Type یا checksum اعلامی client به‌تنهایی.
- انتشار هنگام scanner outage یا بدون object version ID.
- حذف object با key-only.
- اجرای migration روی staging/production یا deployment بدون مجوز جداگانه مالک.
