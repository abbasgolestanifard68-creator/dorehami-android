# راهنمای مهاجرت دیتابیس دورهمی

## رفتار runner

- همه runnerها پیش از خواندن فهرست migrationها، یک PostgreSQL advisory lock با کلید ثابت `20261228` می‌گیرند.
- قفل session-level تا پایان بررسی و اجرای همه migrationها روی همان اتصال نگه داشته می‌شود؛ با قطع اتصال runner نیز PostgreSQL قفل را آزاد می‌کند.
- هر migration در transaction مستقل اجرا می‌شود؛ SQL و ثبت نام/checksum در همان transaction commit می‌شوند.
- فایل‌ها بر اساس نام کامل و به ترتیب lexical مرتب می‌شوند. نام فایل شناسه migration است؛ پیشوند عددی به‌تنهایی شناسه نیست.
- برای هر فایل، SHA-256 محتوای UTF-8 پس از یکسان‌سازی پایان‌خط‌های CRLF/LF در `schema_migrations.checksum` ثبت می‌شود.
- اگر migration قبلاً اجرا شده باشد و checksum فعلی با مقدار ثبت‌شده برابر نباشد، runner متوقف می‌شود. migration اعمال‌شده را ویرایش نکنید؛ migration جدید بسازید.

## ارتقا از runner قدیمی

نسخه قدیمی فقط `name` و `applied_at` را ذخیره می‌کرد. runner جدید ستون `checksum` را به‌صورت additive اضافه می‌کند. ردیف‌های قدیمی که checksum ندارند، یک‌بار با محتوای فعلی فایل baseline می‌شوند؛ این کار سابقه قبلی را بازسازی نمی‌کند، اما از زمان baseline هر تغییر بعدی را آشکار می‌کند.

## بررسی وضعیت

```sql
SELECT name, checksum, applied_at
FROM schema_migrations
ORDER BY name;
```

هر ردیف باید checksum شصت‌وچهار کاراکتری SHA-256 داشته باشد. تست CI مقدار ذخیره‌شده را با checksum فایل‌های موجود مقایسه می‌کند و دو runner را برای اثبات انتظار روی advisory lock هم‌زمان اجرا می‌کند.

## محدودیت rollout

این قفل فقط بین نسخه‌هایی هماهنگ‌کننده است که همین قرارداد advisory lock را اجرا می‌کنند. هنگام نخستین rollout، runner قدیمی‌ای که قفل را نمی‌شناسد نباید هم‌زمان با runner جدید migration اجرا کند. migration عملیاتی، backup، restore و هر تغییر محیط زنده همچنان نیازمند بررسی و اقدام جداگانه مالک است.

هیچ migration روی دیتابیس production یا staging پایدار در جریان این تغییر اجرا نشده است؛ CI فقط دیتابیس disposable خود را به‌کار می‌برد.
