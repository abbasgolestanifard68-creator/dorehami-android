import Foundation

enum Config {
    /// آدرس سرور. تا آماده شدن HTTPS Staging، اتصال واقعی کلاینت فعال نمی‌شود.
    static let apiBase = "https://api.dorehami405.ir"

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
