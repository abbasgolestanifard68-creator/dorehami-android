import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { ConfigService } from "@nestjs/config";
import { DatabaseService } from "../src/modules/database/database.service";
import { PasswordLockoutService } from "../src/modules/auth/password-lockout.service";
import { PasswordHasherService } from "../src/modules/auth/password-hasher.service";

const databaseUrl = process.env.DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 5 }) : null;
const database = databaseUrl
  ? new DatabaseService({ get: (key: string) => key === "DATABASE_URL" ? databaseUrl : undefined } as ConfigService)
  : null;
const hasher = new PasswordHasherService();
const lockout = database ? new PasswordLockoutService(database, hasher) : null;

after(async () => {
  await pool?.end();
  await database?.onModuleDestroy();
});

async function createUser(): Promise<string> {
  assert.ok(pool);
  const id = randomUUID();
  const phone = "+989" + String(Math.floor(Math.random() * 1_000_000_000)).padStart(9, "0");
  const passwordHash = await hasher.hash("correct-password");
  await pool.query(
    "INSERT INTO users (id, phone_e164, phone_verified_at, age_verified_at, age_policy_version, password_hash) VALUES ($1, $2, now(), now(), 'test-v1', $3)",
    [id, phone, passwordHash],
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

test("three sequential incorrect passwords lock account for five hours", { skip: !lockout }, async () => {
  await withUser(async (id) => {
    assert.deepEqual(await lockout!.verifyAttempt(id, "wrong"), { status: "invalid_credentials", attemptsRemaining: 2 });
    assert.deepEqual(await lockout!.verifyAttempt(id, "wrong"), { status: "invalid_credentials", attemptsRemaining: 1 });
    const result = await lockout!.verifyAttempt(id, "wrong");
    assert.equal(result.status, "locked");
    if (result.status === "locked") {
      const duration = result.lockedUntil.getTime() - Date.now();
      assert.ok(duration > 4 * 60 * 60 * 1000 && duration <= 5 * 60 * 60 * 1000);
    }
  });
});

test("concurrent wrong passwords cannot lose increments or bypass the threshold", { skip: !lockout }, async () => {
  await withUser(async (id) => {
    const results = await Promise.all(Array.from({ length: 8 }, () => lockout!.verifyAttempt(id, "wrong")));
    assert.equal(results.filter((result) => result.status === "locked").length, 6);
    const state = await pool!.query("SELECT consecutive_password_failures, locked_until FROM auth_login_state WHERE user_id = $1", [id]);
    assert.equal(Number(state.rows[0].consecutive_password_failures), 0);
    assert.ok(state.rows[0].locked_until);
  });
});

test("attempts during lock do not extend the lock expiry", { skip: !lockout }, async () => {
  await withUser(async (id) => {
    await lockout!.verifyAttempt(id, "wrong");
    await lockout!.verifyAttempt(id, "wrong");
    await lockout!.verifyAttempt(id, "wrong");
    const before = await pool!.query("SELECT locked_until FROM auth_login_state WHERE user_id = $1", [id]);
    const lockedUntil = before.rows[0].locked_until.getTime();
    const result = await lockout!.verifyAttempt(id, "wrong");
    assert.equal(result.status, "locked");
    const afterState = await pool!.query("SELECT locked_until FROM auth_login_state WHERE user_id = $1", [id]);
    assert.equal(afterState.rows[0].locked_until.getTime(), lockedUntil);
  });
});

test("successful password verification resets the consecutive failure counter", { skip: !lockout }, async () => {
  await withUser(async (id) => {
    await lockout!.verifyAttempt(id, "wrong");
    const result = await lockout!.verifyAttempt(id, "correct-password");
    assert.equal(result.status, "password_verified");
    const state = await pool!.query("SELECT consecutive_password_failures, locked_until FROM auth_login_state WHERE user_id = $1", [id]);
    assert.equal(Number(state.rows[0].consecutive_password_failures), 0);
    assert.equal(state.rows[0].locked_until, null);
  });
});

test("an expired lock starts a fresh failure sequence", { skip: !lockout }, async () => {
  await withUser(async (id) => {
    await lockout!.verifyAttempt(id, "wrong");
    await lockout!.verifyAttempt(id, "wrong");
    await lockout!.verifyAttempt(id, "wrong");
    await pool!.query("UPDATE auth_login_state SET locked_until = now() - interval '1 second' WHERE user_id = $1", [id]);
    const result = await lockout!.verifyAttempt(id, "wrong");
    assert.deepEqual(result, { status: "invalid_credentials", attemptsRemaining: 2 });
  });
});

test("password change revokes every session, refresh token, device credential and pending device challenge atomically", { skip: !lockout }, async () => {
  await withUser(async (id) => {
    const sessionId = randomUUID();
    const credentialId = randomUUID();
    const challengeId = randomUUID();
    const familyId = randomUUID();
    const refreshHash = randomUUID().replace(/-/g, "").padEnd(64, "a").slice(0, 64);
    const accessHash = randomUUID().replace(/-/g, "").padEnd(64, "b").slice(0, 64);
    const challengeHash = randomUUID().replace(/-/g, "").padEnd(64, "c").slice(0, 64);
    const installationId = "password-change-test-device";

    await pool!.query(
      "INSERT INTO sessions (id, user_id, installation_id, refresh_token_hash, access_token_hash, access_expires_at, expires_at, auth_method) VALUES ($1, $2, $3, $4, $5, now() + interval '15 minutes', now() + interval '30 days', 'password')",
      [sessionId, id, installationId, refreshHash, accessHash],
    );
    await pool!.query(
      "INSERT INTO user_locations (user_id, location, accuracy_m, observed_at, expires_at) VALUES ($1, ST_SetSRID(ST_MakePoint(51.3890, 35.6892), 4326)::geography, 10, now(), now() + interval '2 minutes')",
      [id],
    );
    await pool!.query(
      "INSERT INTO refresh_tokens (session_id, family_id, token_hash, expires_at) VALUES ($1, $2, $3, now() + interval '30 days')",
      [sessionId, familyId, refreshHash],
    );
    await pool!.query(
      "INSERT INTO refresh_token_replays (refresh_token_id, session_id, idempotency_key_hash, nonce, ciphertext, auth_tag, expires_at) SELECT id, session_id, 'test-idempotency-hash', decode(repeat('00', 12), 'hex'), decode('01', 'hex'), decode(repeat('00', 16), 'hex'), now() + interval '5 minutes' FROM refresh_tokens WHERE session_id = $1",
      [sessionId],
    );
    await pool!.query(
      "INSERT INTO user_device_credentials (id, user_id, installation_id, public_key_pem, algorithm) VALUES ($1, $2, $3, 'test-public-key-placeholder', 'ES256')",
      [credentialId, id, installationId],
    );
    await pool!.query(
      "INSERT INTO auth_device_challenges (id, user_id, session_id, credential_id, installation_id, challenge_hash, purpose, expires_at) VALUES ($1, $2, NULL, $3, $4, $5, 'device_login', now() + interval '3 minutes')",
      [challengeId, id, credentialId, installationId, challengeHash],
    );

    const result = await lockout!.changePassword(id, "correct-password", "new-secure-password-2026");
    assert.deepEqual(result, { status: "password_changed" });

    const user = await pool!.query("SELECT password_hash FROM users WHERE id = $1", [id]);
    assert.equal(await hasher.verify(user.rows[0].password_hash, "new-secure-password-2026"), true);
    assert.equal(await hasher.verify(user.rows[0].password_hash, "correct-password"), false);

    const session = await pool!.query("SELECT revoked_at, revoke_reason FROM sessions WHERE id = $1", [sessionId]);
    assert.ok(session.rows[0].revoked_at);
    assert.equal(session.rows[0].revoke_reason, "password_changed");

    const refresh = await pool!.query("SELECT revoked_at FROM refresh_tokens WHERE session_id = $1", [sessionId]);
    assert.ok(refresh.rows[0].revoked_at);

    const replay = await pool!.query("SELECT refresh_token_id FROM refresh_token_replays WHERE session_id = $1", [sessionId]);
    assert.equal(replay.rowCount, 0);

    const credential = await pool!.query("SELECT revoked_at, revoke_reason FROM user_device_credentials WHERE id = $1", [credentialId]);
    assert.ok(credential.rows[0].revoked_at);
    assert.equal(credential.rows[0].revoke_reason, "password_changed");

    const challenge = await pool!.query("SELECT consumed_at FROM auth_device_challenges WHERE id = $1", [challengeId]);
    assert.ok(challenge.rows[0].consumed_at);

    const presence = await pool!.query("SELECT user_id FROM user_locations WHERE user_id = $1", [id]);
    assert.equal(presence.rowCount, 0);

    const audit = await pool!.query(
      "SELECT count(*)::int AS count FROM audit_logs WHERE actor_user_id = $1 AND action = 'auth.password.changed'",
      [id],
    );
    assert.equal(Number(audit.rows[0].count), 1);
  });
});

test("password change uses the same three-attempt account lockout", { skip: !lockout }, async () => {
  await withUser(async (id) => {
    assert.equal((await lockout!.changePassword(id, "wrong", "new-secure-password-2026")).status, "invalid_current_password");
    assert.equal((await lockout!.changePassword(id, "wrong", "new-secure-password-2026")).status, "invalid_current_password");
    const result = await lockout!.changePassword(id, "wrong", "new-secure-password-2026");
    assert.equal(result.status, "locked");
  });
});

test("password change rejects reusing the current password", { skip: !lockout }, async () => {
  await withUser(async (id) => {
    const result = await lockout!.changePassword(id, "correct-password", "correct-password");
    assert.deepEqual(result, { status: "password_unchanged" });
  });
});


