import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { ConfigService } from "@nestjs/config";
import { DatabaseService } from "../src/modules/database/database.service";
import { SessionService } from "../src/modules/auth/session.service";

const databaseUrl = process.env.DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 5 }) : null;
const database = databaseUrl
  ? new DatabaseService({ get: (key: string) => key === "DATABASE_URL" ? databaseUrl : undefined } as ConfigService)
  : null;
const sessions = database ? new SessionService(database) : null;

after(async () => {
  await pool?.end();
  await database?.onModuleDestroy();
});

async function createUser(): Promise<string> {
  assert.ok(pool);
  const id = randomUUID();
  const phone = "+989" + String(Math.floor(Math.random() * 1_000_000_000)).padStart(9, "0");
  await pool.query(
    "INSERT INTO users (id, phone_e164, phone_verified_at, age_verified_at, age_policy_version) VALUES ($1, $2, now(), now(), 'test-v1')",
    [id, phone],
  );
  return id;
}

async function withUser(work: (id: string) => Promise<void>): Promise<void> {
  const id = await createUser();
  try {
    await work(id);
  } finally {
    await pool!.query("DELETE FROM users WHERE id = $1", [id]);
  }
}

test("session creation stores only token hashes and enforces one active session", { skip: !sessions }, async () => {
  await withUser(async (userId) => {
    const created = await sessions!.create(userId, "installation-123456789", "203.0.113.10", "DorehamiTest/1");
    assert.equal(created.status, "created");
    if (created.status !== "created") return;
    assert.equal(created.accessToken.length > 30, true);
    assert.equal(created.refreshToken.length > 30, true);
    const stored = await pool!.query(
      "SELECT access_token_hash, refresh_token_hash FROM sessions WHERE id = $1",
      [created.sessionId],
    );
    assert.notEqual(stored.rows[0].access_token_hash, created.accessToken);
    assert.notEqual(stored.rows[0].refresh_token_hash, created.refreshToken);
    assert.equal((await sessions!.create(userId, "another-installation")).status, "session_active");
  });
});

test("expired non-revoked session is revoked before a replacement is created", { skip: !sessions }, async () => {
  await withUser(async (userId) => {
    const first = await sessions!.create(userId, "installation-123456789");
    assert.equal(first.status, "created");
    if (first.status !== "created") return;
    await pool!.query("UPDATE sessions SET created_at = now() - interval '2 seconds', expires_at = now() - interval '1 second' WHERE id = $1", [first.sessionId]);
    const second = await sessions!.create(userId, "installation-987654321");
    assert.equal(second.status, "created");
    if (second.status !== "created") return;
    const old = await pool!.query("SELECT revoked_at, revoke_reason FROM sessions WHERE id = $1", [first.sessionId]);
    assert.ok(old.rows[0].revoked_at);
    assert.equal(old.rows[0].revoke_reason, "expired");
  });
});

test("refresh rotates tokens and reuse of the previous token revokes the family", { skip: !sessions }, async () => {
  await withUser(async (userId) => {
    const first = await sessions!.create(userId, "installation-123456789");
    assert.equal(first.status, "created");
    if (first.status !== "created") return;
    const rotated = await sessions!.refresh(first.refreshToken);
    assert.equal(rotated.status, "rotated");
    if (rotated.status !== "rotated") return;
    assert.equal(rotated.sessionId, first.sessionId);
    const reused = await sessions!.refresh(first.refreshToken);
    assert.equal(reused.status, "refresh_reuse_detected");
    const state = await pool!.query("SELECT revoked_at, revoke_reason FROM sessions WHERE id = $1", [first.sessionId]);
    assert.ok(state.rows[0].revoked_at);
    assert.equal(state.rows[0].revoke_reason, "refresh_reuse");
    assert.equal((await sessions!.refresh(rotated.refreshToken)).status, "invalid_refresh_token");
  });
});

test("logout revokes the session and all refresh credentials", { skip: !sessions }, async () => {
  await withUser(async (userId) => {
    const created = await sessions!.create(userId, "installation-123456789");
    assert.equal(created.status, "created");
    if (created.status !== "created") return;
    assert.deepEqual(await sessions!.logout(userId, created.sessionId), { revoked: true });
    assert.equal((await sessions!.refresh(created.refreshToken)).status, "invalid_refresh_token");
  });
});

