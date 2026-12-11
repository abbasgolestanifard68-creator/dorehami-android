import Foundation

/// اعتبارسنجی ورودی‌های فرم — مطابق DTO ثبت‌نام بک‌اند (سرور همه را دوباره بررسی می‌کند).
enum Validators {
    static let termsVersion = "1.0"

    /// ارقام فارسی و عربی را به انگلیسی تبدیل می‌کند.
    static func normalizeDigits(_ s: String) -> String {
        var out = ""
        for sc in s.unicodeScalars {
            let v = sc.value
            if v >= 0x06F0 && v <= 0x06F9 {
                out.unicodeScalars.append(UnicodeScalar(0x30 + (v - 0x06F0))!)
            } else if v >= 0x0660 && v <= 0x0669 {
                out.unicodeScalars.append(UnicodeScalar(0x30 + (v - 0x0660))!)
            } else {
                out.unicodeScalars.append(sc)
            }
        }
        return out
    }

    private static func matches(_ s: String, _ pattern: String) -> Bool {
        s.range(of: pattern, options: .regularExpression) != nil
    }

    static func isValidUsername(_ u: String) -> Bool { matches(u, "^[A-Za-z0-9_]{3,30}$") }
    static func isValidInstagram(_ u: String) -> Bool { matches(u, "^[A-Za-z0-9._]{1,30}$") }
    static func isValidInstallationId(_ id: String) -> Bool { matches(id, "^[a-zA-Z0-9_-]{8,64}$") }

    struct PasswordCheck {
        let longEnough: Bool
        let hasLower: Bool
        let hasUpper: Bool
        let hasDigit: Bool
        let hasSymbol: Bool
        var ok: Bool { longEnough && hasLower && hasUpper && hasDigit && hasSymbol }
    }

    /// حداقل ۱۲ نویسه (قانون سرور) و از هر کلاس ASCII یکی: کوچک، بزرگ، عدد، علامت (خواسته مالک).
    static func checkPassword(_ p: String) -> PasswordCheck {
        let values = p.unicodeScalars.map { $0.value }
        return PasswordCheck(
            longEnough: p.count >= 12 && p.count <= 128,
            hasLower: values.contains { $0 >= 97 && $0 <= 122 },
            hasUpper: values.contains { $0 >= 65 && $0 <= 90 },
            hasDigit: values.contains { $0 >= 48 && $0 <= 57 },
            hasSymbol: values.contains { ($0 >= 33 && $0 <= 47) || ($0 >= 58 && $0 <= 64) || ($0 >= 91 && $0 <= 96) || ($0 >= 123 && $0 <= 126) }
        )
    }

    static func isStrongPassword(_ p: String) -> Bool { checkPassword(p).ok }

    private static func utcCalendar() -> Calendar {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "UTC")!
        return cal
    }

    /// تاریخ میلادی YYYY-MM-DD معتبر و نه در آینده؛ در غیر این صورت nil.
    static func parseIsoDate(_ iso: String, now: Date = Date()) -> Date? {
        guard matches(iso, "^[0-9]{4}-[0-9]{2}-[0-9]{2}$") else { return nil }
        let parts = iso.split(separator: "-")
        guard parts.count == 3, let y = Int(parts[0]), let m = Int(parts[1]), let d = Int(parts[2]), y >= 1900 else { return nil }
        let cal = utcCalendar()
        guard let date = cal.date(from: DateComponents(year: y, month: m, day: d)) else { return nil }
        let c = cal.dateComponents([.year, .month, .day], from: date)
        guard c.year == y, c.month == m, c.day == d else { return nil }
        return date > now ? nil : date
    }

    /// فقط برای تجربه کاربر؛ سرور شرط ۱۸ سال را با تقویم تهران اعمال می‌کند.
    static func isAtLeastAge(_ iso: String, minAge: Int, now: Date = Date()) -> Bool {
        guard let birth = parseIsoDate(iso, now: now) else { return false }
        let years = utcCalendar().dateComponents([.year], from: birth, to: now).year ?? 0
        return years >= minAge
    }
}
