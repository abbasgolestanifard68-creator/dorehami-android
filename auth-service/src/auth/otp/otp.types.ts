export interface OtpChallenge {
  id: string;
  phoneHash: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  consumedAt: Date | null;
  invalidatedAt: Date | null;
}

export interface CreateOtpChallenge {
  phoneHash: string;
  codeHash: string;
  expiresAt: Date;
  resendCooldownSeconds: number;
}

export interface OtpChallengeRepository {
  reserveRateLimit(scope: "request_phone" | "request_ip" | "verify_phone" | "verify_ip", keyHash: string, windowSeconds: number, maxRequests: number): Promise<boolean>;
  create(input: CreateOtpChallenge): Promise<OtpChallenge>;
  findActive(phoneHash: string): Promise<OtpChallenge | null>;
  incrementAttempts(id: string, maxAttempts: number): Promise<number | null>;
  consume(id: string): Promise<boolean>;
  consumeAndCreateOnboardingGrant(challengeId: string, tokenHash: string, expiresAt: Date): Promise<boolean>;
  consumeOnboardingGrant(tokenHash: string): Promise<string | null>;
  invalidate(id: string): Promise<void>;
}

export interface OtpDeliveryProvider {
  send(phoneE164: string, code: string): Promise<void>;
}

export const OTP_REPOSITORY = Symbol("OTP_REPOSITORY");
export const OTP_DELIVERY_PROVIDER = Symbol("OTP_DELIVERY_PROVIDER");
