# نقشه دورهمی — قرارداد حریم خصوصی و حضور مکانی

## قواعد ثابت محصول
- مکان‌یابی فقط با اجازهٔ صریح کاربر فعال می‌شود.
- فقط هنگام نمایش صفحهٔ نقشه و در حالت foreground مکان تازه ارسال می‌شود؛ هیچ background service یا location permission پس‌زمینه اضافه نمی‌شود.
- شعاع جست‌وجو در سرور ثابت و برابر ۲۵٬۰۰۰ متر است؛ کلاینت نمی‌تواند مرکز یا شعاع دلخواه برای کاوش کاربران دیگر ارسال کند.
- مختصات دقیق دیگران هیچ‌وقت از API خارج نمی‌شود. سرور مختصات نمایش را به شبکهٔ ۲۵۰ متری snap می‌کند و فاصله را در بازه‌های زیر می‌دهد: کمتر از ۱km، ۱–۳km، ۳–۱۰km، ۱۰–۲۵km.
- تنها حساب‌های فعال و واجد شرط سنی، دارای consent فعال و location تازه نمایش داده می‌شوند.
- هر block در هر یک از دو جهت، نمایش دو کاربر به یکدیگر را حذف می‌کند.
- آخرین موقعیت پس از ۱۲۰ ثانیه بدون update منقضی می‌شود؛ logout، حذف دستی موقعیت یا لغو consent آن را فوراً حذف می‌کند.
- هیچ تاریخچهٔ مسیر یا مکان ساخته نمی‌شود.

## API
- `PATCH /v1/map/consent`: فعال‌سازی با `enabled=true, consentVersion="1.0"`؛ لغو با `enabled=false`.
- `PUT /v1/map/location`: مختصات، دقت، timestamp تازه و assertion `foreground=true`.
- `DELETE /v1/map/location`: پنهان‌سازی فوری مکان جاری بدون حذف consent.
- `GET /v1/map/nearby`: مرکز از مکان ثبت‌شدهٔ خود کاربر؛ شعاع ثابت ۲۵km؛ حداکثر ۱۰۰ نتیجه.

## Subscription gate
قبل از رسیدن threshold و تا پایان grace period، دسترسی نقشه رایگان است. پس از بازشدن purchase در policy فعلی، حساب فاقد entitlement فعال از API نقشه پاسخ 403 می‌گیرد. تعریف دقیق «حساب واجدشرایط» برای شمارش ۲۰۰٬۰۰۰ نفر در مدل username/multi-account هنوز باید توسط مالک تصویب شود؛ تا آن زمان هیچ scheduler نباید threshold را ثبت کند.

## محدودیت صداقت فنی
- فیلد `foreground` فقط assertion کلاینت است؛ backend به‌تنهایی نمی‌تواند foreground بودن واقعی سیستم‌عامل را اثبات کند. کنترل foreground در کلاینت انجام می‌شود و TTL کوتاه، presence را بعد از توقف update پاک می‌کند.
- این PR فقط API و schema را اضافه می‌کند؛ هنوز هیچ سرور/Staging، SDK نقشه، license، کلید provider یا رابط نقشهٔ واقعی متصل نشده است.
- Neshan در طرح نقشهٔ Android انتخاب شده، اما SDK به license معتبر وابسته است که باید برای package name و SHA1 امضا تهیه شود. تا وقتی مالک فایل license را فراهم نکند، dependency و resource آن وارد مخزن نمی‌شود.
- اتصال entitlement به map API طبق policy فعلی پیاده شده؛ تأیید نهایی سیاست حفظ دسترسی cohort اولیه و تعریف eligible account پیش از فعال‌سازی threshold لازم است.

## کنترل‌های امنیتی
- اعتبارسنجی latitude/longitude، accuracy، timestamp و نرخ درخواست.
- فقط توکن bearer معتبر؛ شناسهٔ کاربر از session استخراج می‌شود، نه body.
- server-side consent و entitlement checks.
- query مکانی با PostGIS `ST_DWithin` و index مکانی GiST.
- فیلتر وضعیت حساب، شرط سن، consent، expiry و blockهای دوطرفه.
- پاسخ بدون مختصات دقیق و بدون فاصلهٔ دقیق.
