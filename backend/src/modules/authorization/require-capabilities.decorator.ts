import { SetMetadata } from "@nestjs/common";

export const REQUIRED_CAPABILITIES = "dorehami:required-capabilities";

/** All listed capabilities are required; client-provided role or capability claims are ignored. */
export const RequireCapabilities = (...capabilities: string[]) =>
  SetMetadata(REQUIRED_CAPABILITIES, capabilities);
