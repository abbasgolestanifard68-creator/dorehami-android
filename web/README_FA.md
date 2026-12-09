# نسخهٔ وب دورهمی (PWA برای آیفون و همهٔ مرورگرها)

Vite + React + TypeScript، راست‌به‌چپ. **این کد هنوز در CI اجرا نشده است** (ورک‌فلو وب باید از `docs/web-ci-workflow.yml` دستی اضافه شود).

## اجرا
```bash
cd web
npm install
npm test          # تست‌های واحد (تقویم شمسی، اعتبارسنجی، خطاها)
npm run typecheck
npm run dev       # سرور توسعه
```
آدرس سرور: متغیر `VITE_API_BASE` (پیش‌فرض `https://api.dorehami405.ir/v1`).

## چه چیزی هست
ثبت‌نام (تقویم شمسی، قانون رمز با چک‌لیست، سن ۱۸+، قوانین نسخه ۱.۰)، ورود، خروج، نشست؛ مطابق `docs/API_CONTRACT.md`. بعد از ثبت‌نام باید وارد شوید (سرور به جای نشست، فقط `{status:"registered", userId}` می‌دهد).

## چیزهایی که نیست
دوستان، چت، PWA (manifest و service worker)، کلید عبور (Passkey)، کوکی httpOnly برای تمدید نشست — مراحل W1 تا W5 در `docs/WEB_IOS_PLAN_FA.md`.

## امنیت
نشست فعلاً در sessionStorage است که در برابر XSS کاملاً امن نیست؛ قبل انتشار باید CSP و کوکی httpOnly اضافه شود.
