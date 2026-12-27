import SwiftUI
import UIKit

/// صفحهٔ اصلی بعد از ورود: تب گفتگوها و تب پروفایل.
struct HomeView: View {
    @EnvironmentObject private var session: SessionStore
    let name: String
    let repo: any ChatRepository
    let onLogout: () -> Void

    @State private var walletAvailable = false
    @State private var financeAvailable = false

    var body: some View {
        TabView {
            ChatListView(repo: repo)
                .tabItem { Label("گفتگوها", systemImage: "bubble.left.and.bubble.right") }
            if walletAvailable {
                AcquisitionWalletView()
                    .tabItem { Label("کیف پول", systemImage: "wallet.pass") }
            }
            if financeAvailable {
                AdminAcquisitionFinanceView()
                    .tabItem { Label("مدیریت مالی", systemImage: "chart.bar.xaxis") }
            }
            FriendsView()
                .tabItem { Label("دوستان", systemImage: "person.2") }
            MapView()
                .tabItem { Label("نقشه", systemImage: "map") }
            SubscriptionsView()
                .tabItem { Label("اشتراک", systemImage: "creditcard") }
            ProfileView(name: name, onLogout: onLogout)
                .tabItem { Label("پروفایل", systemImage: "person") }
        }
        .task { await loadAuthorizedTabs() }
    }

    @MainActor
    private func loadAuthorizedTabs() async {
        if case .ok = await Api.getAuthed("/acquisition-wallet/me", store: session) {
            walletAvailable = true
        }
        if case .ok = await Api.getAuthed("/admin/finance/acquisition-withdrawals/payout-destinations", store: session) {
            financeAvailable = true
        }
    }
}

struct ProfileView: View {
    @EnvironmentObject private var session: SessionStore
    let name: String
    let onLogout: () -> Void

    @State private var biometricBusy = false
    @State private var biometricMessage: String?
    @State private var accountAddressCopied = false

    private var credentialManager: DeviceCredentialManager? {
        guard !session.username.isEmpty else { return nil }
        return DeviceCredentialManager(username: session.username)
    }

    var body: some View {
        VStack(spacing: 16) {
            Text(name.isEmpty ? "کاربر دورهمی" : name).font(.title2.bold())

            if !session.username.isEmpty {
                VStack(alignment: .leading, spacing: 10) {
                    Text("آدرس اختصاصی حساب").font(.headline)
                    Text("@\(session.username)")
                        .font(.title3.weight(.semibold))
                        .textSelection(.enabled)
                    HStack(spacing: 12) {
                        Button {
                            UIPasteboard.general.string = "@\(session.username)"
                            accountAddressCopied = true
                        } label: {
                            Label(accountAddressCopied ? "کپی شد" : "کپی آدرس", systemImage: "doc.on.doc")
                        }
                        .buttonStyle(.bordered)

                        ShareLink(item: "آدرس حساب من در دورهمی: @\(session.username)") {
                            Label("اشتراک‌گذاری", systemImage: "square.and.arrow.up")
                        }
                        .buttonStyle(.bordered)
                    }
                    Text("دیگران می‌توانند با این آیدی شما را در دورهمی پیدا کنند.")
                        .font(.footnote)
                        .foregroundColor(.secondary)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(16)
                .background(Color(uiColor: .secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
            }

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
