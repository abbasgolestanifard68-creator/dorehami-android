import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { DatabaseService } from "../database/database.service";
import { SubscriptionService } from "../subscriptions/subscription.service";
import type { UpdateMapConsentDto } from "./dto/update-map-consent.dto";
import type { UpdateMapLocationDto } from "./dto/update-map-location.dto";
import type { UpdateMapRadiusDto } from "./dto/update-map-radius.dto";

const LOCATION_TTL_SECONDS = 120;
const LOCATION_FRESHNESS_MS = 60_000;
const FUTURE_CLOCK_TOLERANCE_MS = 30_000;
const MAX_NEARBY_RESULTS = 100;

@Injectable()
export class MapService {
  constructor(
    private readonly database: DatabaseService,
    private readonly subscriptions: SubscriptionService,
  ) {}

  private async purgeExpiredLocations() {
    await this.database.transaction((client) =>
      client.query("DELETE FROM user_locations WHERE expires_at <= now()"),
    );
  }

  private async getConfiguredRadius(): Promise<number> {
    const radiusMeters = await this.getConfiguredRadius();
    const result = await this.database.transaction((client) =>
      client.query<{ radius_meters: number }>(
        "SELECT radius_meters FROM map_runtime_settings WHERE id = 1",
      ),
    );
    const radiusMeters = Number(result.rows[0]?.radius_meters);
    if (!Number.isSafeInteger(radiusMeters) || radiusMeters < 50_000 || radiusMeters > 2_000_000) {
      throw new ServiceUnavailableException({
        code: "MAP_SETTINGS_UNAVAILABLE",
        message: "Map settings are not available. Retry later.",
      });
    }
    return radiusMeters;
  }

  async getRadiusSettings() {
    return { radiusMeters: await this.getConfiguredRadius() };
  }

  async updateRadius(radiusMeters: number, actorUserId: string) {
    const result = await this.database.transaction(async (client) => {
      const updated = await client.query<{ radius_meters: number; updated_at: Date }>(
        `INSERT INTO map_runtime_settings(id, radius_meters, updated_by_user_id)
         VALUES (1, $1, $2)
         ON CONFLICT (id) DO UPDATE
         SET radius_meters = EXCLUDED.radius_meters,
             updated_by_user_id = EXCLUDED.updated_by_user_id,
             updated_at = now()
         RETURNING radius_meters, updated_at`,
        [radiusMeters, actorUserId],
      );
      await client.query(
        "INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, metadata) VALUES ($1, 'map.radius.updated', 'map_runtime_settings', '1', $2::jsonb)",
        [actorUserId, JSON.stringify({ radiusMeters })],
      );
      return updated.rows[0];
    });
    return {
      radiusMeters: Number(result.radius_meters),
      updatedAt: result.updated_at.toISOString(),
    };
  }

  async getStatus(userId: string) {
    const availability = await this.subscriptions.getAvailability(userId);
    const radiusMeters = await this.getConfiguredRadius();
    await this.purgeExpiredLocations();
    const result = await this.database.transaction((client) =>
      client.query<{ sharing_enabled: boolean; location_fresh: boolean; online_users_count: number }>(
        `SELECT
           EXISTS (
             SELECT 1 FROM user_map_location_consents
             WHERE user_id = $1 AND revoked_at IS NULL
           ) AS sharing_enabled,
           EXISTS (
             SELECT 1
             FROM user_locations location
             JOIN user_map_location_consents consent
               ON consent.user_id = location.user_id AND consent.revoked_at IS NULL
             WHERE location.user_id = $1 AND location.expires_at > now()
           ) AS location_fresh,
           (
             SELECT COUNT(*)::int
             FROM user_locations online_location
             JOIN user_map_location_consents online_consent
               ON online_consent.user_id = online_location.user_id
              AND online_consent.revoked_at IS NULL
             JOIN users online_user ON online_user.id = online_location.user_id
             WHERE online_location.expires_at > now()
               AND online_user.status = 'active'
               AND online_user.age_verified_at IS NOT NULL
               AND online_user.username IS NOT NULL
           ) AS online_users_count`,
        [userId],
      ),
    );
    return {
      ...availability,
      mapAccessAllowed: !availability.purchaseAvailable || availability.hasActiveSubscription,
      locationSharingEnabled: result.rows[0]?.sharing_enabled === true,
      locationFresh: result.rows[0]?.location_fresh === true,
      onlineUsersCount: Number(result.rows[0]?.online_users_count ?? 0),
      radiusMeters,
      locationPrecisionMeters: 250,
    };
  }

