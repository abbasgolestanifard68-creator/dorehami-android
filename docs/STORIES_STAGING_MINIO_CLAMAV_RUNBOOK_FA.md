# راه‌اندازی staging امن Stories — انتخاب provider پس از contract test

این runbook فقط از نرم‌افزارهای متن‌باز و رایگان استفاده می‌کند. هزینه CPU/RAM، دیسک پایدار و شبکه میزبان رایگان فرض نشده و پیش از provision نیازمند بررسی و تأیید مالک است. هیچ secret واقعی نباید در Git، Dropbox یا چت ذخیره شود.

## وضعیت provider

- MinIO Community به‌عنوان گزینه پیش‌فرض جدید توصیه نمی‌شود؛ مخزن رسمی آن archive شده است.
- SeaweedFS S3 Gateway نامزد اول ارزیابی است، نه provider تأییدشده.
- پیش از راه‌اندازی staging، تمام موارد سند STORIES_OBJECT_STORAGE_COMPATIBILITY_FA.md باید روی نسخه دقیق provider با تست واقعی پاس شوند.
- اگر conditional PUT روی bucket versioned، object tagging روی VersionId، یا exact-version deletion شکست بخورد، Stories نباید به آن provider متصل شود.
- OCI Object Storage نیز بدون بررسی API سازگار S3 و قابلیت tagging/deletion دقیق، drop-in فرض نمی‌شود.

## معماری staging پس از تأیید provider

- S3-compatible storage خصوصی با volume پایدار، versioning و object tagging تأییدشده.
- ClamAV با TCP/3310 فقط روی شبکه خصوصی؛ پورت عمومی ممنوع.
- Dorehami backend تنها سرویس مجاز به دسترسی به storage و ClamAV.
- Scheduler برای اجرای دوره‌ای npm run cleanup:stories با همان environment backend.
- Android: USE_STORIES_API=false تا پایان تمام تست‌های staging و تأیید مستقل مالک.

## 1. Object storage

1. فقط provider و image/versionی را انتخاب کن که contract test کامل را پاس کرده باشد؛ tag یا digest نسخه را pin کن.
2. API endpoint را فقط در private network قرار بده. Console را public نکن مگر پشت SSO/VPN و محدودیت IP.
3. root/admin credentials را فقط در secret manager ثبت کن؛ برای برنامه service account جدا و کمترین سطح دسترسی بساز.
4. bucket اختصاصی dorehami-stories بساز؛ public access و anonymous policy خاموش.
5. Versioning را فعال کن و با API بررسی کن status دقیقاً Enabled باشد.
6. lifecycle فقط برای object versionهای quarantine طراحی شود:
   - expiration برای current quarantine objects پس از ۱ روز؛
   - noncurrent-version expiration برای quarantine versions پس از ۱ روز؛
   - published tag نباید مشمول این rule باشد.
7. policy service account به bucket اختصاصی محدود و فقط شامل عملیات موردنیاز باشد: GetBucketVersioning، PutObject، HeadObject، GetObject، PutObjectTagging، GetObjectTagging (برای verification در صورت پشتیبانی)، DeleteObjectVersion.
8. conditional PUT با If-None-Match: * و tag اولیه state=quarantine را روی bucket versioned آزمایش کن. replay باید رد شود و نسخه قبلی نباید تغییر کند.
9. HEAD باید VersionId غیر null برگرداند؛ GET، tagging و DELETE باید همان VersionId دقیق را هدف بگیرند.
10. lifecycle و cleanup را با چند نسخه از یک key آزمایش کن؛ حذف quarantine نباید published version را پاک کند.

## 2. ClamAV

1. سرویس ClamAV را روی همان private network اجرا کن.
2. daemon TCP را فقط برای backend قابل دسترسی نگه دار؛ پورت 3310 را به اینترنت publish نکن.
3. به‌روزرسانی signature database را فعال و وضعیت fresh بودن database را پایش کن.
4. timeout اسکن ۱۵ ثانیه؛ در صورت timeout/unavailable، backend باید fail-closed بماند.
5. EICAR فقط در محیط staging و به‌عنوان fixture تست استفاده شود؛ هرگز در bucket کاربران واقعی قرار نگیرد.

