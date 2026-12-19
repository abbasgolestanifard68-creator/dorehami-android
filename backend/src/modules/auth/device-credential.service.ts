import { Injectable } from "@nestjs/common";
import { createHash, createPublicKey, randomBytes, randomUUID, verify as verifySignature } from "node:crypto";
import { DatabaseService } from "../database/database.service";
import { RegisterDeviceCredentialDto } from "./dto/register-device-credential.dto";
import { VerifyDeviceLoginDto } from "./dto/verify-device-login.dto";

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function verifyWithKey(key: ReturnType<typeof createPublicKey>, challenge: string, signatureBase64: string): boolean {
  try {
    if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") return false;
    return verifySignature(
      "sha256",
      Buffer.from(challenge, "base64url"),
      key,
      Buffer.from(signatureBase64, "base64"),
    );
  } catch {
    return false;
  }
}

export function verifyDeviceProof(publicKeyBase64: string, challenge: string, signatureBase64: string): boolean {
  try {
    const key = createPublicKey({
      key: Buffer.from(publicKeyBase64, "base64"),
      format: "der",
      type: "spki",
    });
    return verifyWithKey(key, challenge, signatureBase64);
  } catch {
    return false;
  }
}

export function verifyDeviceProofPem(publicKeyPem: string, challenge: string, signatureBase64: string): boolean {
  try {
    return verifyWithKey(createPublicKey(publicKeyPem), challenge, signatureBase64);
  } catch {
    return false;
  }
}

@Injectable()
export class DeviceCredentialService {
  constructor(private readonly database: DatabaseService) {}

  async createRegistrationChallenge(userId: string, sessionId: string, installationId: string) {
    const id = randomUUID();
    const challenge = randomBytes(32).toString("base64url");
    const result = await this.database.transaction(async (client) => {
      // Keep the global auth lock order consistent with logout, registration,
      // login and credential revocation: user first, then the session.
      const user = await client.query(
        "SELECT id FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL FOR UPDATE",
        [userId],
      );
      if (!user.rowCount) return false;

      const session = await client.query<{ installation_id: string }>(
        "SELECT installation_id FROM sessions WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND access_expires_at > now() AND expires_at > now() FOR UPDATE",
        [sessionId, userId],
      );
      if (!session.rows[0] || session.rows[0].installation_id !== installationId) return false;
      await client.query(
        "INSERT INTO auth_device_challenges (id, user_id, session_id, installation_id, challenge_hash, purpose, expires_at) VALUES ($1, $2, $3, $4, $5, 'register', now() + interval '5 minutes')",
        [id, userId, sessionId, installationId, sha256(challenge)],
      );
      return true;
    });
    return result ? { challengeId: id, challenge, expiresInSeconds: 300 } : null;
  }

