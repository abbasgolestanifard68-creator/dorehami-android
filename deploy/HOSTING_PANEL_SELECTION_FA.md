# انتخاب پنل و میزبانی دورهمی — ارزیابی گزینه‌های داخلی و بدون ترمینال

**تاریخ بررسی:** ۲۸ دسامبر ۲۰۲۶
**وضعیت:** هیچ ارائه‌دهنده‌ای انتخاب یا خریداری نشده است. قیمت‌ها و قابلیت‌ها از صفحات عمومی استخراج شده‌اند و پیش از خرید باید در پنل/پشتیبانی تأیید شوند.

## نتیجه مهم درباره گزینه‌های خارجی

- **HOSTKEY رد شد:** شرایط رسمی این شرکت ثبت‌نام و ارائه سرویس به شهروندان یا ساکنان ایران را ممنوع کرده است. با وجود Portainer از پیش نصب‌شده و دیتاسنتر ترکیه، برای این پروژه گزینه قابل اتکایی نیست.
- **INTROSERV رد شد:** صفحه رسمی محدودیت کشورها صراحتاً می‌گوید در حال حاضر به مشتریان داخل ایران خدمات میزبانی ارائه نمی‌کند.
- **Dokploy Cloud و Coolify/Dokploy خودمیزبان** فعلاً انتخاب نمی‌شوند: طرح Cloud پولی و خارجی است و موقعیت/شرایط دسترسی هنوز روشن نیست؛ نسخه‌های self-hosted نیز برای نصب اولیه فرمان SSH/ترمینال می‌خواهند.

منابع شرایط:
- HOSTKEY Terms: https://hostkey.com/about-us/legal/
- INTROSERV Country limitations: https://introserv.com/docs/getting-started/account-registration-and-verification/country-specific-limitations/
- Dokploy Cloud: https://docs.dokploy.com/docs/core/cloud
- Coolify install: https://coolify.io/docs/start-with-self-hosted

## معیارهای غیرقابل‌مذاکره

1. ایجاد و مدیریت سرویس، متغیرهای محرمانه، انتشار، مشاهده لاگ، health و rollback از پنل وب؛ بدون SSH/ترمینال برای مالک.
2. استقرار از GitHub یا Dockerfile / image خصوصی و پشتیبانی از GHCR.
3. PostgreSQL با PostGIS، Redis، و فضای رسانه خصوصی S3-compatible.
4. backup خارج از دیسک اصلی و بازیابی آزمایش‌پذیر از پنل.
5. HTTPS و دامنه اختصاصی، شبکه خصوصی بین API و دیتابیس، و MFA برای حساب مدیریت.
6. امکان افزایش منابع/نمونه‌ها و شفافیت سقف منابع و هزینه.
7. پشتیبانی کتبی از مشتری حقیقی، پرداخت، محل نگهداری داده، ترافیک و دسترسی شبکه.

## نامزدهای داخلی

