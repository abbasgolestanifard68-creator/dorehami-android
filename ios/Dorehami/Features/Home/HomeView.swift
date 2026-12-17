import SwiftUI

/// صفحهٔ اصلی بعد از ورود: تب گفتگوها و تب پروفایل.
struct HomeView: View {
    let name: String
    let repo: any ChatRepository
    let onLogout: () -> Void

    var body: some View {
        TabView {
            ChatListView(repo: repo)
                .tabItem { Label("گفتگوها", systemImage: "bubble.left.and.bubble.right") }
            AcquisitionWalletView()
                .tabItem { Label("کیف پول", systemImage: "wallet.pass") }
            AdminAcquisitionFinanceView()
                .tabItem { Label("مدیریت مالی", systemImage: "chart.bar.xaxis") }
            ProfileView(name: name, onLogout: onLogout)
                .tabItem { Label("پروفایل", systemImage: "person") }
        }
    }
}

struct ProfileView: View {
    @EnvironmentObject private var session: SessionStore
    let name: String
    let onLogout: () -> Void

    @State private var biometricBusy = false
    @State private var biometricMessage: String?

    private var credentialManager: DeviceCredentialManager? {
        guard !session.username.isEmpty else { return nil }
        return DeviceCredentialManager(username: session.username)
    }

    var body: some View {
        VStack(spacing: 16) {
            Text(name.isEmpty ? "کاربر دورهمی" : name).font(.title2.bold())
            if let manager = credentialManager, manager.isMarkedEnrolled {
                Divider().padding(.horizontal, 32)
                Text("امنیت حساب").font(.headline)
                Text("ورود زیستی روی این دستگاه فعال است.")
                    .font(.footnote)
                    .foregroundColor(.secondary)
                Button {
                    revokeBiometrics()
                } label: {
                    Label(biometricBusy ? "در حال غیرفعال‌سازی…" : "غیرفعال‌سازی Face ID / Touch ID",
                          systemImage: "lock.slash")
                }
                .buttonStyle(.bordered)
                .disabled(biometricBusy)
                if let message = biometricMessage {
                    Text(message).font(.footnote).foregroundColor(.secondary)
                        .multilineTextAlignment(.center)
                }
            }
            Button("خروج", action: onLogout).buttonStyle(.bordered)
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func revokeBiometrics() {
        guard let manager = credentialManager else { return }
        biometricBusy = true
        biometricMessage = nil
        Task {
            let result = await Api.postAuthed(
                "/auth/device-credentials/revoke",
                body: ["installationId": Config.installationId],
                store: session
            )
            await MainActor.run {
                switch result {
                case .ok(let json) where (json["status"] as? String) == "credential_revoked":
                    manager.deleteKey()
                    biometricMessage = "ورود زیستی این دستگاه غیرفعال شد."
                case .ok:
                    biometricMessage = "پاسخ سرور برای غیرفعال‌سازی معتبر نبود."
                case .fail(_, let message, _):
                    biometricMessage = message
                }
                biometricBusy = false
            }
        }
    }
}
