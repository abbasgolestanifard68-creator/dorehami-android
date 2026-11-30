import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import {
  CreateOtpChallenge,
  OtpChallenge,
  OtpChallengeRepository,
} from "./otp.types";

type DbChallenge = {
  id: string;
  phone_e164: string;
  code_hash: string;
  expires_at: Date;
  attempts: number;
  consumed_at: Date | null;
  invalidated_at: Date | null;
};

function mapRow(row: DbChallenge): OtpChallenge {
  return {
    id: row.id,
    phoneE164: row.phone_e164,
    codeHash: row.code_hash,
    expiresAt: row.expires_at,
    attempts: Number(row.attempts),
    consumedAt: row.consumed_at,
    invalidatedAt: row.invalidated_at,
  };
}

export class PostgresOtpChallengeRepository implements OtpChallengeRepository {
  constructor(private readonly pool: Pool) {}

  async create(input: CreateOtpChallenge): Promise<OtpChallenge> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // Serialize requests for a phone number so concurrent resends cannot bypass cooldown.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [input.phoneE164]);
      await client.query(
        `UPDATE otp_challenges
         SET invalidated_at = now()
         WHERE phone_e164 = $1 AND consumed_at IS NULL
           AND invalidated_at IS NULL AND expires_at <= now()`,
        [input.phoneE164],
      );
      const recent = await client.query(
        `SELECT id FROM otp_challenges
         WHERE phone_e164 = $1 AND created_at > now() - ($2 * interval '1 second')
         ORDER BY created_at DESC LIMIT 1`,
        [input.phoneE164, input.resendCooldownSeconds],
      );
      if (recent.rowCount) {
        const error = new Error("OTP resend cooldown is active");
        error.name = "OtpCooldownError";
        throw error;
      }
      const id = randomUUID();
      const inserted = await client.query<DbChallenge>(
        `INSERT INTO otp_challenges (id, phone_e164, code_hash, expires_at)
         VALUES ($1, $2, $3, $4)
         RETURNING id, phone_e164, code_hash, expires_at, attempts, consumed_at, invalidated_at`,
        [id, input.phoneE164, input.codeHash, input.expiresAt],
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

  async findActive(phoneE164: string): Promise<OtpChallenge | null> {
    const result = await this.pool.query<DbChallenge>(
      `SELECT id, phone_e164, code_hash, expires_at, attempts, consumed_at, invalidated_at
       FROM otp_challenges
       WHERE phone_e164 = $1 AND consumed_at IS NULL AND invalidated_at IS NULL
         AND expires_at > now() AND attempts < $2
       ORDER BY created_at DESC LIMIT 1`,
      [phoneE164, Number(process.env.OTP_MAX_ATTEMPTS ?? 5)],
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

  async invalidate(id: string): Promise<void> {
    await this.pool.query(
      "UPDATE otp_challenges SET invalidated_at = now() WHERE id = $1 AND consumed_at IS NULL",
      [id],
    );
  }
}
