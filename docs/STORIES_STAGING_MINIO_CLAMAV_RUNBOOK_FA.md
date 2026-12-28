# راه‌اندازی staging امن Stories با MinIO و ClamAV

این runbook فقط از نرم‌افزارهای متن‌باز و رایگان استفاده می‌کند. هزینه CPU/RAM، دیسک پایدار و شبکه میزبان رایگان فرض نشده و باید پیش از provision مالک تأیید کند. هیچ secret واقعی نباید در Git، Paper یا چت ذخیره شود.

## معماری staging

- MinIO: یک سرویس S3-compatible خصوصی با volume پایدار و versioning روشن.
- ClamAV: سرویس اسکن با TCP/3310 فقط روی شبکه خصوصی؛ پورت عمومی ممنوع.
- Dorehami backend: تنها سرویس مجاز به دسترسی به MinIO و ClamAV.
- Scheduler: اجرای دوره‌ای `npm run cleanup:stories` با همان environment backend.
- Android: `USE_STORIES_API=false` تا پایان تمام تست‌های staging.

## 1. MinIO

1. یک سرویس Docker با image رسمی MinIO راه‌اندازی کن؛ volume پایدار برای data directory الزامی است.
2. API endpoint را فقط در private network قرار بده. Console را public نکن مگر پشت SSO/VPN و محدودیت IP.
3. root credentials را فقط در secret manager ثبت کن؛ برای برنامه یک service account جدا بساز.
4. bucket اختصاصی `dorehami-stories` بساز؛ public access و anonymous policy خاموش.
5. Versioning را روی bucket فعال کن و با S3 API/console بررسی کن که status برابر Enabled باشد.
6. Lifecycle rule با filter tag `state=quarantine` بساز:
   - expiration برای current quarantine objects پس از ۱ روز؛
   - noncurrent-version expiration برای quarantine versions پس از ۱ روز؛
   - published tag نباید مشمول این rule باشد.
7. policy service account را به bucket اختصاصی محدود کن و فقط عملیات لازم را بده: GetBucketVersioning، PutObject، HeadObject، GetObject، PutObjectTagging، DeleteObjectVersion. هیچ ListBuckets یا دسترسی به bucketهای دیگر لازم نیست.
8. conditional PUT با `If-None-Match: *` و ارسال tag `state=quarantine` را با تست واقعی ثابت کن. اگر provider این دو را پشتیبانی نکند، انتشار Stories ممنوع است.

## 2. ClamAV

1. سرویس رسمی ClamAV را روی همان private network اجرا کن.
2. daemon TCP را فقط برای backend قابل دسترسی نگه دار؛ پورت 3310 را به اینترنت publish نکن.
3. به‌روزرسانی signature database را فعال و وضعیت fresh بودن database را پایش کن.
4. برای شروع timeout اسکن ۱۵ ثانیه؛ در صورت timeout/unavailable، backend باید fail-closed بماند.
5. EICAR فقط در محیط staging و به‌عنوان fixture تست استفاده شود؛ هرگز در bucket کاربران واقعی قرار نگیرد.

## 3. تنظیمات backend

مقادیر زیر فقط در secret manager/environment پنل ثبت شوند:

- `STORIES_ENABLED=false` تا پایان تست‌ها.
- `STORIES_STORAGE_BUCKET=dorehami-stories`
- `STORIES_STORAGE_REGION=us-east-1` (یا region مورد انتظار provider)
- `STORIES_STORAGE_ENDPOINT=https://<private-minio-api-host>`
- `STORIES_STORAGE_FORCE_PATH_STYLE=true`
- `STORIES_STORAGE_ACCESS_KEY_ID=<service-account-key>`
- `STORIES_STORAGE_SECRET_ACCESS_KEY=<service-account-secret>`
- `STORIES_SCANNER_HOST=<private-clamav-host>`
- `STORIES_SCANNER_PORT=3310`
- `STORIES_SCANNER_TIMEOUT_MS=15000`

هیچ‌گاه MinIO root key یا ClamAV TCP endpoint عمومی را در Android قرار نده.

## 4. Scheduler

پس از تست دقیق حذف نسخه:

- دستور: `npm run cleanup:stories`
- cadence اولیه: هر ۱ دقیقه؛ batch پیش‌فرض ۵۰ و سقف ۲۰۰.
- scheduler باید همان secrets/network/backend environment را داشته باشد.
- exit code غیرصفر و مقدار `failed` باید alert ایجاد کند.
- retry-limit rows پس از ۲۰ شکست نیازمند رسیدگی دستی هستند؛ تا حل مشکل Stories feature نباید روشن شود.

## 5. Release gates

- [ ] MinIO private, persistent, versioned و conditional PUT تأیید شد.
- [ ] quarantine lifecycle و noncurrent-version expiry آزمایش شد.
- [ ] ClamAV signatures تازه و شبکه خصوصی تأیید شد.
- [ ] تست S3 واقعی: PUT، replay rejection، HEAD VersionId، exact-version GET، tagging و DELETE.
- [ ] تست scanner واقعی: clean، EICAR infected، malformed image، timeout و unavailable.
- [ ] authorization E2E: stranger، pending friendship، block دوطرفه، account inactive/under-18، expiry.
- [ ] worker چندبار و هم‌زمان اجرا شد؛ exact-version deletion و retry بررسی شد.
- [ ] synthetic-only staging E2E و restore/cleanup drill موفق شد.
- [ ] بازبینی امنیت مستقل و تأیید مالک برای فعال‌سازی.
- [ ] فقط پس از همه موارد بالا، مالک جداگانه `STORIES_ENABLED=true` و Android `USE_STORIES_API=true` را تأیید کند.

تا آن زمان feature flagها خاموش، adapterها fail-closed و هیچ محتوای واقعی کاربر در این مسیر آزمایش نشود.
