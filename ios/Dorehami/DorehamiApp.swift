import SwiftUI

@main
struct DorehamiApp: App {
    @StateObject private var session: SessionStore
    @StateObject private var chat: ChatEnvironment

    init() {
        let store = SessionStore()
        _session = StateObject(wrappedValue: store)
        _chat = StateObject(wrappedValue: ChatEnvironment(session: store))
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(session)
                .environmentObject(chat)
                .environment(\.layoutDirection, .rightToLeft)
                .tint(Theme.emerald)
        }
    }
}

struct RootView: View {
    @EnvironmentObject private var session: SessionStore
    @EnvironmentObject private var chat: ChatEnvironment
    @State private var showRegister = false
    @State private var demo = false
    @State private var registrationNotice: String?
    @State private var logoutError: String?
    @State private var showLogoutError = false

    var body: some View {
        Group {
            if session.isLoggedIn || demo {
                HomeView(
                    name: demo ? "کاربر آزمایشی" : session.displayName,
                    repo: demo ? chat.demo : chat.live,
                    onLogout: {
                        if demo {
                            demo = false
                            session.clear()
                        } else {
                            Task {
                                let completed = await Api.logout(session)
                                await MainActor.run {
                                    if completed {
                                        demo = false
                                    } else {
                                        logoutError = "ارتباط با سرور برقرار نشد یا خروج تأیید نشد. نشست شما برای جلوگیری از قفل‌شدن حساب حفظ شده است؛ دوباره تلاش کنید."
                                        showLogoutError = true
                                    }
                                }
                            }
                        }
                    }
                )
            } else if showRegister {
                RegisterView(
                    onBack: { showRegister = false },
                    onRegistered: {
                        registrationNotice = "حساب ساخته شد؛ اکنون با نام کاربری و رمز عبور وارد شوید."
                        showRegister = false
                    }
                )
            } else {
                LoginView(
                    onRegister: { showRegister = true },
                    onDemo: demoAction,
                    notice: registrationNotice
                )
            }
        }
        .background(Theme.background.ignoresSafeArea())
        .alert("خروج انجام نشد", isPresented: $showLogoutError) {
            Button("متوجه شدم", role: .cancel) { }
        } message: {
            Text(logoutError ?? "لطفاً دوباره تلاش کنید.")
        }
    }

    /// فقط در نسخهٔ Debug نمایش داده می‌شود؛ بدون سرور و بدون ذخیرهٔ توکن.
    private var demoAction: (() -> Void)? {
        #if DEBUG
        return { demo = true }
        #else
        return nil
        #endif
    }
}
