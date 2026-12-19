import SwiftUI
import UIKit

private struct WalletDestination: Identifiable {
    let id: String
    let maskedSheba: String
    let holderName: String
    let verified: Bool
    let isDefault: Bool
}

private struct WalletReferralLink: Identifiable {
    let id: String
    let code: String
    let label: String
    var deepLink: String { "dorehami://ref/\(code)" }
}

private struct WalletWithdrawal: Identifiable {
    let id: String
    let amountIrr: Int64
    let status: String
    let maskedSheba: String
    let transferReference: String?
    let rejectionReason: String?
}

private struct WalletSummary {
    let availableIrr: Int64
    let recoveryDueIrr: Int64
    let pendingIrr: Int64
    let reservedIrr: Int64
    let paidIrr: Int64
    let grossCommissionIrr: Int64
    let withholdingIrr: Int64
    let withdrawalsEnabled: Bool
    let minimumWithdrawalIrr: Int64?
    let maximumWithdrawalIrr: Int64?
    let dailyLimitIrr: Int64?

    init(_ json: [String: Any]) {
        availableIrr = json["availableIrr"] as? Int64 ?? (json["availableIrr"] as? NSNumber)?.int64Value ?? 0
        recoveryDueIrr = max(0, json["recoveryDueIrr"] as? Int64 ?? (json["recoveryDueIrr"] as? NSNumber)?.int64Value ?? 0)
        pendingIrr = json["pendingIrr"] as? Int64 ?? (json["pendingIrr"] as? NSNumber)?.int64Value ?? 0
        reservedIrr = json["reservedIrr"] as? Int64 ?? (json["reservedIrr"] as? NSNumber)?.int64Value ?? 0
        paidIrr = json["paidIrr"] as? Int64 ?? (json["paidIrr"] as? NSNumber)?.int64Value ?? 0
        grossCommissionIrr = json["grossCommissionIrr"] as? Int64 ?? (json["grossCommissionIrr"] as? NSNumber)?.int64Value ?? 0
        withholdingIrr = json["withholdingIrr"] as? Int64 ?? (json["withholdingIrr"] as? NSNumber)?.int64Value ?? 0
        withdrawalsEnabled = json["withdrawalsEnabled"] as? Bool ?? false
        minimumWithdrawalIrr = (json["minimumWithdrawalIrr"] as? NSNumber)?.int64Value
        maximumWithdrawalIrr = (json["maximumWithdrawalIrr"] as? NSNumber)?.int64Value
        dailyLimitIrr = (json["dailyLimitIrr"] as? NSNumber)?.int64Value
    }
}

func walletToman(_ amountIrr: Int64) -> String {
    let formatter = NumberFormatter()
    formatter.numberStyle = .decimal
    formatter.locale = Locale(identifier: "fa_IR")
    return "\(formatter.string(from: NSNumber(value: amountIrr / 10)) ?? "\(amountIrr / 10)") تومان"
}

func walletWithdrawalStatus(_ value: String) -> String {
    switch value {
    case "submitted": return "ثبت شد؛ در انتظار بررسی"
    case "under_review": return "در حال بررسی مالی"
    case "approved": return "تأیید شد؛ در انتظار واریز"
    case "processing": return "در حال انجام واریز"
    case "paid": return "واریز شد"
    case "rejected": return "رد شد"
    case "cancelled": return "لغو شد"
    case "failed": return "واریز ناموفق"
    default: return value
    }
}

struct AcquisitionWalletView: View {
    @EnvironmentObject private var session: SessionStore

    @State private var loading = false
    @State private var busy = false
    @State private var error: String?
    @State private var summary: WalletSummary?
    @State private var destinations: [WalletDestination] = []
    @State private var referralLinks: [WalletReferralLink] = []
    @State private var withdrawals: [WalletWithdrawal] = []
    @State private var selectedDestinationID: String?
    @State private var holderName = ""
    @State private var sheba = ""
    @State private var amountToman = ""
    // Keep the in-flight key in SwiftUI state and persist it per account so
    // a restart or lost network response cannot create a duplicate request.
    @State private var pendingWithdrawal: PendingWalletWithdrawal?

