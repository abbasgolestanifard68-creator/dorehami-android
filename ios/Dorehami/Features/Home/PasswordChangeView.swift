import SwiftUI

struct PasswordChangeView: View {
    @EnvironmentObject private var session: SessionStore
    @Environment(\.dismiss) private var dismiss

    let onSuccess: () -> Void

    @State private var currentPassword = ""
    @State private var newPassword = ""
    @State private var confirmation = ""
    @State private var busy = false
    @State private var message: String?
    @State private var isError = true

    private var canSubmit: Bool {
        !busy
            && currentPassword.count >= 12
            && newPassword.count >= 12
            && newPassword.count <= 128
            && confirmation == newPassword
            && newPassword != currentPassword
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("تأیید هویت") {
                    SecureField("رمز عبور فعلی", text: $currentPassword)
                        .textContentType(.password)
                }
                Section("رمز جدید") {
                    SecureField("رمز عبور جدید (حداقل ۱۲ نویسه)", text: $newPassword)
                        .textContentType(.newPassword)
                    SecureField("تکرار رمز عبور جدید", text: $confirmation)
                        .textContentType(.newPassword)
                    Text("رمز جدید باید حداقل ۱۲ و حداکثر ۱۲۸ نویسه داشته باشد و با رمز فعلی متفاوت باشد.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
                if let message {
                    Section {
                        Text(message)
                            .font(.footnote)
                            .foregroundStyle(isError ? .red : Theme.emerald)
                    }
                }
                Section {
                    Button {
                        submit()
                    } label: {
                        HStack {
                            Spacer()
                            if busy { ProgressView() }
                            Text(busy ? "در حال تغییر رمز…" : "تغییر رمز و خروج از همه دستگاه‌ها")
                            Spacer()
                        }
                    }
                    .disabled(!canSubmit)
                } footer: {
                    Text("پس از تغییر رمز، نشست‌های فعال و ورود زیستی همه دستگاه‌ها باطل می‌شوند. برای ادامه باید دوباره وارد شوید.")
                }
            }
            .navigationTitle("تغییر رمز عبور")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("بستن") { dismiss() }
                        .disabled(busy)
                }
            }
        }
    }

    private func submit() {
        guard canSubmit, let accessToken = session.accessToken else { return }
        busy = true
        message = nil
        let payload: [String: Any] = [
            "currentPassword": currentPassword,
            "newPassword": newPassword,
            "passwordConfirmation": confirmation
        ]
        Task {
            // Do not use postAuthed here: an INVALID_CURRENT_PASSWORD 401 must
            // not be silently retried after token refresh and count twice.
            let result = await Api.post("/auth/password/change", body: payload, token: accessToken)
            await MainActor.run {
                busy = false
                switch result {
                case .ok(let json) where json["status"] as? String == "password_changed"
                    && json["requiresReauthentication"] as? Bool == true:
                    DeviceCredentialManager(username: session.username).deleteKey()
                    session.clear()
                    isError = false
                    message = "رمز عبور تغییر کرد. اکنون با رمز جدید دوباره وارد شوید."
                    onSuccess()
                    dismiss()
                case .ok:
                    isError = true
                    message = "پاسخ سرور برای تغییر رمز معتبر نبود."
                case .fail(let code, let serverMessage, _):
                    isError = true
                    switch code {
                    case "INVALID_CURRENT_PASSWORD":
                        message = "رمز فعلی صحیح نیست."
                    case "ACCOUNT_TEMPORARILY_LOCKED":
                        message = "به دلیل تلاش‌های ناموفق، حساب موقتاً قفل شده است."
                    case "PASSWORD_UNCHANGED":
                        message = "رمز جدید باید با رمز فعلی متفاوت باشد."
                    case "PASSWORD_CONFIRMATION_MISMATCH":
                        message = "تکرار رمز جدید با آن مطابقت ندارد."
                    default:
                        message = serverMessage
                    }
                }
            }
        }
    }
}
