import test from "node:test";
import assert from "node:assert/strict";
import { OtpService } from "../src/auth/otp/otp.service";
import {
  CreateOtpChallenge,
  OtpChallenge,
  OtpChallengeRepository,
  OtpDeliveryProvider,
} from "../src/auth/otp/otp.types";

class MemoryOtpRepository implements OtpChallengeRepository {
  challenge: OtpChallenge | null = null;
  rateLimits = new Map<string, number>();
  onboardingGrants = new Map<string, { phoneHash: string; expiresAt: Date; consumed: boolean }>();
  async reserveRateLimit(scope: "request_phone" | "request_ip" | "verify_phone" | "verify_ip", keyHash: string, _window: number, max: number): Promise<boolean> {
    const key = scope + ":" + keyHash;
    const count = (this.rateLimits.get(key) ?? 0) + 1;
    this.rateLimits.set(key, count);
    return count <= max;
  }
  async create(input: CreateOtpChallenge): Promise<OtpChallenge> {
    if (this.challenge && Date.now() - (this.challenge.expiresAt.getTime() - 300_000) < input.resendCooldownSeconds * 1000) {
      const error = new Error("cooldown");
      error.name = "OtpCooldownError";
      throw error;
    }
    this.challenge = {
      id: "challenge-1",
      phoneHash: input.phoneHash,
      codeHash: input.codeHash,
      expiresAt: input.expiresAt,
      attempts: 0,
      consumedAt: null,
      invalidatedAt: null,
    };
    return this.challenge;
  }
  async findActive(phone: string): Promise<OtpChallenge | null> {
    if (!this.challenge || this.challenge.phoneHash !== phone ||
      this.challenge.consumedAt || this.challenge.invalidatedAt ||
      this.challenge.expiresAt.getTime() <= Date.now() || this.challenge.attempts >= 5) return null;
    return this.challenge;
  }
  async incrementAttempts(id: string, max: number): Promise<number | null> {
    if (!this.challenge || this.challenge.id !== id || this.challenge.attempts >= max) return null;
    this.challenge.attempts++;
    if (this.challenge.attempts >= max) this.challenge.invalidatedAt = new Date();
    return this.challenge.attempts;
  }
  async consume(id: string): Promise<boolean> {
    if (!this.challenge || this.challenge.id !== id || this.challenge.consumedAt ||
      this.challenge.invalidatedAt || this.challenge.expiresAt.getTime() <= Date.now()) return false;
    this.challenge.consumedAt = new Date();
    return true;
  }
  async consumeAndCreateOnboardingGrant(id: string, tokenHash: string, expiresAt: Date): Promise<boolean> {
    if (!await this.consume(id) || !this.challenge) return false;
    this.onboardingGrants.set(tokenHash, { phoneHash: this.challenge.phoneHash, expiresAt, consumed: false });
    return true;
  }
  async consumeOnboardingGrant(tokenHash: string): Promise<string | null> {
    const grant = this.onboardingGrants.get(tokenHash);
    if (!grant || grant.consumed || grant.expiresAt.getTime() <= Date.now()) return null;
    grant.consumed = true;
    return grant.phoneHash;
  }
  async invalidate(id: string): Promise<void> {
    if (this.challenge?.id === id) this.challenge.invalidatedAt = new Date();
  }
}

class CapturingDelivery implements OtpDeliveryProvider {
  code = "";
  shouldFail = false;
  async send(_phone: string, code: string): Promise<void> {
    if (this.shouldFail) throw new Error("simulated provider outage");
    this.code = code;
  }
}

const secret = "unit-test-secret-which-is-longer-than-thirty-two-characters";

test("OTP request persists a digest and successful verification consumes it once", async () => {
  process.env.OTP_HASH_SECRET = secret;
  const repository = new MemoryOtpRepository();
  const delivery = new CapturingDelivery();
  const service = new OtpService(repository, delivery);
  await service.requestCode("09121234567", "203.0.113.10");
  assert.ok(repository.challenge);
  assert.notEqual(repository.challenge.codeHash, delivery.code);
  const token = await service.verifyCode("09121234567", delivery.code, "203.0.113.10");
  assert.ok(token);
  const { hashOnboardingToken } = await import("../src/auth/otp/otp.crypto");
  assert.ok(await repository.consumeOnboardingGrant(hashOnboardingToken(token)));
  assert.equal(await repository.consumeOnboardingGrant(hashOnboardingToken(token)), null);
  assert.equal(await service.verifyCode("09121234567", delivery.code, "203.0.113.10"), null);
});

test("wrong codes increment attempts and the challenge is no longer active at the limit", async () => {
  process.env.OTP_HASH_SECRET = secret;
  const repository = new MemoryOtpRepository();
  const delivery = new CapturingDelivery();
  const service = new OtpService(repository, delivery);
  await service.requestCode("09121234567", "203.0.113.11");
  for (let i = 0; i < 5; i++) {
    assert.equal(await service.verifyCode("09121234567", "000000", "203.0.113.11"), null);
  }
  assert.equal(await service.verifyCode("09121234567", delivery.code, "203.0.113.10"), null);
});

test("delivery failure invalidates the challenge and does not expose the code", async () => {
  process.env.OTP_HASH_SECRET = secret;
  const repository = new MemoryOtpRepository();
  const delivery = new CapturingDelivery();
  delivery.shouldFail = true;
  const service = new OtpService(repository, delivery);
  await assert.rejects(() => service.requestCode("09121234567", "203.0.113.11"));
  assert.ok(repository.challenge?.invalidatedAt);
});

test("verification quota blocks repeated guesses by phone", async () => {
  process.env.OTP_HASH_SECRET = secret;
  process.env.OTP_MAX_VERIFY_PHONE_REQUESTS = "2";
  const repository = new MemoryOtpRepository();
  const delivery = new CapturingDelivery();
  const service = new OtpService(repository, delivery);
  await service.requestCode("09121234567", "203.0.113.12");
  assert.equal(await service.verifyCode("09121234567", "000000", "203.0.113.12"), null);
  assert.equal(await service.verifyCode("09121234567", "000000", "203.0.113.12"), null);
  await assert.rejects(
    () => service.verifyCode("09121234567", "000000", "203.0.113.12"),
    /Too many OTP verification attempts/,
  );
  delete process.env.OTP_MAX_VERIFY_PHONE_REQUESTS;
});

test("request quota blocks repeated sends by source IP", async () => {
  process.env.OTP_HASH_SECRET = secret;
  process.env.OTP_MAX_IP_REQUESTS = "1";
  const repository = new MemoryOtpRepository();
  const delivery = new CapturingDelivery();
  const service = new OtpService(repository, delivery);
  await service.requestCode("09121234567", "203.0.113.13");
  await assert.rejects(
    () => service.requestCode("09121234568", "203.0.113.13"),
    /Too many OTP requests/,
  );
  delete process.env.OTP_MAX_IP_REQUESTS;
});
