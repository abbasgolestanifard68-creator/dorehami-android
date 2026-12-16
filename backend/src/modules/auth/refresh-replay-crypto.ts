import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";

const REPLAY_KEY_INFO = Buffer.from("dorehami/auth/refresh-replay/v1", "utf8");
const REPLAY_AAD_PREFIX = "dorehami-refresh-replay-v1";

export interface EncryptedRefreshReplay {
  nonce: Buffer;
  ciphertext: Buffer;
  authTag: Buffer;
}

export function isValidRefreshIdempotencyKey(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43,128}$/.test(value);
}

function digest(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function deriveReplayKey(refreshToken: string, idempotencyKey: string): Buffer {
  const input = Buffer.concat([
    Buffer.from(refreshToken, "utf8"),
    Buffer.from([0]),
    Buffer.from(idempotencyKey, "utf8"),
  ]);
  return Buffer.from(hkdfSync("sha256", input, Buffer.from("dorehami-refresh-replay-salt-v1", "utf8"), REPLAY_KEY_INFO, 32));
}

function associatedData(refreshToken: string, idempotencyKey: string): Buffer {
  return Buffer.from(
    REPLAY_AAD_PREFIX + ":" + digest(refreshToken) + ":" + digest(idempotencyKey),
    "utf8",
  );
}

/** Encrypt the exact response pair so a retry can recover it without storing plaintext tokens. */
export function encryptRefreshReplay(
  plaintext: string,
  refreshToken: string,
  idempotencyKey: string,
): EncryptedRefreshReplay {
  if (!isValidRefreshIdempotencyKey(idempotencyKey)) throw new Error("Invalid refresh idempotency key.");
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveReplayKey(refreshToken, idempotencyKey), nonce);
  cipher.setAAD(associatedData(refreshToken, idempotencyKey));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return { nonce, ciphertext, authTag: cipher.getAuthTag() };
}

/** Authentication failure is deliberately surfaced to the caller; never return partial plaintext. */
export function decryptRefreshReplay(
  encrypted: EncryptedRefreshReplay,
  refreshToken: string,
  idempotencyKey: string,
): string {
  if (!isValidRefreshIdempotencyKey(idempotencyKey)) throw new Error("Invalid refresh idempotency key.");
  if (encrypted.nonce.length !== 12 || encrypted.authTag.length !== 16) throw new Error("Invalid replay envelope.");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    deriveReplayKey(refreshToken, idempotencyKey),
    encrypted.nonce,
  );
  decipher.setAAD(associatedData(refreshToken, idempotencyKey));
  decipher.setAuthTag(encrypted.authTag);
  return Buffer.concat([decipher.update(encrypted.ciphertext), decipher.final()]).toString("utf8");
}
