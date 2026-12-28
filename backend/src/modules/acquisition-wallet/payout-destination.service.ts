import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createCipheriv, createHmac, randomBytes } from "node:crypto";
import { DatabaseService } from "../database/database.service";

function validIranSheba(value: string): boolean {
  const sheba = value.replace(/\s+/g, "").toUpperCase();
  if (!/^IR[0-9]{24}$/.test(sheba)) return false;
  const rearranged = sheba.slice(4) + "1827" + sheba.slice(2, 4);
  let remainder = 0;
  for (const digit of rearranged) {
    remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

@Injectable()
export class PayoutDestinationService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService,
  ) {}

  assertEncryptionConfigured(): void {
    this.encryptionKey();
  }

  private encryptionKey(): Buffer {
    const raw = this.config.get<string>("PAYOUT_ENCRYPTION_KEY");
    if (!raw || !/^[a-fA-F0-9]{64}$/.test(raw)) {
      throw new ServiceUnavailableException({
        code: "PAYOUT_ENCRYPTION_NOT_CONFIGURED",
        message: "Secure bank destination storage is not configured.",
      });
    }
    return Buffer.from(raw, "hex");
  }

  async create(managerUserId: string, shebaInput: string, holderNameInput: string) {
    const sheba = shebaInput.replace(/\s+/g, "").toUpperCase();
    const holderName = holderNameInput.trim();
    if (!validIranSheba(sheba)) {
      throw new BadRequestException({ code: "INVALID_SHEBA", message: "Enter a valid Iranian Sheba number." });
    }
    if (holderName.length < 3 || holderName.length > 160) {
      throw new BadRequestException({ code: "INVALID_ACCOUNT_HOLDER", message: "Account holder name must be between 3 and 160 characters." });
    }
    const key = this.encryptionKey();
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([cipher.update(sheba, "utf8"), cipher.final()]);
    const payload = Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
    const fingerprintKey = createHmac("sha256", key).update("dorehami:payout-destination:fingerprint:v1").digest();
    const fingerprint = createHmac("sha256", fingerprintKey).update(sheba).digest("hex");
    const keyVersion = this.config.get<string>("PAYOUT_ENCRYPTION_KEY_VERSION", "v1");

    return this.database.transaction(async (client) => {
      // Serialize default-destination changes for this manager to avoid racing
      // the partial unique index when two Shebas are added concurrently.
      await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [managerUserId]);
      await client.query(
        "UPDATE acquisition_payout_destinations SET is_default = false WHERE manager_user_id = $1 AND disabled_at IS NULL",
        [managerUserId],
      );
      const inserted = await client.query(
        `INSERT INTO acquisition_payout_destinations
           (manager_user_id, sheba_ciphertext, encryption_key_version, sheba_fingerprint,
            masked_sheba, holder_name, is_default)
         VALUES ($1, $2, $3, $4, $5, $6, true)
         ON CONFLICT (manager_user_id, sheba_fingerprint)
         DO UPDATE SET disabled_at = NULL, is_default = true
         RETURNING id, masked_sheba, holder_name, is_verified, is_default, created_at`,
        [managerUserId, payload, keyVersion, fingerprint, `IR••••••••••••••••••••${sheba.slice(-4)}`, holderName],
      );
      await client.query(
        `INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, metadata)
         VALUES ($1, 'acquisition.payout_destination.created', 'acquisition_payout_destination', $2, $3::jsonb)`,
        [managerUserId, inserted.rows[0].id, JSON.stringify({ maskedSheba: inserted.rows[0].masked_sheba })],
      );
      return inserted.rows[0];
    });
  }

  async list(managerUserId: string) {
    const result = await this.database.transaction((client) =>
      client.query(
        `SELECT id, masked_sheba, holder_name, is_verified, is_default, created_at
         FROM acquisition_payout_destinations
         WHERE manager_user_id = $1 AND disabled_at IS NULL
         ORDER BY is_default DESC, created_at DESC`,
        [managerUserId],
      ),
    );
    return result.rows;
  }

  async listPendingForFinance() {
    const result = await this.database.transaction((client) =>
      client.query(
        `SELECT id, manager_user_id, masked_sheba, holder_name, created_at
         FROM acquisition_payout_destinations
         WHERE is_verified = false AND disabled_at IS NULL
         ORDER BY created_at ASC
         LIMIT 200`,
      ),
    );
    return result.rows;
  }

  async verify(actorUserId: string, destinationId: string) {
    return this.database.transaction(async (client) => {
      const result = await client.query(
        "SELECT id, manager_user_id, is_verified FROM acquisition_payout_destinations WHERE id = $1 AND disabled_at IS NULL FOR UPDATE",
        [destinationId],
      );
      const row = result.rows[0] as { id: string; manager_user_id: string; is_verified: boolean } | undefined;
      if (!row) throw new NotFoundException({ code: "PAYOUT_DESTINATION_NOT_FOUND", message: "Payout destination not found." });
      if (row.manager_user_id === actorUserId) {
        throw new ForbiddenException({ code: "SELF_DESTINATION_VERIFICATION_FORBIDDEN", message: "A manager cannot verify their own bank destination." });
      }
      if (row.is_verified) return { id: destinationId, verified: true, duplicate: true };
      await client.query(
        "UPDATE acquisition_payout_destinations SET is_verified = true, verified_at = now() WHERE id = $1",
        [destinationId],
      );
      await client.query(
        `INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, metadata)
         VALUES ($1, 'acquisition.payout_destination.verified', 'acquisition_payout_destination', $2, $3::jsonb)`,
        [actorUserId, destinationId, JSON.stringify({ managerUserId: row.manager_user_id, verificationMethod: "manual_finance_review" })],
      );
      return { id: destinationId, verified: true, duplicate: false };
    });
  }
}
