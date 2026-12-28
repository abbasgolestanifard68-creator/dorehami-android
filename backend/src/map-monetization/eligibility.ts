/**
 * Pure policy helper. The caller must persist the first confirmed crossing
 * timestamp and supply an authoritative qualified-user count upstream.
 * No payment, storage, clock or network side effects.
 */
export const MAP_QUALIFIED_USER_THRESHOLD = 200_000;
export const MAP_MONETIZATION_DELAY_MS = 7 * 24 * 60 * 60 * 1000;

export type MapMonetizationInput = {
  firstThresholdCrossedAtMs: number | null;
  nowMs: number;
  adminEnabled: boolean;
};

export function mapSubscriptionAvailable(input: MapMonetizationInput): boolean {
  const { firstThresholdCrossedAtMs, nowMs, adminEnabled } = input;
  if (!adminEnabled || firstThresholdCrossedAtMs === null) return false;
  if (!Number.isSafeInteger(nowMs) || !Number.isSafeInteger(firstThresholdCrossedAtMs)
      || nowMs < 0 || firstThresholdCrossedAtMs < 0) return false;
  return nowMs >= firstThresholdCrossedAtMs
    && nowMs - firstThresholdCrossedAtMs >= MAP_MONETIZATION_DELAY_MS;
}

/** Record the first crossing only; a later count decrease does not reset it. */
export function recordMapThresholdCrossing(
  previousMs: number | null, qualifiedCount: number, nowMs: number,
): number | null {
  if (previousMs !== null) {
    if (!Number.isSafeInteger(previousMs) || previousMs < 0) throw new RangeError("Invalid previous timestamp");
    return previousMs;
  }
  if (!Number.isSafeInteger(qualifiedCount) || qualifiedCount < 0
      || !Number.isSafeInteger(nowMs) || nowMs < 0) throw new RangeError("Invalid count or timestamp");
  return qualifiedCount >= MAP_QUALIFIED_USER_THRESHOLD ? nowMs : null;
}
