import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { PostgresOtpChallengeRepository } from "../src/auth/otp/otp.postgres.repository";

const databaseUrl = process.env.DATABASE_URL;

test("PostgreSQL challenge persistence, cooldown, attempts and single-use consumption", {
  skip: !databaseUrl,
}, async () => {
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const migration = await readFile("database/migrations/001_create_otp_challenges.sql", "utf8");
    await pool.query(migration);
    const repository = new PostgresOtpChallengeRepository(pool);
    const phone = "+989" + String(Math.floor(100_000_000 + Math.random() * 900_000_000));
    const challenge = await repository.create({
      phoneE164: phone,
      codeHash: "a".repeat(64),
      expiresAt: new Date(Date.now() + 300_000),
      resendCooldownSeconds: 60,
    });
    assert.equal((await repository.findActive(phone))?.id, challenge.id);
    await assert.rejects(() => repository.create({
      phoneE164: phone,
      codeHash: "b".repeat(64),
      expiresAt: new Date(Date.now() + 300_000),
      resendCooldownSeconds: 60,
    }), /cooldown/i);
    assert.equal(await repository.incrementAttempts(challenge.id, 5), 1);
    assert.equal(await repository.consume(challenge.id), true);
    assert.equal(await repository.consume(challenge.id), false);
    assert.equal(await repository.findActive(phone), null);
  } finally {
    await pool.end();
  }
});
