# ماتریس سازگاری Object Storage برای Stories دورهمی

وضعیت: ارزیابی طراحی؛ هیچ provider هنوز برای اجرای واقعی تأیید نشده است.

## الزامات قطعی adapter فعلی

Backend از AWS SDK v3 استفاده می‌کند و برای انتشار امن Stories به همه موارد زیر نیاز دارد:

1. Bucket خصوصی و versioning واقعاً فعال.
2. امضای PUT کوتاه‌عمر با Content-Type، Content-Length، `If-None-Match: *` و tag اولیه `state=quarantine`.
3. پس از PUT، HEAD باید VersionId غیرتهی و metadata/checksum معتبر برگرداند.
4. GET باید دقیقاً با VersionId خوانده شود.
5. پس از scan موفق، `PutObjectTagging` روی همان VersionId و tag برابر `state=published`.
6. در rollback، tag همان VersionId دوباره quarantine شود.
7. حذف باید دقیقاً همان VersionId را هدف بگیرد، نه فقط object key را.
8. Lifecycle باید فقط quarantine current/noncurrent versions را پاک کند؛ published objectها نباید با این rule حذف شوند.
9. رفتار replay برای conditional PUT باید با versioning روشن ثابت شود.
10. عدم پشتیبانی هر قابلیت یا هر خطای مبهم باید fail-closed باشد؛ Stories فعال نشود.

## ارزیابی اولیه گزینه‌ها

| گزینه | شواهد و محدودیت | تصمیم فعلی |
|---|---|---|
| MinIO Community | مخزن رسمی در ۲۵ آوریل ۲۰۲۶ archive شده؛ برای استقرار جدید و امنیتی گزینه نگهداری‌شده‌ای نیست. | رد به‌عنوان پیش‌فرض جدید |
| MinIO AIStor Free | مجوز Free برای development/testing تک‌گره‌ای است؛ قابلیت حذف نسخه مشخص و استفاده production محدودیت دارد. | با adapter فعلی منطبق فرض نشود |
| SeaweedFS S3 Gateway | S3 gateway و versioning دارد؛ ایراد conditional write روی bucket versioned در issue #8073 و fix در PR #8080 ثبت شده است. این به‌تنهایی اثبات سازگاری کامل نیست. | نامزد اول برای contract test |
| OCI Object Storage S3 Compatibility API | پیش از استفاده باید پشتیبانی دقیق object tagging و حذف نسخه مشخص در API سازگار با S3 اثبات شود؛ API بومی OCI با API سازگار S3 یکسان فرض نشود. | نیازمند adapter/ارزیابی جدا |

## برنامه contract test برای SeaweedFS

تمام تست‌ها فقط در محیط disposable و با داده synthetic اجرا شوند:

- [ ] ثبت نسخه دقیق image و معماری CPU؛ image باید immutable/pinned باشد.
- [ ] ساخت bucket خصوصی و فعال‌سازی versioning.
- [ ] اولین PUT با If-None-Match: * و quarantine tag موفق شود.
- [ ] تکرار همان PUT/key با همان شرط باید رد شود و نسخه قبلی تغییر نکند.
- [ ] HEAD آخرین نسخه، VersionId غیر null و Content-Length/Type درست بدهد.
- [ ] GET با VersionId دقیق، بایت‌های همان نسخه را برگرداند.
- [ ] PUT همان key با سیاست مجاز و ایجاد نسخه جدید، نسخه قبلی را حفظ کند.
- [ ] PutObjectTagging روی نسخه مشخص، فقط همان نسخه را تغییر دهد.
- [ ] GetObjectTagging نسخه مشخص، quarantine/published را درست نشان دهد.
- [ ] حذف نسخه قدیمی، نسخه جدید را دست‌نخورده نگه دارد.
- [ ] Lifecycle quarantine روی current و noncurrent versions آزمایش شود؛ published باقی بماند.
- [ ] خطای شبکه، timeout و پاسخ ناقص باعث fail-closed شود.
- [ ] replay، race دو PUT هم‌زمان و cleanup retry آزمایش شود.

