export interface OtpChallenge {
  id: string;
  phoneE164: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  consumedAt: Date | null;
  invalidatedAt: Date | null;
}

export interface CreateOtpChallenge {
  phoneE164: string;
  codeHash: string;
  expiresAt: Date;
  resendCooldownSeconds: number;
}

export interface OtpChallengeRepository {
  reserveRateLimit(scope: "phone" | "ip", keyHash: string, windowSeconds: number, maxRequests: number): Promise<boolean>;
  create(input: CreateOtpChallenge): Promise<OtpChallenge>;
  findActive(phoneE164: string): Promise<OtpChallenge | null>;
  incrementAttempts(id: string, maxAttempts: number): Promise<number | null>;
  consume(id: string): Promise<boolean>;
  invalidate(id: string): Promise<void>;
}

export interface OtpDeliveryProvider {
  send(phoneE164: string, code: string): Promise<void>;
}

export const OTP_REPOSITORY = Symbol("OTP_REPOSITORY");
export const OTP_DELIVERY_PROVIDER = Symbol("OTP_DELIVERY_PROVIDER");
