import SwiftUI
import UIKit

private struct MapSubscriptionPlan: Identifiable {
    let id: String
    let durationMonths: Int
    let priceIrr: Int64
    let currency: String
}

private struct MapSubscriptionEntry: Identifiable {
    let id: String
    let startsAt: String
    let expiresAt: String
    let active: Bool
    let revoked: Bool
    let amountIrr: Int64
    let currency: String
}

struct SubscriptionsView: View {
    @EnvironmentObject private var session: SessionStore

    @State private var loading = true
    @State private var purchaseAvailable = false
    @State private var hasActiveSubscription = false
    @State private var plans: [MapSubscriptionPlan] = []
    @State private var subscriptions: [MapSubscriptionEntry] = []
    @State private var error: String?
    @State private var showPaymentInfo = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text("مدیریت دسترسی به نقشه و اشتراک‌های حساب")
                        .font(.subheadline)
                        .foregroundColor(.secondary)

                    if loading {
                        ProgressView().frame(maxWidth: .infinity).padding()
                    } else {
                        if hasActiveSubscription {
                            SubscriptionStatusCard(
                                title: "اشتراک نقشه فعال است",
                                detail: "دسترسی نقشه برای حساب شما فعال است."
                            )
                        }

                        if purchaseAvailable {
                            Text("طرح‌های قابل خرید").font(.headline)
                            if plans.isEmpty {
                                Text("در حال حاضر طرح قابل خریدی فعال نیست.")
                                    .foregroundColor(.secondary)
                            } else {
                                ForEach(plans) { plan in
                                    VStack(alignment: .leading, spacing: 10) {
                                        Text(plan.durationMonths == 3 ? "اشتراک سه‌ماهه" : "اشتراک \(plan.durationMonths) ماهه")
                                            .font(.title3.bold())
                                        Text(tomanLabel(plan.priceIrr))
                                            .font(.title2.bold())
                                            .foregroundColor(Theme.emerald)
                                        Button {
                                            showPaymentInfo = true
                                        } label: {
                                            Text("ادامه خرید")
                                                .frame(maxWidth: .infinity)
                                        }
                                        .buttonStyle(.borderedProminent)
                                        .tint(Theme.emerald)
                                    }
                                    .padding(18)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .background(Color(uiColor: .secondarySystemBackground), in: RoundedRectangle(cornerRadius: 18))
                                }
                            }
                        } else {
                            SubscriptionStatusCard(
                                title: "خرید اشتراک هنوز فعال نشده",
                                detail: "زمان فعال‌شدن خرید و دورهٔ انتظار را سرور تعیین می‌کند. تا آن زمان نقشه طبق سیاست دسترسی حساب شما عمل می‌کند."
                            )
                        }

                        if !subscriptions.isEmpty {
                            Text("سوابق اشتراک").font(.headline)
                            ForEach(subscriptions) { item in
                                VStack(alignment: .leading, spacing: 6) {
                                    HStack {
                                        Text(item.active ? "فعال" : (item.revoked ? "لغوشده" : "پایان‌یافته"))
                                            .font(.headline)
                                        Spacer()
                                        Text(tomanLabel(item.amountIrr))
                                            .font(.subheadline.weight(.semibold))
                                    }
                                    Text("شروع: \(dateLabel(item.startsAt))")
                                        .font(.caption)
                                        .foregroundColor(.secondary)
                                    Text("پایان: \(dateLabel(item.expiresAt))")
                                        .font(.caption)
                                        .foregroundColor(.secondary)
                                }
                                .padding(14)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(Color(uiColor: .secondarySystemBackground), in: RoundedRectangle(cornerRadius: 14))
                            }
                        }
                    }

                    if let error {
                        Text(error)
                            .font(.footnote)
                            .foregroundColor(.red)
                    }

                    Text("هیچ پرداخت یا تمدید خودکاری بدون اتصال درگاه معتبر و تأیید صریح کاربر انجام نمی‌شود.")
                        .font(.footnote)
                        .foregroundColor(.secondary)
                        .padding(.top, 4)
                }
                .padding(20)
            }
            .navigationTitle("اشتراک")
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button {
                        Task { await load() }
                    } label: {
                        Image(systemName: "arrow.clockwise")
                    }
                    .disabled(loading || Config.apiBase.isEmpty)
                }
            }
            .task {
                if !Config.apiBase.isEmpty { await load() }
                else {
                    error = "برای دریافت وضعیت اشتراک، HTTPS Staging باید تأیید و تنظیم شود."
                    loading = false
                }
            }
            .alert("درگاه پرداخت متصل نیست", isPresented: $showPaymentInfo) {
                Button("متوجه شدم", role: .cancel) {}
            } message: {
                Text("طرح و قیمت از سرور دریافت شده‌اند، اما درگاه پرداخت هنوز توسط مالک انتخاب و راه‌اندازی نشده است. هیچ سفارش یا پرداختی ثبت نشد.")
            }
        }
    }

    @MainActor
    private func load() async {
        loading = true
        error = nil

        switch await Api.getAuthed("/subscriptions/availability", store: session) {
        case .ok(let json):
            purchaseAvailable = json["purchaseAvailable"] as? Bool ?? false
            hasActiveSubscription = json["hasActiveSubscription"] as? Bool ?? false
        case .fail(_, let message, _):
            error = message
        }

        switch await Api.getAuthed("/subscriptions/plans", store: session) {
        case .ok(let json):
            plans = (json["items"] as? [[String: Any]] ?? []).compactMap { item in
                guard let id = item["id"] as? String else { return nil }
                return MapSubscriptionPlan(
                    id: id,
                    durationMonths: item["durationMonths"] as? Int ?? 0,
                    priceIrr: (item["priceIrr"] as? NSNumber)?.int64Value ?? 0,
                    currency: item["currency"] as? String ?? "IRR"
                )
            }
        case .fail(_, let message, _):
            error = error ?? message
        }

        switch await Api.getAuthed("/subscriptions/me", store: session) {
        case .ok(let json):
            subscriptions = (json["items"] as? [[String: Any]] ?? []).compactMap { item in
                guard let id = item["id"] as? String,
                      let startsAt = item["startsAt"] as? String,
                      let expiresAt = item["expiresAt"] as? String else { return nil }
                let order = item["order"] as? [String: Any] ?? [:]
                return MapSubscriptionEntry(
                    id: id,
                    startsAt: startsAt,
                    expiresAt: expiresAt,
                    active: item["active"] as? Bool ?? false,
                    revoked: item["revoked"] as? Bool ?? false,
                    amountIrr: (order["amountIrr"] as? NSNumber)?.int64Value ?? 0,
                    currency: order["currency"] as? String ?? "IRR"
                )
            }
        case .fail(_, let message, _):
            error = error ?? message
        }

        loading = false
    }

    private func tomanLabel(_ priceIrr: Int64) -> String {
        let formatter = NumberFormatter()
        formatter.numberStyle = .decimal
        formatter.locale = Locale(identifier: "fa_IR")
        return (formatter.string(from: NSNumber(value: priceIrr / 10)) ?? String(priceIrr / 10)) + " تومان"
    }

    private func dateLabel(_ value: String) -> String {
        let parser = ISO8601DateFormatter()
        guard let date = parser.date(from: value) else { return value }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "fa_IR")
        formatter.calendar = Calendar(identifier: .persian)
        formatter.dateStyle = .medium
        return formatter.string(from: date)
    }
}

private struct SubscriptionStatusCard: View {
    let title: String
    let detail: String

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            Text(title).font(.headline)
            Text(detail)
                .font(.footnote)
                .foregroundColor(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(Color(uiColor: .secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
    }
}
