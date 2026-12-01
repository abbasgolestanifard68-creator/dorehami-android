import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { ConfigService } from "@nestjs/config";
import { DatabaseService } from "../src/modules/database/database.service";
import { AuthService } from "../src/modules/auth/auth.service";
import { PasswordHasherService } from "../src/modules/auth/password-hasher.service";
import { PasswordLockoutService } from "../src/modules/auth/password-lockout.service";
import { SessionService } from "../src/modules/auth/session.service";
import { DeviceCredentialService } from "../src/modules/auth/device-credential.service";

const databaseUrl = process.env.DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 5 }) : null;
const database = databaseUrl
  ? new DatabaseService({ get: (key: string) => key === "DATABASE_URL" ? databaseUrl : undefined } as ConfigService)
  : null;
const hasher = new PasswordHasherService();
const auth = database
  ? new AuthService(database, new PasswordLockoutService(database, hasher), new SessionService(database), hasher, new DeviceCredentialService(database))
  : null;

after(async () => {
  await pool?.end();
  await database?.onModuleDestroy();
});

async function withUser(work: (userId: string) => Promise<void>): Promise<void> {
  assert.ok(pool);
  const userId = randomUUID();
  const phone = "+989" + String(Math.floor(Math.random() * 1_000_000_000)).padStart(9, "0");
  await pool.query(
    "INSERT INTO users (id, phone_e164, phone_verified_at, age_verified_at, age_policy_version) VALUES ($1, $2, now(), now(), 'test-v1')",
    [userId, phone],
  );
  try {
    await work(userId);
  } finally {
    await pool.query("DELETE FROM users WHERE id = $1", [userId]);
  }
}

async function grant(userId: string, installationId: string): Promise<string> {
  assert.ok(pool);
  const token = randomBytes(32).toString("base64url");
  const digest = createHash("sha256").update(token, "utf8").digest("hex");
  await pool.query(
    "INSERT INTO auth_onboarding_grants (user_id, installation_id, token_hash, expires_at) VALUES ($1, $2, $3, now() + interval '10 minutes')",
    [userId, installationId, digest],
  );
  return token;
}

test("password setup consumes a valid onboarding grant once and stores only an Argon2id hash", { skip: !auth }, async () => {
  await withUser(async (userId) => {
    const installationId = "installation-123456789";
    const onboardingToken = await grant(userId, installationId);
    const input = {
      onboardingToken,
      password: "a-strong-password-2026",
      passwordConfirmation: "a-strong-password-2026",
      installationId,
    };
    assert.deepEqual(await auth!.setPassword(input), { status: "password_set" });
    const row = await pool!.query("SELECT password_hash FROM users WHERE id = $1", [userId]);
    assert.ok(row.rows[0].password_hash);
    assert.equal(row.rows[0].password_hash.includes(input.password), false);
    assert.equal(await hasher.verify(row.rows[0].password_hash, input.password), true);
    assert.deepEqual(await auth!.setPassword(input), { status: "invalid_onboarding_grant" });
  });
});

test("password setup grant is bound to the installation that completed phone verification", { skip: !auth }, async () => {
  await withUser(async (userId) => {
    const onboardingToken = await grant(userId, "installation-123456789");
    const wrongDevice = await auth!.setPassword({
      onboardingToken,
      password: "a-strong-password-2026",
      passwordConfirmation: "a-strong-password-2026",
      installationId: "installation-987654321",
    });
    assert.deepEqual(wrongDevice, { status: "invalid_onboarding_grant" });
    const rightDevice = await auth!.setPassword({
      onboardingToken,
      password: "a-strong-password-2026",
      passwordConfirmation: "a-strong-password-2026",
      installationId: "installation-123456789",
    });
    assert.deepEqual(rightDevice, { status: "password_set" });
  });
});

test("expired password setup grants fail closed", { skip: !auth }, async () => {
  await withUser(async (userId) => {
    const onboardingToken = await grant(userId, "installation-123456789");
    const digest = createHash("sha256").update(onboardingToken, "utf8").digest("hex");
    await pool!.query("UPDATE auth_onboarding_grants SET created_at = now() - interval '2 seconds', expires_at = now() - interval '1 second' WHERE token_hash = $1", [digest]);
    const result = await auth!.setPassword({
      onboardingToken,
      password: "a-strong-password-2026",
      passwordConfirmation: "a-strong-password-2026",
      installationId: "installation-123456789",
    });
    assert.deepEqual(result, { status: "invalid_onboarding_grant" });
  });
});
