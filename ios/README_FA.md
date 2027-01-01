# دورهمی — نسخه iOS (SwiftUI)

این پوشه پایهٔ بومی iOS دورهمی با SwiftUI است. هدف، هم‌راستایی رفتاری با نسخه Android و قرارداد واقعی بک‌اند است؛ نه ساخت یک نسخهٔ نمایشی مستقل.

## وضعیت فعلی

- پایهٔ SwiftUI، تم برند، RTL، تقویم شمسی، فرم ورود/ثبت‌نام و نمونهٔ چت وجود دارد. نشان موقت صفحه ورود از SF Symbols استفاده می‌کند تا asset تصویری ناقص وارد پروژه نشود.
- احراز هویت با قرارداد جاری بک‌اند هم‌راستا شده است: نام کاربری یکتا + رمز عبور؛ شماره تلفن و OTP الزامی نیست.
- ثبت‌نام از مسیر POST /v1/auth/register استفاده می‌کند و پس از پاسخ registered کاربر را به ورود هدایت می‌کند.
- فرم ثبت‌نام iOS شامل بیوگرافی اختیاری و انتخاب حداکثر ۱۰ علاقه‌مندی با نشانک‌های ساده است؛ این فیلدها با کاتالوگ سمت سرور و نسخه Android هم‌کد هستند.
- عکس پروفایل هنوز به API ارسال نمی‌شود؛ تا زمان انتخاب فضای ذخیره‌سازی امن، اعتبارسنجی/اسکن فایل و ساخت endpoint، از ذخیره‌سازی محلی یا مسیر ناامن استفاده نمی‌کنیم.
- ورود از مسیر POST /v1/auth/username/login با installationId پایدار مختص نصب استفاده می‌کند.
- توکن‌ها در Keychain ذخیره می‌شوند؛ refresh از POST /v1/auth/session/refresh با rotation توکن‌ها استفاده می‌کند و خروج، مسیر /auth/session/logout را برای ابطال نشست فراخوانی می‌کند.
- **اتصال شبکه تا معرفی و تأیید HTTPS Staging توسط مالک عمداً بسته است**؛ مقدار Config.apiBase خالی است و درخواست‌ها به هیچ دامنهٔ حدس‌زده‌شده یا Production ارسال نمی‌شوند. پس از آماده‌شدن Staging باید فقط نشانی تأییدشده تنظیم شود.
- ورود زیستی iOS به‌صورت اختیاری با LocalAuthentication و کلید P-256 غیرقابل‌استخراج Secure Enclave پیاده‌سازی شده است؛ ثبت کلید با challenge سرور و امضای ECDSA-SHA256 انجام می‌شود. کلید عمومی در قالب X.509 SPKI/Base64 و امضا در قالب DER/Base64 با قرارداد Android/Backend هم‌راستاست.
- ورود زیستی فقط پس از ثبت موفق credential در سرور فعال می‌شود؛ تغییر مجموعهٔ بیومتریک دستگاه کلید دارای biometryCurrentSet را نامعتبر می‌کند و ورود با رمز عبور مسیر جایگزین است. هیچ داده یا template بیومتریک ذخیره یا ارسال نمی‌شود.
- اجرای Xcode روی شبیه‌ساز iPhone 16 در GitHub Actions، در Run #27، موفق بوده و هر ۵۶ تست XCTest بدون شکست اجرا شده‌اند. این نتیجه، تست روی آیفون فیزیکی یا تأیید Secure Enclave روی سخت‌افزار واقعی محسوب نمی‌شود.
- چت واقعی عمداً غیرفعال است (useFakeChat = true) تا HTTPS Staging و آزمون E2E آماده شود.
- Build/Test واقعی Xcode در macOS تأیید شده است: Run #27 و Run #31 با `TEST SUCCEEDED` و ۵۶ تست موفق. Run #31 همچنین ساخت بدون امضا برای `generic/platform=iOS` را با `BUILD SUCCEEDED` تکمیل کرد. این نتایج Simulator و Device SDK را پوشش می‌دهند، نه نصب/اجرای فیزیکی روی آیفون. اصلاح جدید هم‌زمانی/بوت Simulator و هشدار Actor در CoreLocation روی head تازه در حال تأیید CI است.

## ساخت روی Mac

    brew install xcodegen
    cd ios
    xcodegen generate
    open Dorehami.xcodeproj

در Xcode یک iOS Simulator انتخاب کنید و Scheme Dorehami را Build/Test کنید. نسخهٔ Debug می‌تواند بدون سرور از مسیر «ورود آزمایشی» استفاده کند؛ این مسیر توکن یا نشست واقعی ایجاد نمی‌کند.