test("refresh expiry revokes the session", { skip: !sessions }, async () => {
  await withUser(async (userId) => {
    const created = await sessions!.create(userId, "installation-123456789");
    assert.equal(created.status, "created");
    if (created.status !== "created") return;
    await pool!.query("UPDATE refresh_tokens SET created_at = now() - interval '2 seconds', expires_at = now() - interval '1 second' WHERE session_id = $1", [created.sessionId]);
    const result = await sessions!.refresh(created.refreshToken);
    assert.equal(result.status, "refresh_expired");
    const state = await pool!.query("SELECT revoked_at FROM sessions WHERE id = $1", [created.sessionId]);
    assert.ok(state.rows[0].revoked_at);
  });
});

test("access token authentication checks the stored digest and rejects revoked sessions", { skip: !sessions }, async () => {
  await withUser(async (userId) => {
    const created = await sessions!.create(userId, "installation-123456789");
    assert.equal(created.status, "created");
    if (created.status !== "created") return;
    assert.deepEqual(await sessions!.authenticate(created.accessToken), {
      userId,
      sessionId: created.sessionId,
    });
    assert.equal(await sessions!.authenticate("x".repeat(43)), null);
    await sessions!.logout(userId, created.sessionId);
    assert.equal(await sessions!.authenticate(created.accessToken), null);
  });
});

test("parallel reuse of one refresh token detects the race and revokes the family", { skip: !sessions }, async () => {
  await withUser(async (userId) => {
    const created = await sessions!.create(userId, "installation-123456789");
    assert.equal(created.status, "created");
    if (created.status !== "created") return;
    const results = await Promise.all([
      sessions!.refresh(created.refreshToken),
      sessions!.refresh(created.refreshToken),
    ]);
    assert.equal(results.filter((result) => result.status === "rotated").length, 1);
    assert.equal(results.filter((result) => result.status === "refresh_reuse_detected").length, 1);
    const state = await pool!.query("SELECT revoked_at, revoke_reason FROM sessions WHERE id = $1", [created.sessionId]);
    assert.ok(state.rows[0].revoked_at);
    assert.equal(state.rows[0].revoke_reason, "refresh_reuse");
    const winner = results.find((result) => result.status === "rotated");
    if (winner?.status === "rotated") {
      assert.equal((await sessions!.refresh(winner.refreshToken)).status, "invalid_refresh_token");
    }
  });
});


test("concurrent refresh and logout cannot leave a live session or refresh token", { skip: !sessions }, async () => {
  await withUser(async (userId) => {
    const created = await sessions!.create(userId, "installation-123456789");
    assert.equal(created.status, "created");
    if (created.status !== "created") return;
    const [refreshResult, logoutResult] = await Promise.all([
      sessions!.refresh(created.refreshToken),
      sessions!.logout(userId, created.sessionId),
    ]);
    assert.ok(
      refreshResult.status === "rotated" ||
      refreshResult.status === "invalid_refresh_token",
    );
    assert.deepEqual(logoutResult, { revoked: true });
    const state = await pool!.query(
      "SELECT revoked_at, revoke_reason FROM sessions WHERE id = $1",
      [created.sessionId],
    );
    assert.ok(state.rows[0].revoked_at);
    const liveTokens = await pool!.query(
      "SELECT count(*)::int AS count FROM refresh_tokens WHERE session_id = $1 AND revoked_at IS NULL",
      [created.sessionId],
    );
    assert.equal(liveTokens.rows[0].count, 0);
    if (refreshResult.status === "rotated") {
      assert.equal(
        (await sessions!.refresh(refreshResult.refreshToken)).status,
        "invalid_refresh_token",
      );
    }
  });
});


test("parallel session creation for one account cannot create two active sessions", { skip: !sessions }, async () => {
  await withUser(async (userId) => {
    const results = await Promise.all([
      sessions!.create(userId, "installation-alpha"),
      sessions!.create(userId, "installation-bravo"),
    ]);
    assert.equal(results.filter((result) => result.status === "created").length, 1);
    assert.equal(results.filter((result) => result.status === "session_active").length, 1);
    const active = await pool!.query(
      "SELECT count(*)::int AS count FROM sessions WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()",
      [userId],
    );
    assert.equal(active.rows[0].count, 1);
  });
});