## 3. تنظیمات backend

مقادیر زیر فقط در secret manager/environment پنل ثبت شوند:

- STORIES_ENABLED=false تا پایان تست‌ها.
- STORIES_STORAGE_BUCKET=dorehami-stories
- STORIES_STORAGE_REGION=<provider-region>
- STORIES_STORAGE_ENDPOINT=https://<private-storage-api-host>
- STORIES_STORAGE_FORCE_PATH_STYLE=true (مطابق نیاز provider)
- STORIES_STORAGE_ACCESS_KEY_ID=<service-account-key>
- STORIES_STORAGE_SECRET_ACCESS_KEY=<service-account-secret>
- STORIES_SCANNER_HOST=<private-clamav-host>
- STORIES_SCANNER_PORT=3310
- STORIES_SCANNER_TIMEOUT_MS=15000

هیچ‌گاه storage root key یا ClamAV TCP endpoint عمومی را در Android قرار نده.

## 4. Scheduler

پس از تست دقیق حذف نسخه:

- دستور: npm run cleanup:stories
- cadence اولیه: هر ۱ دقیقه؛ batch پیش‌فرض ۵۰ و سقف ۲۰۰.
- scheduler باید همان secrets/network/backend environment را داشته باشد.
- exit code غیرصفر و مقدار failed باید alert ایجاد کند.
- retry-limit rows پس از ۲۰ شکست نیازمند رسیدگی دستی هستند؛ تا حل مشکل Stories feature نباید روشن شود.

## 5. Release gates

- [ ] provider دقیق و نسخه immutable آن ثبت شد.
- [ ] storage خصوصی، پایدار و versioned تأیید شد.
- [ ] conditional PUT روی bucket versioned و replay rejection پاس شد.
- [ ] exact VersionId برای HEAD/GET/tagging/DELETE پاس شد.
- [ ] quarantine lifecycle و noncurrent-version expiry آزمایش شد؛ published object باقی ماند.
- [ ] ClamAV signatures تازه و شبکه خصوصی تأیید شد.
- [ ] تست scanner واقعی: clean، EICAR infected، malformed image، timeout و unavailable.
- [ ] authorization E2E: stranger، pending friendship، block دوطرفه، account inactive/under-18، expiry.
- [ ] worker چندبار و هم‌زمان اجرا شد؛ exact-version deletion و retry بررسی شد.
- [ ] synthetic-only staging E2E و restore/cleanup drill موفق شد.
- [ ] بازبینی امنیت مستقل و تأیید مالک برای فعال‌سازی.
- [ ] فقط پس از همه موارد بالا، مالک جداگانه STORIES_ENABLED=true و Android USE_STORIES_API=true را تأیید کند.

تا آن زمان feature flagها خاموش، adapterها fail-closed و هیچ محتوای واقعی کاربر در این مسیر آزمایش نشود.

## ارزیابی SeaweedFS و اجرای contract test — ۲۸ دسامبر ۲۰۲۶

- نسخه رسمی 4.59 برای بررسی آزمایشگاهی انتخاب شد؛ release رسمی Linux AMD64 و ARM64 دارد.
- فایل AMD64 در GitHub Actions با SHA-256 ثابت verify می‌شود؛ تست‌ها روی سرویس disposable اجرا می‌شوند و هیچ staging یا production credential ندارند.
- Workflow جدید: `.github/workflows/stories-seaweedfs-contract.yml`
- تست قراردادی: `backend/test/stories.seaweedfs.contract.spec.ts`
- این انتخاب هنوز به معنی تأیید provider نیست. فقط پس از سبز شدن contract test و بررسی مستقل lifecycle/runtime، SeaweedFS می‌تواند برای staging بررسی شود.
- تست فعلی lifecycle فقط ذخیره و بازخوانی rule مربوط به tag quarantine را بررسی می‌کند؛ رفتار زمان‌بندی و حذف واقعی lifecycle هنوز باید در مرحله بعد جداگانه آزمایش شود.
- هیچ تغییری در feature flagها اعمال نشده؛ `STORIES_ENABLED=false` و `USE_STORIES_API=false` باقی می‌مانند.


