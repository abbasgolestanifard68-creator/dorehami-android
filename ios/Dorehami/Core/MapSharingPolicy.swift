import Foundation

/// Client-side guardrails mirror the server's foreground-only map contract.
/// The backend remains authoritative for consent, access, radius and freshness.
enum MapSharingPolicy {
    static let maximumRadiusMeters = 25_000
    static let locationPrecisionMeters = 250
    static let maximumAcceptedAccuracyMeters = 1_000.0
    static let refreshIntervalSeconds = 45
    static let maximumLocationAgeSeconds = 60.0
    static let futureClockToleranceSeconds = 30.0

    static func canPublish(
        isForeground: Bool,
        sharingEnabled: Bool,
        accuracyMeters: Double,
        observedAt: Date,
        now: Date
    ) -> Bool {
        guard isForeground, sharingEnabled,
              accuracyMeters.isFinite,
              accuracyMeters >= 0,
              accuracyMeters <= maximumAcceptedAccuracyMeters else { return false }
        let age = now.timeIntervalSince(observedAt)
        return age >= -futureClockToleranceSeconds && age <= maximumLocationAgeSeconds
    }
}