    private func setPendingWithdrawal(_ value: PendingWalletWithdrawal?) {
        pendingWithdrawal = value
        WalletIdempotencyKeyStore.save(value, username: session.username)
    }

    var body: some View {
        NavigationStack {
            List {
                if loading {
                    ProgressView("در حال دریافت اطلاعات کیف پول…")
                        .frame(maxWidth: .infinity)
                }

                if let error {
                    Section {
                        Text(error).foregroundStyle(.red)
                    }
                }

                if let summary {
                    Section("موجودی کیف پول") {
                        if summary.recoveryDueIrr > 0 {
                            VStack(alignment: .leading, spacing: 6) {
                                Label("مانده قابل بازیافت از کمیسیون‌های برگشتی", systemImage: "exclamationmark.triangle.fill")
                                    .font(.subheadline.bold())
                                    .foregroundStyle(.red)
                                Text(walletToman(summary.recoveryDueIrr))
                                    .font(.title3.bold())
                                    .foregroundStyle(.red)
                                Text("تا تسویه این مانده، امکان ثبت برداشت جدید وجود ندارد.")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            .padding(.vertical, 6)
                        }
                        VStack(alignment: .leading, spacing: 6) {
                            Text("موجودی قابل برداشت")
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                            Text(walletToman(summary.availableIrr))
                                .font(.title2.bold())
                                .foregroundStyle(Theme.emerald)
                            Text("همه مبالغ به تومان نمایش داده می‌شوند؛ محاسبات سرور بر پایه ریال است.")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        metric("در انتظار تسویه", summary.pendingIrr)
                        metric("رزروشده", summary.reservedIrr)
                        metric("واریزشده", summary.paidIrr)
                        metric("سهم ناخالص", summary.grossCommissionIrr)
                        metric("کسر ۱۰٪ از سهم مدیر", summary.withholdingIrr)
                    }

                    Section("لینک‌های اختصاصی جذب") {
                        Text("این لینک‌ها به‌صورت ثابت به مدیر جذب اختصاص دارند. لینک سفارشی فعلی اپ نصب‌شده را باز می‌کند؛ لینک وب نصب پس از تعیین دامنه نهایی فعال خواهد شد.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                        if referralLinks.isEmpty {
                            Text("هنوز لینکی برای این حساب ساخته نشده است.")
                                .foregroundStyle(.secondary)
                        }
                        ForEach(referralLinks) { link in
                            VStack(alignment: .leading, spacing: 6) {
                                Text(link.label).font(.headline)
                                Text("کد: \(link.code)").font(.caption)
                                Text(link.deepLink)
                                    .font(.caption2)
                                    .textSelection(.enabled)
                                Button {
                                    UIPasteboard.general.string = link.deepLink
                                } label: {
                                    Label("کپی لینک", systemImage: "doc.on.doc")
                                }
                                .buttonStyle(.bordered)
                            }
                            .padding(.vertical, 4)
                        }
                    }

                    Section("شماره شبای بانکی") {
                        if destinations.isEmpty {
                            Text("هنوز شماره شبایی ثبت نشده است.")
                                .foregroundStyle(.secondary)
                        }
                        ForEach(destinations) { destination in
                            Button {
                                selectedDestinationID = destination.verified ? destination.id : nil
                            } label: {
                                HStack {
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text(destination.holderName).foregroundStyle(.primary)
                                        Text(destination.maskedSheba).font(.caption).foregroundStyle(.secondary)
                                        Text(destination.verified ? "تأییدشده" : "در انتظار تأیید مالی")
                                            .font(.caption2)
                                            .foregroundColor(destination.verified ? Theme.emerald : .secondary)
                                    }
                                    Spacer()
                                    if selectedDestinationID == destination.id {
                                        Image(systemName: "checkmark.circle.fill").foregroundStyle(Theme.emerald)
                                    }
                                }
                            }
                            .disabled(!destination.verified || pendingWithdrawal != nil)
                        }

                        TextField("نام صاحب حساب", text: $holderName)
                            .textInputAutocapitalization(.words)
                        TextField("شماره شبا (IR...)", text: $sheba)
                            .textInputAutocapitalization(.characters)
                            .autocorrectionDisabled()
                        Button {
                            addDestination()
                        } label: {
                            Label(busy ? "در حال ثبت…" : "ثبت شماره شبا", systemImage: "plus.circle")
                        }
                        .disabled(busy || holderName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || sheba.isEmpty)
                    }

                    Section("درخواست برداشت") {
                        if !summary.withdrawalsEnabled {
                            Label("ثبت برداشت هنوز توسط مالک فعال نشده است.", systemImage: "lock")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                        TextField("مبلغ برداشت به تومان", text: $amountToman)
                            .keyboardType(.numberPad)
                            .disabled(pendingWithdrawal != nil)
                        if let minimum = summary.minimumWithdrawalIrr {
                            Text("حداقل برداشت: \(walletToman(minimum))")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        if let maximum = summary.maximumWithdrawalIrr {
                            Text("حداکثر مبلغ هر درخواست: \(walletToman(maximum))")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        if let daily = summary.dailyLimitIrr {
                            Text("سقف مجموع برداشت روزانه: \(walletToman(daily))")
                                .font(.caption)
                                .foregroundStyle(Theme.emerald)
                        }
                        Button {
                            requestWithdrawal()
                        } label: {
                            Label(busy ? "در حال ارسال…" : "ثبت درخواست برداشت", systemImage: "arrow.down.circle")
                        }
                        .disabled(
                            busy || !summary.withdrawalsEnabled ||
                            summary.availableIrr <= 0 ||
                            selectedDestinationID == nil ||
                            (Int64(amountToman) ?? 0) <= 0 ||
                            (Int64(amountToman) ?? 0) > Int64.max / 10 ||
                            (summary.maximumWithdrawalIrr.map { (Int64(amountToman) ?? 0) > $0 / 10 } ?? false) ||
                            (Int64(amountToman) ?? 0) > summary.availableIrr / 10
                        )
                    }

                    Section("سوابق برداشت") {
                        if withdrawals.isEmpty {
                            Text("هنوز درخواستی ثبت نشده است.")
                                .foregroundStyle(.secondary)
                        }
                        ForEach(withdrawals) { withdrawal in
                            VStack(alignment: .leading, spacing: 5) {
                                Text(walletToman(withdrawal.amountIrr)).font(.headline)
                                Text(walletWithdrawalStatus(withdrawal.status))
                                    .font(.subheadline)
                                    .foregroundStyle(Theme.emerald)
                                Text(withdrawal.maskedSheba).font(.caption).foregroundStyle(.secondary)
                                if let reference = withdrawal.transferReference {
                                    Text("شناسه واریز: \(reference)").font(.caption)
                                }
                                if let reason = withdrawal.rejectionReason {
                                    Text("علت رد: \(reason)").font(.caption).foregroundStyle(.red)
                                }
                                if withdrawal.status == "submitted" {
                                    Button("لغو درخواست", role: .destructive) {
                                        cancelWithdrawal(withdrawal.id)
                                    }
                                    .disabled(busy)
                                }
                            }
                            .padding(.vertical, 4)
                        }
                    }
                } else if !loading && error == nil {
                    Section {
                        Text("خلاصه کیف پول دریافت نشد.")
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .navigationTitle("کیف پول مدیر جذب")
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button {
                        Task { await load() }
                    } label: {
                        Image(systemName: "arrow.clockwise")
                    }
                    .disabled(loading || busy)
                }
            }
            .task { await load() }
            .refreshable { await load() }
        }
    }

    private func metric(_ title: String, _ value: Int64) -> some View {
        HStack {
            Text(title).foregroundStyle(.secondary)
            Spacer()
            Text(walletToman(value)).fontWeight(.semibold)
        }
    }

    @MainActor
    private func load() async {
        loading = true
        error = nil
        pendingWithdrawal = WalletIdempotencyKeyStore.load(username: session.username)
        if let pending = pendingWithdrawal {
            amountToman = String(pending.amountIrr / 10)
            selectedDestinationID = pending.destinationID
        }
        let walletResult = await Api.getAuthed("/acquisition-wallet/me", store: session)
        switch walletResult {
        case .ok(let json):
            summary = WalletSummary(json)
        case .fail(_, let message, let status):
            summary = nil
            error = status == 403 ? "این بخش فقط برای مدیران جذب فعال است." : message
        }

        if summary != nil {
            let linksResult = await Api.getAuthed("/acquisition-wallet/links", store: session)
            if case .ok(let json) = linksResult {
                referralLinks = (json["items"] as? [[String: Any]] ?? []).compactMap { item in
                    guard let id = item["id"] as? String,
                          let code = item["code"] as? String,
                          (item["status"] as? String) == "active" else { return nil }
                    return WalletReferralLink(id: id, code: code, label: item["label"] as? String ?? "لینک جذب")
                }
            }

            let destinationResult = await Api.getAuthed("/acquisition-wallet/payout-destinations", store: session)
            if case .ok(let json) = destinationResult {
                destinations = (json["items"] as? [[String: Any]] ?? []).compactMap { item in
                    guard let id = item["id"] as? String else { return nil }
                    return WalletDestination(
                        id: id,
                        maskedSheba: item["masked_sheba"] as? String ?? "",
                        holderName: item["holder_name"] as? String ?? "",
                        verified: item["is_verified"] as? Bool ?? false,
                        isDefault: item["is_default"] as? Bool ?? false
                    )
                }
                if selectedDestinationID == nil ||
                    !destinations.contains(where: { $0.id == selectedDestinationID && $0.verified }) {
                    selectedDestinationID = destinations.first(where: { $0.verified && $0.isDefault })?.id
                        ?? destinations.first(where: { $0.verified })?.id
                }
            }

            let withdrawalResult = await Api.getAuthed("/acquisition-wallet/withdrawals", store: session)
            if case .ok(let json) = withdrawalResult {
                withdrawals = (json["items"] as? [[String: Any]] ?? []).compactMap { item in
                    guard let id = item["id"] as? String else { return nil }
                    return WalletWithdrawal(
                        id: id,
                        amountIrr: (item["amount_irr"] as? NSNumber)?.int64Value ?? 0,
                        status: item["status"] as? String ?? "submitted",
                        maskedSheba: item["masked_sheba"] as? String ?? "",
                        transferReference: item["bank_transfer_reference"] as? String,
                        rejectionReason: item["rejection_reason"] as? String
                    )
                }
            }
        }
        loading = false
    }

    private func addDestination() {
        busy = true
        Task {
            let result = await Api.postAuthed(
                "/acquisition-wallet/payout-destinations",
                body: ["sheba": sheba, "holderName": holderName],
                store: session
            )
            await MainActor.run {
                switch result {
                case .ok:
                    sheba = ""
                    holderName = ""
                    error = nil
                    Task { await load() }
                case .fail(_, let message, _):
                    error = message
                }
                busy = false
            }
        }
    }

    private func requestWithdrawal() {
        guard let toman = Int64(amountToman), toman > 0, toman <= Int64.max / 10,
              let destinationID = selectedDestinationID else { return }
        busy = true
        let pending = pendingWithdrawal ?? PendingWalletWithdrawal(
            idempotencyKey: UUID().uuidString.replacingOccurrences(of: "-", with: ""),
            amountIrr: toman * 10,
            destinationID: destinationID
        )
        setPendingWithdrawal(pending)
        Task {
            let result = await Api.postAuthed(
                "/acquisition-wallet/withdrawals",
                body: ["amountIrr": pending.amountIrr, "payoutDestinationId": pending.destinationID],
                store: session,
                headers: ["Idempotency-Key": pending.idempotencyKey]
            )
            await MainActor.run {
                switch result {
                case .ok:
                    setPendingWithdrawal(nil)
                    amountToman = ""
                    error = nil
                    Task { await load() }
                case .fail(_, let message, let status):
                    error = message
                    if (400...499).contains(status) { setPendingWithdrawal(nil) }
                }
                busy = false
            }
        }
    }

    private func cancelWithdrawal(_ id: String) {
        busy = true
        Task {
            let result = await Api.postAuthed(
                "/acquisition-wallet/withdrawals/\(id)/cancel",
                body: [:],
                store: session
            )
            await MainActor.run {
                if case .fail(_, let message, _) = result { error = message }
                Task { await load() }
                busy = false
            }
        }
    }
}
