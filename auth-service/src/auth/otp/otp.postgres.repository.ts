import { randomUUID } from "node:crypto";
import { OnModuleDestroy } from "@nestjs/common";
import { Pool } from "pg";
import {
  CreateOtpChallenge,
  OtpChallenge,
  OtpChallengeRepository,
} from "./otp.types";

type DbChallenge = {
  id: string;
  phone_hash: string;
  code_hash: string;
  expires_at: Date;
  attempts: number;
  consumed_at: Date | null;
  invalidated_at: Date | null;
};

function mapRow(row: DbChallenge): OtpChallenge {
  return {
    id: row.id,
    phoneHash: row.phone_hash,
    codeHash: row.code_hash,
    expiresAt: row.expires_at,
    attempts: Number(row.attempts),
    consumedAt: row.consumed_at,
    invalidatedAt: row.invalidated_at,
  };
}

export class PostgresOtpChallengeRepository implements OtpChallengeRepository, OnModuleDestroy {
  constructor(private readonly pool: Pool) {}

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async reserveRateLimit(
    scope: "request_phone" | "request_ip" | "verify_phone" | "verify_ip",
    keyHash: string,
    windowSeconds: number,
    maxRequests: number,
  ): Promise<boolean> {
    const result = await this.pool.query<{ request_count: number }>(
      `INSERT INTO otp_rate_limits (scope, key_hash, window_started_at, request_count)
       VALUES ($1, $2, now(), 1)
       ON CONFLICT (scope, key_hash) DO UPDATE SET
         window_started_at = CASE
           WHEN otp_rate_limits.window_started_at <= now() - ($3::int * interval '1 second')
           THEN now() ELSE otp_rate_limits.window_started_at END,
         request_count = CASE
           WHEN otp_rate_limits.window_started_at <= now() - ($3::int * interval '1 second')
           THEN 1 ELSE otp_rate_limits.request_count + 1 END
       RETURNING request_count`,
      [scope, keyHash, windowSeconds],
    );
    return Number(result.rows[0].request_count) <= maxRequests;
  }

  async create(input: CreateOtpChallenge): Promise<OtpChallenge> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // Serialize requests for a phone number so concurrent resends cannot bypass cooldown.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [input.phoneHash]);
      await client.query(
        `UPDATE otp_challenges
         SET invalidated_at = now()
         WHERE phone_hash = $1 AND consumed_at IS NULL
           AND invalidated_at IS NULL AND expires_at <= now()`,
        [input.phoneHash],
      );
      const recent = await client.query(
        `SELECT id FROM otp_challenges
         WHERE phone_hash = $1 AND created_at > now() - ($2::int * interval '1 second')
         ORDER BY created_at DESC LIMIT 1`,
        [input.phoneHash, input.resendCooldownSeconds],
      );
      if (recent.rowCount) {
        const error = new Error("OTP resend cooldown is active");
        error.name = "OtpCooldownError";
        throw error;
      }
      const id = randomUUID();
      const inserted = await client.query<DbChallenge>(
        `INSERT INTO otp_challenges (id, phone_hash, code_hash, expires_at)
         VALUES ($1, $2, $3, $4)
         RETURNING id, phone_hash, code_hash, expires_at, attempts, consumed_at, invalidated_at`,
        [id, input.phoneHash, input.codeHash, input.expiresAt],
      );
      await client.query("COMMIT");
      return mapRow(inserted.rows[0]);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async findActive(phoneHash: string): Promise<OtpChallenge | null> {
    const result = await this.pool.query<DbChallenge>(
      `SELECT id, phone_hash, code_hash, expires_at, attempts, consumed_at, invalidated_at
       FROM otp_challenges
       WHERE phone_hash = $1 AND consumed_at IS NULL AND invalidated_at IS NULL
         AND expires_at > now() AND attempts < $2
       ORDER BY created_at DESC LIMIT 1`,
      [phoneHash, Number(process.env.OTP_MAX_ATTEMPTS ?? 5)],
    );
    return result.rowCount ? mapRow(result.rows[0]) : null;
  }

  async incrementAttempts(id: string, maxAttempts: number): Promise<number | null> {
    const result = await this.pool.query<{ attempts: number }>(
      `UPDATE otp_challenges SET attempts = attempts + 1,
         invalidated_at = CASE WHEN attempts + 1 >= $2 THEN now() ELSE invalidated_at END
       WHERE id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL
         AND expires_at > now() AND attempts < $2
       RETURNING attempts`,
      [id, maxAttempts],
    );
    return result.rowCount ? Number(result.rows[0].attempts) : null;
  }

  async consume(id: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE otp_challenges SET consumed_at = now()
       WHERE id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL
         AND expires_at > now() AND attempts < $2`,
      [id, Number(process.env.OTP_MAX_ATTEMPTS ?? 5)],
    );
    return result.rowCount === 1;
  }

  async consumeAndCreateOnboardingGrant(
    challengeId: string,
    tokenHash: string,
    expiresAt: Date,
  ): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const consumed = await client.query<{ phone_hash: string }>(
        `UPDATE otp_challenges SET consumed_at = now()
         WHERE id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL
           AND expires_at > now() AND attempts < $2
         RETURNING phone_hash`,
        [challengeId, Number(process.env.OTP_MAX_ATTEMPTS ?? 5)],
      );
      if (consumed.rowCount !== 1) {
        await client.query("ROLLBACK");
        return false;
      }
      await client.query(
        `INSERT INTO otp_onboarding_grants (phone_hash, token_hash, expires_at)
         VALUES ($1, $2, $3)`,
        [consumed.rows[0].phone_hash, tokenHash, expiresAt],
      );
      await client.query("COMMIT");
      return true;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async consumeOnboardingGrant(tokenHash: string): Promise<string | null> {
    const result = await this.pool.query<{ phone_hash: string }>(
      `UPDATE otp_onboarding_grants SET consumed_at = now()
       WHERE token_hash = $1 AND consumed_at IS NULL AND expires_at > now()
       RETURNING phone_hash`,
      [tokenHash],
    );
    return result.rowCount === 1 ? result.rows[0].phone_hash : null;
  }

  async invalidate(id: string): Promise<void> {
    await this.pool.query(
      "UPDATE otp_challenges SET invalidated_at = now() WHERE id = $1 AND consumed_at IS NULL",
      [id],
    );
  }
}
