import { ServiceUnavailableException } from "@nestjs/common";

export const STORY_STORAGE = Symbol("STORY_STORAGE");
export const STORY_SCANNER = Symbol("STORY_SCANNER");

export type StoryMediaType = "image/jpeg" | "image/png" | "image/webp";

export type StoryUploadGrant = {
  url: string;
  method: "PUT";
  headers: Record<string, string>;
  expiresAt: Date;
};

export type StoryObjectVersion = {
  versionId: string;
  contentLength: number;
  contentType: string;
  checksumSha256: string | null;
};

export type StoryReadGrant = {
  url: string;
  expiresAt: Date;
};

export type StoryScanResult = {
  verdict: "clean" | "infected";
  detectedMediaType: StoryMediaType;
  width: number;
  height: number;
  sha256: string;
};

/**
 * Provider boundary. Production implementations must use an official,
 * pinned S3-compatible SDK/presigner and exact object-version operations.
 * Never implement SigV4 manually or accept key/version values from clients.
 */
export interface StoryStoragePort {
  createUploadGrant(input: {
    objectKey: string;
    contentType: StoryMediaType;
    contentLength: number;
    expiresInSeconds: number;
    ifNoneMatch: "*";
  }): Promise<StoryUploadGrant>;
  inspectLatestVersion(input: { objectKey: string }): Promise<StoryObjectVersion>;
  readExactVersion(input: { objectKey: string; versionId: string }): Promise<Uint8Array>;
  markVersionPublished(input: { objectKey: string; versionId: string }): Promise<void>;
  markVersionQuarantine(input: { objectKey: string; versionId: string }): Promise<void>;
  createReadGrant(input: {
    objectKey: string;
    versionId: string;
    expiresInSeconds: number;
  }): Promise<StoryReadGrant>;
  deleteExactVersion(input: { objectKey: string; versionId: string }): Promise<void>;
}

/**
 * Scanner must decode and inspect the exact bytes, not trust Content-Type.
 * Any timeout, unavailable result, malformed response or unknown verdict
 * must throw; only a validated "clean" result is publishable.
 */
export interface StoryScannerPort {
  scan(input: {
    bytes: Uint8Array;
    expectedMediaType: StoryMediaType;
    expectedSha256: string;
  }): Promise<StoryScanResult>;
}

/** Default adapters deliberately fail closed until a real provider is configured. */
export class UnconfiguredStoryStorage implements StoryStoragePort {
  private unavailable(): never {
    throw new ServiceUnavailableException({
      code: "STORIES_STORAGE_NOT_CONFIGURED",
      message: "Private Stories storage is not configured.",
    });
  }
  async createUploadGrant(): Promise<StoryUploadGrant> { return this.unavailable(); }
  async inspectLatestVersion(): Promise<StoryObjectVersion> { return this.unavailable(); }
  async readExactVersion(): Promise<Uint8Array> { return this.unavailable(); }
  async markVersionPublished(): Promise<void> { return this.unavailable(); }
  async markVersionQuarantine(): Promise<void> { return this.unavailable(); }
  async createReadGrant(): Promise<StoryReadGrant> { return this.unavailable(); }
  async deleteExactVersion(): Promise<void> { return this.unavailable(); }
}

export class UnconfiguredStoryScanner implements StoryScannerPort {
  async scan(): Promise<StoryScanResult> {
    throw new ServiceUnavailableException({
      code: "STORIES_SCANNER_NOT_CONFIGURED",
      message: "Stories malware scanning is not configured.",
    });
  }
}
