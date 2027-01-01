import SwiftUI
import MapKit
import CoreLocation
import UIKit

@MainActor
private final class ForegroundLocationProvider: NSObject, ObservableObject {
    private let manager = CLLocationManager()

    @Published private(set) var authorizationStatus: CLAuthorizationStatus
    @Published private(set) var location: CLLocation?
    @Published private(set) var locationTimestamp: Date?
    @Published private(set) var errorMessage: String?

    override init() {
        authorizationStatus = manager.authorizationStatus
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
    }

    func requestWhenInUsePermission() {
        manager.requestWhenInUseAuthorization()
    }

    func requestOneShotLocation() {
        guard authorizationStatus == .authorizedWhenInUse || authorizationStatus == .authorizedAlways else {
            errorMessage = "برای دریافت مکان، اجازهٔ دسترسی هنگام استفاده از برنامه لازم است."
            return
        }
        errorMessage = nil
        manager.requestLocation()
    }

    func stop() {
        // This provider only requests one-shot fixes; no background or continuous location service is started.
        manager.stopUpdatingLocation()
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        authorizationStatus = manager.authorizationStatus
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let latest = locations.last else { return }
        location = latest
        locationTimestamp = latest.timestamp
        errorMessage = nil
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        errorMessage = "مکان فعلی دریافت نشد؛ خدمات مکان‌یابی دستگاه را بررسی کنید."
    }
}

extension ForegroundLocationProvider: @preconcurrency CLLocationManagerDelegate {}

private struct NearbyMapUser: Identifiable {
    let id: String
    let username: String
    let firstName: String
    let lastName: String
    let latitude: Double
    let longitude: Double
    let distanceBand: String
    let isOnline: Bool

    var coordinate: CLLocationCoordinate2D {
        CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
    }

    var displayName: String {
        [firstName, lastName].filter { !$0.isEmpty }.joined(separator: " ").ifBlank("@\(username)")
    }
}

private extension String {
    func ifBlank(_ fallback: String) -> String {
        trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? fallback : self
    }
}

private func mapDistanceLabel(_ value: String) -> String {
    switch value {
    case "under_1km": return "کمتر از ۱ کیلومتر"
    case "1_3km": return "۱ تا ۳ کیلومتر"
    case "3_10km": return "۳ تا ۱۰ کیلومتر"
    case "10_25km": return "۱۰ تا ۲۵ کیلومتر"
    default: return "در شعاع ۲۵ کیلومتری"
    }
}

struct MapView: View {
    @EnvironmentObject private var session: SessionStore
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var locationProvider = ForegroundLocationProvider()

    @State private var region = MKCoordinateRegion(
        center: CLLocationCoordinate2D(latitude: 0, longitude: 0),
        span: MKCoordinateSpan(latitudeDelta: 0.12, longitudeDelta: 0.12)
    )
    @State private var users: [NearbyMapUser] = []
    @State private var onlineUsersCount = 0
    @State private var sharingEnabled = false
    @State private var locationFresh = false
    @State private var mapAccessAllowed = true
    @State private var purchaseAvailable = false
    @State private var loading = false
    @State private var busy = false
    @State private var pendingConsent = false
    @State private var showConsent = false
    @State private var error: String?
    @State private var notice: String?

    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                HStack {
                    Label("کاربران آنلاین: \(onlineUsersCount)", systemImage: "person.2.fill")
                        .font(.subheadline.weight(.semibold))
                    Spacer()
                    Button {
                        locationProvider.requestOneShotLocation()
                    } label: {
                        Label("تازه‌سازی", systemImage: "arrow.clockwise")
                    }
                    .disabled(!sharingEnabled || !mapAccessAllowed || busy || Config.apiBase.isEmpty)
                }
                .padding(.horizontal)

