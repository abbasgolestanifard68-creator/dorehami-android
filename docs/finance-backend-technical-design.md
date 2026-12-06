# طراحی فنی backend برای فروش اشتراک نقشه و تسهیم درآمد مدیر جذب

وضعیت: هستهٔ محاسبه و ثبت فروش، RBAC، APIهای گزارش‌گیری، checkout و webhook آزمایشی و فعال‌سازی entitlement در شاخهٔ توسعه پیاده‌سازی شده‌اند. پرداخت همچنان در حالت disabled است و آداپتر فعلی فقط test double غیرواقعی است؛ هیچ درگاه واقعی یا Production فعال نشده است.

## 1. دامنه و تصمیم‌های قطعی محصول

- اشتراک نقشه محصول قابل فروش دورهمی است و مدت/نوع اشتراک باید در سفارش snapshot شود تا تغییر تنظیمات آینده، خرید گذشته را عوض نکند.
- خریدهای منتسب به لینک معتبر مدیر جذب، بر مبنای مبلغ واجد شرایط با نسبت ۵۰٪ مدیر جذب و ۵۰٪ دورهمی تسهیم می‌شوند.
- نرخ پیش‌فرض کسری مالیاتی مدیر جذب ۱۰٪ از سهم ناخالص همان مدیر است. این نرخ باید به‌صورت basis point و به شکل snapshot روی هر ردیف مالی ثبت شود: ۱۰۰۰ bps.
- مالیات/کسری ۱۰٪ مدیر جذب از سهم مدیر کسر می‌شود؛ سهم دورهمی را کاهش نمی‌دهد.
- مالیات بر ارزش افزوده، در صورت شمول و با تشخیص مستقل، یک ردیف جدا است و نباید با کسر ۱۰٪ مدیر جذب ادغام شود.
- فروش بدون انتساب معتبر، فروش مستقیم است و سهم مدیر جذب ندارد.
- فقط پرداخت موفقِ تأییدشده توسط backend معتبر است. پیام webhook به‌تنهایی اثبات پرداخت نیست؛ تأیید باید با پاسخ معتبر درگاه/استعلام سمت سرور انجام شود.
- بازپرداخت جزئی/کامل باید با رویداد اصلاحی مرتبط با خرید اصلی ثبت شود؛ ledger گذشته ویرایش یا حذف نشود.
- مالک همه اطلاعات مالی را می‌بیند؛ مدیر جذب فقط ردیف‌ها و صورت‌حساب‌های منتسب به شناسه خودش را می‌بیند. دسترسی مدیر مالی، گزارش‌خوانی/کنترل است و به‌خودی‌خود اختیار پرداخت ایجاد نمی‌کند.

## 2. واحد پول و دقت محاسبه

- مقدار پول در backend با عدد صحیح BIGINT ذخیره می‌شود. کد ارز canonical فعلی `IRR` است و به معنی ریال است؛ همه مبالغ `amount_minor` در این ارز ریال هستند، نه تومان.
- مثال: ۵۰٬۰۰۰ تومان برابر ۵۰۰٬۰۰۰ ریال است. تبدیل به تومان فقط در لایه نمایش و با تقسیم صحیح بر ۱۰ انجام می‌شود؛ از float/double برای تبدیل یا محاسبه استفاده نشود.
- کد ارز در هر رکورد ثبت شود و آداپتر درگاه مبلغ دریافتی/ارسالی را به همین واحد canonical تبدیل کند.
- از float/double برای مبلغ استفاده نشود.
- سهم‌ها و کسورات با integer arithmetic و نرخ basis point محاسبه شوند. قاعده rounding باید واحد پولی مرجع را حفظ کند و در تمام سرویس‌ها یکسان باشد.
- در بازپرداخت‌های چندمرحله‌ای، اختلاف ناشی از گرد کردن باید با مانده تجمعی و سقف مبلغ اصلی کنترل شود تا جمع refund و adjustment از مبنای خرید بیشتر نشود.

