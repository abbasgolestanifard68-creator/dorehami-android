# دورهمی — نسخه iOS (SwiftUI)

این پوشه پایهٔ بومی iOS دورهمی با SwiftUI است. هدف، هم‌راستایی رفتاری با نسخه Android و قرارداد واقعی بک‌اند است؛ نه ساخت یک نسخهٔ نمایشی مستقل.

## وضعیت فعلی

- پایهٔ SwiftUI، تم برند، RTL، تقویم شمسی، فرم ورود/ثبت‌نام و نمونهٔ چت وجود دارد.
- احراز هویت با قرارداد جاری بک‌اند هم‌راستا شده است: نام کاربری یکتا + رمز عبور؛ شماره تلفن و OTP الزامی نیست.
- ثبت‌نام از مسیر POST /v1/auth/register استفاده می‌کند و پس از پاسخ registered کاربر را به ورود هدایت می‌کند.
- ورود از مسیر POST /v1/auth/username/login با installationId پایدار مختص نصب استفاده می‌کند.
- توکن‌ها در Keychain ذخیره می‌شوند؛ refresh از POST /v1/auth/session/refresh با rotation توکن‌ها استفاده می‌کند و خروج، مسیر /auth/session/logout را برای ابطال نشست فراخوانی می‌کند.
- چت واقعی عمداً غیرفعال است (useFakeChat = true) تا HTTPS Staging و آزمون E2E آماده شود.
- هنوز ساخت واقعی Xcode روی macOS تأیید نشده است. هر ادعای build/test موفق منوط به اجرای CI یا Xcode است.

## ساخت روی Mac

    brew install xcodegen
    cd ios
    xcodegen generate
    open Dorehami.xcodeproj

در Xcode یک iOS Simulator انتخاب کنید و Scheme Dorehami را Build/Test کنید. نسخهٔ Debug می‌تواند بدون سرور از مسیر «ورود آزمایشی» استفاده کند؛ این مسیر توکن یا نشست واقعی ایجاد نمی‌کند.

## اجرای CI

Workflow در .github/workflows/ios.yml آماده است و فقط با workflow_dispatch اجرا می‌شود؛ رانر macOS ممکن است از سهمیهٔ GitHub Actions مصرف کند، بنابراین اجرای خودکار روی هر push/PR فعال نشده است. اجرای دستی باید با مجوز مالک مخزن انجام شود.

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
