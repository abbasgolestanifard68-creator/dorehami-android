import SwiftUI

@main
struct DorehamiApp: App {
    @StateObject private var store = SessionStore()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(store)
                .environment(\.layoutDirection, .rightToLeft)
                .tint(Theme.emerald)
        }
    }
}

struct RootView: View {
    @EnvironmentObject private var store: SessionStore
    @State private var showRegister = false
    @State private var notice: String?

    var body: some View {
        Group {
            if let session = store.session {
                HomeView(session: session) {
                    Task {
                        await Api.logout(accessToken: session.accessToken)
                        await MainActor.run { store.clear() }
                    }
                }
            } else if showRegister {
                RegisterView(
                    onBack: { showRegister = false },
                    onRegistered: { username in
                        notice = "حساب شما ساخته شد. حالا با نام کاربری " + username + " وارد شوید."
                        showRegister = false
                    }
                )
            } else {
                LoginView(notice: notice, onRegister: { showRegister = true })
            }
        }
        .background(Theme.background.ignoresSafeArea())
    }
}

struct HomeView: View {
    let session: Session
    let onLogout: () -> Void

    var body: some View {
        VStack(spacing: 16) {
            Text("خوش آمدید، " + session.displayName).font(.title2.bold())
            Text("نسخهٔ iOS دورهمی آزمایشی است. گفتگو، دوستان و گروه‌ها بعد از آماده شدن Staging اضافه می‌شوند.")
                .font(.footnote)
                .multilineTextAlignment(.center)
            Button("خروج", action: onLogout).buttonStyle(.bordered)
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
