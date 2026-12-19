import Foundation

enum ApiResult {
    case ok([String: Any])
    case fail(code: String, message: String, status: Int)
}

actor RefreshGate {
    static let shared = RefreshGate()

    private struct Waiter {
        let id: UUID
        let refreshToken: String
        let continuation: CheckedContinuation<Bool?, Never>
    }

    private var refreshing = false
    private var activeRefreshToken: String?
    private var waiters: [Waiter] = []

    // Observable within the module so concurrency behavior can be tested deterministically.
    var pendingWaiterCount: Int { waiters.count }

    /// Requests for the same refresh token share one result. A different token waits
    /// for the current flight, then re-checks leadership for its own token.
    func joinOrLead(for refreshToken: String) async -> Bool? {
        guard !Task.isCancelled else { return false }
        if !refreshing {
            refreshing = true
            activeRefreshToken = refreshToken
            return nil
        }

        let waiterID = UUID()
        let result = await withTaskCancellationHandler {
            await withCheckedContinuation { (continuation: CheckedContinuation<Bool?, Never>) in
                if Task.isCancelled {
                    continuation.resume(returning: false)
                } else {
                    waiters.append(Waiter(
                        id: waiterID,
                        refreshToken: refreshToken,
                        continuation: continuation
                    ))
                }
            }
        } onCancel: {
            Task { await self.cancelWaiter(waiterID) }
        }
        // A different-token waiter must re-check actor state atomically rather than
        // returning leadership directly; another caller may have started a new flight.
        if result == nil, !Task.isCancelled {
            return await joinOrLead(for: refreshToken)
        }
        return result
    }

    private func cancelWaiter(_ id: UUID) {
        guard let index = waiters.firstIndex(where: { $0.id == id }) else { return }
        let waiter = waiters.remove(at: index)
        waiter.continuation.resume(returning: false)
    }

    func finish(_ result: Bool) {
        let completedToken = activeRefreshToken
        refreshing = false
        activeRefreshToken = nil
        let pending = waiters
        waiters.removeAll()
        pending.forEach { waiter in
            waiter.continuation.resume(
                returning: waiter.refreshToken == completedToken ? result : nil
            )
        }
    }
}

/// Serializes refresh and logout so both cannot consume/revoke the same refresh token concurrently.
actor SessionOperationGate {
    static let shared = SessionOperationGate()

    private struct Waiter {
        let id: UUID
        let continuation: CheckedContinuation<Bool, Never>
    }

    private var occupied = false
    private var waiters: [Waiter] = []

    /// Returns false when the caller is cancelled before it receives the gate.
    func acquire() async -> Bool {
        guard !Task.isCancelled else { return false }
        if !occupied {
            occupied = true
            return true
        }

        let waiterID = UUID()
        return await withTaskCancellationHandler {
            await withCheckedContinuation { continuation in
                // Cancellation can race with continuation registration.
                if Task.isCancelled {
                    continuation.resume(returning: false)
                } else {
                    waiters.append(Waiter(id: waiterID, continuation: continuation))
                }
            }
        } onCancel: {
            Task { await self.cancelWaiter(waiterID) }
        }
    }

    private func cancelWaiter(_ id: UUID) {
        guard let index = waiters.firstIndex(where: { $0.id == id }) else { return }
        let waiter = waiters.remove(at: index)
        waiter.continuation.resume(returning: false)
    }

    func release() {
        if waiters.isEmpty {
            occupied = false
        } else {
            let next = waiters.removeFirst()
            next.continuation.resume(returning: true)
        }
    }

    var pendingWaiterCount: Int { waiters.count }
}

/// خطاهای موقت شبکه/سرور نباید نشست محلی را باطل کنند.
enum RefreshFailurePolicy {
    static func shouldPreserveSession(forHTTPStatus status: Int) -> Bool {
        status == 0 || status == 408 || status == 429 || (500...599).contains(status)
    }
}

/// Accept a rotated credential pair only while the request's original refresh token is current.
enum RefreshTokenRotationPolicy {
    static func canApply(expectedRefreshToken: String, currentRefreshToken: String?) -> Bool {
        !expectedRefreshToken.isEmpty && currentRefreshToken == expectedRefreshToken
    }
}

/// Prevent an authenticated request from crossing into a replacement login while waiting for refresh.
enum AuthenticatedRequestGenerationPolicy {
    static func canRetry(expected: String, current: String) -> Bool {
        !expected.isEmpty && expected == current
    }
}

enum Api {
    static func post(_ path: String, body: [String: Any], token: String? = nil, headers: [String: String] = [:]) async -> ApiResult {
        await request("POST", path, body, token, headers: headers)
    }

    static func get(_ path: String, token: String? = nil) async -> ApiResult {
        await request("GET", path, nil, token)
    }