  async register(userId: string, sessionId: string, input: RegisterDeviceCredentialDto) {
    if (!verifyDeviceProof(input.publicKeyBase64, input.challenge, input.signatureBase64)) {
      return { status: "invalid_proof" as const };
    }
    const publicKeyPem = createPublicKey({
      key: Buffer.from(input.publicKeyBase64, "base64"),
      format: "der",
      type: "spki",
    }).export({ type: "spki", format: "pem" }).toString();

    return this.database.transaction(async (client) => {
      const user = await client.query(
        "SELECT id FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL FOR UPDATE",
        [userId],
      );
      if (!user.rowCount) return { status: "invalid_proof" as const };

      // Re-check the session inside the transaction; a valid bearer token at
      // controller entry must not allow registration after concurrent logout.
      const session = await client.query(
        "SELECT id FROM sessions WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND access_expires_at > now() AND expires_at > now() FOR UPDATE",
        [sessionId, userId],
      );
      if (!session.rowCount) return { status: "invalid_proof" as const };

      const challenge = await client.query<{ installation_id: string }>(
        "SELECT installation_id FROM auth_device_challenges WHERE id = $1 AND user_id = $2 AND session_id = $3 AND challenge_hash = $4 AND purpose = 'register' AND consumed_at IS NULL AND expires_at > now() FOR UPDATE",
        [input.challengeId, userId, sessionId, sha256(input.challenge)],
      );
      if (!challenge.rows[0]) return { status: "invalid_proof" as const };

      const consumed = await client.query(
        "UPDATE auth_device_challenges SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL AND expires_at > now()",
        [input.challengeId],
      );
      if (!consumed.rowCount) return { status: "invalid_proof" as const };

      // Re-enrollment must invalidate any outstanding login nonce issued
      // against the previous credential version for this installation.
      await client.query(
        "UPDATE auth_device_challenges SET consumed_at = now() WHERE user_id = $1 AND installation_id = $2 AND purpose = 'device_login' AND consumed_at IS NULL",
        [userId, challenge.rows[0].installation_id],
      );
      await client.query(
        "INSERT INTO user_device_credentials (user_id, installation_id, public_key_pem, algorithm) VALUES ($1, $2, $3, 'ES256') ON CONFLICT (user_id, installation_id) DO UPDATE SET public_key_pem = EXCLUDED.public_key_pem, algorithm = EXCLUDED.algorithm, created_at = now(), last_used_at = NULL, revoked_at = NULL, revoke_reason = NULL",
        [userId, challenge.rows[0].installation_id, publicKeyPem],
      );
      await client.query(
        "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id) VALUES ($1::uuid, 'auth.device.credential_registered', 'user', $2::text)",
        [userId, userId],
      );
      return { status: "registered" as const };
    });
  }

