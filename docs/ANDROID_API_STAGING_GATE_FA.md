# دروازهٔ امن اتصال API اندروید

- مقدار `Config.API_BASE` عمداً خالی نگه داشته می‌شود تا دامنهٔ HTTPS متعلق به مالک و محیط Staging به‌صورت صریح تأیید شود.
- تمام متدهای شبکه‌ای GET/POST/PUT/PATCH/DELETE فقط از `ApiEndpointPolicy` عبور می‌کنند.
- این policy میزبان خالی، HTTP، user-info، path/query/fragment در base URL و مسیر نامعتبر را رد می‌کند.
- در صورت نبود مقصد امن، کلاینت پیش از ساخت اتصال شبکه خطای `api_not_configured` برمی‌گرداند؛ هیچ توکن یا بدنهٔ ورود ارسال نمی‌شود.
- `USE_FAKE_CHAT=true` و `USE_FRIENDS_API=false` تا پایان Staging و E2E حفظ می‌شوند.
- پس از آماده‌شدن Staging، فقط base URL همان محیط پس از تأیید مالک تغییر می‌کند؛ Production جداگانه و با فرایند انتشار تأییدشده پیکربندی خواهد شد.
- این محافظ جایگزین TLS pinning یا بررسی امنیتی سرور نیست؛ صرفاً مانع ارسال به host نامشخص یا HTTP می‌شود.
