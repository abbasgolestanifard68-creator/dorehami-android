import { Injectable } from "@nestjs/common";
import { DatabaseService } from "../database/database.service";
import { PasswordHasherService } from "./password-hasher.service";

export type PasswordAttemptResult =
  | { status: "invalid_credentials"; attemptsRemaining: number }
  | { status: "locked"; lockedUntil: Date }
  | { status: "password_verified" }
  | { status: "password_not_set" }
  | { status: "account_unavailable" };

@Injectable()
export class PasswordLockoutService {
  constructor(
    private readonly database: DatabaseService,
    private readonly passwordHasher: PasswordHasherService,
  ) {}

  /**
   * Serializes password attempts per account using a user-row lock.
   * Password verification uses the server-side Argon2id hasher; no client-supplied verifier is accepted.
   * This method verifies the password and updates lock state only. It does NOT issue a session.
   */
  async verifyAttempt(
    userId: string,
    candidatePassword: string,
  ): Promise<PasswordAttemptResult> {
    return this.database.transaction(async (client) => {
      // Lock order is always user row first, then auth_login_state.
      const userResult = await client.query<{ id: string; password_hash: string | null }>(
        "SELECT id, password_hash FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL FOR UPDATE",
        [userId],
      );
      const user = userResult.rows[0];
      if (!user) return { status: "account_unavailable" };

      await client.query(
        "INSERT INTO auth_login_state (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
        [userId],
      );
      const stateResult = await client.query<{ consecutive_password_failures: number; locked_until: Date | null; is_locked: boolean }>(
        "SELECT consecutive_password_failures, locked_until, (locked_until > now()) AS is_locked FROM auth_login_state WHERE user_id = $1 FOR UPDATE",
        [userId],
      );
      const state = stateResult.rows[0];
      if (state.is_locked && state.locked_until) {
        return { status: "locked", lockedUntil: state.locked_until };
      }

      // Existing accounts may not have completed password setup yet.
      if (!user.password_hash) return { status: "password_not_set" };

      const valid = await this.passwordHasher.verify(user.password_hash, candidatePassword);
      if (valid) {
        await client.query(
          "UPDATE auth_login_state SET consecutive_password_failures = 0, locked_until = NULL, last_failed_at = NULL, updated_at = now() WHERE user_id = $1",
          [userId],
        );
        await client.query(
          "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id) VALUES ($1::uuid, 'auth.password.verified', 'user', $1::text)",
          [userId],
        );
        return { status: "password_verified" };
      }

      const nextFailures = state.locked_until ? 1 : state.consecutive_password_failures + 1;
      if (nextFailures >= 3) {
        const lockResult = await client.query<{ locked_until: Date }>(
          "UPDATE auth_login_state SET consecutive_password_failures = 0, locked_until = now() + interval '5 hours', last_failed_at = now(), updated_at = now() WHERE user_id = $1 RETURNING locked_until",
          [userId],
        );
        await client.query(
          "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata) VALUES ($1::uuid, 'auth.password.locked', 'user', $1::text, jsonb_build_object('duration_seconds', 18000, 'threshold', 3))",
          [userId],
        );
        return { status: "locked", lockedUntil: lockResult.rows[0].locked_until };
      }

      await client.query(
        "UPDATE auth_login_state SET consecutive_password_failures = $2, locked_until = NULL, last_failed_at = now(), updated_at = now() WHERE user_id = $1",
        [userId, nextFailures],
      );
      await client.query(
        "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata) VALUES ($1::uuid, 'auth.password.failed', 'user', $1::text, jsonb_build_object('consecutive_failures', $2::int))",
        [userId, nextFailures],
      );
      return { status: "invalid_credentials", attemptsRemaining: 3 - nextFailures };
    });
  }
  /**
   * Changes a password only after verifying the current password under the
   * same per-user lock used by login attempts. On success every session,
   * refresh token, device credential and outstanding device challenge is
   * revoked atomically; the caller must authenticate again.
   */
  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<
    | { status: "password_changed" }
    | { status: "invalid_current_password"; attemptsRemaining: number }
    | { status: "locked"; lockedUntil: Date }
    | { status: "account_unavailable" }
    | { status: "password_not_set" }
    | { status: "password_unchanged" }
  > {
    return this.database.transaction(async (client) => {
      // Preserve the global auth lock order: user -> auth_login_state -> credentials/sessions.
      const userResult = await client.query<{ id: string; password_hash: string | null }>(
        "SELECT id, password_hash FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL FOR UPDATE",
        [userId],
      );
      const user = userResult.rows[0];
      if (!user) return { status: "account_unavailable" };

      await client.query(
        "INSERT INTO auth_login_state (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
        [userId],
      );
      const stateResult = await client.query<{
        consecutive_password_failures: number;
        locked_until: Date | null;
        is_locked: boolean;
      }>(
        "SELECT consecutive_password_failures, locked_until, (locked_until > now()) AS is_locked FROM auth_login_state WHERE user_id = $1 FOR UPDATE",
        [userId],
      );
      const state = stateResult.rows[0];
      if (state.is_locked && state.locked_until) {
        return { status: "locked", lockedUntil: state.locked_until };
      }
      if (!user.password_hash) return { status: "password_not_set" };

      const currentIsValid = await this.passwordHasher.verify(user.password_hash, currentPassword);
      if (!currentIsValid) {
        const nextFailures = state.locked_until ? 1 : state.consecutive_password_failures + 1;
        if (nextFailures >= 3) {
          const locked = await client.query<{ locked_until: Date }>(
            "UPDATE auth_login_state SET consecutive_password_failures = 0, locked_until = now() + interval '5 hours', last_failed_at = now(), updated_at = now() WHERE user_id = $1 RETURNING locked_until",
            [userId],
          );
          await client.query(
            "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata) VALUES ($1::uuid, 'auth.password.change_locked', 'user', $1::text, jsonb_build_object('duration_seconds', 18000, 'threshold', 3))",
            [userId],
          );
          return { status: "locked", lockedUntil: locked.rows[0].locked_until };
        }
        await client.query(
          "UPDATE auth_login_state SET consecutive_password_failures = $2, locked_until = NULL, last_failed_at = now(), updated_at = now() WHERE user_id = $1",
          [userId, nextFailures],
        );
        await client.query(
          "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata) VALUES ($1::uuid, 'auth.password.change_failed', 'user', $1::text, jsonb_build_object('consecutive_failures', $2::int))",
          [userId, nextFailures],
        );
        return { status: "invalid_current_password", attemptsRemaining: 3 - nextFailures };
      }

      if (await this.passwordHasher.verify(user.password_hash, newPassword)) {
        return { status: "password_unchanged" };
      }

      const newHash = await this.passwordHasher.hash(newPassword);
      await client.query(
        "UPDATE users SET password_hash = $2, password_changed_at = now(), updated_at = now() WHERE id = $1",
        [userId, newHash],
      );
      await client.query(
        "UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()), revoke_reason = 'password_changed' WHERE user_id = $1 AND revoked_at IS NULL",
        [userId],
      );
      await client.query(
        "DELETE FROM refresh_token_replays WHERE session_id IN (SELECT id FROM sessions WHERE user_id = $1)",
        [userId],
      );
      await client.query(
        "UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, now()) WHERE session_id IN (SELECT id FROM sessions WHERE user_id = $1)",
        [userId],
      );
      await client.query(
        "UPDATE user_device_credentials SET revoked_at = COALESCE(revoked_at, now()), revoke_reason = 'password_changed' WHERE user_id = $1 AND revoked_at IS NULL",
        [userId],
      );
      await client.query(
        "UPDATE auth_device_challenges SET consumed_at = COALESCE(consumed_at, now()) WHERE user_id = $1 AND consumed_at IS NULL",
        [userId],
      );
      // Password change revokes every authenticated session, so immediately
      // remove ephemeral map presence just as an explicit logout does.
      await client.query("DELETE FROM user_locations WHERE user_id = $1", [userId]);
      await client.query(
        "UPDATE auth_login_state SET consecutive_password_failures = 0, locked_until = NULL, last_failed_at = NULL, updated_at = now() WHERE user_id = $1",
        [userId],
      );
      await client.query(
        "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata) VALUES ($1::uuid, 'auth.password.changed', 'user', $1::text, jsonb_build_object('sessions_revoked', true, 'device_credentials_revoked', true))",
        [userId],
      );
      return { status: "password_changed" };
    });
  }

}
