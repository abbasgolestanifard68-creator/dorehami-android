import { SetMetadata } from "@nestjs/common";

export const REQUIRED_CAPABILITIES = "dorehami:required-capabilities";

/**
 * Requires every listed capability. Authentication must be enforced by
 * AccessTokenGuard before CapabilityGuard runs.
 */
export const RequireCapabilities = (...capabilities: string[]) =>
  SetMetadata(REQUIRED_CAPABILITIES, [...new Set(capabilities)]);