  /**
   * Always returns the same challenge response shape, including for unknown
   * usernames, ineligible accounts, and installations without an active key.
   * Only eligible credentials receive a persisted challenge.
   */
  async createLoginChallenge(username: string, installationId: string) {
    const id = randomUUID();
    const challenge = randomBytes(32).toString("base64url");
    await this.database.transaction(async (client) => {
      // Serialize challenge issuance with credential revocation. Acquire locks
      // in the same global order used by device login/revocation: user -> credential.
      const user = await client.query<{ id: string }>(
        "SELECT id FROM users WHERE lower(username) = lower($1) AND status = 'active' AND age_verified_at IS NOT NULL FOR UPDATE",
        [username],
      );
      const userId = user.rows[0]?.id;
      if (!userId) return;
      const credential = await client.query<{ id: string }>(
        "SELECT id FROM user_device_credentials WHERE user_id = $1 AND installation_id = $2 AND algorithm = 'ES256' AND revoked_at IS NULL FOR UPDATE",
        [userId, installationId],
      );
      const row = credential.rows[0];
      if (!row) return;
      // Add an account-scoped issuance ceiling in addition to the IP-based
      // HTTP throttle. The user lock serializes concurrent requests so a
      // distributed caller cannot exceed the persisted hourly budget.
      const recentChallenges = await client.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM auth_device_challenges WHERE user_id = $1 AND purpose = 'device_login' AND created_at > now() - interval '1 hour'",
        [userId],
      );
      if (recentChallenges.rows[0].count >= 10) return;
      await client.query(
        "INSERT INTO auth_device_challenges (id, user_id, session_id, credential_id, installation_id, challenge_hash, purpose, expires_at) VALUES ($1, $2, NULL, $3, $4, $5, 'device_login', now() + interval '3 minutes')",
        [id, userId, row.id, installationId, sha256(challenge)],
      );
      await client.query(
        "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id) VALUES ($1::uuid, 'auth.device.login_challenge_issued', 'device_credential', $2::text)",
        [userId, row.id],
      );
    });
    return { challengeId: id, challenge, expiresInSeconds: 180 };
  }

  async verifyLoginProof(input: VerifyDeviceLoginDto) {
    return this.database.transaction(async (client) => {
      // Read the challenge's owner without locking, then acquire locks in the
      // global auth order: user -> credential -> challenge. This is shared by
      // device login and credential revocation to avoid lock-order deadlocks.
      const hint = await client.query<{ user_id: string; credential_id: string }>(
        "SELECT user_id, credential_id FROM auth_device_challenges WHERE id = $1 AND installation_id = $2 AND challenge_hash = $3 AND purpose = 'device_login' AND consumed_at IS NULL AND expires_at > now()",
        [input.challengeId, input.installationId, sha256(input.challenge)],
      );
      const owner = hint.rows[0];
      if (!owner) return { status: "invalid_proof" as const };

      const user = await client.query(
        "SELECT id FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL FOR UPDATE",
        [owner.user_id],
      );
      if (!user.rowCount) return { status: "invalid_proof" as const };

      const credential = await client.query<{ public_key_pem: string }>(
        "SELECT public_key_pem FROM user_device_credentials WHERE id = $1 AND user_id = $2 AND installation_id = $3 AND algorithm = 'ES256' AND revoked_at IS NULL FOR UPDATE",
        [owner.credential_id, owner.user_id, input.installationId],
      );
      const storedCredential = credential.rows[0];
      if (!storedCredential) return { status: "invalid_proof" as const };

      const challenge = await client.query(
        "SELECT id FROM auth_device_challenges WHERE id = $1 AND user_id = $2 AND credential_id = $3 AND installation_id = $4 AND challenge_hash = $5 AND purpose = 'device_login' AND consumed_at IS NULL AND expires_at > now() FOR UPDATE",
        [input.challengeId, owner.user_id, owner.credential_id, input.installationId, sha256(input.challenge)],
      );
      if (!challenge.rowCount) return { status: "invalid_proof" as const };

      // Consume before proof verification so even a failed proof cannot be
      // retried against the same nonce. Conditional update protects replays.
      const consumed = await client.query(
        "UPDATE auth_device_challenges SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL AND expires_at > now() RETURNING id",
        [input.challengeId],
      );
      if (!consumed.rowCount) return { status: "invalid_proof" as const };

      if (!verifyDeviceProofPem(storedCredential.public_key_pem, input.challenge, input.signatureBase64)) {
        await client.query(
          "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id) VALUES ($1::uuid, 'auth.device.login_rejected', 'device_credential', $2::text)",
          [owner.user_id, owner.credential_id],
        );
        return { status: "invalid_proof" as const };
      }

      await client.query(
        "UPDATE user_device_credentials SET last_used_at = now() WHERE id = $1 AND revoked_at IS NULL",
        [owner.credential_id],
      );
      await client.query(
        "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id) VALUES ($1::uuid, 'auth.device.login_proof_verified', 'device_credential', $2::text)",
        [owner.user_id, owner.credential_id],
      );
      return { status: "verified" as const, userId: owner.user_id, credentialId: owner.credential_id };
    });
  }

  async revokeCredential(userId: string, sessionId: string, installationId: string) {
    return this.database.transaction(async (client) => {
      const user = await client.query(
        "SELECT id FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL FOR UPDATE",
        [userId],
      );
      if (!user.rowCount) return { status: "not_found" as const };

      const session = await client.query<{ installation_id: string }>(
        "SELECT installation_id FROM sessions WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND access_expires_at > now() AND expires_at > now() FOR UPDATE",
        [sessionId, userId],
      );
      if (!session.rows[0] || session.rows[0].installation_id !== installationId) {
        return { status: "not_found" as const };
      }

      const credential = await client.query<{ id: string }>(
        "SELECT id FROM user_device_credentials WHERE user_id = $1 AND installation_id = $2 AND revoked_at IS NULL FOR UPDATE",
        [userId, installationId],
      );
      const row = credential.rows[0];
      if (!row) return { status: "not_found" as const };

      await client.query(
        "UPDATE auth_device_challenges SET consumed_at = now() WHERE credential_id = $1 AND purpose = 'device_login' AND consumed_at IS NULL",
        [row.id],
      );
      await client.query(
        "UPDATE user_device_credentials SET revoked_at = now(), revoke_reason = 'user_removed' WHERE id = $1 AND revoked_at IS NULL",
        [row.id],
      );
      await client.query(
        "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id) VALUES ($1::uuid, 'auth.device.credential_revoked', 'device_credential', $2::text)",
        [userId, row.id],
      );
      return { status: "revoked" as const };
    });
  }
}
