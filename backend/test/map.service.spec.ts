import { test } from "node:test";
import assert from "node:assert/strict";
import { ForbiddenException, BadRequestException } from "@nestjs/common";
import { MapService } from "../src/modules/map/map.service";

const userId = "d1f6b8f1-8c31-4f2e-8e71-7c5c6e5f91a1";

test("map status purges expired locations and returns no coordinates", async () => {
  const calls: string[] = [];
  const database = {
    transaction: async (work: (client: { query: (sql: string, values?: unknown[]) => Promise<any> }) => Promise<unknown>) =>
      work({ query: async (sql: string) => {
        calls.push(sql);
        return { rows: [{ sharing_enabled: false, location_fresh: false, online_users_count: 17 }], rowCount: 1 };
      } }),
  };
  const subscriptions = { getAvailability: async () => ({ purchaseAvailable: false, hasActiveSubscription: false }) };
  const service = new MapService(database as any, subscriptions as any);
  const result = await service.getStatus(userId);
  assert.ok(calls[0].includes("DELETE FROM user_locations WHERE expires_at <= now()"));
  assert.equal(result.locationSharingEnabled, false);
  assert.equal(result.locationFresh, false);
  assert.equal(result.onlineUsersCount, 17);
  assert.equal(result.radiusMeters, 25_000);
  const statusSql = calls.find((sql) => sql.includes("online_users_count")) ?? "";
  assert.match(statusSql, /COUNT\(\*\)/);
  assert.match(statusSql, /user_map_location_consents/);
  assert.match(statusSql, /expires_at > now\(\)/);
  assert.equal("latitude" in result, false);
});

