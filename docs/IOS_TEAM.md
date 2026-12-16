# تیم و مسئولیت‌های توسعه iOS دورهمی

این جدول تقسیم مسئولیت‌های مهندسی است و به‌معنای وجود افراد یا عامل‌های مستقلِ در حال اجرای خودکار نیست. هر تغییر واقعی باید در Git ثبت و با آزمون قابل تکرار بررسی شود.

| حوزه | مسئولیت | خروجی مورد انتظار |
|---|---|---|
| معماری iOS | هم‌راستایی با Android و قرارداد Backend، مدیریت ماژول‌ها | تصمیم‌های معماری و PRهای کوچک |
| SwiftUI و تجربه کاربری | RTL، Dynamic Type، حالت روشن/تاریک، دسترس‌پذیری | صفحات بومی iOS و تست UI |
| احراز هویت | username/password، installation ID، Keychain، refresh/logout | تطبیق دقیق با DTOها و session policy |
| امنیت دستگاه | Face ID/Touch ID، کلید P-256 در Secure Enclave، challenge امضاشده | کد اولیه در PR #75؛ آزمون سخت‌افزار واقعی و Simulator هنوز باز است؛ بدون ذخیرهٔ template بیومتریک |
| شبکه و داده | URLSession، مدیریت خطا، API repository، reconnect | قرارداد API نسخه‌دار و آزمون شبکه |
| پیام‌رسانی | چت، pagination، read cursors و در آینده WebSocket | عدم فعال‌سازی تا Staging و E2E |
| QA | XCTest، شبیه‌ساز، RTL، Dynamic Type، قطع شبکه | گزارش تست و شواهد قابل بازتولید |
| انتشار | CI macOS، signing، TestFlight و App Store | فقط پس از تأیید مالک و آماده‌شدن حساب/گواهی |

- سیاست حفظ نشست پس از خطای تمدید در `RefreshFailurePolicy` مستقل شده و آزمون‌های وضعیت‌های موقت (شبکه، 408، 429 و 5xx) در برابر پاسخ‌های قطعی 4xx در `ios/DorehamiTests/RefreshFailurePolicyTests.swift` اضافه شده‌اند. harness مستقل Swift 6.2.1/Linux برای ۱۴ وضعیت PASS شده؛ XCTest واقعی macOS هنوز اجرا نشده است.

- برای `RefreshGate` آزمون‌های XCTest موفق/ناموفقِ fan-out و آزادشدن چرخهٔ بعدی اضافه شده‌اند (`ios/DorehamiTests/RefreshGateTests.swift`). اجرای واقعی XCTest روی macOS/Xcode هنوز انجام نشده است؛ فقط یک harness مستقل Swift 6.2.1 روی Linux برای منطق actor اجرا و با موفقیت بررسی شد.

## قواعد کار

- هر قابلیت در شاخهٔ مستقل و PR بازبینی‌پذیر توسعه می‌یابد.
- قرارداد مشترک Android/Backend مرجع است؛ رفتار قدیمی OTP یا ورود با تلفن نباید دوباره به جریان اصلی اضافه شود.
- کلیدها و گواهی‌ها هرگز در مخزن قرار نمی‌گیرند.
- main، سرویس Production، خریدها و انتشار عمومی بدون تأیید مالک تغییر نمی‌کنند.
- موفقیت CI فقط برای همان commit و همان محیط معتبر است.

- برای جلوگیری از بازفعال‌شدن نشست پس از خروج، پاسخ دیررس refresh فقط وقتی پذیرفته می‌شود که refresh token محلی هنوز همان توکنِ استفاده‌شده در درخواست باشد. پاک‌سازی نشست یا چرخش جدیدتر توکن، پاسخ قدیمی را رد می‌کند. این کنترل در `SessionStore.updateTokens(expectedRefreshToken:)` و `Api.performRefresh` اعمال شده است.
- آزمون چندفالوئری `RefreshGate` پنج درخواست هم‌زمان را پوشش می‌دهد؛ harness مستقل Swift 6.2.1/Linux برای fan-out پنج‌فالوئری و آزادشدن چرخه بعدی PASS شده است. این مورد هنوز XCTest واقعی macOS نیست.
- در Keychain، سیاست `kSecAttrAccessibleWhenUnlockedThisDeviceOnly` اکنون هم هنگام ایجاد و هم هنگام به‌روزرسانی رکورد اعمال می‌شود؛ بنابراین رکوردهای قدیمی نیز هنگام refresh به سطح دسترسی مورد انتظار مهاجرت می‌کنند. آزمون واقعی Keychain به macOS و XCTest نیاز دارد و هنوز اجرا نشده است.

