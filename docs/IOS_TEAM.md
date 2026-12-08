# تیم و مسئولیت‌های توسعه iOS دورهمی

این جدول تقسیم مسئولیت‌های مهندسی است و به‌معنای وجود افراد یا عامل‌های مستقلِ در حال اجرای خودکار نیست. هر تغییر واقعی باید در Git ثبت و با آزمون قابل تکرار بررسی شود.

| حوزه | مسئولیت | خروجی مورد انتظار |
|---|---|---|
| معماری iOS | هم‌راستایی با Android و قرارداد Backend، مدیریت ماژول‌ها | تصمیم‌های معماری و PRهای کوچک |
| SwiftUI و تجربه کاربری | RTL، Dynamic Type، حالت روشن/تاریک، دسترس‌پذیری | صفحات بومی iOS و تست UI |
| احراز هویت | username/password، installation ID، Keychain، refresh/logout | تطبیق دقیق با DTOها و session policy |
| امنیت دستگاه | Face ID/Touch ID، کلید P-256 در Secure Enclave، challenge امضاشده | کد اولیه در PR #68؛ آزمون سخت‌افزار واقعی و Simulator هنوز باز است؛ بدون ذخیرهٔ template بیومتریک |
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