| گزینه | قابلیت‌های مستندشده | سازگاری با دورهمی | مواردی که هنوز باید تأیید شود |
|---|---|---|---|
| **سکو کلود (Sakoo Cloud) — PaaS + DBaaS + S3** | GitHub CI/CD، Dockerfile، HTTPS خودکار، rollback نسخه؛ PostgreSQL با PostGIS، Redis؛ backup دیتابیس تا هر ساعت و نگهداری ۱ تا ۳۰ روز؛ S3 با versioning و Object Lock. | **نامزد قوی برای معماری مدیریت‌شده**؛ نیاز به سرور خام و نصب پنل را حذف می‌کند. API، PostGIS، Redis و رسانه می‌توانند سرویس‌های جدا در یک پروژه باشند. | باید اجرای migration سفارشی NestJS در release stage، رفتار private GHCR، سقف ترافیک/هزینه، restore واقعی، دسترسی حساب و SLA آزمایش شود. Docker Compose مستقیم در مستندات PaaS تأیید نشده؛ معماری باید به سرویس‌های جدا تقسیم شود. |
| **گردو کلاد (Gerdoo) — PaaS** | اتصال GitHub/GitLab از پنل، Dockerfile چندمرحله‌ای، HTTPS، logs و metrics؛ افزونه PostgreSQL/PostGIS و Redis؛ backup روزانه PostgreSQL و بازیابی از پنل؛ اجرای دستور کوتاه از پنل برای migration؛ ۱۴ روز آزمایشی و اعتبار هدیه ۱۰۰هزار تومان. | **نامزد قوی برای شروع آزمایشی**؛ NestJS Dockerfile قابل ساخت است و DB/Redis مدیریت‌شده دارد. | filesystem سرویس موقت است؛ دیسک/MinIO backup خودکار ندارد. Redis backup روزانه دارد اما بازیابی از پنل ندارد. اجرای دستور migration در پنل محدودیت ۶۰ ثانیه دارد. Compose مستقیم تأیید نشده؛ باید سرویس‌ها جدا شوند. |
| **پویان آی‌تی — سرویس ابری Docker** | Docker Compose، Docker Hub/private registry، SSL، مانیتورینگ و restart خودکار، موقعیت ایران/اروپا. پلن ایران استاندارد: ۲ هسته/۴GB/۴۰GB/۱۵ کانتینر با backup هفتگی و قیمت اعلامی ۱٬۲۲۶٬۰۰۰ تومان ماهانه؛ حرفه‌ای: ۴ هسته/۸GB/۸۰GB/۴۰ کانتینر با backup روزانه و قیمت اعلامی ۲٬۱۴۶٬۰۰۰ تومان ماهانه. | **نامزد قوی برای کمترین تغییر نسبت به Compose فعلی**؛ از نظر Compose و تعداد سرویس‌ها نزدیک‌ترین گزینه است. | صفحه عمومی جزئیات دقیق UI، Git-based stack، GHCR token، مدیریت secrets، مشاهده logs و restore را به‌قدر کافی مشخص نمی‌کند. باید demo و پاسخ کتبی بگیریم؛ معلوم نیست مالک بتواند تمام عملیات را فقط از پنل انجام دهد. |
| **هاست‌ایران / Hashe.me PaaS** | اجرای Docker Image اختصاصی، انتخاب منابع، مشاهده لاگ و مصرف و مقیاس‌پذیری. | گزینه پشتیبان برای اجرای API به شکل image. | پشتیبانی PostGIS، Redis، S3، backup/restore، migration و مدیریت چند سرویس در مستندات بررسی‌شده کافی نیست. |

منابع داخلی:
- Sakoo PaaS: https://sakoocloud.ir/paas/
- Sakoo DBaaS: https://sakoocloud.ir/databases/
- Sakoo S3: https://sakoocloud.ir/object-storage/
- Gerdoo PaaS: https://gerdoo.cloud/products/paas
- Gerdoo docs: https://docs.gerdoo.cloud/
- Pouyan IT Docker Cloud: https://pouyanit.com/cloud-paas-docker/
- Hashe.me PaaS: https://hashe.me/landing/paas

## معماری پیشنهادی برای مسیر بدون ترمینال

**مسیر PaaS مدیریت‌شده (پیشنهاد اول برای نمونه آزمایشی):**
- API NestJS به‌عنوان یک سرویس مستقل، از GitHub یا Dockerfile.
- PostgreSQL با افزونه PostGIS به‌عنوان دیتابیس اصلی.
- Redis فقط برای cache/session/rate-limit و نه منبع یگانه داده.
- S3-compatible object storage خصوصی برای عکس‌ها و رسانه‌ها؛ لینک‌های موقت و دسترسی کنترل‌شده.
- HTTPS، دامنه و ingress از خود پلتفرم؛ Caddy و Docker Compose روی سرور لازم نیستند.
- migration به‌عنوان مرحله انتشار سفارشی یا job کنترل‌شده از پنل؛ قبل از اجرای migration backup گرفته شود.
- GitHub Actions برای build/test و در صورت پشتیبانی، فراخوانی deploy hook پس از تأیید CI؛ secret فقط در GitHub Secrets یا پنل provider.

**مسیر Docker Compose مدیریت‌شده (گزینه دوم):**
- حفظ Compose فعلی با PostGIS، Redis، API، migration runner و Caddy.
- فقط در صورتی انتخاب شود که ارائه‌دهنده، ویرایش/استقرار Compose، secrets، GHCR private registry، backup و restore را همگی از UI موبایل‌پسند ارائه دهد.
- Caddy و پنل مدیریت نباید برای پورت‌های 80/443 با هم تداخل داشته باشند.

## نکات فنی که قبل از مهاجرت باید حل شوند