## معیار پذیرش

قبولی فقط وقتی است که تمام تست‌های بالا روی build دقیق provider اجرا و نتیجه ثبت شود. اگر provider هر عملیات لازم را ناقص پیاده کرده باشد، adapter فعلی به آن متصل نمی‌شود. راه جایگزین، نوشتن adapter اختصاصی برای API بومی provider و افزودن تست مستقل است؛ نه کاهش سطح امنیت.

## منابع اولیه

- MinIO Community archive: https://github.com/minio/minio
- SeaweedFS conditional write issue: https://github.com/seaweedfs/seaweedfs/issues/8073
- SeaweedFS conditional write fix: https://github.com/seaweedfs/seaweedfs/pull/8080
- OCI S3 compatibility: https://docs.oracle.com/en-us/iaas/Content/Object/Tasks/s3compatibleapi_topic-Amazon_S3_Compatibility_API_Support.htm
- OCI versioning: https://docs.oracle.com/en-us/iaas/Content/Object/Tasks/usingversioning.htm

هیچ credential، bucket، سرویس ابری یا production data در این ارزیابی استفاده نشده است.

## نتیجه بررسی منابع رسمی SeaweedFS — ۲۸ دسامبر ۲۰۲۶

- آخرین release رسمی مشاهده‌شده هنگام بررسی: **4.59**، منتشرشده در ۲۱ دسامبر ۲۰۲۶.
- release رسمی فایل‌های Linux AMD64 و Linux ARM64 دارد؛ SHA-256 فایل‌های منتشرشده:
  - linux_amd64.tar.gz: `6d4d63ecde9772b34aea4a23d159179dab050ad5d0163d2718d619c88728d8ab`
  - linux_arm64.tar.gz: `671fec214cf7ffcd92be414524790d726f77676e874d12f7d0f58d504456bf08`
- در source test suite نسخه 4.59، آزمون conditional write با versioning برای issue #8073 وجود دارد.
- در source test suite نسخه 4.59، آزمون‌های Put/Get/Delete tagging روی VersionId مشخص وجود دارد.
- مستند رسمی API، Versioning، Head/Get/Delete نسخه مشخص و object tagging را فهرست می‌کند.
- مستند رسمی Lifecycle از Filter.Tag و NoncurrentVersionExpiration پشتیبانی اعلام می‌کند؛ با این حال این اعلام مستنداتی جای اجرای integration test واقعی را نمی‌گیرد.
- نسخه 4.59 فقط **candidate آزمایشگاهی** است؛ نه provider تأییدشده برای staging/production.

### آزمون قراردادی اضافه‌شده به مخزن

- فایل: `backend/test/stories.seaweedfs.contract.spec.ts`
- Workflow: `.github/workflows/stories-seaweedfs-contract.yml`
- Workflow فایل رسمی 4.59 را دانلود و SHA-256 آن را verify می‌کند؛ هیچ credential واقعی یا سرویس ابری لازم نیست.
- تست‌ها: versioning status، PUT با If-None-Match، رد replay، HEAD/GET نسخه دقیق، tagging همان VersionId، حذف نسخه قدیمی بدون حذف نسخه جاری، و round-trip تنظیم lifecycle quarantine.
- Lifecycle در این تست فقط از نظر پذیرش/بازخوانی configuration بررسی می‌شود؛ اجرای واقعی worker و زمان‌بندی expiry هنوز release gate جداگانه است.
- نتیجه نهایی تنها پس از اجرای سبز GitHub Actions ثبت می‌شود.

منابع:
- Release 4.59: https://github.com/seaweedfs/seaweedfs/releases/tag/4.59
- Version-specific tagging tests: https://github.com/seaweedfs/seaweedfs/blob/4.59/test/s3/tagging/s3_tagging_versioning_test.go
- Conditional write tests: https://github.com/seaweedfs/seaweedfs/blob/4.59/test/s3/versioning/s3_conditional_writes_test.go
- Lifecycle feature matrix: https://github.com/seaweedfs/seaweedfs/wiki/S3-Lifecycle


