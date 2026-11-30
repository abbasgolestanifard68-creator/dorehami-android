# برنامه اجرای موازی تیم دورهمی

تاریخ: 2026-11-30

این سند صرفاً ساختار اجرایی و تقسیم مسئولیت را اضافه می‌کند و هیچ نیازمندی یا تصمیم محصولی قبلی را حذف یا جایگزین نمی‌کند.

## قواعد حاکمیتی
- `main` شاخه پایدار است و بدون تأیید صریح مالک تغییر یا merge نمی‌شود.
- هر جریان کاری روی شاخه مستقل و از طریق Pull Request تحویل می‌شود.
- پیش از تغییر فایل مشترک، آخرین نسخه شاخه مبنا بررسی شود.
- هیچ‌یک از وضعیت‌های «طراحی‌شده»، «کدنویسی‌شده»، «تست‌شده» و «عملیاتی» معادل یکدیگر نیستند.
- کلیدها، رمزها، OTP، اطلاعات بانکی و داده واقعی کاربران وارد Git یا مستندات عمومی نمی‌شوند.
- خرید زیرساخت، انتشار عمومی و فعال‌سازی سرویس پولی نیازمند تأیید مالک است.
- ایجنت‌ها/مسئولیت‌ها نقش‌های تخصصی هستند؛ ایجاد Issue به معنی اجرای خودکار یا تخصیص نیروی انسانی نیست.

## جریان‌های تخصصی جدید

| نقش | محدوده مالکیت | خروجی قابل تحویل | Issue |
|---|---|---|---|
| Backend | NestJS، API، OTP، session، OpenAPI | اسکلت Backend و قرارداد API منطبق با OTP | #5 |
| Database | PostgreSQL/PostGIS، ERD، migrations، indexes | ERD و migrationهای آزمون‌پذیر | #6 |
| Security | threat model، auth controls، RBAC، abuse prevention | threat model و security checklist | #7 |
| Realtime | WebSocket، event protocol، Redis، offline/retry | قرارداد رویداد و تست reconnect/idempotency | #8 |
| QA | test strategy، test matrix، release gates | تست‌های حیاتی و Go/No-Go checklist | #9 |
| DevOps | CI، Docker dev environment، logs، scanning | pipeline و محیط محلی تکرارپذیر | #10 |

## جریان Android پایه
- تثبیت Gradle Wrapper و build تکرارپذیر.
- اجرای unit tests و assembleDebug در GitHub Actions.
- تولید Artifact فقط بعد از موفقیت CI.
- Issue: #4

## ترتیب اجرا و وابستگی‌ها
1. Android/DevOps: رفع مانع ساخت و CI؛ موازی با طراحی Backend.
2. Database و Security: ERD و threat model اولیه؛ بازبینی مشترک با Backend.
3. Backend: قرارداد OTP و session پس از توافق روی مدل داده و کنترل‌های امنیتی.
4. Realtime: قرارداد پیام و event پس از تثبیت هویت کاربر، session و مدل conversation/message.
5. QA: تست قراردادها و migrationها از ابتدای توسعه؛ نه فقط انتهای پروژه.
6. Integration: اتصال Android به API واقعی، سپس حذف Fake repository فقط پس از اثبات end-to-end.

## مرزهای تغییر برای جلوگیری از تداخل
- Backend مالک قرارداد HTTP و DTOهای سمت سرور است.
- Database مالک migrations و schema است؛ تغییر schema با تأیید Backend و Security.
- Realtime مالک event protocol و WebSocket است؛ قرارداد REST را بدون هماهنگی تغییر نمی‌دهد.
- Android مالک UI و لایه data client است؛ endpoint را حدس نمی‌زند و از قرارداد نسخه‌دار استفاده می‌کند.
- Security حق توقف تغییر پرریسک را برای بازبینی دارد؛ اعمال تغییرات باید با مالک فایل هماهنگ شود.
- QA مالک معیار پذیرش و شواهد تست است؛ صرفاً برچسب «کار تمام شد» را کافی نمی‌داند.
- DevOps مالک workflowها و محیط اجرا است؛ secrets را فقط در secret manager نگه می‌دارد.

## Definition of Done
هر تسک فقط وقتی تمام است که:
1. تغییر روی شاخه مستقل ثبت شده باشد.
2. diff بازبینی شده و با تصمیم‌های محصول سازگار باشد.
3. تست مرتبط اجرا شده و نتیجه قابل مشاهده باشد.
4. مستندات/قراردادهای متأثر به‌روز شده باشند.
5. هیچ secret یا داده واقعی کاربر اضافه نشده باشد.
6. وضعیت واقعی آن به‌درستی به‌صورت طراحی، پیاده‌سازی، تست یا عملیاتی گزارش شود.

## موانع شناخته‌شده در آغاز
- Gradle Wrapper در `main` پیدا نشد.
- اولین APK موفق CI هنوز تأیید نشده است.
- قرارداد فعلی `docs/API_CONTRACT.md` بر مبنای password است و باید با تصمیم OTP همسو شود.
- Chat UI از FakeChatRepository استفاده می‌کند.
- Backend عملیاتی و دیتابیس production تأیید نشده‌اند.
- PR #3 فقط CI/README را تغییر می‌دهد و Draft است؛ تا CI و review موفق نشود merge نشود.

## معیار موفقیت فاز اول
- CI سبز و APK debug قابل دریافت.
- قرارداد OTP و session تصویب فنی شده.
- schema اولیه و threat model آماده.
- Backend محلی با PostgreSQL و Redis قابل اجرا.
- اولین مسیر end-to-end: OTP آزمایشی کنترل‌شده → دریافت session → نمایش صفحه اصلی.
- هیچ‌یک از این موارد تا زمان اجرای تست و مشاهده شواهد «عملیاتی» اعلام نشود.
