import SwiftUI

private enum FriendsSection: String, CaseIterable, Identifiable {
    case friends
    case incoming
    case outgoing
    case blocked
    case privacy

    var id: String { rawValue }

    var title: String {
        switch self {
        case .friends: return "دوستان"
        case .incoming: return "دریافتی"
        case .outgoing: return "ارسالی"
        case .blocked: return "مسدودها"
        case .privacy: return "حریم خصوصی"
        }
    }
}

private struct FriendEntry: Identifiable {
    let id: String
    let username: String
    let friendsSince: String
}

private struct FriendRequestEntry: Identifiable {
    let id: String
    let userID: String
    let username: String
    let createdAt: String
}

private struct BlockedEntry: Identifiable {
    let id: String
    let username: String
}

struct FriendsView: View {
    @EnvironmentObject private var session: SessionStore

    @State private var section: FriendsSection = .friends
    @State private var friends: [FriendEntry] = []
    @State private var incoming: [FriendRequestEntry] = []
    @State private var outgoing: [FriendRequestEntry] = []
    @State private var blocked: [BlockedEntry] = []
    @State private var visibility: FriendRequestVisibility = .everyone
    @State private var loading = false
    @State private var busy = false
    @State private var error: String?
    @State private var notice: String?
    @State private var showSearch = false
    @State private var searchValue = ""
    @State private var searchResult: [String: Any]?
    @State private var searchError: String?
    @State private var hasSearched = false
    @State private var searching = false

    private var repository: FriendsRepository {
        FriendsRepository(store: session)
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 10) {
                Picker("بخش دوستان", selection: $section) {
                    ForEach(FriendsSection.allCases) { item in
                        Text(item.title).tag(item)
                    }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal)

                if Config.apiBase.isEmpty {
                    FriendsEmptyState(title: "اتصال امن هنوز آماده نیست", systemImage: "person.2.slash", description: "فهرست دوستان و جست‌وجوی آیدی پس از معرفی HTTPS Staging و آزمون سرتاسری فعال می‌شود.")
                } else {
                    if loading { ProgressView().frame(maxWidth: .infinity) }
                    if let error {
                        Text(error)
                            .font(.footnote)
                            .foregroundColor(.red)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal)
                    }
                    if let notice {
                        Text(notice)
                            .font(.footnote)
                            .foregroundColor(Theme.emerald)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal)
                    }