test("same refresh idempotency key replays the exact token pair without triggering reuse", { skip: !sessions }, async () => {
  await withUser(async (userId) => {
    const created = await sessions!.create(userId, "installation-replay-same-key");
    assert.equal(created.status, "created");
    if (created.status !== "created") return;
    const key = randomBytes(32).toString("base64url");
    const first = await sessions!.refresh(created.refreshToken, null, null, key);
    assert.equal(first.status, "rotated");
    if (first.status !== "rotated") return;
    const replay = await sessions!.refresh(created.refreshToken, null, null, key);
    assert.equal(replay.status, "rotated");
    if (replay.status !== "rotated") return;
    assert.equal(replay.sessionId, first.sessionId);
    assert.equal(replay.accessToken, first.accessToken);
    assert.equal(replay.refreshToken, first.refreshToken);
    assert.equal(replay.accessExpiresAt.toISOString(), first.accessExpiresAt.toISOString());
    assert.equal(replay.refreshExpiresAt.toISOString(), first.refreshExpiresAt.toISOString());
    const state = await pool!.query("SELECT revoked_at, revoke_reason FROM sessions WHERE id = $1", [created.sessionId]);
    assert.equal(state.rows[0].revoked_at, null);
    const replayRows = await pool!.query("SELECT count(*)::int AS count FROM refresh_token_replays WHERE session_id = $1", [created.sessionId]);
    assert.equal(replayRows.rows[0].count, 1);
  });
});

test("different idempotency key on a rotated refresh token remains reuse and revokes the family", { skip: !sessions }, async () => {
  await withUser(async (userId) => {
    const created = await sessions!.create(userId, "installation-replay-different-key");
    assert.equal(created.status, "created");
    if (created.status !== "created") return;
    const firstKey = randomBytes(32).toString("base64url");
    const otherKey = randomBytes(32).toString("base64url");
    const first = await sessions!.refresh(created.refreshToken, null, null, firstKey);
    assert.equal(first.status, "rotated");
    const replay = await sessions!.refresh(created.refreshToken, null, null, otherKey);
    assert.equal(replay.status, "refresh_reuse_detected");
    const state = await pool!.query("SELECT revoked_at, revoke_reason FROM sessions WHERE id = $1", [created.sessionId]);
    assert.ok(state.rows[0].revoked_at);
    assert.equal(state.rows[0].revoke_reason, "refresh_reuse");
  });
});

test("parallel refresh requests with the same idempotency key receive one identical response", { skip: !sessions }, async () => {
  await withUser(async (userId) => {
    const created = await sessions!.create(userId, "installation-replay-concurrent");
    assert.equal(created.status, "created");
    if (created.status !== "created") return;
    const key = randomBytes(32).toString("base64url");
    const results = await Promise.all([
      sessions!.refresh(created.refreshToken, null, null, key),
      sessions!.refresh(created.refreshToken, null, null, key),
    ]);
    assert.equal(results.filter((result) => result.status === "rotated").length, 2);
    if (results[0].status !== "rotated" || results[1].status !== "rotated") return;
    assert.equal(results[0].accessToken, results[1].accessToken);
    assert.equal(results[0].refreshToken, results[1].refreshToken);
    const state = await pool!.query("SELECT revoked_at, revoke_reason FROM sessions WHERE id = $1", [created.sessionId]);
    assert.equal(state.rows[0].revoked_at, null);
    const activeTokens = await pool!.query("SELECT count(*)::int AS count FROM refresh_tokens WHERE session_id = $1 AND revoked_at IS NULL", [created.sessionId]);
    assert.equal(activeTokens.rows[0].count, 1);
  });
});