  private async assertMapAccess(userId: string) {
    const availability = await this.subscriptions.getAvailability(userId);
    if (availability.purchaseAvailable && !availability.hasActiveSubscription) {
      throw new ForbiddenException({
        code: "MAP_SUBSCRIPTION_REQUIRED",
        message: "An active map subscription is required to use nearby map features.",
      });
    }
  }

  async setConsent(userId: string, input: UpdateMapConsentDto) {
    if (input.enabled) await this.assertMapAccess(userId);
    if (input.enabled && input.consentVersion !== "1.0") {
      throw new BadRequestException({
        code: "MAP_CONSENT_VERSION_REQUIRED",
        message: "The current map location consent must be explicitly accepted.",
      });
    }

    return this.database.transaction(async (client) => {
      const account = await client.query(
        "SELECT id FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL",
        [userId],
      );
      if (!account.rowCount) throw new NotFoundException({ code: "ACCOUNT_NOT_AVAILABLE" });

      if (input.enabled) {
        await client.query(
          `INSERT INTO user_map_location_consents (user_id, consent_version, granted_at, revoked_at)
           VALUES ($1, $2, now(), NULL)
           ON CONFLICT (user_id) DO UPDATE
           SET consent_version = EXCLUDED.consent_version, granted_at = now(), revoked_at = NULL`,
          [userId, input.consentVersion],
        );
        await client.query(
          "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata) VALUES ($1, 'map.location.consent.enabled', 'user', $1::text, $2::jsonb)",
          [userId, JSON.stringify({ consentVersion: input.consentVersion, foregroundOnly: true })],
        );
        return { locationSharingEnabled: true, consentVersion: input.consentVersion };
      }

      const revoked = await client.query(
        "UPDATE user_map_location_consents SET revoked_at = COALESCE(revoked_at, now()) WHERE user_id = $1 AND revoked_at IS NULL RETURNING user_id",
        [userId],
      );
      const deleted = await client.query("DELETE FROM user_locations WHERE user_id = $1 RETURNING user_id", [userId]);
      if (revoked.rowCount || deleted.rowCount) {
        await client.query(
          "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata) VALUES ($1, 'map.location.consent.revoked', 'user', $1::text, '{}'::jsonb)",
          [userId],
        );
      }
      return { locationSharingEnabled: false };
    });
  }

  async updateLocation(userId: string, input: UpdateMapLocationDto) {
    await this.assertMapAccess(userId);
    if (input.foreground !== true) {
      throw new ForbiddenException({
        code: "MAP_FOREGROUND_REQUIRED",
        message: "Location updates are accepted only while the map screen is foreground-visible.",
      });
    }

    const observedAt = Date.parse(input.observedAt);
    const now = Date.now();
    if (!Number.isFinite(observedAt) ||
        observedAt < now - LOCATION_FRESHNESS_MS ||
        observedAt > now + FUTURE_CLOCK_TOLERANCE_MS) {
      throw new BadRequestException({
        code: "MAP_LOCATION_TIMESTAMP_STALE",
        message: "The location timestamp must be recent and cannot be in the future.",
      });
    }

    return this.database.transaction(async (client) => {
      const consent = await client.query(
        "SELECT 1 FROM user_map_location_consents WHERE user_id = $1 AND revoked_at IS NULL",
        [userId],
      );
      if (!consent.rowCount) {
        throw new ForbiddenException({
          code: "MAP_LOCATION_CONSENT_REQUIRED",
          message: "Explicit map location consent is required before sharing location.",
        });
      }

      const result = await client.query<{ expires_at: Date }>(
        `INSERT INTO user_locations
           (user_id, location, accuracy_m, observed_at, updated_at, expires_at)
         VALUES (
           $1,
           ST_SetSRID(ST_MakePoint($3, $2), 4326)::geography,
           $4,
           $5::timestamptz,
           now(),
           now() + make_interval(secs => $6::int)
         )
         ON CONFLICT (user_id) DO UPDATE
         SET location = EXCLUDED.location,
             accuracy_m = EXCLUDED.accuracy_m,
             observed_at = EXCLUDED.observed_at,
             updated_at = now(),
             expires_at = now() + make_interval(secs => $6::int)
         WHERE user_locations.observed_at <= EXCLUDED.observed_at
         RETURNING expires_at`,
        [userId, input.latitude, input.longitude, input.accuracyMeters, input.observedAt, LOCATION_TTL_SECONDS],
      );
      if (!result.rows[0]) {
        throw new ConflictException({
          code: "MAP_LOCATION_UPDATE_OUT_OF_ORDER",
          message: "An older location update cannot replace a newer location.",
        });
      }
      return { status: "location_updated", expiresAt: result.rows[0].expires_at.toISOString() };
    });
  }