                if Config.apiBase.isEmpty {
                    MapStatusCard(
                        title: "اتصال امن هنوز آماده نیست",
                        message: "نقشه پس از معرفی HTTPS Staging و آزمون سرتاسری فعال می‌شود."
                    )
                } else if purchaseAvailable && !mapAccessAllowed {
                    MapStatusCard(
                        title: "اشتراک نقشه لازم است",
                        message: "برای حساب شما خرید اشتراک نقشه فعال شده است. از تب «اشتراک» می‌توانید وضعیت و طرح‌های فعال حساب را ببینید."
                    )
                } else if !sharingEnabled {
                    MapStatusCard(
                        title: "اشتراک مکان خاموش است",
                        message: "با اجازهٔ صریح شما، مکان فقط هنگام بازبودن نقشه و با دقت تقریبی ۲۵۰ متر به اشتراک گذاشته می‌شود."
                    )
                    Button {
                        showConsent = true
                    } label: {
                        Label("فعال‌سازی اشتراک مکان", systemImage: "location.fill")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Theme.emerald)
                    .padding(.horizontal)
                    .disabled(busy)
                } else {
                    if let ownLocation = locationProvider.location {
                        Map(coordinateRegion: $region, showsUserLocation: true, annotationItems: users) { user in
                            MapAnnotation(coordinate: user.coordinate) {
                                VStack(spacing: 4) {
                                    VStack(spacing: 1) {
                                        Text(user.displayName).font(.caption2.weight(.semibold))
                                        Text(mapDistanceLabel(user.distanceBand)).font(.system(size: 9)).foregroundColor(.secondary)
                                    }
                                        .padding(.horizontal, 7)
                                        .padding(.vertical, 4)
                                        .background(.regularMaterial, in: Capsule())
                                    Circle()
                                        .fill(user.isOnline ? Theme.emerald : Color.gray)
                                        .frame(width: 14, height: 14)
                                        .overlay(Circle().stroke(Color.white, lineWidth: 2))
                                }
                            }
                        }
                        .overlay(alignment: .topLeading) {
                            Text("شعاع ۲۵ کیلومتر")
                                .font(.caption.weight(.medium))
                                .padding(8)
                                .background(.regularMaterial, in: Capsule())
                                .padding(10)
                        }
                        .onAppear {
                            region.center = ownLocation.coordinate
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .clipShape(RoundedRectangle(cornerRadius: 18))
                        .padding(.horizontal)
                    } else {
                        MapStatusCard(
                            title: "در انتظار دریافت مکان",
                            message: "برای حضور روی نقشه، اجازهٔ مکان‌یابی هنگام استفاده از برنامه را فعال نگه دارید."
                        )
                    }

                    HStack {
                        Label(locationFresh ? "مکان به‌روز است" : "مکان هنوز تازه‌سازی نشده", systemImage: locationFresh ? "checkmark.circle.fill" : "clock")
                            .font(.caption)
                            .foregroundColor(locationFresh ? Theme.emerald : .secondary)
                        Spacer()
                        Button("خاموش‌کردن اشتراک") {
                            Task { await revokeConsent() }
                        }
                        .font(.caption)
                        .foregroundColor(.red)
                        .disabled(busy)
                    }
                    .padding(.horizontal)
                }

                if let message = locationProvider.errorMessage ?? error {
                    Text(message)
                        .font(.footnote)
                        .foregroundColor(.red)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal)
                }
                if let notice {
                    Text(notice)
                        .font(.footnote)
                        .foregroundColor(Theme.emerald)
                        .padding(.horizontal)
                }
                if loading || busy { ProgressView().padding(.bottom, 8) }
            }
            .navigationTitle("نقشه")
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    if sharingEnabled && mapAccessAllowed {
                        Button {
                            locationProvider.requestOneShotLocation()
                        } label: {
                            Image(systemName: "location")
                        }
                    }
                }
            }
            .alert("اجازهٔ اشتراک مکان", isPresented: $showConsent) {
                Button("موافقم و ادامه") { beginConsentFlow() }
                Button("انصراف", role: .cancel) {}
            } message: {
                Text("مکان شما فقط هنگام بازبودن صفحهٔ نقشه، با دقت تقریبی ۲۵۰ متر و برای نمایش کاربران نزدیک در شعاع حداکثر ۲۵ کیلومتر استفاده می‌شود. هیچ دسترسی پس‌زمینه‌ای درخواست نمی‌شود و می‌توانید هر زمان اشتراک را خاموش کنید.")
            }
            .task {
                if !Config.apiBase.isEmpty {
                    await loadStatus()
                    if sharingEnabled && mapAccessAllowed && scenePhase == .active {
                        locationProvider.requestOneShotLocation()
                    }
                }
                while !Task.isCancelled {
                    if scenePhase == .active && sharingEnabled && mapAccessAllowed {
                        locationProvider.requestOneShotLocation()
                    }
                    try? await Task.sleep(nanoseconds: UInt64(MapSharingPolicy.refreshIntervalSeconds) * 1_000_000_000)
                }
            }
            .onChange(of: locationProvider.authorizationStatus) { status in
                guard pendingConsent else { return }
                if status == .authorizedWhenInUse || status == .authorizedAlways {
                    Task { await grantConsent() }
                } else if status == .denied || status == .restricted {
                    pendingConsent = false
                    error = "بدون اجازهٔ مکان‌یابی هنگام استفاده، حضور روی نقشه فعال نمی‌شود."
                }
            }
            .onChange(of: locationProvider.locationTimestamp) { _ in
                guard scenePhase == .active, sharingEnabled else { return }
                Task { await publishCurrentLocation() }
            }
            .onChange(of: scenePhase) { phase in
                if phase == .active {
                    Task {
                        await loadStatus()
                        if sharingEnabled && mapAccessAllowed { locationProvider.requestOneShotLocation() }
                    }
                } else {
                    locationProvider.stop()
                    Task { await clearForegroundLocation() }
                }
            }
            .onDisappear {
                locationProvider.stop()
                Task { await clearForegroundLocation() }
            }
        }
    }

    private func beginConsentFlow() {
        pendingConsent = true
        switch locationProvider.authorizationStatus {
        case .authorizedWhenInUse, .authorizedAlways:
            Task { await grantConsent() }
        case .notDetermined:
            locationProvider.requestWhenInUsePermission()
        default:
            pendingConsent = false
            error = "اجازهٔ مکان‌یابی را از تنظیمات دستگاه و فقط برای زمان استفاده از برنامه فعال کنید."
        }
    }

    @MainActor
    private func grantConsent() async {
        guard pendingConsent else { return }
        pendingConsent = false
        busy = true
        error = nil
        let result = await Api.patchAuthed(
            "/map/consent",
            body: ["enabled": true, "consentVersion": "1.0"],
            store: session
        )
        switch result {
        case .ok:
            sharingEnabled = true
            notice = "اشتراک مکان فقط هنگام بازبودن نقشه فعال شد."
            locationProvider.requestOneShotLocation()
        case .fail(_, let message, _):
            error = message
        }
        busy = false
    }

    @MainActor
    private func loadStatus() async {
        guard !Config.apiBase.isEmpty else { return }
        loading = true
        let result = await Api.getAuthed("/map/status", store: session)
        switch result {
        case .ok(let json):
            sharingEnabled = json["locationSharingEnabled"] as? Bool ?? false
            locationFresh = json["locationFresh"] as? Bool ?? false
            onlineUsersCount = max(0, json["onlineUsersCount"] as? Int ?? 0)
            mapAccessAllowed = json["mapAccessAllowed"] as? Bool ?? true
            purchaseAvailable = json["purchaseAvailable"] as? Bool ?? false
            error = nil
        case .fail(_, let message, _):
            error = message
        }
        loading = false
    }

    @MainActor
    private func publishCurrentLocation() async {
        guard scenePhase == .active, sharingEnabled, mapAccessAllowed,
              let location = locationProvider.location else { return }
        guard MapSharingPolicy.canPublish(
            isForeground: scenePhase == .active,
            sharingEnabled: sharingEnabled,
            accuracyMeters: location.horizontalAccuracy,
            observedAt: location.timestamp,
            now: Date()
        ) else {
            error = "مکان باید تازه، دقیق و فقط هنگام بازبودن نقشه ارسال شود."
            return
        }

        busy = true
        let formatter = ISO8601DateFormatter()
        let body: [String: Any] = [
            "latitude": location.coordinate.latitude,
            "longitude": location.coordinate.longitude,
            "accuracyMeters": location.horizontalAccuracy,
            "observedAt": formatter.string(from: location.timestamp),
            "foreground": true
        ]
        let update = await Api.putAuthed("/map/location", body: body, store: session)
        switch update {
        case .ok:
            locationFresh = true
            let nearby = await Api.getAuthed("/map/nearby", store: session)
            switch nearby {
            case .ok(let json):
                users = (json["users"] as? [[String: Any]] ?? []).compactMap { row in
                    guard let id = row["userId"] as? String,
                          let username = row["username"] as? String,
                          let latitude = row["latitude"] as? Double,
                          let longitude = row["longitude"] as? Double else { return nil }
                    return NearbyMapUser(
                        id: id,
                        username: username,
                        firstName: row["firstName"] as? String ?? "",
                        lastName: row["lastName"] as? String ?? "",
                        latitude: latitude,
                        longitude: longitude,
                        distanceBand: row["distanceBand"] as? String ?? "",
                        isOnline: row["isOnline"] as? Bool ?? true
                    )
                }
                error = nil
            case .fail(let code, let message, _):
                users = []
                if code == "MAP_SUBSCRIPTION_REQUIRED" {
                    mapAccessAllowed = false
                    locationFresh = false
                }
                error = message
            }
            region.center = location.coordinate
        case .fail(let code, let message, _):
            locationFresh = false
            if code == "MAP_SUBSCRIPTION_REQUIRED" { mapAccessAllowed = false }
            error = message
        }
        busy = false
    }

    @MainActor
    private func clearForegroundLocation() async {
        guard !Config.apiBase.isEmpty, sharingEnabled else { return }
        _ = await Api.deleteAuthed("/map/location", store: session)
        locationFresh = false
        users = []
    }

    @MainActor
    private func revokeConsent() async {
        busy = true
        let result = await Api.patchAuthed(
            "/map/consent",
            body: ["enabled": false],
            store: session
        )
        switch result {
        case .ok:
            sharingEnabled = false
            locationFresh = false
            users = []
            notice = "اشتراک مکان خاموش و مکان ذخیره‌شده حذف شد."
        case .fail(_, let message, _):
            error = message
        }
        busy = false
    }
}

private struct MapStatusCard: View {
    let title: String
    let message: String

    var body: some View {
        VStack(spacing: 8) {
            Image(systemName: "map")
                .font(.largeTitle)
                .foregroundColor(Theme.emerald)
            Text(title).font(.headline)
            Text(message)
                .font(.footnote)
                .foregroundColor(.secondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(22)
        .background(Color(uiColor: .secondarySystemBackground), in: RoundedRectangle(cornerRadius: 18))
        .padding(.horizontal)
    }
}
