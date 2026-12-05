# رابط اندروید دوستان و حریم خصوصی

## دامنه این مرحله
- صفحه دوستان با پنج بخش: دوستان، درخواست‌های دریافتی، درخواست‌های ارسالی، کاربران مسدودشده و حریم خصوصی درخواست دوستی.
- ارسال درخواست بر اساس نام کاربری؛ پذیرش/رد درخواست ورودی؛ لغو درخواست خروجی؛ حذف دوست؛ مسدودسازی و رفع مسدودی.
- تنظیم حریم خصوصی دریافت درخواست روی یکی از سه مقدار `everyone`، `friends_of_friends` و `nobody`.
- نمایش وضعیت خالی واقعی از پاسخ API؛ هیچ دوست، درخواست یا مخاطب ساختگی در کلاینت ساخته نمی‌شود.
- استفاده از نشست ذخیره‌شده و تمدید خودکار access token در پاسخ 401.

## قرارداد شبکه
این UI از endpointهای زیر استفاده می‌کند:
- `GET /v1/friends`
- `GET /v1/friends/requests/incoming`
- `GET /v1/friends/requests/outgoing`
- `POST /v1/friends/requests`
- `POST /v1/friends/requests/:id/accept`
- `POST /v1/friends/requests/:id/reject`
- `POST /v1/friends/requests/:id/cancel`
- `DELETE /v1/friends/:userId`
- `GET /v1/users/blocked`
- `POST /v1/users/:userId/block`
- `DELETE /v1/users/:userId/block`
- `GET /v1/friends/privacy`
- `PATCH /v1/friends/privacy`

مدل‌های کلاینت از پاسخ‌های سرور خوانده می‌شوند. مجوز نهایی و کنترل بلاک در سرور باقی می‌ماند؛ UI جایگزین کنترل دسترسی backend نیست.

## ایمنی فعال‌سازی
- `Config.USE_FRIENDS_API = false` به‌صورت پیش‌فرض.
- تا زمانی که migration شماره ۱۷ و API در محیط آزمایشی HTTPS اجرا نشده و تست end-to-end با حساب‌های آزمایشی موفق نشده‌اند، صفحه فقط پیام آماده‌سازی نشان می‌دهد و هیچ درخواست شبکه‌ای نمی‌فرستد.
- هیچ تغییری در `main`، دیتابیس زنده یا Production انجام نشده است.
- این مرحله به دفترچه تلفن دستگاه دسترسی نمی‌گیرد و مخاطبان را بارگذاری نمی‌کند.

## بررسی لازم پیش از فعال‌سازی
1. اجرای migration در دیتابیس آزمایشی و تأیید idempotency.
2. تست حساب‌های دوطرفه برای send/accept/reject/cancel/remove/block/unblock.
3. بررسی پاسخ‌های 401 و refresh rotation.
4. تست RTL، اندازه صفحه کوچک، حالت شبکه ضعیف و پیام‌های خطا.
5. فعال‌کردن feature flag فقط در build آزمایشی پس از موفقیت تست‌ها.