- محافظت از پاسخ دیررس تمدید نشست به سیاست مستقل `RefreshTokenRotationPolicy` منتقل شد. آزمون‌ها در `RefreshTokenRotationPolicyTests.swift` حالت توکن جاری، logout (توکن محلی nil)، چرخش جدیدتر و توکن مبنای خالی را پوشش می‌دهند. پاسخ قدیمی در این وضعیت‌ها رد می‌شود و نباید نشست جدید را پاک کند.
- آزمون‌های `KeychainTests.swift` چرخهٔ ایجاد، خواندن، به‌روزرسانی، حذف و رد مقدار خالی بدون تخریب مقدار معتبر قبلی را پوشش می‌دهند. این تست‌ها به‌دلیل استفاده از Keychain واقعی فقط روی Simulator/macOS یا دستگاه iOS قابل اجرا هستند.
- اصلاح ساختاری آزمون fan-out: متد پنج‌فالوئری اکنون داخل کلاس XCTest قرار گرفته است؛ پوشش آن از طریق target خودکار `DorehamiTests` در `ios/project.yml` تعریف می‌شود.
- در فعال‌سازی ورود زیستی، کلید Secure Enclave که قبلاً با موفقیت در سرور ثبت شده دیگر در فراخوانی مجدد `createKeyIfNeeded()` حذف یا جایگزین نمی‌شود. اگر marker ثبت وجود داشته باشد اما کلید محلی پیدا نشود، عملیات با خطای قابل‌بازیابی متوقف می‌شود تا کاربر پس از ورود با رمز عبور دوباره ثبت‌نام زیستی را انجام دهد. آزمون سیاست در `DeviceCredentialEnrollmentPolicyTests.swift` سه حالت کلید ثبت‌شده، کلید مفقود و کلید یتیمِ ثبت‌نشده را پوشش می‌دهد.
- اصلاح تکمیلی enrollment کلید زیستی: وجود کلید Secure Enclave باعث reuse آن می‌شود، حتی اگر marker محلی ثبت سرور از بین رفته باشد؛ کلید فقط در صورت پاسخ قطعی `errSecItemNotFound` غایب تلقی می‌شود و خطاهای دیگر Keychain به‌اشتباه باعث حذف/جایگزینی کلید نمی‌شوند. این کار جلوی شکستن credential سروری در اثر reset شدن UserDefaults یا وضعیت موقت Keychain را می‌گیرد.
- در شکست یا timeout مبهم challenge/register، کلید محلی حذف نمی‌شود؛ چون ممکن است سرور ثبت کلید را انجام داده باشد ولی پاسخ به دستگاه نرسیده باشد. تلاش بعدی پس از ورود با رمز عبور همان کلید عمومی را دوباره استفاده می‌کند. آزمون `DeviceCredentialEnrollmentPolicyTests.swift` اکنون reuse کلید موجود حتی با marker ازدست‌رفته و ایجاد کلید فقط در نبود قطعی کلید را بررسی می‌کند.
- تفکیک خطاهای Keychain تکمیل شد: `errSecItemNotFound` به `keyMissing` تبدیل می‌شود و فقط در همین حالت، پس از تلاش ورود زیستی، marker محلی پاک می‌شود تا ثبت مجدد پس از ورود با رمز ممکن باشد. خطاهای دیگر Keychain مانند دسترسی موقتاً ناممکن، به `keyLookupFailed` می‌روند و هرگز باعث حذف کلید یا marker نمی‌شوند. reference برگشتی نیز باید واقعاً `SecKey` باشد.
- عملیات ورود زیستی اکنون `DeviceCredentialManager` را یک‌بار با نام کاربری normalizeشدهٔ همان درخواست می‌سازد و همان instance را در تمام مراحل challenge، امضا و بازیابی به‌کار می‌برد؛ تغییر فیلد نام کاربری در UI حین درخواست نمی‌تواند credential حساب دیگری را انتخاب یا حذف کند.

- پاسخ ورود و refresh در iOS اکنون فقط وقتی پذیرفته می‌شود که `status: authenticated` و هر دو access/refresh token غیرخالی باشند. سیاست مستقل `AuthResponsePolicy` و آزمون‌های مثبت/منفی آن مانع پذیرش پاسخ 2xx ناقص یا دارای status نامرتبط می‌شوند. آزمون harness مستقل Swift روی Linux برای پنج حالت PASS شده؛ XCTest و Xcode build واقعی هنوز نیازمند macOS هستند.

