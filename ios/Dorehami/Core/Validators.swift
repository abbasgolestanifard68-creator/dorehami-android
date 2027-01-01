import Foundation

/// اعتبارسنجی ورودی‌ها مطابق قرارداد جاری احراز هویت بک‌اند.
enum Validators {
    /// ارقام فارسی و عربی را به انگلیسی تبدیل می‌کند.
    static func normalizeDigits(_ s: String) -> String {
        var out = ""
        for scalar in s.unicodeScalars {
            let value = scalar.value
            if (0x06F0...0x06F9).contains(value) {
                out.unicodeScalars.append(UnicodeScalar(0x30 + value - 0x06F0)!)
            } else if (0x0660...0x0669).contains(value) {
                out.unicodeScalars.append(UnicodeScalar(0x30 + value - 0x0660)!)
            } else {
                out.unicodeScalars.append(scalar)
            }
        }
        return out
    }

    static func normalizeUsername(_ raw: String) -> String {
        raw.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// قرارداد سرور: ۳ تا ۳۰ نویسه، فقط حروف/اعداد انگلیسی و underscore.
    static func isValidUsername(_ raw: String) -> Bool {
        let value = normalizeUsername(raw)
        return value.range(of: "^[A-Za-z0-9_]{3,30}$", options: .regularExpression) != nil
    }

    /// قرارداد فعلی بک‌اند: حداقل ۱۲ نویسه؛ سیاست پیچیده‌تر در کلاینت تحمیل نمی‌شود.
    static func isStrongPassword(_ password: String) -> Bool {
        (12...128).contains(password.utf16.count)
    }

    /// تاریخ میلادی را به شکل YYYY-MM-DD برمی‌گرداند؛ نامعتبر یا آینده = nil.
    static func normalizeBirthDate(_ raw: String) -> String? {
        let value = normalizeDigits(raw).trimmingCharacters(in: .whitespaces)
            .replacingOccurrences(of: "/", with: "-")
        guard value.allSatisfy({ $0.isASCII && ($0.isNumber || $0 == "-") }) else { return nil }
        let parts = value.split(separator: "-", omittingEmptySubsequences: false)
        guard parts.count == 3, parts[0].count == 4, parts[1].count == 2, parts[2].count == 2,
              let year = Int(parts[0]), let month = Int(parts[1]), let day = Int(parts[2]),
              year >= 1900 else { return nil }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        guard let date = calendar.date(from: DateComponents(year: year, month: month, day: day)) else { return nil }
        let components = calendar.dateComponents([.year, .month, .day], from: date)
        guard components.year == year, components.month == month, components.day == day,
              date <= Date() else { return nil }
        return value
    }
}
