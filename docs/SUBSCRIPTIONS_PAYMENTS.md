# اشتراک نقشه و پرداخت — قرارداد فنی و rollout

## وضعیت فعلی
این شاخه زیرساخت و API اشتراک را اضافه می‌کند؛ هنوز هیچ درگاه پرداختی انتخاب یا ثبت نشده است. در نتیجه `POST /v1/subscriptions/orders` و callback تا زمان ثبت یک adapter واقعی، با 503 `PAYMENT_PROVIDER_NOT_CONFIGURED` fail-closed می‌شوند و هیچ سفارش معلقی بدون درگاه ایجاد نمی‌شود. هیچ پرداخت واقعی، secret، migration زنده یا entitlement دستی ایجاد نشده است.

## سیاست ثابت نقشه
- آستانه: دقیقاً ۲۰۰٬۰۰۰ حساب واجدشرایط.
- زمان شروع: timestamp یک‌باره و تغییرناپذیر رسیدن به آستانه، به‌اضافهٔ ۷ روز.
- پیش از زمان شروع: فهرست پلن‌ها خالی و endpoint سفارش خرید را رد می‌کند.
- پس از زمان شروع: گزینه خرید فقط در صورت فعال بودن حداقل یک پلن قیمت‌گذاری‌شده توسط مدیر از سرور قابل دریافت می‌شود.
- آستانه و زمان‌بندی در پاسخ API عمومی افشا نمی‌شوند و در تبلیغات نیز نباید ذکر شوند.
- Migration `023_subscription_core.sql` جدول `map_access_policy` را با policy ثابت ۲۰۰٬۰۰۰/۷ روز ایجاد می‌کند. رویداد threshold فقط یک‌بار در `map_access_threshold_events` ثبت می‌شود و audit دارد.
- هنوز معیار دقیق «حساب واجدشرایط» در حالت ثبت‌نام چندحسابی با username نهایی نشده است؛ بنابراین هیچ scheduler یا شمارنده‌ای نباید `recordThresholdReached` را فراخوانی کند تا نسخهٔ معیار eligibility به‌طور رسمی تعیین شود.
- این API فعلاً زمان نمایش خرید را کنترل می‌کند؛ تصمیم نهایی دربارهٔ اینکه پس از آغاز فروش، cohort اولیه همچنان دسترسی رایگان دائمی داشته باشد یا همهٔ کاربران برای ادامهٔ نقشه به entitlement نیاز داشته باشند، باید قبل از اتصال این entitlement به Map API نهایی شود. تا آن زمان این ماژول دسترسی فعلی نقشه را قطع نمی‌کند.

## کاتالوگ پلن‌ها
| مدت | مبلغ | ذخیره در DB | وضعیت |
| --- | ---: | ---: | --- |
| ۳ ماه | ۱۵۰٬۰۰۰ تومان | ۱٬۵۰۰٬۰۰۰ ریال | غیرفعال تا فعال‌سازی صریح مدیر |
| ۶ ماه | هنوز تصویب نشده | NULL | غیرفعال؛ خرید ممنوع |

فقط مدت‌های ۳ و ۶ ماه مجازند. هر دو پلن تا تعیین قیمت نهایی و فعال‌سازی صریح مدیر غیرفعال می‌مانند؛ مبلغ ۶ماهه تا اعلام مالک قابل‌خرید نمی‌شود. Migration `028_subscription_plans_admin_activation.sql` پلن seed سه‌ماهه را فقط در صورتی غیرفعال می‌کند که هنوز بدون تغییر مدیر باقی مانده باشد. مبلغ سفارش هنگام ایجاد snapshot می‌شود؛ تغییر قیمت بعدی، سفارش تاریخی را تغییر نمی‌دهد. تمدید خودکار در این نسخه فعال نیست و هیچ رضایت ضمنی فرض نمی‌شود.