                    sectionContent
                }
            }
            .navigationTitle("دوستان")
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button {
                        searchValue = ""
                        searchResult = nil
                        searchError = nil
                        hasSearched = false
                        showSearch = true
                    } label: {
                        Label("افزودن دوست", systemImage: "person.badge.plus")
                    }
                    .disabled(Config.apiBase.isEmpty || busy)
                }
                ToolbarItem(placement: .navigationBarLeading) {
                    Button {
                        Task { await load() }
                    } label: {
                        Image(systemName: "arrow.clockwise")
                    }
                    .disabled(Config.apiBase.isEmpty || loading || busy)
                }
            }
            .task {
                if !Config.apiBase.isEmpty { await load() }
            }
            .onChange(of: section) { _ in
                if !Config.apiBase.isEmpty { Task { await load() } }
            }
            .sheet(isPresented: $showSearch) {
                searchSheet
            }
        }
    }

    @ViewBuilder
    private var sectionContent: some View {
        switch section {
        case .friends:
            List {
                if friends.isEmpty {
                    FriendsEmptyState(title: "هنوز دوستی ندارید", systemImage: "person.2", description: "با آیدی اختصاصی حساب، دوستانتان را پیدا کنید.")
                }
                ForEach(friends) { friend in
                    HStack {
                        VStack(alignment: .leading, spacing: 3) {
                            Text("@\(friend.username)").font(.headline)
                            Text("دوست شما").font(.caption).foregroundColor(.secondary)
                        }
                        Spacer()
                        Menu {
                            Button("حذف از دوستان", role: .destructive) {
                                Task { await perform { await repository.remove(friend.id) } }
                            }
                            Button("مسدودسازی", role: .destructive) {
                                Task { await perform { await repository.block(friend.id) } }
                            }
                        } label: {
                            Image(systemName: "ellipsis.circle")
                                .font(.title3)
                        }
                        .disabled(busy)
                    }
                }
            }
            .listStyle(.insetGrouped)

        case .incoming:
            List {
                if incoming.isEmpty {
                    FriendsEmptyState(title: "درخواست ورودی ندارید", systemImage: "tray", description: "درخواست‌های جدید در این بخش نمایش داده می‌شوند.")
                }
                ForEach(incoming) { request in
                    HStack {
                        Text("@\(request.username)").font(.headline)
                        Spacer()
                        Button("پذیرش") {
                            Task { await perform { await repository.accept(request.id) } }
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(Theme.emerald)
                        Button("رد", role: .destructive) {
                            Task { await perform { await repository.reject(request.id) } }
                        }
                        .buttonStyle(.bordered)
                    }
                    .disabled(busy)
                }
            }
            .listStyle(.insetGrouped)

        case .outgoing:
            List {
                if outgoing.isEmpty {
                    FriendsEmptyState(title: "درخواست ارسالی ندارید", systemImage: "paperplane", description: "درخواست‌هایی که فرستاده‌اید اینجا دیده می‌شوند.")
                }
                ForEach(outgoing) { request in
                    HStack {
                        VStack(alignment: .leading) {
                            Text("@\(request.username)").font(.headline)
                            Text("در انتظار پاسخ").font(.caption).foregroundColor(.secondary)
                        }
                        Spacer()
                        Button("لغو درخواست", role: .destructive) {
                            Task { await perform { await repository.cancel(request.id) } }
                        }
                        .buttonStyle(.bordered)
                        .disabled(busy)
                    }
                }
            }
            .listStyle(.insetGrouped)

        case .blocked:
            List {
                if blocked.isEmpty {
                    FriendsEmptyState(title: "فهرست مسدودها خالی است", systemImage: "hand.raised", description: "کاربرانی که مسدود می‌کنید اینجا قرار می‌گیرند.")
                }
                ForEach(blocked) { user in
                    HStack {
                        Text("@\(user.username)").font(.headline)
                        Spacer()
                        Button("رفع مسدودی") {
                            Task { await perform { await repository.unblock(user.id) } }
                        }
                        .buttonStyle(.bordered)
                        .disabled(busy)
                    }
                }
            }
            .listStyle(.insetGrouped)

        case .privacy:
            List {
                Section("چه کسانی بتوانند برای شما درخواست دوستی بفرستند؟") {
                    ForEach(FriendRequestVisibility.allCases) { option in
                        Button {
                            Task { await perform { await repository.updatePrivacy(option) } }
                        } label: {
                            HStack(spacing: 12) {
                                Image(systemName: visibility == option ? "largecircle.fill.circle" : "circle")
                                    .foregroundColor(visibility == option ? Theme.emerald : .secondary)
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(option.title).foregroundColor(.primary)
                                    Text(option.description).font(.caption).foregroundColor(.secondary)
                                }
                                Spacer()
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .disabled(busy)
                    }
                }
            }
            .listStyle(.insetGrouped)
        }
    }

    private var searchSheet: some View {
        NavigationStack {
            Form {
                Section("آدرس اختصاصی حساب") {
                    TextField("مثلاً ali_123", text: $searchValue)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .textContentType(.username)
                    Text("آیدی حساب را وارد کنید؛ جست‌وجو فقط با نام کاربری انجام می‌شود.")
                        .font(.footnote)
                        .foregroundColor(.secondary)
                    Button {
                        Task { await searchAccount() }
                    } label: {
                        HStack {
                            Spacer()
                            if searching { ProgressView() } else { Text("جست‌وجو") }
                            Spacer()
                        }
                    }
                    .disabled(searching || FriendsSearchPolicy.normalize(searchValue) == nil)
                    if let searchError {
                        Text(searchError).font(.footnote).foregroundColor(.red)
                    }
                }

                if hasSearched {
                    Section("نتیجه") {
                        if let user = searchResult {
                            let username = user["username"] as? String ?? ""
                            let first = user["firstName"] as? String ?? ""
                            let last = user["lastName"] as? String ?? ""
                            let displayName = [first, last].filter { !$0.isEmpty }.joined(separator: " ")
                            VStack(alignment: .leading, spacing: 8) {
                                Text(displayName.isEmpty ? "کاربر دورهمی" : displayName).font(.headline)
                                Text("@\(username)").font(.subheadline).foregroundColor(.secondary)
                                Button {
                                    Task { await sendRequest(to: username) }
                                } label: {
                                    HStack {
                                        Spacer()
                                        Text("ارسال درخواست دوستی")
                                        Spacer()
                                    }
                                }
                                .buttonStyle(.borderedProminent)
                                .tint(Theme.emerald)
                                .disabled(busy || username.isEmpty)
                            }
                        } else {
                            FriendsEmptyState(title: "کاربری پیدا نشد", systemImage: "person.crop.circle.badge.questionmark", description: "آیدی را بررسی کنید و دوباره جست‌وجو کنید.")
                        }
                    }
                }
            }
            .navigationTitle("پیدا کردن دوست")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button("بستن") { showSearch = false }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    @MainActor
    private func load() async {
        loading = true
        error = nil
        let result: ApiResult
        switch section {
        case .friends: result = await repository.friends()
        case .incoming: result = await repository.incoming()
        case .outgoing: result = await repository.outgoing()
        case .blocked: result = await repository.blocked()
        case .privacy: result = await repository.privacy()
        }
        switch result {
        case .ok(let json):
            switch section {
            case .friends:
                friends = (json["friends"] as? [[String: Any]] ?? []).compactMap { row in
                    guard let id = row["id"] as? String, let username = row["username"] as? String else { return nil }
                    return FriendEntry(id: id, username: username, friendsSince: row["friendsSince"] as? String ?? "")
                }
            case .incoming:
                incoming = requestRows(json)
            case .outgoing:
                outgoing = requestRows(json)
            case .blocked:
                blocked = (json["blockedUsers"] as? [[String: Any]] ?? []).compactMap { row in
                    guard let id = row["id"] as? String, let username = row["username"] as? String else { return nil }
                    return BlockedEntry(id: id, username: username)
                }
            case .privacy:
                visibility = FriendRequestVisibility.from(json["friendRequestVisibility"] as? String)
            }
        case .fail(_, let message, _):
            error = message
        }
        loading = false
    }

    private func requestRows(_ json: [String: Any]) -> [FriendRequestEntry] {
        (json["requests"] as? [[String: Any]] ?? []).compactMap { row in
            guard let id = row["id"] as? String,
                  let userID = row["userId"] as? String,
                  let username = row["username"] as? String else { return nil }
            return FriendRequestEntry(id: id, userID: userID, username: username, createdAt: row["createdAt"] as? String ?? "")
        }
    }

    @MainActor
    private func perform(_ action: () async -> ApiResult) async {
        guard !busy else { return }
        busy = true
        error = nil
        notice = nil
        let result = await action()
        switch result {
        case .ok:
            notice = "عملیات با موفقیت انجام شد."
            await load()
        case .fail(_, let message, _):
            error = message
        }
        busy = false
    }

    @MainActor
    private func searchAccount() async {
        guard !searching else { return }
        searching = true
        searchResult = nil
        searchError = nil
        hasSearched = false
        let result = await repository.search(searchValue)
        switch result {
        case .ok(let json):
            searchResult = json["user"] as? [String: Any]
            hasSearched = true
        case .fail(_, let message, _):
            searchError = message
        }
        searching = false
    }

    @MainActor
    private func sendRequest(to username: String) async {
        await perform { await repository.send(username) }
        if notice != nil { showSearch = false }
    }
}


private struct FriendsEmptyState: View {
    let title: String
    let systemImage: String
    let description: String

    var body: some View {
        VStack(spacing: 8) {
            Image(systemName: systemImage)
                .font(.largeTitle)
                .foregroundColor(.secondary)
            Text(title).font(.headline)
            Text(description)
                .font(.footnote)
                .foregroundColor(.secondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(24)
    }
}