## 3. مدل داده پیشنهادی

### acquisition_links
- id (UUID)، manager_user_id (FK به users)، code یکتا و غیرقابل‌تغییر، title اختیاری، created_by، created_at، disabled_at.
- لینک حذف فیزیکی نشود؛ غیرفعال‌سازی نباید انتساب‌ها و خریدهای قبلی را تغییر دهد.
- مدیر جذب فقط لینک‌های خود را می‌بیند؛ ایجاد/غیرفعال‌سازی فقط برای مالک یا نقش مجاز.

### acquisition_attributions
- id، user_id، acquisition_link_id، attributed_at، attribution_method، policy_version.
- برای هر کاربر، سیاست انتساب باید مشخص و versioned باشد. انتساب خریدهای نهایی‌شده immutable است.
- تغییر لینک پس از انتساب، خریدهای قبلی را جابه‌جا نکند. تغییر استثنایی فقط با رویداد اصلاحی، دلیل، actor و audit trail مجاز است.

### subscription_orders
- id، user_id، product_code، duration_months، price_amount، currency_code، eligible_base_amount، acquisition_link_id nullable، status، created_at، paid_at، expires_at.
- snapshot مبلغ، ارز، نوع اشتراک و مدت در لحظه ایجاد سفارش نگهداری شود.
- status حداقل شامل pending، paid، partially_refunded، refunded، failed و cancelled باشد.
- مقدار acquisition_link_id در لحظه نهایی‌شدن پرداخت snapshot می‌شود؛ سفارش بدون معرف نیز قابل ثبت است.

### payment_transactions و payment_webhook_receipts
- payment_transactions: order_id، provider، provider_transaction_id، requested_amount، confirmed_amount، currency_code، status، verified_at، provider_reference و زمان‌های لازم.
- یکتایی ترکیبی provider + provider_transaction_id الزامی است.
- payment_webhook_receipts: provider + provider_event_id یکتا، payload_hash، received_at، processing_status، processed_at و failure_code.
- فقط hash و حداقل metadata لازم نگهداری شود؛ secrets، توکن‌ها، اطلاعات کارت یا payload حساس در log ذخیره نشود.
- پردازش webhook باید idempotent باشد؛ event تکراری نباید سفارش، فروش یا ledger را دوباره افزایش دهد.

### payment_refunds
- order_id، payment_transaction_id، provider_refund_id یکتا، مبلغ، ارز، وضعیت، دلیل کدگذاری‌شده، requested_at و confirmed_at.
- مبلغ refund تأییدشده تجمعی نباید از مبلغ پرداخت تأییدشده بیشتر شود.
- refund ناموفق در مبلغ برگشتی و سهم‌ها اثر نگذارد.

### referral_commission_ledger
- دفترکل append-only با ردیف‌های sale، refund و adjustment؛ هر ردیف به order و در صورت لزوم refund/ledger row اصلی ارجاع دهد.
- snapshot مبنای واجد شرایط، سهم ناخالص مدیر، سهم ناخالص دورهمی، commission_rate_bps، manager_tax_rate_bps، manager_tax_amount و manager_net_amount را ذخیره کند.
- برای لینک معتبر: commission_rate_bps=5000 و manager_tax_rate_bps=1000 به‌عنوان default محصول؛ برای فروش مستقیم سهم مدیر و کسر مربوط به آن صفر است.
- هر رویداد مالی یک source_event_key یکتا دارد تا پردازش مجدد نتواند ledger تکراری بسازد.
- پس از صدور ردیف، UPDATE/DELETE عادی ممنوع؛ اصلاح فقط با ردیف جدید و ارجاع به ردیف قبلی انجام شود.

