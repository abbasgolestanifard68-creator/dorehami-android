import { BadRequestException, HttpException, HttpStatus, Inject, Injectable, ServiceUnavailableException } from "@nestjs/common";
import {
  OTP_DELIVERY_PROVIDER,
  OTP_REPOSITORY,
  OtpChallenge,
  OtpChallengeRepository,
  OtpDeliveryProvider,
} from "./otp.types";
import { generateOtp, generateOnboardingToken, hashOnboardingToken, hashOtp, hashRateLimitKey, verifyOtpHash } from "./otp.crypto";

@Injectable()
export class OtpService {
  private readonly ttlSeconds = Number(process.env.OTP_TTL_SECONDS ?? 300);
  private readonly cooldownSeconds = Number(process.env.OTP_RESEND_COOLDOWN_SECONDS ?? 60);
  private readonly maxAttempts = Number(process.env.OTP_MAX_ATTEMPTS ?? 5);
  private readonly rateLimitWindowSeconds = Number(process.env.OTP_RATE_LIMIT_WINDOW_SECONDS ?? 900);
  private readonly maxPhoneRequests = Number(process.env.OTP_MAX_PHONE_REQUESTS ?? 5);
  private readonly maxIpRequests = Number(process.env.OTP_MAX_IP_REQUESTS ?? 20);
  private readonly maxVerifyPhoneRequests = Number(process.env.OTP_MAX_VERIFY_PHONE_REQUESTS ?? 10);
  private readonly maxVerifyIpRequests = Number(process.env.OTP_MAX_VERIFY_IP_REQUESTS ?? 60);

  constructor(
    @Inject(OTP_REPOSITORY) private readonly repository: OtpChallengeRepository,
    @Inject(OTP_DELIVERY_PROVIDER) private readonly delivery: OtpDeliveryProvider,
  ) {}

  async requestCode(phoneInput: string, clientIp: string): Promise<void> {
    const phoneE164 = normalizeIranianPhone(phoneInput);
    const code = generateOtp();
    const secret = process.env.OTP_HASH_SECRET ?? "";
    const normalizedIp = clientIp.trim();
    if (!normalizedIp || normalizedIp.length > 128) {
      throw new BadRequestException("Client network address is unavailable");
    }
    const ipAllowed = await this.repository.reserveRateLimit(
      "request_ip", hashRateLimitKey("request_ip", normalizedIp, secret),
      this.rateLimitWindowSeconds, this.maxIpRequests,
    );
    if (!ipAllowed) throw new HttpException("Too many OTP requests", HttpStatus.TOO_MANY_REQUESTS);
    const phoneAllowed = await this.repository.reserveRateLimit(
      "request_phone", hashRateLimitKey("request_phone", phoneE164, secret),
      this.rateLimitWindowSeconds, this.maxPhoneRequests,
    );
    if (!phoneAllowed) throw new HttpException("Too many OTP requests", HttpStatus.TOO_MANY_REQUESTS);
    let challenge: OtpChallenge;
    try {
      challenge = await this.repository.create({
        phoneHash: hashRateLimitKey("request_phone", phoneE164, secret),
        codeHash: hashOtp(phoneE164, code, secret),
        expiresAt: new Date(Date.now() + this.ttlSeconds * 1000),
        resendCooldownSeconds: this.cooldownSeconds,
      });
    } catch (error) {
      if (error instanceof Error && error.name === "OtpCooldownError") {
        throw new HttpException("Please wait before requesting another code", HttpStatus.TOO_MANY_REQUESTS);
      }
      throw error;
    }
    try {
      await this.delivery.send(phoneE164, code);
    } catch {
      await this.repository.invalidate(challenge.id);
      // Do not leak provider details or OTP material to the caller.
      throw new ServiceUnavailableException("OTP delivery is temporarily unavailable");
    }
  }

  async verifyCode(phoneInput: string, code: string, clientIp: string): Promise<string | null> {
    const phoneE164 = normalizeIranianPhone(phoneInput);
    if (!/^\\d{6}$/.test(code)) return null;

    const secret = process.env.OTP_HASH_SECRET ?? "";
    const normalizedIp = clientIp.trim();
    if (!normalizedIp || normalizedIp.length > 128) {
      throw new BadRequestException("Client network address is unavailable");
    }

    const ipAllowed = await this.repository.reserveRateLimit(
      "verify_ip",
      hashRateLimitKey("verify_ip", normalizedIp, secret),
      this.rateLimitWindowSeconds,
      this.maxVerifyIpRequests,
    );
    if (!ipAllowed) throw new HttpException("Too many OTP verification attempts", HttpStatus.TOO_MANY_REQUESTS);

    const phoneHash = hashRateLimitKey("request_phone", phoneE164, secret);
    const phoneAllowed = await this.repository.reserveRateLimit(
      "verify_phone",
      hashRateLimitKey("verify_phone", phoneE164, secret),
      this.rateLimitWindowSeconds,
      this.maxVerifyPhoneRequests,
    );
    if (!phoneAllowed) throw new HttpException("Too many OTP verification attempts", HttpStatus.TOO_MANY_REQUESTS);

    const challenge = await this.repository.findActive(phoneHash);
    if (!challenge) return null;

    if (!verifyOtpHash(phoneE164, code, challenge.codeHash, secret)) {
      await this.repository.incrementAttempts(challenge.id, this.maxAttempts);
      return null;
    }

    const onboardingToken = generateOnboardingToken();
    const issued = await this.repository.consumeAndCreateOnboardingGrant(
      challenge.id,
      hashOnboardingToken(onboardingToken),
      new Date(Date.now() + 10 * 60 * 1000),
    );
    return issued ? onboardingToken : null;
  }
}

export function normalizeIranianPhone(input: string): string {
  const digits = input
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[\s()-]/g, "");
  const normalized = digits.startsWith("0098")
    ? "+" + digits.slice(2)
    : digits.startsWith("98")
      ? "+" + digits
      : digits.startsWith("0")
        ? "+98" + digits.slice(1)
        : digits.startsWith("+")
          ? digits
          : "+98" + digits;
  if (!/^\+989\d{9}$/.test(normalized)) {
    throw new BadRequestException("Invalid Iranian mobile number");
  }
  return normalized;
}