## CI واقعی و الزامات worker در SeaweedFS — ۲۸ دسامبر ۲۰۲۶

### تست‌های رایگان و disposable

- Workflow ذخیره‌سازی: `.github/workflows/stories-seaweedfs-contract.yml` با SeaweedFS 4.59 و SHA-256 فایل رسمی.
- Workflow ضدویروس: `.github/workflows/stories-clamav-integration.yml` با image رسمی و digest ثابت:
  `clamav/clamav-debian:1.5.5@sha256:cae7b04f62d66416f2355847b4b300df1d6c18244a15cc6ec1733665eafac9a4`.
- آزمون ClamAV یک PNG سالم را از مسیر عمومی scanner عبور می‌دهد و EICAR را از طریق TCP/INSTREAM واقعی بررسی می‌کند.
- آخرین اجرای تأییدشده: SeaweedFS contract run `52276657974` و ClamAV integration run `52276657927`، هر دو موفق.
- این آزمون‌ها هیچ bucket واقعی، credential واقعی یا داده کاربر ندارند.

### Lifecycle در SeaweedFS: پیش‌نیاز عملیاتی

نکته مهم: **فقط S3 gateway برای اجرای Lifecycle کافی نیست.**

- برای scheduler خودکار، سرویس `weed admin` و حداقل یک `weed worker` باید به cluster متصل باشند؛ job lifecycle به‌طور پیش‌فرض روزانه اجرا می‌شود.
- در آزمایش دستی می‌توان از `weed shell -master=<master-host:9333>` استفاده کرد و سپس فرمان زیر را اجرا کرد:
  `s3.lifecycle.run-shard -shards 0-15 -s3 <s3-grpc-host:18333> -events 0 -refresh 1s -runtime 10s`
- این فرمان فقط برای smoke test/عیب‌یابی دستی است؛ جای scheduler پایدار production را نمی‌گیرد.
- metrics مربوط به dispatch باید پایش شود:
  `SeaweedFS_s3_lifecycle_dispatch_total{bucket="dorehami-stories"}`
- فقط زمانی rule quarantine را فعال کن که worker واقعاً اجرا شده، dispatch موفق ثبت شده و حذف نسخه‌های quarantine بدون حذف نسخه‌های published آزمایش شده باشد.
- در contract CI فعلی فقط lifecycle rule ثبت و بازخوانی می‌شود؛ worker واقعی و زمان‌بندی expiry هنوز در CI اجرا نشده‌اند.
- cleanup worker داخلی دورهمی با `npm run cleanup:stories` و حذف exact VersionId مسیر اصلی پاک‌سازی است؛ Lifecycle فقط دفاع ثانویه خواهد بود.

### گیت‌های باقی‌مانده پیش از staging

- [ ] تست private bucket و رد anonymous access با auth policy واقعی.
- [ ] اجرای `weed admin` و `weed worker` در شبکه آزمایشی.
- [ ] تست واقعی lifecycle quarantine و noncurrent versions؛ published version باید باقی بماند.
- [ ] بررسی metrics و retry behavior در worker.
- [ ] ARM64 smoke test روی binary رسمی SeaweedFS.
- [ ] تست restart/recovery و پاک‌سازی پس از قطع موقت worker یا storage.
- [ ] تأیید مستقل مالک پیش از provisioning staging.

تا تکمیل این موارد، Stories خاموش می‌ماند و هیچ زیرساخت یا هزینه‌ای ایجاد نمی‌شود.

