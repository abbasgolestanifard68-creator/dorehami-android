import SwiftUI
import LocalAuthentication

/// پردازش پاسخ‌های احراز هویت مطابق قرارداد جاری API.
enum AuthHelper {
    @MainActor
    static func handleLogin(_ result: ApiResult, session: SessionStore) -> String? {
        switch result {
        case .ok(let json):
            let access = json["accessToken"] as? String
            let refresh = json["refreshToken"] as? String
            guard AuthResponsePolicy.hasAuthenticatedSession(
                status: json["status"] as? String,
                accessToken: access,
                refreshToken: refresh
            ), let access, let refresh else {
                return "پاسخ ورود سرور نامعتبر بود."
            }
            let first = json["firstName"] as? String ?? ""
            let last = json["lastName"] as? String ?? ""
            let username = json["username"] as? String ?? ""
            let name = (first + " " + last).trimmingCharacters(in: .whitespaces)
            guard session.save(access: access, refresh: refresh, name: name.isEmpty ? username : name, username: username) else {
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

private struct PendingPasswordLogin {
    let response: [String: Any]
    let username: String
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
    @State private var biometricBusy = false
    @State private var showBiometricOffer = false
    @State private var pendingPasswordLogin: PendingPasswordLogin?

    private var biometricAvailable: Bool {
        let context = LAContext()
        var error: NSError?
        return context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error)
    }

    private var deviceCredentials: DeviceCredentialManager {
        DeviceCredentialManager(username: Validators.normalizeUsername(username))
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                Image(systemName: "person.3.fill")
                    .font(.system(size: 72, weight: .semibold))
                    .foregroundStyle(Theme.emerald)
                    .frame(width: 116, height: 116)
                    .padding(.top, 32)
                    .accessibilityLabel("نشان دورهمی")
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
                if biometricAvailable && deviceCredentials.isMarkedEnrolled {
                    Button(action: loginWithBiometrics) {
                        Label(biometricBusy ? "در حال تأیید…" : "ورود با Face ID / Touch ID",
                              systemImage: "faceid")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                    .disabled(busy || biometricBusy || !Validators.isValidUsername(username))
                }
                Button("ثبت‌نام", action: onRegister)
                if let demo = onDemo {
                    Button("ورود آزمایشی (فقط نسخه debug)", action: demo)
                        .buttonStyle(.bordered)
                }
            }
            .padding(24)
        }
        .alert("فعال‌سازی ورود زیستی", isPresented: $showBiometricOffer) {
            Button("فعال‌سازی", action: enrollBiometrics)
            Button("فعلاً نه", role: .cancel, action: finishPasswordLogin)
        } message: {
            Text("می‌توانید روی همین دستگاه، ورود امن با Face ID یا Touch ID را فعال کنید. کلید خصوصی در Secure Enclave می‌ماند.")
        }
    }

    private func login() {
        busy = true
        error = nil
        let normalized = Validators.normalizeUsername(username)
        let payload: [String: Any] = [
            "username": normalized,
            "password": password,
            "installationId": Config.installationId
        ]
        Task {
            let result = await Api.post("/auth/username/login", body: payload)
            await MainActor.run {
                switch result {
                case .ok(let json):
                    let access = json["accessToken"] as? String
                    let refresh = json["refreshToken"] as? String
                    guard AuthResponsePolicy.hasAuthenticatedSession(
                        status: json["status"] as? String,
                        accessToken: access,
                        refreshToken: refresh
                    ), access != nil, refresh != nil else {
                        error = "پاسخ ورود سرور نامعتبر بود."
                        break
                    }
                    // Persist the authenticated server session immediately. The optional
                    // biometric prompt must never hold the only copy of the tokens in view state.
                    error = AuthHelper.handleLogin(result, session: session)
                    if error == nil,
                       biometricAvailable,
                       !DeviceCredentialManager(username: normalized).isMarkedEnrolled {
                        pendingPasswordLogin = PendingPasswordLogin(response: json, username: normalized)
                        showBiometricOffer = true
                    }
                case .fail:
                    error = AuthHelper.handleLogin(result, session: session)
                }
                busy = false
            }
        }
    }

    private func finishPasswordLogin() {
        // The password session was already persisted before the optional biometric
        // enrollment prompt appeared. Dismissing this prompt only clears transient UI state.
        pendingPasswordLogin = nil
    }

    private func enrollBiometrics() {
        guard let pending = pendingPasswordLogin else { return }
        biometricBusy = true
        Task {
            let manager = DeviceCredentialManager(username: pending.username)
            do {
                try manager.createKeyIfNeeded()
                guard let accessToken = pending.response["accessToken"] as? String else {
                    throw DeviceCredentialError.keyLookupFailed
                }
                let challengeResult = await Api.post(
                    "/auth/device-credentials/challenge",
                    body: ["installationId": Config.installationId],
                    token: accessToken
                )
                guard case .ok(let challengeJSON) = challengeResult,
                      let challengeId = challengeJSON["challengeId"] as? String,
                      let challenge = challengeJSON["challenge"] as? String else {
                    await MainActor.run {
                        // Keep the local key: a retry must use the same public key if the
                        // previous enrollment request reached the server before a timeout.
                        biometricBusy = false
                        finishPasswordLogin()
                        error = "دریافت چالش ثبت کلید امن ناموفق بود؛ با رمز عبور وارد شدید."
                    }
                    return
                }
                let proof = try await manager.sign(challengeBase64URL: challenge, includePublicKey: true)
                guard let publicKey = proof.publicKeyBase64 else {
                    throw DeviceCredentialError.publicKeyExportFailed
                }
                let registerResult = await Api.post(
                    "/auth/device-credentials/register",
                    body: [
                        "challengeId": challengeId,
                        "challenge": challenge,
                        "publicKeyBase64": publicKey,
                        "signatureBase64": proof.signatureBase64
                    ],
                    token: accessToken
                )
                await MainActor.run {
                    if case .ok(let registrationJSON) = registerResult,
                       DeviceCredentialEnrollmentPolicy.shouldMarkEnrolled(
                           serverStatus: registrationJSON["status"] as? String
                       ) {
                        manager.markEnrolled(true)
                        error = nil
                    } else {
                        // A generic 2xx is not proof that the credential was registered.
                        // Keep the key for a safe retry, but do not advertise biometric login.
                        manager.markEnrolled(false)
                        error = "ثبت ورود زیستی انجام نشد؛ با رمز عبور وارد شدید."
                    }
                    biometricBusy = false
                    finishPasswordLogin()
                }
            } catch {
                await MainActor.run {
                    // Preserve the key after any interrupted enrollment. The server may
                    // already hold its public key; the next password login can retry safely.
                    biometricBusy = false
                    finishPasswordLogin()
                    self.error = "فعال‌سازی ورود زیستی کامل نشد؛ ورود با رمز عبور برقرار است."
                }
            }
        }
    }

    private func loginWithBiometrics() {
        let normalized = Validators.normalizeUsername(username)
        let credentialManager = DeviceCredentialManager(username: normalized)
        biometricBusy = true
        error = nil
        Task {
            let challengeResult = await Api.post(
                "/auth/device-login/challenge",
                body: ["username": normalized, "installationId": Config.installationId]
            )
            guard case .ok(let challengeJSON) = challengeResult,
                  let challengeId = challengeJSON["challengeId"] as? String,
                  let challenge = challengeJSON["challenge"] as? String else {
                await MainActor.run {
                    biometricBusy = false
                    error = "ورود زیستی در دسترس نیست؛ با رمز عبور وارد شوید."
                }
                return
            }
            do {
                let proof = try await credentialManager.sign(
                    challengeBase64URL: challenge,
                    includePublicKey: false
                )
                let result = await Api.post(
                    "/auth/device-login/verify",
                    body: [
                        "challengeId": challengeId,
                        "installationId": Config.installationId,
                        "challenge": challenge,
                        "signatureBase64": proof.signatureBase64
                    ]
                )
                await MainActor.run {
                    if case .fail(let code, _, _) = result, code == "INVALID_DEVICE_PROOF" {
                        // The nonce may be stale or the server credential may need re-registration.
                        // Preserve the private key; password login can safely re-enroll the same
                        // public key (the backend upserts by user + installation).
                        credentialManager.markEnrolled(false)
                    }
                    error = AuthHelper.handleLogin(result, session: session)
                    biometricBusy = false
                }
            } catch let credentialError as DeviceCredentialError {
                await MainActor.run {
                    if case .keyMissing = credentialError {
                        // A definitively missing key can be re-enrolled after password login.
                        // Other Keychain errors may be transient; never delete on ambiguity.
                        credentialManager.deleteKey()
                    }
                    biometricBusy = false
                    self.error = "تأیید زیستی انجام نشد؛ با رمز عبور وارد شوید."
                }
            } catch {
                await MainActor.run {
                    biometricBusy = false
                    self.error = "تأیید زیستی انجام نشد؛ با رمز عبور وارد شوید."
                }
            }
        }
    }
}

private struct RegistrationInterest: Identifiable {
    let code: String
    let label: String
    let icon: String
    var id: String { code }
}

struct RegisterView: View {
    let initialReferralCode: String?
    let onBack: () -> Void
    let onRegistered: () -> Void

    @State private var first = ""
    @State private var last = ""
    @State private var username = ""
    @State private var password = ""
    @State private var insta = ""
    @State private var referralCode = ""
    @State private var bio = ""
    @State private var selectedInterests: Set<String> = []
    @State private var birth: YMD?
    @State private var gender = "male"
    @State private var terms = false
    @State private var busy = false
    @State private var error: String?
    @State private var success: String?

    private let interestOptions: [RegistrationInterest] = [
        .init(code: "sports", label: "ورزش", icon: "⚽"),
        .init(code: "music", label: "موسیقی", icon: "🎵"),
        .init(code: "movies", label: "فیلم", icon: "🎬"),
        .init(code: "books", label: "کتاب", icon: "📚"),
        .init(code: "travel", label: "سفر", icon: "✈️"),
        .init(code: "technology", label: "فناوری", icon: "💻"),
        .init(code: "cooking", label: "آشپزی", icon: "🍳"),
        .init(code: "art", label: "هنر", icon: "🎨"),
        .init(code: "gaming", label: "بازی", icon: "🎮"),
        .init(code: "fitness", label: "تناسب", icon: "🏋️"),
        .init(code: "nature", label: "طبیعت", icon: "🌿"),
        .init(code: "photography", label: "عکاسی", icon: "📷"),
        .init(code: "business", label: "کسب‌وکار", icon: "💼"),
        .init(code: "education", label: "آموزش", icon: "🎓"),
        .init(code: "cars", label: "خودرو", icon: "🚗"),
        .init(code: "pets", label: "حیوانات", icon: "🐾"),
        .init(code: "fashion", label: "مد", icon: "👕"),
        .init(code: "food", label: "کافه", icon: "☕"),
        .init(code: "entrepreneurship", label: "کارآفرینی", icon: "🚀"),
        .init(code: "volunteering", label: "اجتماعی", icon: "🤝")
    ]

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
                TextField("کد معرف (اختیاری)", text: $referralCode)
                    .textFieldStyle(.roundedBorder)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                TextField("درباره من (اختیاری)", text: $bio, axis: .vertical)
                    .lineLimit(2...4)
                    .textFieldStyle(.roundedBorder)
                Text("علاقه‌مندی‌ها (حداکثر ۱۰ مورد)")
                    .font(.subheadline.weight(.semibold))
                    .frame(maxWidth: .infinity, alignment: .leading)
                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 8) {
                    ForEach(interestOptions) { item in
                        Button {
                            if selectedInterests.contains(item.code) {
                                selectedInterests.remove(item.code)
                            } else if selectedInterests.count < 10 {
                                selectedInterests.insert(item.code)
                            } else {
                                error = "حداکثر می‌توانید ۱۰ علاقه‌مندی انتخاب کنید."
                            }
                        } label: {
                            HStack(spacing: 7) {
                                Text(item.icon)
                                Text(item.label).font(.subheadline)
                                Spacer(minLength: 0)
                                if selectedInterests.contains(item.code) {
                                    Image(systemName: "checkmark.circle.fill")
                                        .foregroundColor(Theme.emerald)
                                }
                            }
                            .frame(maxWidth: .infinity)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 11)
                            .background(selectedInterests.contains(item.code) ? Theme.emerald.opacity(0.12) : Color(uiColor: .secondarySystemBackground))
                            .overlay(RoundedRectangle(cornerRadius: 12).stroke(selectedInterests.contains(item.code) ? Theme.emerald : Color.gray.opacity(0.18), lineWidth: 1))
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                        }
                        .buttonStyle(.plain)
                    }
                }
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
        .onAppear {
            if referralCode.isEmpty, let initialReferralCode {
                referralCode = initialReferralCode
            }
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
        let normalizedReferralCode = referralCode.trimmingCharacters(in: .whitespacesAndNewlines)
        if !normalizedReferralCode.isEmpty { payload["referralCode"] = normalizedReferralCode }
        let trimmedBio = bio.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedBio.isEmpty { payload["bio"] = String(trimmedBio.prefix(300)) }
        payload["interests"] = interestOptions.filter { selectedInterests.contains($0.code) }.map { $0.code }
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
                    } else if code == "REFERRAL_CODE_INVALID" {
                        error = "کد معرف معتبر یا فعال نیست."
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