## نتیجه اجرای آزمایشگاه disposable — ۲۸ دسامبر ۲۰۲۶

### SeaweedFS S3 API contract

- Candidate دقیق: SeaweedFS **4.59**، فایل Linux AMD64 با SHA-256 ثابت در workflow.
- Workflow: `.github/workflows/stories-seaweedfs-contract.yml`
- Test: `backend/test/stories.seaweedfs.contract.spec.ts`
- GitHub Actions run ID: `52276657974` — **success** روی commit `7882dc74c6d86194df1b05cbb82e233cf4ab8b6d`.
- آزمون‌ها: Versioning، VersionId، conditional PUT، replay rejection، رقابت دو PUT هم‌زمان (فقط یک برنده)، HEAD/GET نسخه دقیق، tagging نسخه دقیق، حذف نسخه قدیمی بدون حذف نسخه جاری و lifecycle configuration round-trip.
- CI روی AMD64 اجرا شده است؛ وجود binary رسمی ARM64 بررسی شده اما smoke test روی ARM64 هنوز اجرا نشده است.
- این workflow از auth policy واقعی برای bucket خصوصی استفاده نمی‌کند؛ private/anonymous access control هنوز release gate جداگانه است.

### ClamAV real integration

- Workflow: `.github/workflows/stories-clamav-integration.yml`
- Test: `backend/test/stories.clamav.integration.spec.ts`
- Image: `clamav/clamav-debian:1.5.5@sha256:cae7b04f62d66416f2355847b4b300df1d6c18244a15cc6ec1733665eafac9a4`
- GitHub Actions run ID: `52276657927` — **success** روی همان commit.
- یک PNG مصنوعی سالم از مسیر کامل Sharp + ClamAV عبور کرد؛ EICAR از طریق TCP/INSTREAM واقعی ارسال و آلوده تشخیص داده شد.
- EICAR عمداً تصویر معتبر نیست؛ بنابراین در تست، adapter TCP ضدویروس مستقیماً بررسی می‌شود، در حالی که مسیر عمومی scan() فایل‌های تصویری نامعتبر را پیش از ClamAV رد می‌کند.

### محدودیت مهم Lifecycle در SeaweedFS

- قبول و بازخوانی XML rule در contract test اثبات شده، اما اجرای واقعی expiry هنوز اثبات نشده است.
- Lifecycle در SeaweedFS فقط با S3 gateway اجرا نمی‌شود؛ برای scheduler خودکار، سرویس‌های `weed admin` و `weed worker` باید متصل باشند.
- اجرای دستی آزمایشی از طریق `weed shell` و فرمان `s3.lifecycle.run-shard` امکان‌پذیر است؛ worker زمان‌بندی‌شده به‌طور پیش‌فرض روزانه اجرا می‌شود.
- تا زمان تست واقعی worker، metrics و حذف object/version، lifecycle نباید به‌عنوان کنترل پاک‌سازی تأییدشده محسوب شود.
- cleanup worker خود دورهمی و exact-VersionId deletion همچنان مسیر اصلی حذف است؛ provider lifecycle فقط لایه دفاعی ثانویه خواهد بود.

### وضعیت پذیرش

SeaweedFS 4.59 اکنون **S3 API contract candidate پاس‌شده در CI** است، اما هنوز provider تأییدشده staging/production نیست. برای تأیید نهایی این موارد باقی است: private bucket/auth policy، اجرای واقعی lifecycle worker، ARM64 smoke test، failure/recovery behavior و تست شبکه خصوصی. هیچ credential، bucket یا سرویس ابری واقعی provision نشده است.


## گسترش contract و lifecycle runtime — ۲۸ دسامبر ۲۰۲۶

### Private bucket و presigned URL واقعی