### referral_invoices و referral_invoice_lines
- invoice: شماره سند یکتا، manager_user_id، بازه، تاریخ صدور، وضعیت draft/issued/void، جمع فروش، مبلغ VAT جداگانه در صورت شمول، برگشت، سهم ناخالص، کسری ۱۰٪، سایر کسورات مجاز و خالص قابل تسویه.
- invoice_lines: ارجاع یکتا به ردیف‌های ledger، شرح، تاریخ رویداد و مبالغ snapshot شده.
- سند صادرشده و immutable باشد؛ اصلاح با credit/debit note یا سند اصلاحی جدید و ارجاع به سند قبلی انجام شود.
- این سند در نسخه اول «صورت‌حساب داخلی عملکرد مدیر جذب» است و نباید بدون تکمیل الزامات قانونی، صورتحساب رسمی مالیاتی معرفی شود.

## 4. قواعد فرمول و مثال مرجع

برای مبلغ واجد شرایط ۱۰۰٬۰۰۰ تومان و خرید منتسب:
- سهم ناخالص مدیر جذب = ۱۰۰٬۰۰۰ × ۵۰٪ = ۵۰٬۰۰۰ تومان
- سهم ناخالص دورهمی = ۱۰۰٬۰۰۰ × ۵۰٪ = ۵۰٬۰۰۰ تومان
- کسر پیش‌فرض مدیر جذب = ۵۰٬۰۰۰ × ۱۰٪ = ۵٬۰۰۰ تومان
- خالص قابل تسویه مدیر، پیش از سایر کسورات قانونیِ تأییدشده = ۴۵٬۰۰۰ تومان
- سهم دورهمی = ۵۰٬۰۰۰ تومان؛ کسر مدیر از آن کم نمی‌شود.

مبنای واجد شرایط باید در زمان تأیید پرداخت مشخص باشد. اگر مالیات بر ارزش افزوده در مبلغ وصولی وجود داشته و جداگانه شناسایی شده باشد، مبلغ آن جدا ذخیره و نحوه برخورد با آن در پایه تسهیم باید با سیاست حسابداری/حقوقی مصوب تعیین شود؛ نرخ یا شمول VAT از نرخ ۱۰٪ مدیر استنتاج نشود.

## 5. جریان‌های backend

### پرداخت موفق
1. کاربر سفارش را ایجاد می‌کند؛ سرور قیمت، مدت و ارز را از تنظیمات معتبر می‌خواند، نه از مبلغ ارسالی client.
2. سرور سفارش pending و payment transaction را ایجاد می‌کند.
3. callback/webhook درگاه با امضای معتبر یا استعلام سرور بررسی می‌شود.
4. در یک transaction دیتابیس: receipt یکتا ثبت/قفل می‌شود، وضعیت تراکنش و سفارش به‌روزرسانی می‌شود، entitlement اشتراک فعال می‌شود و ledger sale با source_event_key یکتا درج می‌شود.
5. اگر هر مرحله شکست بخورد، کل transaction rollback می‌شود؛ retry امن و idempotent است.

### refund
1. درخواست refund فقط از مسیر مجاز و با تأیید درگاه انجام می‌شود.
2. مبلغ refund تأییدشده در transaction ثبت می‌شود.
3. ledger refund به نسبت مبلغ برگشتی سهم مدیر، سهم دورهمی و کسر مدیر را تعدیل می‌کند.
4. ردیف اصلی sale تغییر نمی‌کند؛ invoice بعدی یا سند اصلاحی، adjustment را منعکس می‌کند.

### تولید صورت‌حساب
1. برای مدیر و بازه انتخابی، فقط ledger rows متعلق به همان manager جمع زده شوند.
2. ledger row نباید در دو invoice صادرشده دوباره تسویه شود.
3. PDF/Excel از یک query/model واحد ساخته شوند؛ اعداد و فیلترها باید با داشبورد یکسان باشند.
4. هر صدور، لغو و اصلاح با actor، زمان، دلیل و شناسه سند audit شود.

## 6. APIهای پیشنهادی