- Compose فعلی برای VPS/Portainer نوشته شده و مستقیماً معادل یک سرویس PaaS نیست؛ برای PaaS باید Caddy و سرویس‌های DB/Redis از stack حذف و با add-onهای مدیریت‌شده جایگزین شوند.
- API باید فقط از متغیر PORT پلتفرم گوش کند؛ DB/Redis از envهای تزریق‌شده دریافت شوند.
- برای NestJS migration، دستور release باید صریح، idempotent و محدود به یک اجرا باشد. در Sakoo قابلیت release command باید با پشتیبانی تأیید شود؛ در Gerdoo اجرای command از UI حداکثر ۶۰ ثانیه است.
- فایل‌سیستم محلی سرویس‌های PaaS موقت است؛ هیچ رسانه یا داده مهمی نباید روی آن ذخیره شود.
- در Gerdoo backup روزانه PostgreSQL از پنل قابل بازیابی است؛ Redis backup قابل restore از پنل ندارد؛ دیسک سرویس و MinIO backup خودکار ندارند.
- در Sakoo backup PostgreSQL زمان‌بندی‌پذیر است و فایل‌های backup جدا از دیسک دیتابیس نگهداری می‌شوند؛ Redis در جدول backup مدیریت‌شده قرار ندارد. برای رسانه از S3 خصوصی، versioning و Object Lock استفاده شود.
- برای رشد تا ۵۰هزار کاربر فعال روزانه و ۵ تا ۱۰هزار هم‌زمان، هیچ پلن پایه‌ای بدون آزمون بار و تأیید سقف شبکه/DB تأیید نمی‌شود. ابتدا staging و تست تدریجی لازم است.

## گیت پیش از خرید یا فعال‌سازی پولی

1. از هر نامزد، پاسخ کتبی درباره حساب حقیقی، روش پرداخت، کشور محل داده و SLA بگیریم.
2. در محیط آزمایشی، GitHub → build → deploy → logs → rollback را بدون CLI/SSH اجرا کنیم.
3. PostGIS extension، Redis private networking، S3 upload/download و URL موقت را آزمایش کنیم.
4. backup را بسازیم، در محیط جدا restore کنیم و RPO/RTO واقعی را اندازه بگیریم.
5. قیمت ماهانه را با منابع واقعی، ترافیک خروجی، فضای رسانه، backup و مالیات محاسبه کنیم.
6. تا پایان این موارد، هیچ خرید، ثبت‌نام پولی، DNS یا deploy production انجام نشود.

## وضعیت تصمیم

**پیشنهاد فعلی: ابتدا staging رایگان/اعتباری روی Gerdoo یا Sakoo و ارزیابی واقعی پنل؛ هم‌زمان از پویان آی‌تی demo پنل Compose و restore بگیریم.** انتخاب نهایی بین PaaS و Compose-managed بعد از این تست‌هاست. این رویکرد احتمال نیاز به SSH/ترمینال را به حداقل می‌رساند و شاید اصلاً خرید VPS خام را حذف کند.


## بررسی سازگاری واقعی کد فعلی با PaaS

بررسی read-only شاخه استقرار نشان داد:

- API در NestJS مقدار PORT را می‌خواند و روی 0.0.0.0 گوش می‌دهد؛ DATABASE_URL و REDIS_URL نیز از environment خوانده می‌شوند. در production، RATE_LIMIT_STORAGE باید redis باشد و RATE_LIMIT_KEY_SECRET حداقل ۳۲ کاراکتر داشته باشد.
- Dockerfile فعلی چندمرحله‌ای است، اما آخرین stage آن migrate است. بنابراین PaaSهایی که بدون تعیین target آخرین stage را build می‌کنند، ممکن است به‌جای API، image مهاجرت را اجرا کنند. قبل از استفاده باید target runtime صریحاً قابل تنظیم باشد یا Dockerfile مخصوص PaaS ساخته شود.
- runtime image فعلی tsx و فایل‌های migration را همراه ندارد؛ پس اجرای npm run migrate از داخل API container فعلی ممکن نیست. migration باید از image جداگانه/Release Job مناسب پلتفرم اجرا شود. این نکته در تصمیم بین Compose و PaaS تعیین‌کننده است.
- healthcheck در Dockerfile فعلی به پورت 3000 اشاره می‌کند. تا وقتی PORT=3000 در پنل ثابت نگه داشته شود درست است؛ اگر provider پورت دیگری تزریق کند باید healthcheck/پیکربندی با آن تطبیق داده شود.
- health endpoints موجودند: /v1/health/live و /v1/health/ready. readiness به اتصال دیتابیس وابسته است.
- سرویس فعلی هنوز media/S3 integration عملیاتی ندارد؛ S3 در این مرحله فقط نیاز معماری است، نه قابلیت پیاده‌شده.

