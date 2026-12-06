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
1. اپ، مدت اشتراک و Idempotency-Key را می‌فرستد؛ سرور قیمت، VAT، پایه تسهیم و ارز را فقط از طرح فعال و نسخه‌دار می‌خواند و snapshot می‌کند.
2. سرور order و payment transaction با وضعیت pending می‌سازد و checkout را از adapter انتخاب‌شده می‌گیرد. adapter فعلی فقط sandbox است و پول واقعی جابه‌جا نمی‌کند.
3. webhook sandbox روی raw body با HMAC بررسی می‌شود؛ provider event ID و payload hash در receipt یکتا ثبت می‌شوند.
4. تأیید تراکنش و سفارش در یک transaction انجام می‌شود. سپس ثبت ledger فروش و ساخت entitlement در transactionهای مستقل و idempotent اجرا می‌شوند.
5. receipt فقط پس از موفقیت همه مراحل processed می‌شود. در شکست، receipt failed می‌ماند و retry همان رویداد می‌تواند مراحل باقی‌مانده را بدون فروش/اشتراک تکراری ادامه دهد.

### refund
1. لایهٔ provider refund هنوز متصل نشده است؛ refund درگاه واقعی از این کد درخواست نمی‌شود.
2. پس از اینکه یک refund در دیتابیس با وضعیت confirmed و زمان تأیید سرور ثبت شد، سرویس دفترکل می‌تواند رویداد منفی مستقل بسازد.
3. پایه تسهیم برگشتی به‌صورت تجمعی و با ترتیب قطعی زمان تأیید/شناسه refund تخصیص می‌یابد؛ بازپرداخت‌های چندمرحله‌ای drift گردکردن ایجاد نمی‌کنند.
4. ردیف sale اصلی تغییر نمی‌کند؛ entitlement در حال حاضر به‌صورت خودکار بر اثر refund لغو/کوتاه نمی‌شود، چون سیاست دسترسی پس از refund هنوز نیازمند تصمیم محصول/مالک است.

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

اشتراک نقشه و اپ اندروید:
- GET /v1/map-subscriptions/plans — فهرست طرح‌های فعال، برای نشست احراز‌شده؛ فقط قیمت و VAT نمایشی، بدون افشای پایهٔ تسهیم.
- Android: تب نقشه در Compose به endpointهای plans/me/checkout متصل است؛ Repository مقدارهای ریالی integer را parse می‌کند و formatter فقط برای نمایش، ریال را به تومان تبدیل می‌کند.
- GET /v1/map-subscriptions/me — وضعیت دسترسی حساب احراز‌شده؛ start/expiry با ساعت PostgreSQL مقایسه می‌شود.
- POST /v1/map-subscriptions/checkout — checkout آزمایشی با Idempotency-Key و قیمت فقط از plan فعال سمت سرور.
- Android، در تب نقشه، Repository و Compose screen برای دریافت plan/access و ثبت checkout متصل دارد؛ تست/CI این آخرین اتصال در انتظار اجراست.
- POST /v1/payments/webhooks/sandbox — مسیر عمومی non-production با HMAC روی raw body؛ این مسیر فعلاً test double است و پول واقعی جابه‌جا نمی‌کند.
- `npm run sandbox:payment-event` — ابزار QA برای ارسال رویداد امضاشده به localhost/private network؛ تأیید صریح می‌خواهد و در Production ممنوع است.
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

1. اجرای CI روی آخرین اتصال Android و رفع هر خطای Kotlin/Compose یا API contract.
2. ساخت harness قابل تکرار برای sandbox webhook با امضای واقعی HMAC، و آزمون end-to-end روی PostgreSQL disposable از checkout تا entitlement.
3. تکمیل refresh/status UI و تجربه تمدید/خرید مجدد در Android بدون تغییر جریان‌های قبلی.
4. تصمیم مالک/حسابدار درباره سیاست refund در برابر entitlement، شمول VAT و قالب داخلی صورت‌حساب؛ سپس پیاده‌سازی invoice PDF/Excel.
5. انتخاب و تأیید جداگانه یک provider واقعی، پیاده‌سازی adapter و refund webhook واقعی؛ تا آن زمان PAYMENTS_MODE disabled بماند.
6. فقط پس از backup، restore verification، review و تأیید صریح مالک می‌توان درباره هرگونه اجرای production تصمیم گرفت.

## 9. مرز وضعیت

- پیاده‌سازی‌شده در شاخه feature: migrationهای 020 تا 026؛ محاسبه‌گر BigInt؛ ثبت فروش و refund به‌صورت رویدادهای immutable؛ گزارش‌های read-only؛ RBAC و مدیریت auditدار نقش‌ها؛ bootstrap کنترل‌شدهٔ مالک؛ checkout و webhook sandbox؛ فعال‌سازی idempotent entitlement؛ مدیریت نسخه‌دار طرح‌های ۳/۶ ماهه؛ endpointهای فهرست طرح فعال و وضعیت دسترسی.
- اندروید: قابلیت شبکه‌ای Idempotency-Key، Repository برای plans/access/checkout، تبدیل نمایشی Rial به Toman، Compose screen در تب نقشه و تست formatter ثبت شده‌اند. اجرای CI برای آخرین commit شامل این اتصال و اسکریپت sandbox لازم است.
- واحد پول canonical فعلی IRR است و مقدارهای صحیح در backend ریال‌اند؛ تومان صرفاً در لایه نمایش با تقسیم بر ۱۰ حاصل می‌شود.
- هیچ طرحی seed یا فعال نشده؛ PAYMENTS_MODE پیش‌فرض disabled است. Sandbox فقط برای non-production و فاقد هرگونه انتقال واقعی پول است.
- اتصال provider واقعی، refund واقعی، سیاست لغو/کوتاه‌کردن entitlement پس از refund، صدور فاکتور داخلی PDF/Excel و تسویه عملیاتی هنوز انجام نشده‌اند.
- مالک، مدیر مالی و مدیر جذب هنوز به هیچ حسابی assign نشده‌اند؛ اسکریپت bootstrap مالک اجرا نشده است.
- آخرین CI کامل Backend که migrationهای 020–026، Typecheck، تست‌ها و Build را گذرانده، مربوط به commit قبلی اتصال Android است؛ CI برای کد جدید Android در انتظار اجرای تازه است.
- هیچ migration خارج از PostgreSQL آزمایشی CI اجرا نشده، هیچ پرداخت/تسویه‌ای انجام نشده و Production دست‌نخورده است.
