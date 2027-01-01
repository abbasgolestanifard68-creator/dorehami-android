import Foundation

enum Config {
    /// آدرس سرور عمداً خالی است؛ تا زمانی که مالک یک HTTPS Staging معتبر را معرفی و تأیید نکند،
    /// هیچ درخواست ورود/ثبت‌نام/شبکه‌ای نباید به مقصد حدس‌زده‌شده یا Production ارسال شود.
    /// پس از آماده‌شدن Staging، این مقدار فقط با نشانی تأییدشدهٔ همان محیط جایگزین شود.
    static let apiBase = ""

    /// چت واقعی تا پایان E2E روی Staging غیرفعال می‌ماند.
    static let useFakeChat = true

    /// شناسهٔ تصادفی و پایدار این نصب؛ شناسهٔ تبلیغاتی یا سخت‌افزاری نیست.
    static var installationId: String {
        let key = "ir.dorehami.installation-id"
        if let existing = UserDefaults.standard.string(forKey: key),
           (8...64).contains(existing.count) {
            return existing
        }
        let created = UUID().uuidString.lowercased()
        UserDefaults.standard.set(created, forKey: key)
        return created
    }
}
