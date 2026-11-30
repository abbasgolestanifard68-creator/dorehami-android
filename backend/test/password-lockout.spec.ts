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
  const passwordHash = await hasher.hash("correct-password");
  assert.ok(pool);
  const id = randomUUID();
  const phone = "+989" + String(Math.floor(Math.random() * 1_000_000_000)).padStart(9, "0");
  await pool.query(
    "INSERT INTO users (id, phone_e164, phone_verified_at, age_verified_at, age_policy_version, password_hash) VALUES ($1, $2, now(), now(), 'test-v1', $3)",
    [id, phone, passwordHash],
  );
  return id;
}

test("three sequential incorrect passwords lock account for five hours", { skip: !lockout }, async () => {
  const id = await createUser();
  assert.deepEqual(await lockout!.verifyAttempt(id, "wrong"), { status: "invalid_credentials", attemptsRemaining: 2 });
  assert.deepEqual(await lockout!.verifyAttempt(id, "wrong"), { status: "invalid_credentials", attemptsRemaining: 1 });
  const result = await lockout!.verifyAttempt(id, "wrong", verify);
  assert.equal(result.status, "locked");
  if (result.status === "locked") {
    const duration = result.lockedUntil.getTime() - Date.now();
    assert.ok(duration > 4 * 60 * 60 * 1000 && duration <= 5 * 60 * 60 * 1000);
  }
  await pool!.query("DELETE FROM users WHERE id = $1", [id]);
});

test("concurrent wrong passwords cannot lose increments or bypass the threshold", { skip: !lockout }, async () => {
  const id = await createUser();
  const results = await Promise.all(Array.from({ length: 8 }, () => lockout!.verifyAttempt(id, "wrong")));
  assert.equal(results.filter((result) => result.status === "locked").length, 6);
  const state = await pool!.query("SELECT consecutive_password_failures, locked_until FROM auth_login_state WHERE user_id = $1", [id]);
  assert.equal(Number(state.rows[0].consecutive_password_failures), 0);
  assert.ok(state.rows[0].locked_until);
  await pool!.query("DELETE FROM users WHERE id = $1", [id]);
});

test("attempts during lock do not extend the lock expiry", { skip: !lockout }, async () => {
  const id = await createUser();
  await lockout!.verifyAttempt(id, "wrong");
  await lockout!.verifyAttempt(id, "wrong", async () => false);
  await lockout!.verifyAttempt(id, "wrong", async () => false);
  const before = await pool!.query("SELECT locked_until FROM auth_login_state WHERE user_id = $1", [id]);
  const lockedUntil = before.rows[0].locked_until.getTime();
  const result = await lockout!.verifyAttempt(id, "wrong", async () => false);
  assert.equal(result.status, "locked");
  const afterState = await pool!.query("SELECT locked_until FROM auth_login_state WHERE user_id = $1", [id]);
  assert.equal(afterState.rows[0].locked_until.getTime(), lockedUntil);
  await pool!.query("DELETE FROM users WHERE id = $1", [id]);
});

test("successful password verification resets the consecutive failure counter", { skip: !lockout }, async () => {
  const id = await createUser();
  await lockout!.verifyAttempt(id, "wrong", async () => false);
  const result = await lockout!.verifyAttempt(id, "correct-password");
  assert.equal(result.status, "password_verified");
  const state = await pool!.query("SELECT consecutive_password_failures, locked_until FROM auth_login_state WHERE user_id = $1", [id]);
  assert.equal(Number(state.rows[0].consecutive_password_failures), 0);
  assert.equal(state.rows[0].locked_until, null);
  await pool!.query("DELETE FROM users WHERE id = $1", [id]);
});

test("an expired lock starts a fresh failure sequence", { skip: !lockout }, async () => {
  const id = await createUser();
  await lockout!.verifyAttempt(id, "wrong", async () => false);
  await lockout!.verifyAttempt(id, "wrong", async () => false);
  await lockout!.verifyAttempt(id, "wrong", async () => false);
  await pool!.query("UPDATE auth_login_state SET locked_until = now() - interval '1 second' WHERE user_id = $1", [id]);
  const result = await lockout!.verifyAttempt(id, "wrong", async () => false);
  assert.deepEqual(result, { status: "invalid_credentials", attemptsRemaining: 2 });
  await pool!.query("DELETE FROM users WHERE id = $1", [id]);
});
