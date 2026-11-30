import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

export function generateOtp(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export function hashOtp(phoneE164: string, code: string, secret: string): string {
  if (secret.length < 32) {
    throw new Error("OTP_HASH_SECRET must contain at least 32 characters");
  }
  return createHmac("sha256", secret)
    .update(phoneE164 + ":" + code, "utf8")
    .digest("hex");
}

export function verifyOtpHash(
  phoneE164: string,
  code: string,
  expectedHash: string,
  secret: string,
): boolean {
  const actual = Buffer.from(hashOtp(phoneE164, code, secret), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function hashRateLimitKey(
  scope: "request_phone" | "request_ip" | "verify_phone" | "verify_ip",
  value: string,
  secret: string,
): string {
  if (secret.length < 32) {
    throw new Error("OTP_HASH_SECRET must contain at least 32 characters");
  }
  return createHmac("sha256", secret)
    .update(scope + ":" + value, "utf8")
    .digest("hex");
}

export function generateOnboardingToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashOnboardingToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}