- پاسخ `INVALID_DEVICE_PROOF` در ورود زیستی لزوماً به‌معنای خرابی کلید خصوصی نیست؛ ممکن است challenge منقضی/مصرف‌شده باشد یا credential سرور نیاز به ثبت مجدد داشته باشد. کلید محلی اکنون حفظ و فقط marker به حالت نیازمند enrollment برگردانده می‌شود. ثبت مجدد همان کلید با رفتار upsert بک‌اند بر اساس user و installation سازگار است؛ حذف کلید فقط برای نبود قطعی رکورد محلی (`keyMissing`) انجام می‌شود.

- مدیریت انتظار برای Refresh اکنون cancellation-aware است: waiter لغوشده از صف `RefreshGate` حذف و با نتیجهٔ عدم موفقیت بیدار می‌شود؛ لغو هم‌زمان با ثبت continuation نیز بررسی می‌شود. اگر task پس از پاسخ شبکه لغو شده باشد، جفت توکن جدید ذخیره نمی‌شود و درخواست اصلی پس از refresh نیز دوباره ارسال نخواهد شد. دو XCTest جدید این رفتار و جلوگیری از رهبرشدن task از قبل لغوشده را پوشش می‌دهند. یک harness مستقل Swift 6.2.1 روی Linux برای مسیر لغو waiter PASS شد؛ XCTest/Xcode و رفتار URLSession روی iOS هنوز اجرا نشده‌اند.


- **SessionOperationGate / cancellation:** صف انحصاری Refresh/Logout اکنون waiterهای لغوشده را با UUID حذف می‌کند و continuation آن‌ها را دقیقاً یک‌بار با `false` resume می‌کند. در صورت واگذاری نوبت هم‌زمان با cancellation، caller پس از بازگشت `acquire()` وضعیت Task را بررسی و قفل را آزاد می‌کند. مسیرهای logout و refresh نیز نتیجهٔ acquire را بررسی می‌کنند؛ اگر رهبر Refresh پیش از گرفتن gate لغو شود، `RefreshGate.finish(false)` اجرا می‌شود تا followerها معطل نمانند.
- آزمون‌های XCTest برای لغو waiter صف‌شده و caller از قبل لغوشده اضافه شدند. harness مستقل Swift 6.2.1/Linux با `-strict-concurrency=complete` و warnings-as-errors برای handoff، حذف waiter و pre-cancel PASS شد. XCTest واقعی و Xcode build هنوز اجرا نشده‌اند.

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
- پروتکل replay در Backend با PR #71 در main ادغام شده و کلاینت iOS هدر Idempotency-Key را می‌فرستد؛ migration هنوز در Staging اعمال نشده و سناریوهای response-loss، retry هم‌زمان و logout race باید آنجا تأیید شوند. وضعیت فعلی production-ready نیست.

## بازیابی امن پاسخ Refresh — ۹ دسامبر ۲۰۲۶

- کلاینت iOS اکنون پیش از درخواست Refresh، جفت `refreshToken + idempotencyKey` را در یک Keychain item واحد با سطح دسترسی `WhenUnlockedThisDeviceOnly` ذخیره می‌کند. کلید ۳۲ بایت تصادفی با base64url ساخته می‌شود.
- retry برای همان refresh token از همان Idempotency-Key استفاده می‌کند؛ کلید pending فقط پس از ذخیره و readback موفق جفت توکن جدید پاک می‌شود. Logout و پاک‌سازی نشست نیز کلید pending را حذف می‌کنند.
- اگر pending item قابل decode نباشد، کلاینت کلید جدید تولید نمی‌کند؛ این مسیر fail-closed است تا retry اشتباه موجب reuse detection نشود.
- درخواست `POST /v1/auth/session/refresh` هدر `Idempotency-Key` را می‌فرستد. خطاهای شبکه/408/429/5xx از جمله `REFRESH_REPLAY_UNAVAILABLE` نشست محلی را حفظ می‌کنند و pending key باقی می‌ماند.
- آزمون‌های policy برای reuse همان کلید، ایجاد کلید جدید پس از تغییر توکن، کلید malformed و پاک‌سازی محدود به توکن اصلی اضافه شدند. XCTest واقعی و Keychain روی دستگاه هنوز به macOS نیاز دارد.
- Backend replay implementation در PR #71 با merge commit `b838dc7e` در main ادغام شده است؛ migration `006_refresh_token_replays.sql` هنوز در Staging/Production اعمال نشده و آزمون end-to-end روی سرور واقعی باقی است. API base iOS همچنان خالی است.
