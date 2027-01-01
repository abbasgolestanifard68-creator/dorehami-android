import { Injectable } from "@nestjs/common";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { DatabaseService } from "../database/database.service";
import { decryptRefreshReplay, encryptRefreshReplay } from "./refresh-replay-crypto";

const ACCESS_TTL_MINUTES = 15;
const REFRESH_TTL_DAYS = 30;

type SessionTokens = {
  status: "created" | "rotated";
  sessionId: string;
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
};

export type CreateSessionResult =
  | SessionTokens
  | { status: "account_unavailable" | "phone_or_age_unverified" | "session_active" | "invalid_device_credential" }
  | { status: "account_locked"; lockedUntil: Date };

export type RefreshSessionResult =
  | SessionTokens
  | { status: "invalid_refresh_token" | "refresh_expired" | "refresh_reuse_detected" | "refresh_replay_unavailable" };

function newToken(): string {
  return randomBytes(32).toString("base64url");
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

@Injectable()
export class SessionService {
  constructor(private readonly database: DatabaseService) {}

  async create(
    userId: string,
    installationId: string,
    ipAddress: string | null = null,
    userAgent: string | null = null,
    authMethod: "password" | "device_signature" | "recovery" = "password",
    deviceCredentialId: string | null = null,
  ): Promise<CreateSessionResult> {
    const accessToken = newToken();
    const refreshToken = newToken();
    const accessHash = tokenHash(accessToken);
    const refreshHash = tokenHash(refreshToken);
    const familyId = randomUUID();

    return this.database.transaction(async (client) => {
      const userResult = await client.query<{ id: string; age_verified_at: Date | null }>(
        "SELECT id, age_verified_at FROM users WHERE id = $1 AND status = 'active' FOR UPDATE",
        [userId],
      );
      const user = userResult.rows[0];
      if (!user) return { status: "account_unavailable" };
      if (!user.age_verified_at) return { status: "phone_or_age_unverified" };

      // Revalidate and lock the credential in the same transaction that
      // creates the session. This closes the race where a key is revoked
      // after proof verification but before session issuance.
      if (authMethod === "device_signature") {
        const credential = await client.query(
          "SELECT id FROM user_device_credentials WHERE id = $1 AND user_id = $2 AND installation_id = $3 AND algorithm = 'ES256' AND revoked_at IS NULL FOR UPDATE",
          [deviceCredentialId, userId, installationId],
        );
        if (!credential.rowCount) return { status: "invalid_device_credential" };
      }

      // Device-signature authentication must obey the same persistent account
      // lock as password authentication. The user row is already locked, which
      // serializes this check with PasswordLockoutService.verifyAttempt().
      const loginState = await client.query<{ locked_until: Date | null; is_locked: boolean }>(
        "SELECT locked_until, (locked_until > now()) AS is_locked FROM auth_login_state WHERE user_id = $1 FOR UPDATE",
        [userId],
      );
      const lock = loginState.rows[0];
      if (lock?.is_locked && lock.locked_until) {
        if (authMethod === "device_signature") {
          await client.query(
            "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata) VALUES ($1::uuid, 'auth.device.login_blocked_by_account_lock', 'user', $2::text, jsonb_build_object('locked_until', $3::text))",
            [userId, userId, lock.locked_until.toISOString()],
          );
        }
        return { status: "account_locked", lockedUntil: lock.locked_until };
      }

      const existing = await client.query<{ id: string; expires_at: Date; is_active: boolean }>(
        "SELECT id, expires_at, (expires_at > now()) AS is_active FROM sessions WHERE user_id = $1 AND revoked_at IS NULL FOR UPDATE",
        [userId],
      );
      const current = existing.rows[0];
      if (current && current.is_active) {
        return { status: "session_active" };
      }
      if (current) {
        await client.query(
          "UPDATE sessions SET revoked_at = now(), revoke_reason = 'expired' WHERE id = $1 AND revoked_at IS NULL",
          [current.id],
        );
        await client.query(
          "UPDATE refresh_tokens SET revoked_at = now() WHERE session_id = $1 AND revoked_at IS NULL",
          [current.id],
        );
      }

      const sessionResult = await client.query<{ id: string; access_expires_at: Date; expires_at: Date }>(
        "INSERT INTO sessions (user_id, installation_id, refresh_token_hash, access_token_hash, access_expires_at, ip_address, user_agent, expires_at, auth_method, device_credential_id) VALUES ($1, $2, $3, $4, now() + ($5::int * interval '1 minute'), $6, $7, now() + ($8::int * interval '1 day'), $9, $10) RETURNING id, access_expires_at, expires_at",
        [userId, installationId, refreshHash, accessHash, ACCESS_TTL_MINUTES, ipAddress, userAgent, REFRESH_TTL_DAYS, authMethod, deviceCredentialId],
      );
      const session = sessionResult.rows[0];
      await client.query(
        "INSERT INTO refresh_tokens (session_id, family_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)",
        [session.id, familyId, refreshHash, session.expires_at],
      );
      await client.query(
        "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id) VALUES ($1, 'auth.session.created', 'session', $2)",
        [userId, session.id],
      );
      // Any successful server-authenticated sign-in clears prior consecutive
      // password failures, including a successful device-signature sign-in.
      await client.query(
        "UPDATE auth_login_state SET consecutive_password_failures = 0, locked_until = NULL, last_failed_at = NULL, updated_at = now() WHERE user_id = $1",
        [userId],
      );
      return {
        status: "created",
        sessionId: session.id,
        accessToken,
        refreshToken,
        accessExpiresAt: session.access_expires_at,
        refreshExpiresAt: session.expires_at,
      };
    });
  }

  async refresh(
    presentedRefreshToken: string,
    ipAddress: string | null = null,
    userAgent: string | null = null,
    idempotencyKey?: string,
  ): Promise<RefreshSessionResult> {
    if (!presentedRefreshToken) return { status: "invalid_refresh_token" };
    const presentedHash = tokenHash(presentedRefreshToken);
    const lookup = await this.database.transaction(async (client) => {
      const result = await client.query<{ user_id: string }>(
        "SELECT s.user_id FROM refresh_tokens rt JOIN sessions s ON s.id = rt.session_id WHERE rt.token_hash = $1",
        [presentedHash],
      );
      return result.rows[0]?.user_id ?? null;
    });
    if (!lookup) return { status: "invalid_refresh_token" };

    const accessToken = newToken();
    const refreshToken = newToken();
    const accessHash = tokenHash(accessToken);
    const refreshHash = tokenHash(refreshToken);

    return this.database.transaction(async (client) => {
      // Keep the global auth lock order: user -> refresh token -> session.
      const user = await client.query("SELECT id FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL FOR UPDATE", [lookup]);
      if (!user.rowCount) return { status: "invalid_refresh_token" };

      const tokenResult = await client.query<{
        id: string;
        session_id: string;
        family_id: string;
        expires_at: Date;
        revoked_at: Date | null;
        replaced_by: string | null;
        user_id: string;
        session_expires_at: Date;
        session_revoked_at: Date | null;
        token_is_valid: boolean;
        session_is_valid: boolean;
        ip_address: string | null;
      }>(
        "SELECT rt.id, rt.session_id, rt.family_id, rt.expires_at, rt.revoked_at, rt.replaced_by, s.user_id, s.ip_address, s.expires_at AS session_expires_at, s.revoked_at AS session_revoked_at, (rt.expires_at > now()) AS token_is_valid, (s.expires_at > now()) AS session_is_valid FROM refresh_tokens rt JOIN sessions s ON s.id = rt.session_id WHERE rt.token_hash = $1 FOR UPDATE OF rt, s",
        [presentedHash],
      );
      const token = tokenResult.rows[0];
      if (!token) return { status: "invalid_refresh_token" };

      // A session remains bound to the IP recorded at login until logout.
      // Never overwrite the original address during refresh.
      if (token.ip_address !== ipAddress) {
        return { status: "invalid_refresh_token" };
      }

      // A replay must never resurrect a session that Logout or expiry has revoked.
      if (token.session_revoked_at) return { status: "invalid_refresh_token" };
      if (!token.session_is_valid) {
        await client.query("UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, now()) WHERE family_id = $1", [token.family_id]);
        await client.query("UPDATE sessions SET revoked_at = now(), revoke_reason = 'expired' WHERE id = $1 AND revoked_at IS NULL", [token.session_id]);
        return { status: "refresh_expired" };
      }

      if (token.replaced_by) {
        if (idempotencyKey) {
          const replayResult = await client.query<{
            idempotency_key_hash: string;
            nonce: Buffer;
            ciphertext: Buffer;
            auth_tag: Buffer;
            replay_is_valid: boolean;
          }>(
            "SELECT idempotency_key_hash, nonce, ciphertext, auth_tag, (expires_at > now()) AS replay_is_valid FROM refresh_token_replays WHERE refresh_token_id = $1 FOR UPDATE",
            [token.id],
          );
          const replay = replayResult.rows[0];
          if (replay && replay.idempotency_key_hash === tokenHash(idempotencyKey) && replay.replay_is_valid) {
            try {
              const decoded = JSON.parse(decryptRefreshReplay({
                nonce: replay.nonce,
                ciphertext: replay.ciphertext,
                authTag: replay.auth_tag,
              }, presentedRefreshToken, idempotencyKey)) as {
                accessToken?: unknown;
                refreshToken?: unknown;
                accessExpiresAt?: unknown;
                refreshExpiresAt?: unknown;
              };
              if (
                typeof decoded.accessToken !== "string" ||
                typeof decoded.refreshToken !== "string" ||
                typeof decoded.accessExpiresAt !== "string" ||
                typeof decoded.refreshExpiresAt !== "string" ||
                !Number.isFinite(Date.parse(decoded.accessExpiresAt)) ||
                !Number.isFinite(Date.parse(decoded.refreshExpiresAt))
              ) return { status: "refresh_replay_unavailable" };
              return {
                status: "rotated",
                sessionId: token.session_id,
                accessToken: decoded.accessToken,
                refreshToken: decoded.refreshToken,
                accessExpiresAt: new Date(decoded.accessExpiresAt),
                refreshExpiresAt: new Date(decoded.refreshExpiresAt),
              };
            } catch {
              // Corrupt replay data must preserve the session, not trigger token-reuse revocation.
              return { status: "refresh_replay_unavailable" };
            }
          }
        }

        await client.query("UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, now()) WHERE family_id = $1", [token.family_id]);
        await client.query("UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()), revoke_reason = 'refresh_reuse' WHERE id = $1", [token.session_id]);
        await client.query(
          "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata) VALUES ($1, 'auth.refresh.reuse_detected', 'session', $2, jsonb_build_object('family_id', $3::text))",
          [lookup, token.session_id, token.family_id],
        );
        return { status: "refresh_reuse_detected" };
      }
      if (token.revoked_at) return { status: "invalid_refresh_token" };
      if (!token.token_is_valid) {
        await client.query("UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, now()) WHERE family_id = $1", [token.family_id]);
        await client.query("UPDATE sessions SET revoked_at = now(), revoke_reason = 'expired' WHERE id = $1 AND revoked_at IS NULL", [token.session_id]);
        return { status: "refresh_expired" };
      }

      const nextToken = await client.query<{ id: string; expires_at: Date }>(
        "INSERT INTO refresh_tokens (session_id, family_id, token_hash, expires_at) VALUES ($1, $2, $3, now() + ($4::int * interval '1 day')) RETURNING id, expires_at",
        [token.session_id, token.family_id, refreshHash, REFRESH_TTL_DAYS],
      );
      await client.query(
        "UPDATE refresh_tokens SET revoked_at = now(), replaced_by = $2 WHERE id = $1",
        [token.id, nextToken.rows[0].id],
      );
      const session = await client.query<{ access_expires_at: Date; expires_at: Date }>(
        "UPDATE sessions SET refresh_token_hash = $2, access_token_hash = $3, access_expires_at = now() + ($4::int * interval '1 minute'), expires_at = $5, last_seen_at = now(), ip_address = COALESCE($6, ip_address), user_agent = COALESCE($7, user_agent) WHERE id = $1 RETURNING access_expires_at, expires_at",
        [token.session_id, refreshHash, accessHash, ACCESS_TTL_MINUTES, nextToken.rows[0].expires_at, ipAddress, userAgent],
      );
      await client.query(
        "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id) VALUES ($1, 'auth.refresh.rotated', 'session', $2)",
        [lookup, token.session_id],
      );
      const rotated: SessionTokens = {
        status: "rotated",
        sessionId: token.session_id,
        accessToken,
        refreshToken,
        accessExpiresAt: session.rows[0].access_expires_at,
        refreshExpiresAt: session.rows[0].expires_at,
      };
      if (idempotencyKey) {
        const encrypted = encryptRefreshReplay(JSON.stringify({
          accessToken: rotated.accessToken,
          refreshToken: rotated.refreshToken,
          accessExpiresAt: rotated.accessExpiresAt.toISOString(),
          refreshExpiresAt: rotated.refreshExpiresAt.toISOString(),
        }), presentedRefreshToken, idempotencyKey);
        await client.query(
          "INSERT INTO refresh_token_replays (refresh_token_id, session_id, idempotency_key_hash, nonce, ciphertext, auth_tag, expires_at) VALUES ($1, $2, $3, $4, $5, $6, now() + interval '5 minutes')",
          [token.id, token.session_id, tokenHash(idempotencyKey), encrypted.nonce, encrypted.ciphertext, encrypted.authTag],
        );
      }
      return rotated;
    });
  }

  async authenticate(accessToken: string, ipAddress: string | null = null): Promise<{ userId: string; sessionId: string } | null> {
    if (!accessToken) return null;
    const accessHash = tokenHash(accessToken);
    return this.database.transaction(async (client) => {
      const result = await client.query<{ user_id: string; session_id: string }>(
        "SELECT s.user_id, s.id AS session_id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.access_token_hash = $1 AND s.ip_address IS NOT DISTINCT FROM $2 AND s.access_expires_at > now() AND s.expires_at > now() AND s.revoked_at IS NULL AND u.status = 'active' AND u.age_verified_at IS NOT NULL",
        [accessHash, ipAddress],
      );
      const row = result.rows[0];
      return row ? { userId: row.user_id, sessionId: row.session_id } : null;
    });
  }

  /**
   * Stories-specific session authentication. Account eligibility is intentionally
   * enforced by StoriesService so the endpoint can return 403 ACCOUNT_NOT_ELIGIBLE
   * instead of collapsing an ineligible account into an unauthenticated response.
   */
  async authenticateForStories(accessToken: string): Promise<{ userId: string; sessionId: string } | null> {
    if (!accessToken) return null;
    const accessHash = tokenHash(accessToken);
    return this.database.transaction(async (client) => {
      const result = await client.query<{ user_id: string; session_id: string }>(
        "SELECT s.user_id, s.id AS session_id FROM sessions s WHERE s.access_token_hash = $1 AND s.access_expires_at > now() AND s.expires_at > now() AND s.revoked_at IS NULL",
        [accessHash],
      );
      const row = result.rows[0];
      return row ? { userId: row.user_id, sessionId: row.session_id } : null;
    });
  }

  async logout(userId: string, sessionId: string): Promise<{ revoked: boolean }> {
    return this.database.transaction(async (client) => {
      const user = await client.query("SELECT id FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL FOR UPDATE", [userId]);
      if (!user.rowCount) return { revoked: false };
      const result = await client.query(
        "UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()), revoke_reason = 'logout' WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL RETURNING id",
        [sessionId, userId],
      );
      if (!result.rowCount) return { revoked: false };
      await client.query("UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, now()) WHERE session_id = $1", [sessionId]);
      // Logging out immediately removes the user's ephemeral map presence.
      await client.query("DELETE FROM user_locations WHERE user_id = $1", [userId]);
      await client.query(
        "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id) VALUES ($1, 'auth.session.revoked', 'session', $2)",
        [userId, sessionId],
      );
      return { revoked: true };
    });
  }
}
