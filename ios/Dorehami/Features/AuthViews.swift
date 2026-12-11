import SwiftUI

struct LoginView: View {
    @EnvironmentObject private var store: SessionStore
    let notice: String?
    let onRegister: () -> Void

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
                if let notice = notice {
                    Text(notice).font(.footnote).padding(8).background(Theme.emerald.opacity(0.12)).cornerRadius(8)
                }
                TextField("نام کاربری", text: $username)
                    .textFieldStyle(.roundedBorder)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                SecureField("رمز عبور", text: $password)
                    .textFieldStyle(.roundedBorder)
                if let message = error {
                    Text(message).foregroundColor(.red).font(.footnote)
                }
                Button(action: login) {
                    Text(busy ? "…" : "ورود").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(busy || username.trimmingCharacters(in: .whitespaces).isEmpty || password.isEmpty)
                Button("ساخت حساب جدید", action: onRegister)
            }
            .padding(24)
        }
    }

    private func login() {
        busy = true
        error = nil
        let user = username.trimmingCharacters(in: .whitespaces)
        let pass = password
        Task {
            do {
                let session = try await Api.login(username: user, password: pass)
                await MainActor.run {
                    store.save(session)
                    busy = false
                }
            } catch {
                await MainActor.run {
                    self.error = error.localizedDescription
                    busy = false
                }
            }
        }
    }
}

struct RegisterView: View {
    let onBack: () -> Void
    let onRegistered: (String) -> Void

    @State private var firstName = ""
    @State private var lastName = ""
    @State private var username = ""
    @State private var password = ""
    @State private var instagram = ""
    @State private var birth: YMD?
    @State private var gender = "" // male | female | "" (اختیاری)
    @State private var terms = false
    @State private var busy = false
    @State private var error: String?

    /// کاربر تاریخ شمسی انتخاب می‌کند؛ برای سرور به میلادی تبدیل می‌شود.
    private var birthIso: String? {
        guard let b = birth else { return nil }
        return Jalali.toGregorianString(b.y, b.m, b.d)
    }

    private var cleanInstagram: String {
        var s = instagram.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("@") { s.removeFirst() }
        return s
    }

    private func blank(_ s: String) -> Bool {
        s.trimmingCharacters(in: .whitespaces).isEmpty
    }

    private var canSubmit: Bool {
        !busy && terms && !blank(firstName) && !blank(lastName)
            && Validators.isValidUsername(username.trimmingCharacters(in: .whitespaces))
            && Validators.isStrongPassword(password) && birthIso != nil
            && (cleanInstagram.isEmpty || Validators.isValidInstagram(cleanInstagram))
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                Text("ساخت حساب دورهمی")
                    .font(.title.bold())
                    .foregroundColor(Theme.emerald)
                    .padding(.top, 24)
                TextField("نام", text: $firstName).textFieldStyle(.roundedBorder)
                TextField("نام خانوادگی", text: $lastName).textFieldStyle(.roundedBorder)
                TextField("نام کاربری (انگلیسی، ۳ تا ۳۰ نویسه)", text: $username)
                    .textFieldStyle(.roundedBorder)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                SecureField("رمز عبور", text: $password).textFieldStyle(.roundedBorder)
                PasswordRules(pass: password)
                JalaliDateField(value: $birth)
                TextField("آیدی اینستاگرام (اختیاری)", text: $instagram)
                    .textFieldStyle(.roundedBorder)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                Picker("جنسیت", selection: $gender) {
                    Text("مرد").tag("male")
                    Text("زن").tag("female")
                    Text("ترجیح می‌دهم نگویم").tag("")
                }
                .pickerStyle(.segmented)
                Toggle("قوانین را می‌پذیرم", isOn: $terms)
                Text("ثبت‌نام فقط برای افراد ۱۸ سال به بالا امکان‌پذیر است.").font(.footnote).foregroundColor(.secondary)
                if let message = error {
                    Text(message).foregroundColor(.red).font(.footnote)
                }
                Button(action: submit) {
                    Text(busy ? "…" : "ساخت حساب").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(!canSubmit)
                Button("بازگشت به ورود", action: onBack).disabled(busy)
            }
            .padding(24)
        }
    }

    private func submit() {
        guard let iso = birthIso, Validators.parseIsoDate(iso) != nil else {
            error = "تاریخ تولد معتبر نیست؛ دوباره انتخاب کنید."
            return
        }
        guard Validators.isAtLeastAge(iso, minAge: 18) else {
            error = "ثبت‌نام فقط برای افراد ۱۸ سال به بالا امکان‌پذیر است."
            return
        }
        busy = true
        error = nil
        let user = username.trimmingCharacters(in: .whitespaces)
        let input = RegisterInput(
            firstName: firstName.trimmingCharacters(in: .whitespaces),
            lastName: lastName.trimmingCharacters(in: .whitespaces),
            username: user,
            password: password,
            dateOfBirth: iso,
            gender: gender.isEmpty ? nil : gender,
            instagramId: cleanInstagram.isEmpty ? nil : cleanInstagram
        )
        Task {
            do {
                try await Api.register(input)
                await MainActor.run {
                    busy = false
                    onRegistered(user)
                }
            } catch {
                await MainActor.run {
                    self.error = error.localizedDescription
                    busy = false
                }
            }
        }
    }
}

/// فهرست قوانین رمز عبور که با تایپ کاربر زنده به‌روز می‌شود.
struct PasswordRules: View {
    let pass: String

    var body: some View {
        let c = Validators.checkPassword(pass)
        let rules: [(Bool, String)] = [
            (c.longEnough, "حداقل ۱۲ نویسه"),
            (c.hasLower, "یک حرف کوچک انگلیسی (a-z)"),
            (c.hasUpper, "یک حرف بزرگ انگلیسی (A-Z)"),
            (c.hasDigit, "یک عدد انگلیسی (0-9)"),
            (c.hasSymbol, "یک علامت مانند ! @ # $ % &"),
        ]
        VStack(alignment: .leading, spacing: 2) {
            ForEach(0..<rules.count, id: \.self) { i in
                Text((rules[i].0 ? "✓ " : "✗ ") + rules[i].1)
                    .font(.footnote)
                    .foregroundColor(rules[i].0 ? Theme.emerald : .secondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