**نتیجه:** هیچ ادعایی مبنی بر deploy آماده روی Gerdoo/Sakoo نمی‌کنیم. ابتدا باید یک PaaS-specific image/release workflow یا راه‌حل Compose-managed ساخته و در staging واقعی آزمایش شود. این تغییر کد/پیکربندی در PR جداگانه و پس از بررسی کامل انجام می‌شود.


## بازبینی تکمیلی: سکو کلود نامزد اول فنی شد

بررسی مستندات رسمی سکو کلود در ۲۸ دسامبر ۲۰۲۶ یک قابلیت تعیین‌کننده را روشن کرد: **Release Phase**.

- Release Phase پس از ساخت image و پیش از جایگزینی نسخه فعال اجرا می‌شود؛ اگر فرمان ناموفق باشد، image جدید deploy نمی‌شود و نسخه قبلی آنلاین می‌ماند.
- فرمان Release با همان image نهایی، envها و secretهای اپ اجرا می‌شود؛ بنابراین ابزار migration باید داخل image نهایی وجود داشته باشد.
- timeout پیش‌فرض ۶۰۰ ثانیه و قابل تنظیم تا ۳۶۰۰ ثانیه است.
- برای monorepo، Root Directory از کنسول روی `backend` قرار می‌گیرد و build context ریشه مخزن باقی می‌ماند؛ Dockerfile سفارشی می‌تواند فایل‌های `backend/` را COPY کند.
- فایل `backend/sakoocloud.yaml` می‌تواند port، healthcheck و release command را تعریف کند.
- PostgreSQL مدیریت‌شده از PostGIS پشتیبانی می‌کند و لینک کردن DB به app، `DATABASE_URL` را تزریق می‌کند.
- TLS برای PostgreSQL باید با نام امن داخلی مطابق گواهی استفاده شود: `db-<id>-private.sakoodb.ir`. hostname تزریق‌شده پیش‌فرض، برای verify-full مناسب نیست؛ کد دورهمی برای `DATABASE_TLS_HOST` پشتیبانی افزوده است.
- PostgreSQL backup تا هر ساعت، روی فضای ابری جداگانه، با ۳۰ روز نگهداری مستند شده است. Redis backup مدیریت‌شده ندارد؛ Redis فقط برای داده‌های بازتولیدپذیر مانند cache/session/rate-limit استفاده شود.

منابع رسمی:
- Release Phase: https://docs.sakoocloud.ir/paas/release-phase
- Monorepo: https://docs.sakoocloud.ir/paas/monorepo
- App configuration: https://docs.sakoocloud.ir/paas/sakoocloud-yaml
- PostgreSQL/PostGIS: https://docs.sakoocloud.ir/dbaas/postgresql
- TLS: https://docs.sakoocloud.ir/dbaas/dbaas-tls
- Backups: https://docs.sakoocloud.ir/dbaas/backups
- Pricing: https://sakoocloud.ir/pricing/

### اصلاحات هزینه‌ای مهم

قیمت سکو کلود مصرف‌محور است؛ هزینه نهایی فقط قیمت یک اپ نیست. باید منابع API، دیتابیس، Redis، S3، ترافیک خروجی، backup و بسته امکانات با هم محاسبه شوند. صفحه قیمت فعلی نمونه‌های ۱ vCPU/۲GB برای app را حدود ۱٬۲۵۰٬۰۰۰ تومان ماهانه و ۲ vCPU/۴GB را ۲٬۵۰۰٬۰۰۰ تومان، بدون مالیات و با فرض روشن‌بودن تمام ماه نشان می‌دهد. این ارقام فقط نرخ منابع app هستند و هزینه کل دورهمی را نشان نمی‌دهند. قیمت دیتابیس، Redis، S3 و امکانات جداست. هیچ بودجه production از این نمونه‌ها نتیجه‌گیری نشود.

### وضعیت تصمیم

- سکو کلود اکنون **نامزد اول فنی برای staging بدون ترمینال** است؛ نه هنوز خرید قطعی و نه تأیید production.
- گردو کلاد و پویان آی‌تی باقی می‌مانند به‌عنوان گزینه مقایسه‌ای.
- پیش از هر هزینه: CI کامل PR #158، حساب آزمایشی/اعتبار بدون تعهد، اثبات deploy از GitHub، Release migration، TLS verify-full، PostGIS، Redis، S3 private، logs/metrics، backup و restore واقعی.
- همه عملیات باید از UI انجام شود؛ CLI و SSH برای مالک ممنوع در runbook.
