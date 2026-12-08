import Foundation

/// Fail closed unless the API explicitly confirms an authenticated session and returns both tokens.
enum AuthResponsePolicy {
    static func hasAuthenticatedSession(
        status: String?,
        accessToken: String?,
        refreshToken: String?
    ) -> Bool {
        status == "authenticated"
            && !(accessToken ?? "").isEmpty
            && !(refreshToken ?? "").isEmpty
    }
}
