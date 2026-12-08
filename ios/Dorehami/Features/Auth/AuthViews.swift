import SwiftUI

/// پردازش پاسخ‌های احراز هویت مطابق قرارداد جاری API.
enum AuthHelper {
    @MainActor
    static func handleLogin(_ result: ApiResult, session: SessionStore) -> String? {
        switch result {
        case .ok(let json):
            guard let access = json["accessToken"] as? String,
                  let refresh = json["refreshToken"] as? String,
                  !access.isEmpty, !refresh.isEmpty else {
                return "پاسخ ورود سرور نامعتبر بود."
            }
            let first = json["firstName"] as? String ?? ""
            let last = json["lastName"] as? String ?? ""
            let username = json["username"] as? String ?? ""
            let name = (first + " " + last).trimmingCharacters(in: .whitespaces)
            guard session.save(access: access, refresh: refresh, name: name.isEmpty ? username : name) else {
                return "ذخیره امن نشست در دستگاه ناموفق بود؛ دوباره وارد شوید."
            }
            return nil
        case .fail(let code, let message, _):
            if code == "validation_error" { return "نام کاربری یا رمز عبور را بررسی کنید." }
            if code == "ACCOUNT_TEMPORARILY_LOCKED" { return "حساب موقتاً قفل شده است؛ بعداً دوباره تلاش کنید." }
            if code == "SESSION_ALREADY_ACTIVE" { return "این حساب نشست فعال دیگری دارد؛ ابتدا از آن خارج شوید." }
            return message
        }
    }
}

struct LoginView: View {
    @EnvironmentObject private var session: SessionStore
    let onRegister: () -> Void
    let onDemo: (() -> Void)?
    let notice: String?

    @State private var username = ""
    @State private var password = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                Text("دورهمی")
                    .font(.largeTitle.bold())
                    .foregroundColor(Theme.emerald)
                    .padding(.top, 60)
                    .padding(.bottom, 12)
                TextField("نام کاربری", text: $username)
                    .textFieldStyle(.roundedBorder)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                SecureField("رمز عبور", text: $password)
                    .textFieldStyle(.roundedBorder)
                if let notice = notice {
                    Text(notice).foregroundColor(Theme.emerald).font(.footnote)
                }
                if let message = error {
                    Text(message).foregroundColor(.red).font(.footnote)
                }
                Button(action: login) {
                    Text(busy ? "…" : "ورود").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(busy || !Validators.isValidUsername(username) || password.isEmpty)
                Button("ثبت‌نام", action: onRegister)
                if let demo = onDemo {
                    Button("ورود آزمایشی (فقط نسخه debug)", action: demo)
                        .buttonStyle(.bordered)
                }
            }
            .padding(24)
        }
    }

    private func login() {
        busy = true
        error = nil
        let payload: [String: Any] = [
            "username": Validators.normalizeUsername(username),
            "password": password,
            "installationId": Config.installationId
        ]
        Task {
            let result = await Api.post("/auth/username/login", body: payload)
            await MainActor.run {
                error = AuthHelper.handleLogin(result, session: session)
                busy = false
            }
        }
    }
}

struct RegisterView: View {
    let onBack: () -> Void
    let onRegistered: () -> Void

    @State private var first = ""
    @State private var last = ""
    @State private var username = ""
    @State private var password = ""
    @State private var insta = ""
    @State private var birth: YMD?
    @State private var gender = "male"
    @State private var terms = false
    @State private var busy = false
    @State private var error: String?
    @State private var success: String?

    /// کاربر تاریخ شمسی انتخاب می‌کند؛ برای سرور به میلادی تبدیل می‌شود.
    private var birthString: String {
        guard let value = birth else { return "" }
        return Jalali.toGregorianString(value.y, value.m, value.d)
    }

