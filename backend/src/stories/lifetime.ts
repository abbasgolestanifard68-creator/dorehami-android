/** Server timestamps in milliseconds; callers must use authoritative creation time. */
export const STORY_LIFETIME_MS = 24 * 60 * 60 * 1000;

export function storyExpiresAt(createdAtMs: number): number {
  if (!Number.isSafeInteger(createdAtMs) || createdAtMs < 0 ||
      !Number.isSafeInteger(createdAtMs + STORY_LIFETIME_MS)) {
    throw new RangeError("Invalid story creation timestamp");
  }
  return createdAtMs + STORY_LIFETIME_MS;
}

/** Expiration is exclusive: at the exact expiry instant the story is no longer visible. */
export function isStoryWithinLifetime(createdAtMs: number, nowMs: number): boolean {
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) return false;
  try {
    return nowMs >= createdAtMs && nowMs < storyExpiresAt(createdAtMs);
  } catch {
    return false;
  }
}