مالک:
- GET /v1/admin/finance/map-subscription-plans
- POST /v1/admin/finance/map-subscription-plans (ساخت نسخه قیمت برای ۳ یا ۶ ماه؛ VAT و پایه تسهیم مستقل، همراه دلیل و audit)
- POST /v1/admin/finance/map-subscription-plans/:planId/disable (غیرفعال‌سازی یک‌طرفه)
- GET /v1/admin/finance/map-subscriptions/summary
- GET /v1/admin/finance/map-subscriptions/transactions
- GET /v1/admin/finance/acquisition-managers
- GET /v1/admin/finance/acquisition-managers/:managerId/invoices
- POST /v1/admin/finance/acquisition-managers/:managerId/invoices (ساخت پیش‌نویس/صدور با مجوز مجزا)
- GET /v1/admin/finance/reconciliation

مدیر جذب:
- GET /v1/manager/finance/summary
- GET /v1/manager/finance/ledger
- GET /v1/manager/finance/invoices
- GET /v1/manager/finance/invoices/:invoiceId
- دریافت PDF/Excel فقط برای سندهای متعلق به همان مدیر

اشتراک نقشه:
- GET /v1/map-subscriptions/me — وضعیت دسترسی حساب احراز‌شده؛ start/expiry با ساعت PostgreSQL مقایسه می‌شود.

درگاه:
- POST /v1/map-subscriptions/checkout — checkout آزمایشی با Idempotency-Key و قیمت فقط از plan فعال سمت سرور.
- POST /v1/payments/webhooks/sandbox — مسیر عمومی non-production با HMAC روی raw body؛ این مسیر فعلاً test double است و پول واقعی جابه‌جا نمی‌کند.
- POST /v1/payments/webhooks/:provider — مسیر adapter واقعی در آینده، پس از انتخاب و تأیید provider.

تمام endpointهای مدیریتی باید authorization سمت سرور، validation، pagination، فیلتر زمان، request ID و audit لازم را داشته باشند. managerId از هویت احراز‌شده استخراج شود؛ مدیر جذب نباید با ارسال شناسه مدیر دیگر داده بخواند. webhook عمومی، endpoint مدیریتی محسوب نمی‌شود و باید فقط با امضای provider/verification محافظت شود.

## 7. معیارهای امنیت، صحت و تست

- webhook تکراری با همان provider_event_id: دقیقاً یک اثر مالی.
- transaction ID تکراری با payload متفاوت: رد و ایجاد هشدار/audit.
- مبلغ یا ارز callback متفاوت از order: رد؛ اشتراک فعال نشود.
- پرداخت ناموفق/لغوشده: بدون ledger sale و بدون entitlement.
- دو webhook هم‌زمان برای یک سفارش: فقط یک انتقال به paid و یک ledger sale.
- دو refund هم‌زمان: مجموع تأییدشده از مبلغ اصلی بیشتر نشود.
- refund جزئی و چندمرحله‌ای: سهم‌ها و کسر ۱۰٪ با جمع دقیق و بدون منفی‌شدن خالص اصلاح شوند.
- نرخ ۱۰٪ و نرخ ۵۰٪ روی ledger هر خرید snapshot شود؛ تغییر تنظیمات آینده روی گذشته اثر نگذارد.
- مدیر جذب A با تغییر URL یا شناسه نتواند ledger/invoice مدیر B را بخواند.
- نقش مدیر مالی فقط capabilityهای گزارش/کنترل داشته باشد؛ پرداخت/برداشت/تغییر قیمت مجوز جداگانه می‌خواهد.
- مجموع invoice lines با ledger و dashboard برای همان فیلترها تطبیق داشته باشد.
- همه مبلغ‌ها در محاسبات integer باشند؛ rounding و تبدیل واحد پول تست مرجع داشته باشد.
- audit trail برای ایجاد لینک، انتساب، تأیید پرداخت، refund، اصلاح ledger و صدور/ابطال سند.

## 8. ترتیب اجرای بعدی

