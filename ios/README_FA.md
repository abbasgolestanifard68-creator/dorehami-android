# نسخهٔ iOS بومی دورهمی (SwiftUI)

**وضعیت:** مرحلهٔ I0 و I1 (پایه و هویت: ثبت‌نام با تقویم شمسی، ورود، خروج، Keychain). **هیچ‌جا کامپایل نشده است** (Xcode روی macOS لازم است). نحوهٔ انتشار در `docs/WEB_IOS_PLAN_FA.md` (مرحله I6) مسدود است تا مسیر قانونی مشخص شود.

## ساخت روی مک
```bash
brew install xcodegen
cd ios && xcodegen generate && open Dorehami.xcodeproj
```
## آزمایش بدون مک
ورک‌فلو CI مخصوص macOS در `docs/ios-ci-workflow.yml` آماده است (باید دستی در `.github/workflows/ios.yml` قرار بگیرد).

## قرارداد
مسیرها و قوانین مطابق `docs/API_CONTRACT.md` و DTO ثبت‌نام بک‌اند (همان نسخهٔ وب).

## بعدی
بیومتریک (کلید دستگاه در Secure Enclave مطابق مستند بک‌اند)، تمدید نشست، دوستان، چت و اعلان.