## اجرای CI

Workflow در `.github/workflows/ios.yml` با `workflow_dispatch` و Pull Requestهای دارای تغییر iOS اجرا می‌شود. اجرای تکراری push حذف شده و `cancel-in-progress: false` است تا اجرای فعال با commit بعدی بی‌دلیل لغو نشود. هر اجرا: XcodeGen، ساخت و بوت Simulator، XCTest و Build بدون امضای دستگاه iOS را بررسی می‌کند.

## انتشار

- فعلاً فقط Build/Test بدون امضا هدف است.
- نصب روی دستگاه واقعی، TestFlight و App Store به امضای معتبر و حساب Apple Developer نیاز دارند.
- گواهی‌ها، provisioning profile، کلیدهای APNs و هر secret دیگری نباید وارد Git شوند.
- هیچ هزینه، حساب توسعه‌دهنده، گواهی یا انتشار عمومی بدون تأیید مالک تهیه/فعال نمی‌شود.

## ساختار

    ios/
      project.yml
      Dorehami/
        Core/          API، اعتبارسنجی، تاریخ شمسی، Keychain/session
        Features/      Auth، Home، Chat
        Chat/          مدل‌ها و repository نمونه/API
        UI/            تم برند
      DorehamiTests/

## قراردادهای محصول

- نام کاربری یکتا ۳ تا ۳۰ نویسه؛ فقط حروف/اعداد انگلیسی و underscore.
- رمز عبور حداقل ۱۲ نویسه؛ اعتبارسنجی نهایی سمت سرور است.
- تاریخ تولد از تقویم شمسی به ISO میلادی تبدیل می‌شود؛ شرط ۱۸+ فقط در سرور مرجع نهایی است.
- termsAccepted=true و termsVersion=1.0 الزامی‌اند.
- آیدی اینستاگرام اختیاری است.
- نصب دستگاه با شناسهٔ تصادفی پایدار و غیرتبلیغاتی معرفی می‌شود.
- قرارداد مرجع: docs/API_CONTRACT.md.

## لغو درخواست‌های هم‌زمان احراز هویت

- انتظارکنندگان تمدید نشست در `RefreshGate` با لغو Task از صف خارج می‌شوند؛ لغو در رقابت با ثبت continuation نیز کنترل می‌شود.
- پاسخ refresh پس از لغو Task اجازهٔ ذخیرهٔ توکن جدید ندارد و درخواست دارای 401 پس از لغو، دوباره ارسال نمی‌شود.
- آزمون‌های XCTest مربوط به waiter لغوشده اضافه شده‌اند. فقط harness مستقل Swift 6.2.1/Linux اجرا شده است؛ اجرای XCTest واقعی، Xcode و Simulator همچنان به macOS نیاز دارد.

## لغو امن انتظار در عملیات نشست

- `SessionOperationGate` اکنون انتظارکننده‌های لغوشده را با شناسهٔ مستقل از صف حذف می‌کند و نتیجهٔ `false` می‌دهد؛ handoff قفل به انتظارکنندهٔ بعدی همچنان FIFO است.
- مسیرهای Refresh و Logout نتیجهٔ `acquire()` را بررسی می‌کنند تا Task لغوشده عملیات شبکه را آغاز نکند و RefreshGate نیز در صورت لغو رهبر آزاد شود.
- دو XCTest برای حذف waiter لغوشده و رد caller از قبل لغوشده اضافه شده‌اند. harness مستقل Swift 6.2.1/Linux با strict concurrency PASS شده و کل مجموعه XCTest نیز در Xcode روی macOS با ۵۶ تست و صفر شکست اجرا شده است.

## قطعی‌سازی آزمون‌های لغو صف نشست — ۹ دسامبر ۲۰۲۶

- آزمون‌های «caller از قبل لغوشده» در `SessionOperationGateTests` و `RefreshGateTests` اکنون با barrier کنترل‌شده اجرا می‌شوند؛ ابتدا ثابت می‌شود Task پشت barrier متوقف شده، سپس لغو و بعد barrier باز می‌شود. بنابراین نتیجه به سرعت زمان‌بندی scheduler وابسته نیست.
- آزمون جدید `testCancellationAfterHandoffReleasesGateForNextWaiter` مسیر لغو پس از واگذاری قفل را بررسی می‌کند؛ caller باید قفل واگذارشده را آزاد کند تا درخواست بعدی بتواند وارد شود.
- harness مستقل Linux با Swift 6.2.1 و گزینه‌های `-strict-concurrency=complete` و `-warnings-as-errors` روی منطق Gateها PASS شد: پیش‌لغو، لغو در صف، لغو بعد از handoff، لغو followerهای Refresh و handoff FIFO میان ۲۰ انتظارکننده.
- این harness مستقل، XCTest واقعی پروژه یا Xcode Build نیست. Simulator، Keychain واقعی، URLSession روی iOS و XCTest کامل هنوز روی macOS اجرا نشده‌اند.

