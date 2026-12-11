import Foundation

struct ApiError: LocalizedError {
    let code: String
    let message: String
    let status: Int
    var errorDescription: String? { message }
}

struct RegisterInput {
    var firstName: String
    var lastName: String
    var username: String
    var password: String
    /// میلادی YYYY-MM-DD
    var dateOfBirth: String
    var gender: String?
    var instagramId: String?
}

/// کلاینت API مطابق docs/API_CONTRACT.md. خطاها به‌صورت ApiError با پیام فارسی پرتاب می‌شوند.
enum Api {
    /// تبدیل کد خطای سرور به متن فارسی. کدهای ناشناخته از پیام خود سرور استفاده می‌کنند.
    static func errorMessage(code: String, status: Int, serverMessage: String) -> String {
        switch code.uppercased() {
        case "VALIDATION_ERROR": return "اطلاعات واردشده را بررسی کنید."
        case "USERNAME_TAKEN": return "این نام کاربری قبلاً گرفته شده است."
        case "INSTAGRAM_TAKEN": return "این آیدی اینستاگرام قبلاً استفاده شده است."
        case "AGE_RESTRICTED": return "ثبت‌نام فقط برای افراد ۱۸ سال به بالا امکان‌پذیر است."
        case "INVALID_CREDENTIALS": return "نام کاربری یا رمز عبور اشتباه است."
        case "ACCOUNT_LOCKED": return "حساب شما موقتاً قفل شده است؛ بعداً دوباره تلاش کنید."
        case "SESSION_ALREADY_ACTIVE": return "نشست فعال دیگری وجود دارد؛ ابتدا از دستگاه دیگر خارج شوید."
        default:
            if status == 429 { return "تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید." }
            if status == 503 { return "سرویس موقتاً در دسترس نیست؛ کمی بعد دوباره تلاش کنید." }
            let trimmed = serverMessage.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.isEmpty ? "خطایی رخ داد؛ دوباره تلاش کنید." : trimmed
        }
    }

    private static func request(_ path: String, body: [String: Any]? = nil, token: String? = nil) async throws -> [String: Any] {
        guard let url = URL(string: Config.apiBase + path) else {
            throw ApiError(code: "network", message: "آدرس سرور نامعتبر است.", status: 0)
        }
        var req = URLRequest(url: url, timeoutInterval: 20)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        if let token = token {
            req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        }
        if let body = body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try? JSONSerialization.data(withJSONObject: body)
        }
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: req)
        } catch {
            throw ApiError(code: "network", message: "اتصال به سرور برقرار نشد.", status: 0)
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        if (200...299).contains(status) { return json }
        // هم‌شکل {"code","message"} (قرارداد فعلی) و {"error":{"code","message"}}
        let nested = json["error"] as? [String: Any]
        let code = (nested?["code"] as? String) ?? (json["code"] as? String) ?? "error"
        let message = (nested?["message"] as? String) ?? (json["message"] as? String) ?? ""
        throw ApiError(code: code, message: errorMessage(code: code, status: status, serverMessage: message), status: status)
    }

    static func register(_ input: RegisterInput) async throws {
        var body: [String: Any] = [
            "firstName": input.firstName,
            "lastName": input.lastName,
            "username": input.username,
            "password": input.password,
            "dateOfBirth": input.dateOfBirth,
            "installationId": InstallationId.value,
            "termsAccepted": true,
            "termsVersion": Validators.termsVersion,
        ]
        if let g = input.gender { body["gender"] = g }
        if let i = input.instagramId, !i.isEmpty { body["instagramId"] = i }
        _ = try await request("/auth/register", body: body)
    }

    static func login(username: String, password: String) async throws -> Session {
        let json = try await request(
            "/auth/username/login",
            body: ["username": username, "password": password, "installationId": InstallationId.value]
        )
        guard let access = json["accessToken"] as? String, let refresh = json["refreshToken"] as? String,
              !access.isEmpty, !refresh.isEmpty else {
            throw ApiError(code: "invalid_response", message: "پاسخ سرور نامعتبر بود.", status: 200)
        }
        return Session(
            accessToken: access,
            refreshToken: refresh,
            username: json["username"] as? String ?? username,
            firstName: json["firstName"] as? String ?? "",
            lastName: json["lastName"] as? String ?? ""
        )
    }

    static func logout(accessToken: String) async {
        _ = try? await request("/auth/session/logout", token: accessToken)
    }
}
