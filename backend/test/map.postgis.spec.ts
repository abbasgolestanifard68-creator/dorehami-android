import { test } from "node:test";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { Pool, type PoolClient } from "pg";
import { ConfigService } from "@nestjs/config";
import { DatabaseService } from "../src/modules/database/database.service";
import { MapService } from "../src/modules/map/map.service";

test("PostGIS supports indexed geography distance and 250m privacy snapping", { skip: !process.env.DATABASE_URL }, async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const result = await pool.query<{
      within_radius: boolean;
      approximate_latitude: number;
      approximate_longitude: number;
      exact_latitude: number;
      exact_longitude: number;
    }>(
      `SELECT
         ST_DWithin(
           ST_SetSRID(ST_MakePoint(51.3890, 35.6892), 4326)::geography,
           ST_SetSRID(ST_MakePoint(51.3950, 35.6930), 4326)::geography,
           25000
         ) AS within_radius,
         ST_Y(ST_Transform(ST_SnapToGrid(ST_Transform(ST_SetSRID(ST_MakePoint(51.3950, 35.6930), 4326), 3857), 250.0), 4326)) AS approximate_latitude,
         ST_X(ST_Transform(ST_SnapToGrid(ST_Transform(ST_SetSRID(ST_MakePoint(51.3950, 35.6930), 4326), 3857), 250.0), 4326)) AS approximate_longitude,
         35.6930::double precision AS exact_latitude,
         51.3950::double precision AS exact_longitude`,
    );
    const row = result.rows[0];
    assert.equal(row.within_radius, true);
    assert.notEqual(row.approximate_latitude, row.exact_latitude);
    assert.notEqual(row.approximate_longitude, row.exact_longitude);
  } finally {
    await pool.end();
  }
});


test("location update cannot recreate presence after consent revocation commits", {
  skip: !process.env.DATABASE_URL,
}, async () => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) return;
  const pool = new Pool({ connectionString: databaseUrl, max: 8 });
  let database: DatabaseService | undefined;
  let lockClient: PoolClient | null = null;
  let userId: string | null = null;
  try {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
    const inserted = await pool.query(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'test') RETURNING id`,
      [`map_${suffix}`],
    );
    const testUserId = inserted.rows[0].id as string;
    userId = testUserId;
    const config = { get: (key: string) => key === "DATABASE_URL" ? databaseUrl : undefined } as unknown as ConfigService;
    database = new DatabaseService(config);
    const map = new MapService(database, {
      getAvailability: async () => ({ purchaseAvailable: false, hasActiveSubscription: false }),
    } as any);

    await map.setConsent(testUserId, { enabled: true, consentVersion: "1.0" });
    await map.updateLocation(testUserId, {
      latitude: 35.6892,
      longitude: 51.3890,
      accuracyMeters: 20,
      observedAt: new Date().toISOString(),
      foreground: true,
    });

    const acquiredLockClient = await pool.connect();
    lockClient = acquiredLockClient;
    await acquiredLockClient.query("BEGIN");
    await acquiredLockClient.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]);

    const update = map.updateLocation(testUserId, {
      latitude: 35.6900,
      longitude: 51.3900,
      accuracyMeters: 15,
      observedAt: new Date().toISOString(),
      foreground: true,
    });
    let waiting = false;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const activity = await pool.query(
        `SELECT 1 FROM pg_stat_activity
         WHERE wait_event_type = 'Lock'
           AND query ILIKE '%FROM users%'
           AND query ILIKE '%FOR UPDATE%'
         LIMIT 1`,
      );
      if (activity.rowCount) { waiting = true; break; }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.equal(waiting, true, "location update must wait for the account lifecycle lock");

    await acquiredLockClient.query(
      "UPDATE user_map_location_consents SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
      [userId],
    );
    await acquiredLockClient.query("DELETE FROM user_locations WHERE user_id = $1", [userId]);
    await acquiredLockClient.query("COMMIT");

    await assert.rejects(() => update, (error: unknown) => {
      if (typeof error !== "object" || error === null) return false;
      const value = error as { getStatus?: () => number; status?: number };
      return (value.getStatus?.() ?? value.status) === 403;
    });
    const presence = await pool.query("SELECT 1 FROM user_locations WHERE user_id = $1", [userId]);
    assert.equal(presence.rowCount, 0);
  } finally {
    const clientToRelease = lockClient as PoolClient | null;
    if (clientToRelease) {
      await clientToRelease.query("ROLLBACK").catch(() => undefined);
      clientToRelease.release();
    }
    if (userId) {
      await pool.query("DELETE FROM user_locations WHERE user_id = $1", [userId]);
      await pool.query("DELETE FROM user_map_location_consents WHERE user_id = $1", [userId]);
      await pool.query("DELETE FROM audit_logs WHERE actor_user_id = $1", [userId]);
      await pool.query("DELETE FROM users WHERE id = $1", [userId]);
    }
    await database?.onModuleDestroy();
    await pool.end();
  }
});