- **FIFO regression test:** `testFIFOHandoffPreservesConfirmedEnqueueOrder` اکنون ۲۰ waiter را یکی‌یکی ثبت می‌کند و قبل از ثبت بعدی، حضور قبلی را در صف تأیید می‌کند؛ بنابراین مقایسهٔ ترتیب واقعی با `0..<20` به زمان‌بندی هم‌زمان Taskها وابسته نیست. harness مستقل نیز با همین ترتیب enqueue مجدداً اجرا و PASS شد.

## تطبیق قرارداد نشست iOS با Backend — ۹ دسامبر ۲۰۲۶

- بازبینی `backend/src/modules/auth/auth.service.ts` و `auth.controller.ts` روی `main` تأیید کرد که SessionService نتیجهٔ داخلی `rotated` را AuthService به پاسخ عمومی `status: authenticated` همراه هر دو token تبدیل می‌کند؛ پاسخ Refresh با سیاست `AuthResponsePolicy` در iOS منطبق است.
- Logout موفق در کنترلر Backend پاسخ `status: logged_out` می‌دهد؛ نشست نامعتبر با `401 UNAUTHENTICATED` رد می‌شود. شروط موفقیت و مسیر retry پس از 401 در iOS با این قرارداد هم‌خوانی دارند.
- **شکاف باز:** کنترلر Refresh فقط `refreshToken` را از body می‌خواند و `Idempotency-Key` نمی‌پذیرد؛ پاسخ replay رمز‌شده/ذخیره‌شده نیز هنوز در Backend وجود ندارد. اگر سرور توکن را rotate کند اما پاسخ به کلاینت نرسد، کلاینت نمی‌تواند با اطمینان تشخیص دهد که refresh قبلی اجرا شده است؛ ارسال مجدد توکن قبلی ممکن است reuse تشخیص داده و کل family را revoke کند.
- تا تکمیل و آزمون پروتکل replay در Backend و Staging، retry خودکارِ خود درخواست Refresh یا ادعای بازیابی امن از timeout مبهم اضافه/فعال نمی‌شود. وضعیت فعلی را نباید production-ready تلقی کرد.

## بازیابی امن پاسخ Refresh — ۹ دسامبر ۲۰۲۶

- کلاینت iOS اکنون پیش از درخواست Refresh، جفت `refreshToken + idempotencyKey` را در یک Keychain item واحد با سطح دسترسی `WhenUnlockedThisDeviceOnly` ذخیره می‌کند. کلید ۳۲ بایت تصادفی با base64url ساخته می‌شود.
- retry برای همان refresh token از همان Idempotency-Key استفاده می‌کند؛ کلید pending فقط پس از ذخیره و readback موفق جفت توکن جدید پاک می‌شود. Logout و پاک‌سازی نشست نیز کلید pending را حذف می‌کنند.
- اگر pending item قابل decode نباشد، کلاینت کلید جدید تولید نمی‌کند؛ این مسیر fail-closed است تا retry اشتباه موجب reuse detection نشود.
- درخواست `POST /v1/auth/session/refresh` هدر `Idempotency-Key` را می‌فرستد. خطاهای شبکه/408/429/5xx از جمله `REFRESH_REPLAY_UNAVAILABLE` نشست محلی را حفظ می‌کنند و pending key باقی می‌ماند.
- آزمون‌های policy برای reuse همان کلید، ایجاد کلید جدید پس از تغییر توکن، کلید malformed و پاک‌سازی محدود به توکن اصلی اضافه شدند. XCTest واقعی و Keychain روی دستگاه هنوز به macOS نیاز دارد.
- Backend replay implementation در PR #71 مستقل و Draft است؛ تا ادغام و اعمال migration در محیط Staging، این دو PR را نباید Production-ready دانست. API base iOS همچنان خالی است.


