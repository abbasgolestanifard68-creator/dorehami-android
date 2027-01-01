# قرارداد فنی عکس پروفایل دورهمی — پیش‌نویس پذیرش

وضعیت: طراحی آماده بازبینی؛ هنوز پیاده‌سازی نشده و هیچ تصویر واقعی آپلود یا ذخیره نمی‌شود. این قابلیت مستقل از Stories است، هرچند می‌تواند از adapter ذخیره‌سازی خصوصی و scanner مشترک استفاده کند.

## هدف کاربر

- در ثبت‌نام و ویرایش پروفایل، کاربر بتواند یک تصویر را از گالری انتخاب کند.
- پیش‌نمایش، برش مربعی، جابه‌جایی/بزرگ‌نمایی و امکان حذف انتخاب پیش از ذخیره ارائه شود.
- عکس فقط پس از تکمیل آپلود، بررسی نوع و ابعاد واقعی تصویر، اسکن ضدویروس و انتشار نسخه صحیح به‌عنوان عکس پروفایل ثبت شود.
- در صورت شکست شبکه یا اسکن، عکس قبلی دست‌نخورده بماند و خطا به کاربر نمایش داده شود.

## معماری پیشنهادی

1. اندروید از Android Photo Picker استفاده کند؛ دسترسی کامل به کتابخانه عکس یا مجوز گسترده storage لازم نباشد.
2. کلاینت فقط تصویر انتخاب‌شده را به upload intent کوتاه‌عمر و یک‌بارمصرف متصل کند؛ کلید object را سرور تولید کند.
3. Storage خصوصی و versioned باشد؛ Android هیچ credential یا کلید دائمی ذخیره‌سازی دریافت نکند.
4. تکمیل آپلود به معنی انتشار نیست. Backend نسخه دقیق object را با HEAD و checksum تأیید کند، آن را در quarantine نگه دارد و از مسیر Sharp + ClamAV بررسی کند.
5. فقط پس از decode موفق، MIME واقعی، ابعاد/پیکسل مجاز و نتیجه clean، نسخه همان object منتشر و reference پروفایل در DB به‌صورت اتمیک عوض شود.
6. عکس قبلی تا زمان موفقیت عکس جدید باقی بماند. بعد از تعویض موفق، نسخه دقیق قبلی در cleanup queue ثبت شود؛ حذف هرگز فقط با object key انجام نشود.
7. حذف عکس پروفایل ابتدا reference کاربر را پاک و سپس exact VersionId را با worker قابل retry حذف کند.
8. عکس پروفایل دائمی است و نباید از TTL بیست‌وچهارساعته Stories استفاده کند. Lifecycle مربوط به Stories نباید objectهای profile را حذف کند.

## محدودیت فایل و پردازش

- فرمت‌های اولیه: JPEG، PNG و WebP؛ SVG، GIF، فایل متحرک و HEIC در نسخه اول پذیرفته نشوند مگر decoder و سیاست روشن اضافه شود.
- سقف پیشنهادی فایل اصلی: ۵ MiB؛ سقف پیکسل/ابعاد باید سمت سرور enforce شود.
- MIME ارسالی کلاینت کافی نیست؛ نوع واقعی فایل از محتوای decodeشده تعیین شود.
- فایل خراب، چندفرمتی، بیش‌ازحد بزرگ، با ابعاد غیرمجاز، timeout scanner یا unavailable بودن storage/scanner باید fail-closed شود.
- metadata حساس تصویر مانند EXIF/GPS پیش از انتشار حذف شود.
- خروجی مشتق‌شده thumbnail باید سمت سرور ساخته شود؛ تصویر اصلی و thumbnail هر دو versioned و قابل حذف دقیق باشند.
- preview و crop محلی صرفاً قبل از upload است و نباید قبل از انتشار موفق به‌عنوان عکس ذخیره‌شده نشان داده شود.

## API پیشنهادی

- POST /v1/me/profile/avatar/upload-intent
  - ورودی: media type و size مورد انتظار.
  - خروجی: intentId، object key opaque سمت سرور، URL امضاشده کوتاه‌عمر و headerهای الزامی.