    private static func request(_ method: String, _ path: String, _ body: [String: Any]?, _ token: String?, headers: [String: String] = [:]) async -> ApiResult {
        guard let url = URL(string: Config.apiBase + "/v1" + path),
              url.scheme == "https",
              url.host != nil else {
            return .fail(code: "network", message: "آدرس امن سرور نامعتبر است.", status: 0)
        }
        var req = URLRequest(url: url, timeoutInterval: 20)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        if let token = token {
            req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        }
        for (name, value) in headers {
            req.setValue(value, forHTTPHeaderField: name)
        }
        if let body = body {
            req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
            do {
                req.httpBody = try JSONSerialization.data(withJSONObject: body)
            } catch {
                return .fail(code: "invalid_request", message: "ساخت درخواست ناموفق بود.", status: 0)
            }
        }
        do {
            let (data, resp) = try await URLSession.shared.data(for: req)
            let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
            let decoded = try? JSONSerialization.jsonObject(with: data)
            let json: [String: Any]
            if let object = decoded as? [String: Any] {
                json = object
            } else if let items = decoded as? [[String: Any]] {
                json = ["items": items]
            } else {
                json = [:]
            }
            if (200...299).contains(status) { return .ok(json) }
            return .fail(
                code: json["code"] as? String ?? "error",
                message: json["message"] as? String ?? "خطایی رخ داد.",
                status: status
            )
        } catch {
            return .fail(code: "network", message: "اتصال به سرور برقرار نشد.", status: 0)
        }
    }

    /// پس از 401 فقط یک بار نشست را با قرارداد جاری /auth/session/refresh تمدید می‌کند.
    static func postAuthed(_ path: String, body: [String: Any], store: SessionStore, headers: [String: String] = [:]) async -> ApiResult {
        let generation = store.sessionGeneration
        let first = await post(path, body: body, token: store.accessToken, headers: headers)
        guard case .fail(_, _, let status) = first, status == 401 else { return first }
        if await refresh(store) {
            guard !Task.isCancelled else {
                return .fail(code: "cancelled", message: "درخواست لغو شد.", status: 0)
            }
            guard AuthenticatedRequestGenerationPolicy.canRetry(expected: generation, current: store.sessionGeneration),
                  let accessToken = store.accessToken else {
                return .fail(code: "session_changed", message: "نشست حساب تغییر کرده است؛ درخواست قبلی دوباره ارسال نشد.", status: 0)
            }
            return await post(path, body: body, token: accessToken, headers: headers)
        }
        return first
    }

    static func put(_ path: String, body: [String: Any], token: String? = nil) async -> ApiResult {
        await request("PUT", path, body, token)
    }

    static func putAuthed(_ path: String, body: [String: Any], store: SessionStore) async -> ApiResult {
        let generation = store.sessionGeneration
        let first = await put(path, body: body, token: store.accessToken)
        guard case .fail(_, _, let status) = first, status == 401 else { return first }
        if await refresh(store) {
            guard !Task.isCancelled else {
                return .fail(code: "cancelled", message: "درخواست لغو شد.", status: 0)
            }
            guard AuthenticatedRequestGenerationPolicy.canRetry(expected: generation, current: store.sessionGeneration),
                  let accessToken = store.accessToken else {
                return .fail(code: "session_changed", message: "نشست حساب تغییر کرده است؛ درخواست قبلی دوباره ارسال نشد.", status: 0)
            }
            return await put(path, body: body, token: accessToken)
        }
        return first
    }

    static func getAuthed(_ path: String, store: SessionStore) async -> ApiResult {
        let generation = store.sessionGeneration
        let first = await get(path, token: store.accessToken)
        guard case .fail(_, _, let status) = first, status == 401 else { return first }
        if await refresh(store) {
            guard !Task.isCancelled else {
                return .fail(code: "cancelled", message: "درخواست لغو شد.", status: 0)
            }
            guard AuthenticatedRequestGenerationPolicy.canRetry(expected: generation, current: store.sessionGeneration),
                  let accessToken = store.accessToken else {
                return .fail(code: "session_changed", message: "نشست حساب تغییر کرده است؛ درخواست قبلی دوباره ارسال نشد.", status: 0)
            }
            return await get(path, token: accessToken)
        }
        return first
    }