## کیف پول مدیر جذب و مرکز مالی — افزوده‌شده در PR #82
- تب کیف پول iOS از APIهای `/acquisition-wallet/me`، `/acquisition-wallet/links`، مقصدهای پرداخت و سوابق برداشت استفاده می‌کند.
- ثبت شبا، انتخاب مقصد تأییدشده، درخواست برداشت با Idempotency-Key و لغو درخواست ثبت‌شده در UI پیاده شده‌اند.
- لینک‌های فعال مدیر جذب نمایش داده می‌شوند و قالب `dorehami://ref/{code}` قابل کپی است.
- فرم ثبت‌نام iOS کد معرف اختیاری را به درخواست ثبت‌نام می‌فرستد؛ deep link سفارشی، فرم ثبت‌نام را با کد از پیش پر می‌کند.
- تب مرکز مالی برای نقش‌های مجاز، تأیید شبا، تأیید/رد برداشت، ثبت حواله دستی، ویرایش سیاست مالک و کنترل فعال‌سازی/توقف برداشت را فراهم می‌کند.
- فعال‌سازی برداشت فقط با عبارت تأیید مالک، تنظیمات کامل سیاست، کلید رمزنگاری شبا در سرور و تأیید آماده‌بودن روش دستی بررسی شبا امکان‌پذیر است. UI این عملیات را خودکار اجرا نمی‌کند.
- این رابط‌ها به APIهای PR #87 وابسته‌اند و تا ادغام کنترل‌شده و آماده‌شدن HTTPS Staging قابل استفاده عملیاتی نیستند.
- وضعیت اعتبارسنجی: Run #27 روی macOS/Xcode با ۵۶ XCTest موفق؛ این تست‌ها پوشش unit/policy دارند و به‌معنی E2E با Backend یا تأیید رفتار روی آیفون واقعی نیستند. اجرای جدید روی Commit فعلی در Run #31 و مراحل بعدی CI در حال بررسی است.

## توسعهٔ Native iOS — Friends، Map و Subscriptions — ۲۷ دسامبر ۲۰۲۶

- تب Friends به صفحهٔ اصلی افزوده شده است. جست‌وجو فقط exact account ID/username را می‌پذیرد؛ پیشوند اختیاری @ حذف می‌شود و شناسه با قرارداد ۳ تا ۳۰ نویسهٔ حروف/اعداد انگلیسی و underscore اعتبارسنجی می‌شود. هیچ lookup شماره تلفن وجود ندارد.
- Friends از endpointهای فهرست دوستان، درخواست‌های ورودی/خروجی، پذیرش/رد/لغو، حذف دوست، block/unblock و تنظیم privacy استفاده می‌کند. API client برای PATCH و DELETE نیز همان retry کنترل‌شدهٔ یک‌باره پس از 401 را دارد.
- تا وقتی Config.apiBase خالی است، Friends به‌جای درخواست شبکه پیام «اتصال امن هنوز آماده نیست» نمایش می‌دهد.
- تب Map با MapKit پیاده شده است. رضایت صریح، مجوز When-In-Use، درخواست تک‌مرحله‌ای مکان و تازه‌سازی دوره‌ای فقط در foreground دارد. با خروج از تب یا inactive شدن اپ، تلاش برای حذف location سمت سرور انجام می‌شود؛ TTL سمت سرور نیز ۱۲۰ ثانیه است.
- نقشه شعاع ۲۵ کیلومتر و مختصات تقریبی ۲۵۰ متر را از قرارداد سرور رعایت می‌کند؛ شمار کاربران آنلاین از /map/status دریافت می‌شود. محدودیت subscription از پاسخ سرور خوانده می‌شود و UI آن را به تب اشتراک هدایت می‌کند.
- هیچ Always/background location permission یا background mode افزوده نشده است. موقعیت دقیق یا offline user location از کلاینت حدس زده/ساخته نمی‌شود.
- تب Subscriptions فقط /subscriptions/availability، /subscriptions/plans و /subscriptions/me را می‌خواند. ایجاد سفارش، پرداخت، تمدید خودکار یا تراکنش بانکی از این UI اجرا نمی‌شود تا درگاه و سیاست پرداخت با تأیید مالک آماده شوند.
- تست‌های XCTest برای account ID و MapSharingPolicy اضافه شده‌اند. Workflow رایگان Linux با Swift 6.2 در run #26 توانست ۴۰ فایل Swift را parse کند؛ این فقط بررسی syntax است و جایگزین Xcode typecheck، XCTest، Simulator یا تست iPhone نیست.
- PR #131 این پیاده‌سازی را روی شاخه‌ای تازه و صفر-عقب‌مانده از main نگه می‌دارد. تا زمان تأیید HTTPS Staging، API base خالی و chat fake باقی می‌ماند.