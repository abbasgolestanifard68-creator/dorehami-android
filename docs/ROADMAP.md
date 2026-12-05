# نقشه راه اجرایی دورهمی

> مرجع وضعیت و اولویت‌های فنی از ۱۴۰۵/۰۹/۱۴: [برنامه آمادگی فنی](TECHNICAL_READINESS_PLAN_FA.md). این فایل خلاصه اجرایی است؛ اسناد تاریخی نباید بر تصمیم‌های جدید محصول مقدم شوند.

## وضعیت فعلی تأییدشده
- Android: Kotlin و Jetpack Compose؛ ورود با نام کاربری/رمز عبور و ثبت کلید بیومتریک P-256 در Android Keystore.
- Backend: NestJS و PostgreSQL؛ احراز هویت username/password و device-signature در شاخه توسعه پیاده‌سازی شده است.
- پیام‌رسانی: API متنی direct/group و repository اندروید موجود است؛ فهرست گفتگوها نوع direct/group را برمی‌گرداند و صفحه خانه سه تب چت خصوصی، گروه‌ها و تیک‌ها دارد. `Config.USE_FAKE_CHAT=true` باقی می‌ماند تا staging و E2E موفق شوند.
- ماندگاری گروه: سیاست جاری ۲۴ ساعت از زمان ارسال است؛ worker پاکسازی پیام‌های گروهی قدیمی و فیلتر API از نمایش پیام‌های قدیمی‌تر را اجرا می‌کند. رسانه‌های گروهی هنگام تکمیل API رسانه باید همین TTL را بگیرند.
- پشتیبانی و ایمنی: تیکت، گزارش، تصمیم moderation، appeal، محدودیت ارسال، پنل staff و SSE پیاده‌سازی پایه دارند.
- مدارک گزارش: مسیر ذخیره‌سازی خصوصی و اسکن پیاده‌سازی پایه دارد؛ S3 واقعی، bucket versioning و ClamAV provision نشده‌اند.
- Chat media: schema/retention/deletion worker موجود است؛ upload/content API و اسکن اختصاصی رسانه چت هنوز پیاده نشده است.
- CI روی commit مبنا `ec08163054928338c1c330e3d229af7517f218f5` برای Backend و Debug APK موفق بوده است؛ این مدرک، تست دستگاه یا آمادگی Production نیست.

## مرحله P0 — پیش‌نیازهای صحت و امنیت
1. همسان‌سازی اسناد احراز هویت با تصمیم فعلی username/password + biometric و حذف تناقض‌های مستنداتی OTP.
2. تست E2E ثبت‌نام، ورود رمز، ورود بیومتریک، ثبت/لغو کلید، refresh rotation، logout و lockout.
3. بازبینی کامل قرارداد API و تطبیق مسیرها/شکل payload کلاینت و سرور.
4. آماده‌سازی migration و پایگاه‌داده staging؛ تست migration از صفر و اجرای مجدد.
5. provision ذخیره‌سازی خصوصی + versioning + encryption + ClamAV و تست fail-closed.
6. تست ماتریس RBAC، moderation race conditions، کنترل دسترسی به گزارش‌ها و فایل‌ها.
7. مدیریت secrets، CORS/HTTPS، rate limits چند replica و audit.

## مرحله P1 — قابلیت‌های اصلی محصول
1. رسانه چت: upload intent، quarantine، scan، content authorization و حذف نسخه دقیق.
2. WebSocket پیام‌رسانی، delivery/read receipts، reconnect و اعلان push.
3. Room و صف آفلاین مقاوم به قطع شبکه.
4. دوستان، block، پروفایل و privacy controls.
5. گروه‌ها و moderation واژگان فضاهای عمومی.
6. استوری با انقضای ۲۴ ساعت و محدودیت مخاطب مصوب.
7. نقشه فقط هنگام استفاده، با مجوز صریح و شعاع ۲۵ کیلومتر.
8. تماس صوتی/تصویری و زیرساخت signaling/TURN.

## مرحله P2 — عملیات و مقیاس
- Redis مشترک، pub/sub، CDN، backup/restore، monitoring/alerting، runbooks.
- تست فشار و ظرفیت، تست امنیتی خودکار و مستقل، تست بازیابی و حذف داده.
- تعیین retention مدارک گزارش و legal hold با تصمیم مالک؛ مدت آن حدس زده نشود.

## مرحله P3 — انتشار
- تست دستگاه واقعی و نسخه‌های Android، دسترس‌پذیری، RTL و شبکه ضعیف.
- Release امضاشده، R8/ProGuard، نگهداری کلید امضا خارج از Git.
- حداقل نسخه اجباری، rollout/rollback، بررسی حقوقی متن قوانین و حریم خصوصی.
- پشتیبانی عملیاتی، پاسخ به رخداد و آماده‌سازی کانال‌های توزیع.

## قواعد اجرایی
- همه تغییرات روی شاخه feature مستقل و از طریق PR؛ `main` دست‌نخورده.
- هیچ merge، Production deploy، خرید یا اعطای دسترسی حساس بدون تأیید مالک.
- هیچ feature flag پیش از عبور تست E2E روشن نمی‌شود.
- همه قابلیت‌های مصوب حفظ می‌شوند؛ اولویت‌بندی به معنی حذف قابلیت نیست.