test("location consent can always be revoked and current presence is deleted", async () => {
  const calls: string[] = [];
  const database = {
    transaction: async (work: (client: { query: (sql: string, values?: unknown[]) => Promise<any> }) => Promise<unknown>) =>
      work({ query: async (sql: string) => {
        calls.push(sql);
        if (sql.includes("FROM users")) {
          return { rows: [{ id: userId, status: "suspended", age_verified_at: null }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      } }),
  };
  const subscriptions = { getAvailability: async () => { throw new Error("revocation must not depend on subscription state"); } };
  const service = new MapService(database as any, subscriptions as any);
  const result = await service.setConsent(userId, { enabled: false });
  assert.deepEqual(result, { locationSharingEnabled: false });
  assert.ok(calls.some((sql) => sql.includes("DELETE FROM user_locations")));
  assert.ok(calls.some((sql) => sql.includes("revoked_at")));
});

test("location update requires foreground assertion", async () => {
  const service = new MapService(
    {} as any,
    { getAvailability: async () => ({ purchaseAvailable: false, hasActiveSubscription: false }) } as any,
  );
  await assert.rejects(
    service.updateLocation(userId, {
      latitude: 35.6892, longitude: 51.3890, accuracyMeters: 20,
      observedAt: new Date().toISOString(), foreground: false,
    }),
    (error: unknown) => error instanceof ForbiddenException,
  );
});

test("location update rejects stale device timestamps", async () => {
  const service = new MapService(
    {} as any,
    { getAvailability: async () => ({ purchaseAvailable: false, hasActiveSubscription: false }) } as any,
  );
  await assert.rejects(
    service.updateLocation(userId, {
      latitude: 35.6892, longitude: 51.3890, accuracyMeters: 20,
      observedAt: new Date(Date.now() - 120_000).toISOString(), foreground: true,
    }),
    (error: unknown) => error instanceof BadRequestException,
  );
});

test("location updates require consent and expire after two minutes", async () => {
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  const database = {
    transaction: async (work: (client: { query: (sql: string, values?: unknown[]) => Promise<any> }) => Promise<unknown>) =>
      work({ query: async (sql: string, values?: unknown[]) => {
        calls.push({ sql, values });
        if (sql.includes("RETURNING expires_at")) return { rows: [{ expires_at: new Date(Date.now() + 120_000) }], rowCount: 1 };
        return { rows: [{}], rowCount: 1 };
      } }),
  };
  const subscriptions = { getAvailability: async () => ({ purchaseAvailable: false, hasActiveSubscription: false }) };
  const service = new MapService(database as any, subscriptions as any);
  const result = await service.updateLocation(userId, {
    latitude: 35.6892, longitude: 51.3890, accuracyMeters: 20,
    observedAt: new Date().toISOString(), foreground: true,
  });
  assert.equal(result.status, "location_updated");
  const write = calls.find((call) => call.sql.includes("RETURNING expires_at"));
  assert.match(write?.sql ?? "", /ST_SetSRID/);
  assert.match(write?.sql ?? "", /make_interval/);
  assert.equal(write?.values?.[5], 120);
});

test("nearby response uses snapped coordinates and hides blocked users", async () => {
  const statements: string[] = [];
  const database = {
    transaction: async (work: (client: { query: (sql: string, values?: unknown[]) => Promise<any> }) => Promise<unknown>) =>
      work({ query: async (sql: string) => {
        statements.push(sql);
        if (sql.includes("WITH me AS")) {
          return { rows: [{
            user_id: "8a1b8c2f-4f0c-4a2d-a4b3-2b9db7d0f0b4",
            username: "nearby_user",
            first_name: "کاربر",
            last_name: "نزدیک",
            approximate_latitude: 35.69,
            approximate_longitude: 51.39,
            distance_band: "1_3km",
            is_online: true,
          }], rowCount: 1 };
        }
        return { rows: [{}], rowCount: 1 };
      } }),
  };
  const subscriptions = { getAvailability: async () => ({ purchaseAvailable: false, hasActiveSubscription: false }) };
  const service = new MapService(database as any, subscriptions as any);
  const result = await service.getNearby(userId);
  assert.equal(result.radiusMeters, 25_000);
  assert.equal(result.locationPrecisionMeters, 250);
  assert.equal(result.users[0].distanceBand, "1_3km");
  assert.equal(result.users[0].isOnline, true);
  assert.equal(result.users[0].latitude, 35.69);
  assert.equal("distanceMeters" in result.users[0], false);
  assert.equal("exactLatitude" in result.users[0], false);
  const nearbySql = statements.find((sql) => sql.includes("WITH me AS")) ?? "";
  assert.match(nearbySql, /ST_SnapToGrid/);
  assert.match(nearbySql, /ST_DWithin/);
  assert.match(nearbySql, /user_blocks/);
});

test("map updates are denied after purchase opens when no entitlement exists", async () => {
  const service = new MapService(
    {} as any,
    { getAvailability: async () => ({ purchaseAvailable: true, hasActiveSubscription: false }) } as any,
  );
  await assert.rejects(
    service.setConsent(userId, { enabled: true, consentVersion: "1.0" }),
    (error: unknown) => error instanceof ForbiddenException,
  );
});


test("consent revocation and location writes share the account lock", async () => {
  const calls: string[] = [];
  const database = {
    transaction: async (work: (client: { query: (sql: string, values?: unknown[]) => Promise<any> }) => Promise<unknown>) =>
      work({ query: async (sql: string) => {
        calls.push(sql);
        if (sql.includes("RETURNING expires_at")) return { rows: [{ expires_at: new Date(Date.now() + 120_000) }], rowCount: 1 };
        return { rows: [{}], rowCount: 1 };
      } }),
  };
  const subscriptions = { getAvailability: async () => ({ purchaseAvailable: false, hasActiveSubscription: false }) };
  const service = new MapService(database as any, subscriptions as any);

  await service.updateLocation(userId, {
    latitude: 35.6892, longitude: 51.3890, accuracyMeters: 20,
    observedAt: new Date().toISOString(), foreground: true,
  });
  const accountLockIndex = calls.findIndex((sql) => sql.includes("FROM users") && sql.includes("FOR UPDATE"));
  const consentLockIndex = calls.findIndex((sql) => sql.includes("FROM user_map_location_consents") && sql.includes("FOR UPDATE"));
  const locationWriteIndex = calls.findIndex((sql) => sql.includes("INSERT INTO user_locations"));
  assert.ok(accountLockIndex >= 0);
  assert.ok(consentLockIndex > accountLockIndex);
  assert.ok(locationWriteIndex > consentLockIndex);

  calls.length = 0;
  await service.setConsent(userId, { enabled: false });
  const revokeAccountLockIndex = calls.findIndex((sql) => sql.includes("FROM users") && sql.includes("FOR UPDATE"));
  const revokeIndex = calls.findIndex((sql) => sql.includes("UPDATE user_map_location_consents"));
  const deleteIndex = calls.findIndex((sql) => sql.includes("DELETE FROM user_locations"));
  assert.ok(revokeAccountLockIndex >= 0);
  assert.ok(revokeIndex > revokeAccountLockIndex);
  assert.ok(deleteIndex > revokeIndex);
});