- Workflow SeaweedFS S3 Contract #21 موفق روی commit `b8427130af9c79161460ae3756aeb035781247de`.
- S3 gateway با فایل static identity آزمایشی بالا می‌آید که هیچ identity به نام `anonymous` ندارد.
- اثبات شد: anonymous GET رد می‌شود، کلید ناشناخته رد می‌شود، حساب app اجازه bucket-admin ندارد، و حساب app می‌تواند PUT/GET را انجام دهد.
- presigned PUT واقعی با `If-None-Match: *` و tagging و presigned GET برای VersionId دقیق موفق است؛ replay همان grant با 412 رد می‌شود.
- آزمون رقابت دو PUT هم‌زمان: دقیقاً یک درخواست برنده می‌شود و فقط یک نسخه ذخیره می‌ماند.
- اصلاح SDK: در S3Client مقدارهای `requestChecksumCalculation` و `responseChecksumValidation` روی `WHEN_REQUIRED` تنظیم شدند تا presigner برای PUT بدون body در زمان امضا، Content-MD5 ناخواسته تولید نکند. این مشکل با تست واقعی کشف و برطرف شد.

### ARM64

- در همان workflow، binary رسمی Linux ARM64 نسخه 4.59 با SHA-256 ثابت verify شد.
- با QEMU و یک container از معماری ARM64، `weed server -s3` اجرا شد و endpoint S3 پاسخ داد.
- این یک emulated smoke test است؛ تست روی سخت‌افزار/VM بومی ARM64 همچنان قبل از staging نهایی لازم است.

### Lifecycle runtime واقعی

- Workflow: `.github/workflows/stories-seaweedfs-lifecycle.yml`
- Run #6 موفق؛ روی SeaweedFS 4.59 رسمی و cluster موقت `weed mini` که Master/Volume/Filer/S3/Admin/Worker را بالا می‌آورد.
- سه تست upstream رسمی اجرا و موفق شدند:
  - `TestLifecycleVersionedBucketCreatesDeleteMarker`
  - `TestLifecycleNoncurrentVersionExpiration`
  - `TestLifecycleTagFilter`
- اجرای تست‌ها 32.7 ثانیه طول کشید. بنابراین منطق واقعی expiration، noncurrent version و tag filter آزمایش شده است.
- این تست‌ها shard را دستی از طریق `s3.lifecycle.run-shard` اجرا می‌کنند؛ زمان‌بندی خودکار روزانه و dispatch scheduler در یک staging پایدار هنوز release gate جداگانه است.

### آخرین CI روی commit b8427130

- Backend CI #1284: success.
- Android CI #1981: success؛ debug APK artifact ID `18044051406`، SHA-256 فایل artifact ZIP: `ab4f3a1b4ed39529b2c5c20ad1d7a6c415fe2b627fc17a96235b12f781b15764`.
- SeaweedFS S3 Contract #21: success، شامل private auth، presigned PUT/GET و ARM64 QEMU smoke.
- Real ClamAV Integration #18: success.
- SeaweedFS Lifecycle Runtime #6: success.

### وضعیت provider پس از این تست‌ها

SeaweedFS 4.59 از نظر S3 API، private identity isolation، presigned media flow، exact-version operations، ARM64 emulated startup و lifecycle expiry/tag-filter engine در CI آزمایش شده است و اکنون گزینه اصلی staging است. هنوز staging/production approved نیست تا scheduler خودکار، native ARM64، secret management، network isolation، restart/recovery و monitoring در محیط پایدار بررسی شوند.

## تأیید نهایی پس از مستندات — ۲۸ دسامبر ۲۰۲۶

آخرین head: `21fc21f548443d5fc6b40f60212859274ce524e9`. تمام پنج workflow روی همین commit با موفقیت تمام شدند:
- Backend CI #1286 — success.
- Android CI #1983 — success؛ artifact ID `18043306615`؛ SHA-256 artifact ZIP: `d3a27745e1b468c0c35625b910b6a2fb285c47e8d5204ebc2de15fc4c6548eb2`.
- SeaweedFS S3 Contract #23 — success.
- Real ClamAV Integration #20 — success.
- SeaweedFS Lifecycle Runtime #8 — success.
