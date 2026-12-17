import SwiftUI

private struct FinancePayoutDestination: Identifiable {
    let id: String
    let managerID: String
    let maskedSheba: String
    let holderName: String
}

private struct FinanceWithdrawal: Identifiable {
    let id: String
    let managerID: String
    let amountIrr: Int64
    let status: String
    let maskedSheba: String
    let rejectionReason: String?
}

struct AdminAcquisitionFinanceView: View {
    @EnvironmentObject private var session: SessionStore

    @State private var loading = false
    @State private var busyID: String?
    @State private var error: String?
    @State private var destinations: [FinancePayoutDestination] = []
    @State private var withdrawals: [FinanceWithdrawal] = []
    @State private var policyCanManage = false
    @State private var withdrawalsEnabled = false
    @State private var minimumToman = ""
    @State private var maximumToman = ""
    @State private var monthlyToman = ""
    @State private var settlementHoldDays = ""
    @State private var dailyLimitIrr: Int64?
    @State private var policyMessage: String?
    @State private var rejectionReasons: [String: String] = [:]
    @State private var transferReferences: [String: String] = [:]
    @State private var activationPhrase = ""
    @State private var bankProcedureConfirmed = false

    var body: some View {
        NavigationStack {
            List {
                if loading {
                    ProgressView("در حال دریافت صف مالی…")
                        .frame(maxWidth: .infinity)
                }
                if let error {
                    Section { Text(error).foregroundStyle(.red) }
                }

                if policyCanManage {
                    Section("سیاست برداشت — مالک") {
                        HStack {
                            Text("وضعیت برداشت")
                            Spacer()
                            Text(withdrawalsEnabled ? "فعال" : "غیرفعال")
                                .fontWeight(.semibold)
                                .foregroundColor(withdrawalsEnabled ? Theme.emerald : .secondary)
                        }
                        if let dailyLimitIrr {
                            Text("سقف روزانه هر مدیر: \(walletToman(dailyLimitIrr))")
                                .font(.footnote)
                        }
                        TextField("حداقل برداشت (تومان)", text: $minimumToman)
                            .keyboardType(.numberPad)
                        TextField("حداکثر هر برداشت (تومان)", text: $maximumToman)
                            .keyboardType(.numberPad)
                        TextField("سقف ماهانه (تومان)", text: $monthlyToman)
                            .keyboardType(.numberPad)
                        TextField("دوره انتظار تسویه (روز)", text: $settlementHoldDays)
                            .keyboardType(.numberPad)
                        Button("ذخیره سیاست برداشت") { savePolicy() }
                            .disabled(busyID != nil)
                        Text("ذخیره این مقادیر برداشت را فعال نمی‌کند و سقف روزانه ثابت را تغییر نمی‌دهد.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                        if let policyMessage {
                            Text(policyMessage).font(.footnote).foregroundStyle(Theme.emerald)
                        }
                        Divider()
                        Text("فعال‌سازی یا توقف برداشت فقط با تأیید صریح مالک انجام می‌شود.")
                            .font(.footnote)
                        if !withdrawalsEnabled {
                            Toggle("روش بررسی دستی شبا و تفکیک تأییدکننده از پرداخت‌کننده آماده است.", isOn: $bankProcedureConfirmed)
                            TextField("عبارت: ENABLE_DOREHAMI_WITHDRAWALS", text: $activationPhrase)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                        } else {
                            TextField("برای توقف بنویس: DISABLE_DOREHAMI_WITHDRAWALS", text: $activationPhrase)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                        }
                        Button(withdrawalsEnabled ? "توقف فوری برداشت‌ها" : "فعال‌سازی برداشت با تأیید مالک", role: withdrawalsEnabled ? .destructive : nil) {
                            setWithdrawalsState()
                        }
                        .disabled(
                            busyID != nil ||
                            (!withdrawalsEnabled && !bankProcedureConfirmed) ||
                            activationPhrase != (withdrawalsEnabled ? "DISABLE_DOREHAMI_WITHDRAWALS" : "ENABLE_DOREHAMI_WITHDRAWALS")
                        )
                    }
                }

                Section("شبای در انتظار تأیید") {
                    if destinations.isEmpty {
                        Text("شبای تأییدنشده‌ای در صف وجود ندارد.")
                            .foregroundStyle(.secondary)
                    }
                    ForEach(destinations) { destination in
                        VStack(alignment: .leading, spacing: 5) {
                            Text(destination.holderName).font(.headline)
                            Text(destination.maskedSheba).font(.caption)
                            Text("شناسه مدیر جذب: \(destination.managerID)")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                            Button("تأیید شماره شبا") {
                                verifyDestination(destination.id)
                            }
                            .disabled(busyID != nil)
                        }
                        .padding(.vertical, 4)
                    }
                }

                Section("صف درخواست‌های برداشت") {
                    if withdrawals.isEmpty {
                        Text("درخواستی برای بررسی یا پرداخت وجود ندارد.")
                            .foregroundStyle(.secondary)
                    }
                    ForEach(withdrawals) { withdrawal in
                        VStack(alignment: .leading, spacing: 7) {
                            Text(walletToman(withdrawal.amountIrr)).font(.headline)
                            Text(walletWithdrawalStatus(withdrawal.status))
                                .foregroundStyle(Theme.emerald)
                            Text("شبا: \(withdrawal.maskedSheba)").font(.caption)
                            Text("شناسه مدیر جذب: \(withdrawal.managerID)")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                            if let reason = withdrawal.rejectionReason {
                                Text("علت رد: \(reason)").font(.caption).foregroundStyle(.red)
                            }

                            if withdrawal.status == "submitted" || withdrawal.status == "under_review" {
                                TextField(
                                    "علت رد (در صورت رد الزامی)",
                                    text: Binding(
                                        get: { rejectionReasons[withdrawal.id, default: ""] },
                                        set: { rejectionReasons[withdrawal.id] = String($0.prefix(500)) }
                                    ),
                                    axis: .vertical
                                )
                                HStack {
                                    Button("تأیید برداشت") {
                                        review(withdrawal.id, decision: "approved", reason: nil)
                                    }
                                    .buttonStyle(.borderedProminent)
                                    Button("رد درخواست", role: .destructive) {
                                        review(withdrawal.id, decision: "rejected", reason: rejectionReasons[withdrawal.id])
                                    }
                                    .buttonStyle(.bordered)
                                    .disabled((rejectionReasons[withdrawal.id] ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                                }
                            }

                            if withdrawal.status == "approved" || withdrawal.status == "processing" {
                                TextField(
                                    "شماره پیگیری حواله بانکی",
                                    text: Binding(
                                        get: { transferReferences[withdrawal.id, default: ""] },
                                        set: { transferReferences[withdrawal.id] = String($0.prefix(160)) }
                                    )
                                )
                                Button("ثبت واریز انجام‌شده") {
                                    markPaid(withdrawal.id, reference: transferReferences[withdrawal.id] ?? "")
                                }
                                .disabled((transferReferences[withdrawal.id] ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || busyID != nil)
                            }
                            Text("ثبت واریز باید توسط فردی غیر از درخواست‌دهنده و تأییدکننده انجام شود.")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                        .padding(.vertical, 6)
                    }
                }
            }
            .navigationTitle("مرکز مالی")
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button { Task { await load() } } label: {
                        Image(systemName: "arrow.clockwise")
                    }
                    .disabled(loading || busyID != nil)
                }
            }
            .task { await load() }
            .refreshable { await load() }
        }
    }

    @MainActor
    private func load() async {
        loading = true
        error = nil
        let destinationResult = await Api.getAuthed("/admin/finance/acquisition-withdrawals/payout-destinations", store: session)
        if case .ok(let json) = destinationResult {
            destinations = (json["items"] as? [[String: Any]] ?? []).compactMap { item in
                guard let id = item["id"] as? String else { return nil }
                return FinancePayoutDestination(
                    id: id,
                    managerID: item["manager_user_id"] as? String ?? "",
                    maskedSheba: item["masked_sheba"] as? String ?? "",
                    holderName: item["holder_name"] as? String ?? ""
                )
            }
        } else if case .fail(_, let message, let status) = destinationResult, status != 403 {
            error = message
        }

        let withdrawalResult = await Api.getAuthed("/admin/finance/acquisition-withdrawals", store: session)
        if case .ok(let json) = withdrawalResult {
            withdrawals = (json["items"] as? [[String: Any]] ?? []).compactMap { item in
                guard let id = item["id"] as? String else { return nil }
                return FinanceWithdrawal(
                    id: id,
                    managerID: item["manager_user_id"] as? String ?? "",
                    amountIrr: (item["amount_irr"] as? NSNumber)?.int64Value ?? 0,
                    status: item["status"] as? String ?? "",
                    maskedSheba: item["masked_sheba"] as? String ?? "",
                    rejectionReason: item["rejection_reason"] as? String
                )
            }
        } else if case .fail(_, let message, let status) = withdrawalResult, status != 403 {
            error = message
        }

        let policyResult = await Api.getAuthed("/admin/finance/acquisition-wallet-policy", store: session)
        if case .ok(let json) = policyResult {
            policyCanManage = true
            withdrawalsEnabled = json["withdrawalsEnabled"] as? Bool ?? false
            minimumToman = ((json["minimumWithdrawalIrr"] as? NSNumber)?.int64Value ?? 0) == 0 ? "" : String(((json["minimumWithdrawalIrr"] as? NSNumber)?.int64Value ?? 0) / 10)
            maximumToman = ((json["maximumWithdrawalIrr"] as? NSNumber)?.int64Value ?? 0) == 0 ? "" : String(((json["maximumWithdrawalIrr"] as? NSNumber)?.int64Value ?? 0) / 10)
            monthlyToman = ((json["monthlyLimitIrr"] as? NSNumber)?.int64Value ?? 0) == 0 ? "" : String(((json["monthlyLimitIrr"] as? NSNumber)?.int64Value ?? 0) / 10)
            settlementHoldDays = (json["settlementHoldDays"] as? NSNumber).map { String($0.intValue) } ?? ""
            dailyLimitIrr = (json["dailyLimitIrr"] as? NSNumber)?.int64Value
        } else if case .fail(_, _, let status) = policyResult, status == 403 {
            policyCanManage = false
        }

        if destinations.isEmpty && withdrawals.isEmpty && !policyCanManage && error == nil {
            error = "این بخش فقط برای نقش‌های دارای مجوز مالی قابل دسترسی است."
        }
        loading = false
    }

    private func verifyDestination(_ id: String) {
        performPost("/admin/finance/acquisition-withdrawals/payout-destinations/\(id)/verify", body: [:])
    }

    private func review(_ id: String, decision: String, reason: String?) {
        var body: [String: Any] = ["decision": decision]
        if decision == "rejected" { body["reason"] = reason?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "" }
        performPost("/admin/finance/acquisition-withdrawals/\(id)/review", body: body)
    }

    private func markPaid(_ id: String, reference: String) {
        performPost(
            "/admin/finance/acquisition-withdrawals/\(id)/paid",
            body: ["transferReference": reference.trimmingCharacters(in: .whitespacesAndNewlines)]
        )
    }

    private func performPost(_ path: String, body: [String: Any]) {
        busyID = path
        Task {
            let result = await Api.postAuthed(path, body: body, store: session)
            await MainActor.run {
                if case .fail(_, let message, _) = result { error = message }
                Task { await load() }
                busyID = nil
            }
        }
    }

    private func savePolicy() {
        guard let minimum = Int64(minimumToman), let maximum = Int64(maximumToman),
              let monthly = Int64(monthlyToman), let hold = Int(settlementHoldDays),
              minimum > 0, maximum > 0, monthly > 0, hold >= 0 else {
            policyMessage = "همه مقادیر را کامل و معتبر وارد کنید."
            return
        }
        busyID = "policy"
        Task {
            let result = await Api.putAuthed(
                "/admin/finance/acquisition-wallet-policy",
                body: [
                    "minimumWithdrawalIrr": minimum * 10,
                    "maximumWithdrawalIrr": maximum * 10,
                    "monthlyLimitIrr": monthly * 10,
                    "settlementHoldDays": hold
                ],
                store: session
            )
            await MainActor.run {
                switch result {
                case .ok:
                    policyMessage = "سیاست ذخیره شد؛ وضعیت برداشت تغییر نکرد."
                    Task { await load() }
                case .fail(_, let message, _):
                    policyMessage = message
                }
                busyID = nil
            }
        }
    }

    private func setWithdrawalsState() {
        let enabled = !withdrawalsEnabled
        let expected = enabled ? "ENABLE_DOREHAMI_WITHDRAWALS" : "DISABLE_DOREHAMI_WITHDRAWALS"
        guard activationPhrase == expected else {
            policyMessage = "عبارت تأیید دقیق نیست."
            return
        }
        guard !enabled || bankProcedureConfirmed else {
            policyMessage = "آماده‌بودن روش بررسی دستی شبا را تأیید کنید."
            return
        }
        busyID = "withdrawals-state"
        Task {
            let result = await Api.putAuthed(
                "/admin/finance/acquisition-wallet-policy/withdrawals-state",
                body: [
                    "enabled": enabled,
                    "confirmationPhrase": activationPhrase,
                    "bankVerificationProcedureConfirmed": bankProcedureConfirmed
                ],
                store: session
            )
            await MainActor.run {
                switch result {
                case .ok(let json):
                    withdrawalsEnabled = json["withdrawalsEnabled"] as? Bool ?? false
                    activationPhrase = ""
                    bankProcedureConfirmed = false
                    policyMessage = withdrawalsEnabled ? "برداشت فعال شد." : "برداشت متوقف شد."
                    Task { await load() }
                case .fail(_, let message, _):
                    policyMessage = message
                }
                busyID = nil
            }
        }
    }
}
