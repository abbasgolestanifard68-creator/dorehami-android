import { createHmac } from "node:crypto";

const IDENTITY_FIELDS = ["username", "phone", "challengeId", "refreshToken", "onboardingToken"] as const;

type RateLimitRequest = { body?: unknown };

function getBody(request: RateLimitRequest): Record<string, unknown> {
  return request.body !== null && typeof request.body === "object"
    ? request.body as Record<string, unknown>
    : {};
}

function keyedSubject(value: string, field: string, secret: string): string {
  const normalized = field === "username" ? value.trim().toLowerCase() : value.trim();
  return createHmac("sha256", secret).update(field + "\0" + normalized, "utf8").digest("hex");
}

export function hasIdentityRateLimitSubject(request: RateLimitRequest): boolean {
  const body = getBody(request);
  return IDENTITY_FIELDS.some((field) => typeof body[field] === "string" && (body[field] as string).trim().length > 0);
}

/** HMAC tracker for username, phone, challenge, refresh-session, or onboarding-grant identity. */
export function getIdentityRateLimitTracker(request: RateLimitRequest, secret: string): string {
  const body = getBody(request);
  for (const field of IDENTITY_FIELDS) {
    const value = body[field];
    if (typeof value === "string" && value.trim()) return keyedSubject(value, field, secret);
  }
  throw new Error("Identity rate-limit tracker requested without an identity subject");
}

export function hasInstallationRateLimitSubject(request: RateLimitRequest): boolean {
  const value = getBody(request).installationId;
  return typeof value === "string" && value.trim().length > 0;
}

/** Separate HMAC bucket for a device installation, independent of phone/IP buckets. */
export function getInstallationRateLimitTracker(request: RateLimitRequest, secret: string): string {
  const value = getBody(request).installationId;
  if (typeof value !== "string" || !value.trim()) throw new Error("Installation rate-limit tracker requested without an installation ID");
  return keyedSubject(value, "installationId", secret);
}

/** Stable account-level subject used only after AccessTokenGuard has authenticated the request. */
export function getAccountRateLimitTracker(userId: string, secret: string): string {
  if (!userId.trim()) throw new Error("Account rate-limit tracker requires an authenticated user ID");
  return keyedSubject(userId, "authenticatedUserId", secret);
}