- POST /v1/me/profile/avatar/complete
  - ورودی: intentId و metadata لازم برای verify.
  - خروجی: وضعیت scanning/published؛ URL خصوصی یا object key هرگز در پاسخ عمومی افشا نشود.
- GET /v1/me/profile
  - پروفایل خود کاربر و وضعیت avatar.
- GET /v1/users/:username/profile
  - اطلاعات مجاز پروفایل، به‌همراه avatar reference یا URL موقت فقط پس از authorization.
- DELETE /v1/me/profile/avatar
  - حذف reference فعلی و enqueue حذف نسخه دقیق.
- APIهای تغییر تصویر فقط با هویت استخراج‌شده از bearer token مجاز باشند؛ userId ارسالی کلاینت منبع مجوز نیست.

نام endpointها و شکل نهایی پاسخ باید در API_CONTRACT و OpenAPI تأیید شود.

## مدل داده پیشنهادی

جدول مستقل user_profile_media با حداقل این فیلدها:
- id، owner_user_id، object_key یکتا، object_version_id، checksum_sha256، media_type، size_bytes.
- state شامل upload_pending، pending_scan، scanning، published، rejected، deleted.
- created_at، published_at، deleted_at و audit actor/request identifiers.

در جدول users فقط reference جاری avatar ذخیره شود؛ فایل یا plaintext URL در users قرار نگیرد. قیود باید اطمینان دهند هر کاربر حداکثر یک avatar جاری دارد و reference فقط به media متعلق به همان مالک اشاره می‌کند. حذف کاربر، جایگزینی تصویر و شکست worker باید قابل audit و retry باشند.

## مجوزها و حریم خصوصی — تصمیم محصولی باز

پیاده‌سازی نمایش تا زمان تصویب یکی از این سیاست‌ها متوقف بماند:
- همه کاربران می‌توانند عکس کوچک‌شده پروفایل را ببینند؛
- فقط دوستانی که درخواست دوستی متقابل پذیرفته‌شده دارند؛
- هر کاربر بتواند visibility را بین «همه»، «دوستان پذیرفته‌شده» و «هیچ‌کس» تنظیم کند.

پیشنهاد طراحی برای کمینه‌کردن افشای پیش‌فرض: «دوستان پذیرفته‌شده»؛ اما این صرفاً پیشنهاد است و تا تأیید مالک policy اجرایی نمی‌شود. هر نوع block در هر یک از دو جهت باید نمایش را حذف کند. حساب غیرفعال/معلق و کاربر فاقد صلاحیت سنی نباید تصاویر خصوصی را دریافت کنند. URLهای signed باید کوتاه‌عمر باشند و token یا object key پایدار در analytics/log ثبت نشود.

## آزمون‌های اجباری

- Photo Picker با انتخاب/لغو انتخاب، preview، crop و retry.
- فایل مجاز clean، MIME جعلی، فایل خراب، فایل بیش از ۵ MiB، ابعاد/پیکسل غیرمجاز و EXIF GPS.
- EICAR در مسیر scanner واقعی و timeout/unavailable؛ همه باید fail-closed باشند.
- cross-user upload intent، completion، download و delete رد شود.
- block دوطرفه، pending friendship، removed friendship، account suspended و visibility policy.
- تعویض دو تصویر هم‌زمان: فقط آخرین reference معتبر فعال شود و نسخه قبلی هرگز پیش از انتشار موفق تصویر جدید حذف نشود.
- duplicate/replay completion، stale intent، retry worker و exact VersionId deletion.
- restore/rollback: اگر publish شکست خورد، avatar قبلی فعال بماند.
- هیچ image URL یا credential خصوصی در log/پاسخ عمومی نشت نکند.

## گیت اجرا

تا زمان تصویب visibility، تکمیل provider staging، آزمون قرارداد storage/scanner روی build مشخص، backend authorization E2E و تأیید مالک:
- Photo Picker در ثبت‌نام فعال نشود؛
- avatar placeholder یا انتخاب محلی به‌عنوان عکس ذخیره‌شده معرفی نشود؛
- هیچ object واقعی کاربر یا bucket پایدار provision نشود.