    /// Logout uses the same single-flight refresh path as all authenticated requests.
    /// The operation gate is released before joining refresh to preserve lock ordering.
    @discardableResult
    static func logout(_ store: SessionStore) async -> Bool {
        guard await SessionOperationGate.shared.acquire() else { return false }
        guard !Task.isCancelled else {
            await SessionOperationGate.shared.release()
            return false
        }

        let first = await request("POST", "/auth/session/logout", nil, store.accessToken)
        if case .ok(let json) = first, json["status"] as? String == "logged_out" {
            await MainActor.run { store.clear() }
            await SessionOperationGate.shared.release()
            return true
        }

        let needsRefresh: Bool
        if case .fail(_, _, let status) = first, status == 401 {
            needsRefresh = true
        } else {
            needsRefresh = false
        }
        await SessionOperationGate.shared.release()

        guard needsRefresh else { return false }
        guard await refresh(store) else {
            // A definitive invalid/revoked refresh clears the local session;
            // a temporary/network failure preserves it for a later retry.
            return !store.isLoggedIn
        }

        guard await SessionOperationGate.shared.acquire() else { return false }
        guard !Task.isCancelled else {
            await SessionOperationGate.shared.release()
            return false
        }
        guard store.isLoggedIn else {
            await SessionOperationGate.shared.release()
            return true
        }

        let retry = await request("POST", "/auth/session/logout", nil, store.accessToken)
        if case .ok(let json) = retry, json["status"] as? String == "logged_out" {
            await MainActor.run { store.clear() }
            await SessionOperationGate.shared.release()
            return true
        }
        if case .fail(_, _, let retryStatus) = retry, retryStatus == 401 {
            // The server no longer accepts this session; local credentials must not survive.
            await MainActor.run { store.clear() }
            await SessionOperationGate.shared.release()
            return true
        }
        await SessionOperationGate.shared.release()
        return false
    }

    private static func refresh(_ store: SessionStore) async -> Bool {
        guard let expectedRefreshToken = store.refreshToken, !expectedRefreshToken.isEmpty else {
            return false
        }
        if let sharedResult = await RefreshGate.shared.joinOrLead(for: expectedRefreshToken) {
            guard !Task.isCancelled else { return false }
            // The account may have changed while this caller waited on a shared flight.
            // A live replacement session should be retried with its own access token.
            guard RefreshTokenRotationPolicy.canApply(
                expectedRefreshToken: expectedRefreshToken,
                currentRefreshToken: store.refreshToken
            ) else {
                return store.isLoggedIn
            }
            return sharedResult
        }
        guard await SessionOperationGate.shared.acquire() else {
            await RefreshGate.shared.finish(false)
            return false
        }
        guard !Task.isCancelled else {
            await SessionOperationGate.shared.release()
            await RefreshGate.shared.finish(false)
            return false
        }
        let result = await performRefresh(store, expectedRefreshToken: expectedRefreshToken)
        await SessionOperationGate.shared.release()
        await RefreshGate.shared.finish(result)
        return result
    }

    private static func performRefresh(
        _ store: SessionStore,
        expectedRefreshToken: String
    ) async -> Bool {
        guard !Task.isCancelled else { return false }
        guard store.isLoggedIn, let refreshToken = store.refreshToken, !refreshToken.isEmpty else {
            if store.isLoggedIn {
                await MainActor.run { store.clear() }
            }
            return false
        }
        // A different login may have replaced this session while this request waited
        // behind another refresh flight. Retry the caller with the current session instead.
        guard RefreshTokenRotationPolicy.canApply(
            expectedRefreshToken: expectedRefreshToken,
            currentRefreshToken: refreshToken
        ) else {
            return store.isLoggedIn
        }
        // Persist request identity before network I/O. If the server commits but
        // the response is lost, the next attempt must reuse this exact key.
        guard let idempotencyKey = store.prepareRefreshReplayIdempotencyKey(for: refreshToken) else {
            return false
        }
        // Capture the token used for this request; reject a late response if logout
        // or another completed rotation has already changed the local session.
        let result = await post(
            "/auth/session/refresh",
            body: ["refreshToken": refreshToken],
            headers: ["Idempotency-Key": idempotencyKey]
        )
        // Cancellation may race with a completed network response; never persist a
        // rotated credential pair for a caller that has already cancelled.
        guard !Task.isCancelled else { return false }
        guard case .ok(let json) = result,
              let access = json["accessToken"] as? String,
              let refresh = json["refreshToken"] as? String,
              AuthResponsePolicy.hasAuthenticatedSession(
                  status: json["status"] as? String,
                  accessToken: access,
                  refreshToken: refresh
              ) else {
            if case .fail(_, _, let status) = result,
               RefreshFailurePolicy.shouldPreserveSession(forHTTPStatus: status) {
                // قطعی نبودن پاسخ، دلیل کافی برای حذف اعتبارنامه‌های محلی نیست.
                return false
            }
            await MainActor.run { _ = store.clear(ifRefreshTokenMatches: refreshToken) }
            return false
        }
        let didPersist = await MainActor.run {
            store.updateTokens(
                access: access,
                refresh: refresh,
                expectedRefreshToken: refreshToken
            )
        }
        if didPersist {
            await MainActor.run {
                store.clearPendingRefreshReplay(for: refreshToken)
            }
        }
        return didPersist
    }
}
