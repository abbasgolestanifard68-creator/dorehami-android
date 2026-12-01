import { Injectable } from "@nestjs/common";
import { createHash, createPublicKey, randomBytes, randomUUID, verify as verifySignature } from "node:crypto";
import { DatabaseService } from "../database/database.service";
import { RegisterDeviceCredentialDto } from "./dto/register-device-credential.dto";

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function verifyDeviceProof(publicKeyBase64: string, challenge: string, signatureBase64: string): boolean {
  try {
    const key = createPublicKey({
      key: Buffer.from(publicKeyBase64, "base64"),
      format: "der",
      type: "spki",
    });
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

@Injectable()
export class DeviceCredentialService {
  constructor(private readonly database: DatabaseService) {}

  async createRegistrationChallenge(userId: string, sessionId: string, installationId: string) {
    const id = randomUUID();
    const challenge = randomBytes(32).toString("base64url");
    const result = await this.database.transaction(async (client) => {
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
        "SELECT id FROM users WHERE id = $1 AND status = 'active' AND phone_verified_at IS NOT NULL AND age_verified_at IS NOT NULL FOR UPDATE",
        [userId],
      );
      if (!user.rowCount) return { status: "invalid_proof" as const };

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
}
