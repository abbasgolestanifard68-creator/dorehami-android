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