test("refresh replay cannot restore a session after logout", { skip: !sessions }, async () => {
  await withUser(async (userId) => {
    const created = await sessions!.create(userId, "installation-replay-after-logout");
    assert.equal(created.status, "created");
    if (created.status !== "created") return;
    const key = randomBytes(32).toString("base64url");
    const first = await sessions!.refresh(created.refreshToken, null, null, key);
    assert.equal(first.status, "rotated");
    assert.deepEqual(await sessions!.logout(userId, created.sessionId), { revoked: true });
    const replay = await sessions!.refresh(created.refreshToken, null, null, key);
    assert.equal(replay.status, "invalid_refresh_token");
    const state = await pool!.query("SELECT revoked_at, revoke_reason FROM sessions WHERE id = $1", [created.sessionId]);
    assert.ok(state.rows[0].revoked_at);
    assert.equal(state.rows[0].revoke_reason, "logout");
  });
});

test("expired refresh replay window does not replay credentials", { skip: !sessions }, async () => {
  await withUser(async (userId) => {
    const created = await sessions!.create(userId, "installation-replay-expired");
    assert.equal(created.status, "created");
    if (created.status !== "created") return;
    const key = randomBytes(32).toString("base64url");
    const first = await sessions!.refresh(created.refreshToken, null, null, key);
    assert.equal(first.status, "rotated");
    await pool!.query(
      "UPDATE refresh_token_replays SET expires_at = now() - interval '1 second' WHERE session_id = $1",
      [created.sessionId],
    );
    const expiredReplay = await sessions!.refresh(created.refreshToken, null, null, key);
    assert.equal(expiredReplay.status, "refresh_reuse_detected");
    const state = await pool!.query("SELECT revoked_at, revoke_reason FROM sessions WHERE id = $1", [created.sessionId]);
    assert.ok(state.rows[0].revoked_at);
    assert.equal(state.rows[0].revoke_reason, "refresh_reuse");
  });
});


test("corrupt replay ciphertext fails closed without revoking the live session", { skip: !sessions }, async () => {
  await withUser(async (userId) => {
    const created = await sessions!.create(userId, "installation-replay-corrupt");
    assert.equal(created.status, "created");
    if (created.status !== "created") return;
    const key = randomBytes(32).toString("base64url");
    const first = await sessions!.refresh(created.refreshToken, null, null, key);
    assert.equal(first.status, "rotated");
    await pool!.query(
      "UPDATE refresh_token_replays SET ciphertext = decode('00', 'hex') WHERE session_id = $1",
      [created.sessionId],
    );
    const replay = await sessions!.refresh(created.refreshToken, null, null, key);
    assert.equal(replay.status, "refresh_replay_unavailable");
    const state = await pool!.query("SELECT revoked_at, revoke_reason FROM sessions WHERE id = $1", [created.sessionId]);
    assert.equal(state.rows[0].revoked_at, null);
    assert.equal(state.rows[0].revoke_reason, null);
    const activeTokens = await pool!.query("SELECT count(*)::int AS count FROM refresh_tokens WHERE session_id = $1 AND revoked_at IS NULL", [created.sessionId]);
    assert.equal(activeTokens.rows[0].count, 1);
  });
});


test("session remains bound to its login IP until logout", { skip: !sessions }, async () => {
  await withUser(async (userId) => {
    const originalIp = "203.0.113.10";
    const changedIp = "203.0.113.11";
    const created = await sessions!.create(userId, "installation-ip-bound", originalIp);
    assert.equal(created.status, "created");
    if (created.status !== "created") return;

    assert.equal(await sessions!.authenticate(created.accessToken, originalIp) !== null, true);
    assert.equal(await sessions!.authenticate(created.accessToken, changedIp), null);

    const rejectedRefresh = await sessions!.refresh(created.refreshToken, changedIp);
    assert.equal(rejectedRefresh.status, "invalid_refresh_token");

    const stored = await pool!.query("SELECT ip_address, revoked_at FROM sessions WHERE id = $1", [created.sessionId]);
    assert.equal(stored.rows[0].ip_address, originalIp);
    assert.equal(stored.rows[0].revoked_at, null);

    assert.deepEqual(await sessions!.logout(userId, created.sessionId), { revoked: true });
    const newSession = await sessions!.create(userId, "installation-ip-rebound", changedIp);
    assert.equal(newSession.status, "created");
  });
});