    private func blank(_ value: String) -> Bool {
        value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private var canSubmit: Bool {
        !busy && terms && !blank(first) && !blank(last)
            && Validators.isValidUsername(username)
            && Validators.isStrongPassword(password) && birth != nil
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                Text("ثبت‌نام")
                    .font(.title.bold())
                    .foregroundColor(Theme.emerald)
                    .padding(.top, 24)
                TextField("نام", text: $first).textFieldStyle(.roundedBorder)
                TextField("نام خانوادگی", text: $last).textFieldStyle(.roundedBorder)
                TextField("نام کاربری (۳ تا ۳۰ نویسه انگلیسی)", text: $username)
                    .textFieldStyle(.roundedBorder)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                SecureField("رمز عبور (حداقل ۱۲ نویسه)", text: $password)
                    .textFieldStyle(.roundedBorder)
                PasswordRules(password: password)
                JalaliDateField(value: $birth)
                TextField("آیدی اینستاگرام (اختیاری)", text: $insta)
                    .textFieldStyle(.roundedBorder)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                Picker("جنسیت", selection: $gender) {
                    Text("مرد").tag("male")
                    Text("زن").tag("female")
                }
                .pickerStyle(.segmented)
                Toggle("قوانین نسخه ۱.۰ را می‌پذیرم", isOn: $terms)
                if let message = error {
                    Text(message).foregroundColor(.red).font(.footnote)
                }
                if let message = success {
                    Text(message).foregroundColor(Theme.emerald).font(.footnote)
                }
                Button(action: submit) {
                    Text(busy ? "…" : "ایجاد حساب").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(!canSubmit)
                Button("بازگشت", action: onBack)
            }
            .padding(24)
        }
    }

    private func submit() {
        guard let birthDate = Validators.normalizeBirthDate(birthString) else {
            error = "تاریخ تولد معتبر نیست؛ دوباره انتخاب کنید."
            return
        }
        busy = true
        error = nil
        success = nil
        var payload: [String: Any] = [
            "firstName": first.trimmingCharacters(in: .whitespacesAndNewlines),
            "lastName": last.trimmingCharacters(in: .whitespacesAndNewlines),
            "username": Validators.normalizeUsername(username),
            "password": password,
            "dateOfBirth": birthDate,
            "installationId": Config.installationId,
            "termsAccepted": true,
            "termsVersion": "1.0",
            "gender": gender
        ]
        let instagram = insta.trimmingCharacters(in: .whitespacesAndNewlines)
        if !instagram.isEmpty { payload["instagramId"] = instagram }
        Task {
            let result = await Api.post("/auth/register", body: payload)
            await MainActor.run {
                switch result {
                case .ok(let json):
                    if json["status"] as? String == "registered" {
                        success = "حساب ساخته شد. اکنون با نام کاربری و رمز عبور وارد شوید."
                        onRegistered()
                    } else {
                        error = "پاسخ ثبت‌نام سرور نامعتبر بود."
                    }
                case .fail(let code, let message, _):
                    if code == "USERNAME_UNAVAILABLE" {
                        error = "این نام کاربری قبلاً انتخاب شده است."
                    } else if code == "AGE_REQUIREMENT_NOT_MET" {
                        error = "برای ساخت حساب باید حداقل ۱۸ سال داشته باشید."
                    } else if code == "TERMS_ACCEPTANCE_REQUIRED" {
                        error = "پذیرش قوانین برای ثبت‌نام الزامی است."
                    } else {
                        error = message
                    }
                }
                busy = false
            }
        }
    }
}

/// فقط حداقل طول مصوب سرور را نمایش می‌دهد و سیاست اضافی به کاربر تحمیل نمی‌کند.
struct PasswordRules: View {
    let password: String

    var body: some View {
        let valid = Validators.isStrongPassword(password)
        HStack(spacing: 6) {
            Image(systemName: valid ? "checkmark.circle.fill" : "info.circle")
                .foregroundColor(valid ? Theme.emerald : .secondary)
            Text("حداقل ۱۲ نویسه")
                .font(.footnote)
                .foregroundColor(valid ? Theme.emerald : .secondary)
            Spacer()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
