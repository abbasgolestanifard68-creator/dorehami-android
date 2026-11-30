import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { Pool } from "pg";
import { PostgresOtpChallengeRepository } from "../src/auth/otp/otp.postgres.repository";

const databaseUrl = process.env.DATABASE_URL;

test("PostgreSQL challenge persistence, cooldown, attempts and single-use consumption", {
  skip: !databaseUrl,
}, async () => {
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const challengeMigration = await readFile("database/migrations/001_create_otp_challenges.sql", "utf8");
    const rateLimitMigration = await readFile("database/migrations/002_create_otp_rate_limits.sql", "utf8");
    const onboardingMigration = await readFile("database/migrations/003_create_otp_onboarding_grants.sql", "utf8");
    await pool.query(challengeMigration);
    await pool.query(rateLimitMigration);
    await pool.query(onboardingMigration);
    const repository = new PostgresOtpChallengeRepository(pool);
    const phoneHash = randomBytes(32).toString("hex");
    const challenge = await repository.create({
      phoneHash,
      codeHash: "a".repeat(64),
      expiresAt: new Date(Date.now() + 300_000),
      resendCooldownSeconds: 60,
    });
    assert.equal((await repository.findActive(phoneHash))?.id, challenge.id);
    await assert.rejects(() => repository.create({
      phoneHash,
      codeHash: "b".repeat(64),
      expiresAt: new Date(Date.now() + 300_000),
      resendCooldownSeconds: 60,
    }), /cooldown/i);
    assert.equal(await repository.incrementAttempts(challenge.id, 5), 1);
    assert.equal(await repository.consume(challenge.id), true);
    assert.equal(await repository.consume(challenge.id), false);
    assert.equal(await repository.findActive(phoneHash), null);
    const rateKey = randomBytes(32).toString("hex");
    assert.equal(await repository.reserveRateLimit("verify_ip", rateKey, 900, 2), true);
    assert.equal(await repository.reserveRateLimit("verify_ip", rateKey, 900, 2), true);
    assert.equal(await repository.reserveRateLimit("verify_ip", rateKey, 900, 2), false);

    const concurrentPhoneHash = randomBytes(32).toString("hex");
    const concurrentCreates = await Promise.allSettled([
      repository.create({ phoneHash: concurrentPhoneHash, codeHash: "f".repeat(64), expiresAt: new Date(Date.now() + 300_000), resendCooldownSeconds: 60 }),
      repository.create({ phoneHash: concurrentPhoneHash, codeHash: "0".repeat(64), expiresAt: new Date(Date.now() + 300_000), resendCooldownSeconds: 60 }),
    ]);
    assert.equal(concurrentCreates.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(concurrentCreates.filter((result) => result.status === "rejected").length, 1);

    const grantPhoneHash = randomBytes(32).toString("hex");
    const grantChallenge = await repository.create({
      phoneHash: grantPhoneHash,
      codeHash: "2".repeat(64),
      expiresAt: new Date(Date.now() + 300_000),
      resendCooldownSeconds: 60,
    });
    const onboardingTokenHash = randomBytes(32).toString("hex");
    assert.equal(await repository.consumeAndCreateOnboardingGrant(
      grantChallenge.id, onboardingTokenHash, new Date(Date.now() + 600_000),
    ), true);
    assert.equal(await repository.consumeOnboardingGrant(onboardingTokenHash), grantPhoneHash);
    assert.equal(await repository.consumeOnboardingGrant(onboardingTokenHash), null);
  } finally {
    await pool.end();
  }
});