1. بازبینی این طراحی با الزامات فعلی پرداخت و اشتراک نقشه و تأیید سیاست نهایی مبنای VAT/تقسیم.
2. طراحی migration افزایشی بعدی (با توجه به آخرین migration موجود در زمان اجرا) و تست آن روی دیتابیس آزمایشی disposable.
3. پیاده‌سازی ماژول NestJS برای order/payment/webhook و commission ledger.
4. پیاده‌سازی گزارش و کنترل دسترسی مالک، مدیر مالی و مدیر جذب.
5. تست یکپارچه درگاه sandbox، refund، webhook replay، گزارش و خروجی PDF/Excel.
6. فقط پس از backup، review و تأیید صریح مالک می‌توان درباره هرگونه اجرای production تصمیم گرفت.

## 9. مرز وضعیت

- انجام‌شده: مشخصات محصول و طراحی فنی؛ migrationهای 020 تا 023 (مالی، نقش‌ها، ممیزی لغو نقش و یکتایی پرداخت تأییدشده)؛ محاسبه‌گر BigInt؛ سرویس ثبت فروش تأییدشده؛ سرویس ثبت بازپرداخت‌های جزئی/کامل به‌صورت رویداد منفی با محاسبه تجمعی و حفظ نرخ snapshot؛ APIهای خلاصه، تفکیک مدیر/لینک و دفترکل؛ فیلترهای تاریخ/وضعیت/محصول؛ جداسازی scope مدیر جذب؛ CapabilityGuard و مسیرهای مدیریت نقش؛ اسکریپت bootstrap نخستین مالک با تأیید صریح.
- نقش‌های member، owner، finance_manager و acquisition_manager تعریف شده‌اند. هیچ حسابی در مخزن/CI به نقش حساس ارتقا داده نمی‌شود؛ نخستین مالک فقط با اجرای دستی اسکریپت و UUID تأییدشده تعیین می‌شود.
- finance_manager فقط گزارش‌خوانی/کنترل دارد و acquisition_manager فقط دادهٔ خودش را می‌بیند. API نقش‌ها فقط اجازهٔ assign/revoke مدیر مالی و مدیر جذب را می‌دهد و مالک را از این مسیر تغییر نمی‌دهد.
- مسیر checkout آزمایشی، اعتبارسنجی HMAC روی raw body، deduplication رویداد، تطبیق مبلغ/ارز، تأیید سفارش/تراکنش، ثبت دفترکل فروش و entitlement یک‌بار برای هر سفارش پیاده‌سازی شده‌اند؛ این‌ها فقط در حالت non-production sandbox قابل فعال‌سازی‌اند. پرداخت به‌طور پیش‌فرض disabled است و `PAYMENTS_MODE=sandbox` در Production رد می‌شود.
- طرح‌های اشتراک در migration غیرفعال هستند و هیچ طرحی seed نشده؛ مالک می‌تواند نسخهٔ قیمت ۳ یا ۶ ماهه بسازد یا آن را غیرفعال کند. قیمت، VAT و پایهٔ تسهیم سه مقدار جدا هستند و پایهٔ تسهیم فقط از مقدار صریح طرح snapshot می‌شود. مسیر رایگان، درگاه واقعی، callback/refund واقعی، تمدید یا لغو entitlement پس از refund، فاکتورهای داخلی، PDF/Excel و تسویه عملیاتی هنوز انجام نشده‌اند.
- CI برای نسخه‌های پیشین RBAC و reporting و ساخت APK آزمایشی اندروید موفق بوده است. CI برای sandbox/payment migrations و تست‌های جدید باید در آخرین commit دوباره سبز شود؛ تا آن زمان نتیجهٔ این آخرین تغییرات تأییدشده محسوب نمی‌شود.
- هیچ migration خارج از PostgreSQL آزمایشی CI اجرا نشده، هیچ پرداخت/تسویه‌ای انجام نشده و Production دست‌نخورده است.