  async clearLocation(userId: string) {
    const result = await this.database.transaction(async (client) => {
      const deleted = await client.query("DELETE FROM user_locations WHERE user_id = $1 RETURNING user_id", [userId]);
      if (deleted.rowCount) {
        await client.query(
          "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata) VALUES ($1, 'map.location.hidden', 'user', $1::text, '{}'::jsonb)",
          [userId],
        );
      }
      return deleted;
    });
    return { status: "location_hidden", wasVisible: Boolean(result.rowCount) };
  }

  async getNearby(userId: string) {
    await this.assertMapAccess(userId);
    await this.purgeExpiredLocations();
    const ownLocation = await this.database.transaction((client) =>
      client.query(
        `SELECT 1
         FROM user_locations location
         JOIN user_map_location_consents consent
           ON consent.user_id = location.user_id AND consent.revoked_at IS NULL
         WHERE location.user_id = $1 AND location.expires_at > now()`,
        [userId],
      ),
    );
    if (!ownLocation.rowCount) {
      throw new ConflictException({
        code: "MAP_LOCATION_REQUIRED",
        message: "Enable location sharing and provide a fresh foreground location to see nearby users.",
      });
    }

    const result = await this.database.transaction((client) =>
      client.query<{
        user_id: string;
        username: string;
        first_name: string | null;
        last_name: string | null;
        approximate_latitude: number;
        approximate_longitude: number;
        distance_band: "under_1km" | "1_3km" | "3_10km" | "10_25km" | "25_50km" | "over_50km";
        is_online: boolean;
      }>(
        `WITH me AS (
           SELECT location.location
           FROM user_locations location
           JOIN user_map_location_consents consent
             ON consent.user_id = location.user_id AND consent.revoked_at IS NULL
           WHERE location.user_id = $1 AND location.expires_at > now()
         )
         SELECT
           other.id AS user_id,
           other.username,
           other.first_name,
           other.last_name,
           (other_location.expires_at > now() AND other_consent.revoked_at IS NULL) AS is_online,
           ST_Y(ST_Transform(ST_SnapToGrid(ST_Transform(other_location.location::geometry, 3857), 250.0), 4326)) AS approximate_latitude,
           ST_X(ST_Transform(ST_SnapToGrid(ST_Transform(other_location.location::geometry, 3857), 250.0), 4326)) AS approximate_longitude,
           CASE
             WHEN ST_Distance(other_location.location, me.location) < 1000 THEN 'under_1km'
             WHEN ST_Distance(other_location.location, me.location) < 3000 THEN '1_3km'
             WHEN ST_Distance(other_location.location, me.location) < 10000 THEN '3_10km'
             WHEN ST_Distance(other_location.location, me.location) < 25000 THEN '10_25km'
             WHEN ST_Distance(other_location.location, me.location) < 50000 THEN '25_50km'
             ELSE 'over_50km'
           END AS distance_band
         FROM user_locations other_location
         JOIN user_map_location_consents other_consent
           ON other_consent.user_id = other_location.user_id AND other_consent.revoked_at IS NULL
         JOIN users other ON other.id = other_location.user_id
         CROSS JOIN me
         WHERE other_location.user_id <> $1
           AND other_location.expires_at > now()
           AND other.status = 'active'
           AND other.age_verified_at IS NOT NULL
           AND other.username IS NOT NULL
           AND ST_DWithin(other_location.location, me.location, $2)
           AND NOT EXISTS (
             SELECT 1 FROM user_blocks blocked
             WHERE (blocked.blocker_user_id = $1 AND blocked.blocked_user_id = other.id)
                OR (blocked.blocker_user_id = other.id AND blocked.blocked_user_id = $1)
           )
         ORDER BY ST_Distance(other_location.location, me.location) ASC
         LIMIT $3`,
        [userId, radiusMeters, MAX_NEARBY_RESULTS],
      ),
    );

    return {
      radiusMeters,
      locationPrecisionMeters: 250,
      users: result.rows.map((row) => ({
        userId: row.user_id,
        username: row.username,
        firstName: row.first_name ?? "",
        lastName: row.last_name ?? "",
        isOnline: row.is_online === true,
        latitude: Number(row.approximate_latitude),
        longitude: Number(row.approximate_longitude),
        distanceBand: row.distance_band,
      })),
    };
  }
}
