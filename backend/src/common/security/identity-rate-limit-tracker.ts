import { createHmac } from "node:crypto";

const SUBJECT_FIELDS = ["phone", "challengeId", "refreshToken", "onboardingToken", "installationId"] as const;

type RateLimitRequest = { body?: unknown };

function getBody(request: RateLimitRequest): Record<string, unknown> {
  return request.body !== null && typeof request.body === "object"
    ? request.body as Record<string, unknown>
    : {};
}

export function hasIdentityRateLimitSubject(request: RateLimitRequest): boolean {
  const body = getBody(request);
  return SUBJECT_FIELDS.some((field) => typeof body[field] === "string" && (body[field] as string).trim().length > 0);
}

/**
 * Produces a keyed, non-reversible tracker for an auth operation subject.
 * Raw phone numbers, refresh tokens, challenge IDs, and installation IDs
 * must never be persisted as Redis key material.
 */
export function getIdentityRateLimitTracker(request: RateLimitRequest, secret: string): string {
  const body = getBody(request);
  for (const field of SUBJECT_FIELDS) {
    const value = body[field];
    if (typeof value === "string" && value.trim()) {
      return createHmac("sha256", secret).update(field + "\0" + value.trim(), "utf8").digest("hex");
    }
  }
  throw new Error("Identity rate-limit tracker requested without a subject");
}
