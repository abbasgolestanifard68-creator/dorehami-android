import Foundation

/// Shared validation for the public account-ID discovery address.
enum FriendsSearchPolicy {
    static func normalize(_ raw: String) -> String? {
        var value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if value.hasPrefix("@") { value.removeFirst() }
        guard Validators.isValidUsername(value) else { return nil }
        return value
    }
}

/// Authenticated client for the same friendship contract used by Android.
struct FriendsRepository {
    let store: SessionStore

    func friends() async -> ApiResult {
        await Api.getAuthed("/friends", store: store)
    }

    func incoming() async -> ApiResult {
        await Api.getAuthed("/friends/requests/incoming", store: store)
    }

    func outgoing() async -> ApiResult {
        await Api.getAuthed("/friends/requests/outgoing", store: store)
    }

    func blocked() async -> ApiResult {
        await Api.getAuthed("/users/blocked", store: store)
    }

    func privacy() async -> ApiResult {
        await Api.getAuthed("/friends/privacy", store: store)
    }

    func search(_ raw: String) async -> ApiResult {
        guard let value = FriendsSearchPolicy.normalize(raw) else {
            return .fail(code: "invalid_username", message: "آیدی باید ۳ تا ۳۰ نویسه و شامل حروف انگلیسی، عدد یا زیرخط باشد.", status: 400)
        }
        // The accepted username alphabet is ASCII alphanumeric/underscore, so it is safe in this query value.
        return await Api.getAuthed("/friends/search?value=\(value)", store: store)
    }

    func send(_ username: String) async -> ApiResult {
        await Api.postAuthed("/friends/requests", body: ["username": username], store: store)
    }

    func accept(_ requestID: String) async -> ApiResult {
        await Api.postAuthed("/friends/requests/\(requestID)/accept", body: [:], store: store)
    }

    func reject(_ requestID: String) async -> ApiResult {
        await Api.postAuthed("/friends/requests/\(requestID)/reject", body: [:], store: store)
    }

    func cancel(_ requestID: String) async -> ApiResult {
        await Api.postAuthed("/friends/requests/\(requestID)/cancel", body: [:], store: store)
    }

    func remove(_ userID: String) async -> ApiResult {
        await Api.deleteAuthed("/friends/\(userID)", store: store)
    }

    func block(_ userID: String) async -> ApiResult {
        await Api.postAuthed("/users/\(userID)/block", body: [:], store: store)
    }

    func unblock(_ userID: String) async -> ApiResult {
        await Api.deleteAuthed("/users/\(userID)/block", store: store)
    }

    func updatePrivacy(_ visibility: FriendRequestVisibility) async -> ApiResult {
        await Api.patchAuthed(
            "/friends/privacy",
            body: ["friendRequestVisibility": visibility.rawValue],
            store: store
        )
    }
}

enum FriendRequestVisibility: String, CaseIterable, Identifiable {
    case everyone
    case friendsOfFriends = "friends_of_friends"
    case nobody

    var id: String { rawValue }

    var title: String {
        switch self {
        case .everyone: return "همه"
        case .friendsOfFriends: return "دوستانِ دوستان"
        case .nobody: return "هیچ‌کس"
        }
    }

    var description: String {
        switch self {
        case .everyone: return "همهٔ کاربران واجد شرایط می‌توانند درخواست بفرستند."
        case .friendsOfFriends: return "فقط افرادی که دوست مشترک دارند."
        case .nobody: return "درخواست دوستی جدید دریافت نمی‌کنید."
        }
    }

    static func from(_ value: String?) -> FriendRequestVisibility {
        switch value {
        case "friends_of_friends": return .friendsOfFriends
        case "nobody": return .nobody
        default: return .everyone
        }
    }
}