## API کاربر
| Method | Path | رفتار |
| --- | --- | --- |
| GET | `/v1/subscriptions/availability` | آیا زمان خرید آغاز شده و آیا کاربر entitlement فعال دارد؛ بدون افشای شمارنده/زمان threshold |
| GET | `/v1/subscriptions/plans` | فقط پلن‌های فعال با قیمت مصوب؛ پیش از آغاز خرید، آرایه خالی |
| GET | `/v1/subscriptions/me` | تاریخچه اشتراک‌های خود کاربر |
| POST | `/v1/subscriptions/orders` | دریافت `planId` و هدر Idempotency-Key؛ مبلغ فقط از DB؛ پس از انتخاب provider واقعی، ایجاد checkout |

## API مدیریت و گزارش
| Method | Path | مجوز |
| --- | --- | --- |
| POST | `/v1/admin/subscription-plans` | `subscription.plan.manage` |
| PATCH | `/v1/admin/subscription-plans/:planId` | `subscription.plan.manage` |
| GET | `/v1/admin/finance/subscriptions` | هر دو capability `finance.read` و `subscription.report.read` |
| POST | `/v1/payments/:provider/callback` | امضای معتبر provider؛ endpoint عمومی با verify سمت provider |

## پرداخت و entitlement
- `PaymentProviderRegistry` فقط adapterهای ثبت‌شده و پیکربندی‌شده را می‌پذیرد. در این شاخه registry خالی است؛ هیچ درگاه فرضی یا mock پرداخت فعال نیست.
- Adapter آینده باید checkout را بر اساس `orderId` idempotent بسازد و callback را با امضا و استعلام server-to-server تأیید کند.
- Callback پس از verify باید provider order id، transaction id، مبلغ ریالی و currency را با snapshot سفارش تطبیق دهد.
- تراکنش و entitlement در یک DB transaction ثبت می‌شوند؛ callback تکراری entitlement تکراری نمی‌سازد. callback نامعتبر یا مبلغ متفاوت entitlement صادر نمی‌کند.
- تمدید entitlement از انتهای entitlement آیندهٔ موجود آغاز می‌شود؛ در غیر این صورت از زمان تأیید پرداخت.
- استرداد/chargeback در جدول مستقل و با رویداد اصلاحی ثبت می‌شود؛ رکورد پرداخت تاریخی حذف یا بازنویسی نمی‌شود.
- اطلاعات کامل کارت، رمز، secret یا callback خام حساس نباید log شود.

## سهم جذب و دفتر مالی
قانون درآمد موجود حفظ می‌شود: ۵۰٪ سهم مدیر جذب و ۵۰٪ سهم مالک؛ کسر ۱۰٪ فقط از سهم ناخالص مدیر جذب است و نباید به‌عنوان نرخ قانونی مالیات یا VAT معرفی شود. VAT در صورت شمول جداگانه است. این شاخه هنوز attribution/referral ledger را به سفارش‌ها متصل نکرده، چون schema و PR مستقل جذب باید ابتدا روی mainline تثبیت شود؛ تا آن زمان گزارش مالی اشتراک صرفاً فروش/وضعیت سفارش‌ها را نشان می‌دهد و سهم مدیر یا مالک را محاسبه/پرداخت نمی‌کند.

## گیت‌های اجباری پیش از Staging
1. تصویب معیار eligibility و نسخهٔ policy آن؛ فقط سپس شمارنده مجاز است threshold event را یک‌بار ثبت کند.
2. تصویب مبلغ پلن ۶ماهه یا نگه‌داشتن آن به‌صورت غیرفعال.
3. انتخاب درگاه پرداخت، دریافت sandbox و ساخت adapter واقعی؛ بدون آن خرید 503 می‌ماند.
4. اعمال migration در دیتابیس آزمایشی، اجرای دوبارهٔ migrationها و تست callbackهای جعلی/تکراری/مبلغ متفاوت.
5. تست هم‌زمانی threshold، idempotency سفارش، تمدید entitlement، refund/chargeback و reconciliation.
6. اتصال entitlement به Map API فقط پس از تصمیم روشن دربارهٔ cohort رایگان اولیه.
7. Staging E2E و تست منفی RBAC پیش از فعال‌سازی هر feature flag.
