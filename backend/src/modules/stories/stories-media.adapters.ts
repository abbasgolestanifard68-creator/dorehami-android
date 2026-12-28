import { ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  DeleteObjectCommand,
  GetBucketVersioningCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  PutObjectTaggingCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createHash } from "node:crypto";
import { createConnection } from "node:net";
import sharp, { type Metadata } from "sharp";
import type {
  StoryMediaType,
  StoryObjectVersion,
  StoryReadGrant,
  StoryScanResult,
  StoryScannerPort,
  StoryStoragePort,
  StoryUploadGrant,
} from "./stories-media.ports";

const MAX_IMAGE_PIXELS = 40_000_000;
const SCAN_CHUNK_BYTES = 64 * 1024;

/**
 * Uses the official AWS SDK/presigner. The bucket must remain private and versioned;
 * conditional PUT prevents replayed grants from silently overwriting the same key.
 */
export class S3StoryStorage implements StoryStoragePort {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: ConfigService) {
    this.bucket = config.getOrThrow<string>("STORIES_STORAGE_BUCKET");
    this.client = new S3Client({
      region: config.getOrThrow<string>("STORIES_STORAGE_REGION"),
      endpoint: config.get<string>("STORIES_STORAGE_ENDPOINT") || undefined,
      forcePathStyle: config.get<string>("STORIES_STORAGE_FORCE_PATH_STYLE", "true") === "true",
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      credentials: {
        accessKeyId: config.getOrThrow<string>("STORIES_STORAGE_ACCESS_KEY_ID"),
        secretAccessKey: config.getOrThrow<string>("STORIES_STORAGE_SECRET_ACCESS_KEY"),
      },
    });
  }

  private async assertVersioningEnabled(): Promise<void> {
    const result = await this.client.send(new GetBucketVersioningCommand({ Bucket: this.bucket }));
    if (result.Status !== "Enabled") {
      throw new ServiceUnavailableException({
        code: "STORIES_STORAGE_VERSIONING_REQUIRED",
        message: "Private Stories storage must have object versioning enabled.",
      });
    }
  }

  async createUploadGrant(input: {
    objectKey: string;
    contentType: StoryMediaType;
    contentLength: number;
    expiresInSeconds: number;
    ifNoneMatch: "*";
  }): Promise<StoryUploadGrant> {
    await this.assertVersioningEnabled();
    const ttl = Math.min(300, Math.max(1, input.expiresInSeconds));
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: input.objectKey,
      ContentType: input.contentType,
      ContentLength: input.contentLength,
      IfNoneMatch: input.ifNoneMatch,
      Tagging: "state=quarantine",
    });
    const url = await getSignedUrl(this.client, command, { expiresIn: ttl, unhoistableHeaders: new Set(["x-amz-tagging"]) });
    return {
      url,
      method: "PUT",
      headers: {
        "Content-Type": input.contentType,
        "If-None-Match": input.ifNoneMatch,
        "x-amz-tagging": "state=quarantine",
      },
      expiresAt: new Date(Date.now() + ttl * 1000),
    };
  }

  async inspectLatestVersion(input: { objectKey: string }): Promise<StoryObjectVersion> {
    await this.assertVersioningEnabled();
    const result = await this.client.send(new HeadObjectCommand({
      Bucket: this.bucket,
      Key: input.objectKey,
      ChecksumMode: "ENABLED",
    }));
    if (!result.VersionId || result.VersionId === "null" || result.ContentLength === undefined || !result.ContentType) {
      throw new ServiceUnavailableException({
        code: "STORIES_STORAGE_VERSION_METADATA_MISSING",
        message: "Storage did not return an immutable object version.",
      });
    }
    const checksumSha256 = result.ChecksumSHA256
      ? Buffer.from(result.ChecksumSHA256, "base64").toString("hex")
      : null;
    return {
      versionId: result.VersionId,
      contentLength: result.ContentLength,
      contentType: result.ContentType,
      checksumSha256,
    };
  }

  async readExactVersion(input: { objectKey: string; versionId: string }): Promise<Uint8Array> {
    if (!input.versionId || input.versionId === "null") {
      throw new ServiceUnavailableException({ code: "STORIES_STORAGE_VERSION_REQUIRED" });
    }
    const result = await this.client.send(new GetObjectCommand({
      Bucket: this.bucket,
      Key: input.objectKey,
      VersionId: input.versionId,
    }));
    if (!result.Body) throw new ServiceUnavailableException({ code: "STORIES_STORAGE_OBJECT_BODY_MISSING" });
    return result.Body.transformToByteArray();
  }

  /** Promote only the scanned version; quarantine lifecycle rules must not expire published tags. */
  async markVersionPublished(input: { objectKey: string; versionId: string }): Promise<void> {
    if (!input.versionId || input.versionId === "null") {
      throw new ServiceUnavailableException({ code: "STORIES_STORAGE_VERSION_REQUIRED" });
    }
    await this.client.send(new PutObjectTaggingCommand({
      Bucket: this.bucket,
      Key: input.objectKey,
      VersionId: input.versionId,
      Tagging: { TagSet: [{ Key: "state", Value: "published" }] },
    }));
  }

  async markVersionQuarantine(input: { objectKey: string; versionId: string }): Promise<void> {
    if (!input.versionId || input.versionId === "null") {
      throw new ServiceUnavailableException({ code: "STORIES_STORAGE_VERSION_REQUIRED" });
    }
    await this.client.send(new PutObjectTaggingCommand({
      Bucket: this.bucket,
      Key: input.objectKey,
      VersionId: input.versionId,
      Tagging: { TagSet: [{ Key: "state", Value: "quarantine" }] },
    }));
  }

  async createReadGrant(input: {
    objectKey: string;
    versionId: string;
    expiresInSeconds: number;
  }): Promise<StoryReadGrant> {
    if (!input.versionId || input.versionId === "null") {
      throw new ServiceUnavailableException({ code: "STORIES_STORAGE_VERSION_REQUIRED" });
    }
    const ttl = Math.min(60, Math.max(1, input.expiresInSeconds));
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: input.objectKey,
      VersionId: input.versionId,
    });
    const url = await getSignedUrl(this.client, command, { expiresIn: ttl });
    return { url, expiresAt: new Date(Date.now() + ttl * 1000) };
  }

  async deleteExactVersion(input: { objectKey: string; versionId: string }): Promise<void> {
    if (!input.versionId || input.versionId === "null") {
      throw new ServiceUnavailableException({ code: "STORIES_STORAGE_VERSION_REQUIRED" });
    }
    await this.client.send(new DeleteObjectCommand({
      Bucket: this.bucket,
      Key: input.objectKey,
      VersionId: input.versionId,
    }));
  }
}

export class ClamAvStoryScanner implements StoryScannerPort {
  private readonly host: string;
  private readonly port: number;
  private readonly timeoutMs: number;

  constructor(config: ConfigService) {
    this.host = config.getOrThrow<string>("STORIES_SCANNER_HOST");
    this.port = config.get<number>("STORIES_SCANNER_PORT", 3310);
    this.timeoutMs = Math.min(30_000, Math.max(1_000, config.get<number>("STORIES_SCANNER_TIMEOUT_MS", 15_000)));
  }

  async scan(input: {
    bytes: Uint8Array;
    expectedMediaType: StoryMediaType;
    expectedSha256: string;
  }): Promise<StoryScanResult> {
    const digest = createHash("sha256").update(input.bytes).digest("hex");
    if (digest !== input.expectedSha256) {
      return {
        verdict: "infected",
        detectedMediaType: input.expectedMediaType,
        width: 0,
        height: 0,
        sha256: digest,
      };
    }

    let metadata: Metadata;
    try {
      metadata = await sharp(input.bytes, { failOn: "error", limitInputPixels: MAX_IMAGE_PIXELS }).metadata();
      await sharp(input.bytes, { failOn: "error", limitInputPixels: MAX_IMAGE_PIXELS }).rotate().toBuffer();
    } catch {
      return {
        verdict: "infected",
        detectedMediaType: input.expectedMediaType,
        width: 0,
        height: 0,
        sha256: digest,
      };
    }

    const detectedMediaType: StoryMediaType | null =
      metadata.format === "jpeg" ? "image/jpeg" :
      metadata.format === "png" ? "image/png" :
      metadata.format === "webp" ? "image/webp" : null;
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;
    if (detectedMediaType !== input.expectedMediaType ||
        width < 1 || height < 1 || width > 12_000 || height > 12_000 ||
        width * height > MAX_IMAGE_PIXELS) {
      return {
        verdict: "infected",
        detectedMediaType: detectedMediaType ?? input.expectedMediaType,
        width,
        height,
        sha256: digest,
      };
    }

    const clean = await this.scanWithClamAv(input.bytes);
    return {
      verdict: clean ? "clean" : "infected",
      detectedMediaType,
      width,
      height,
      sha256: digest,
    };
  }

  private async scanWithClamAv(bytes: Uint8Array): Promise<boolean> {
    return new Promise<boolean>((resolve, reject) => {
      const socket = createConnection({ host: this.host, port: this.port });
      let response = "";
      let settled = false;
      const fail = () => {
        if (settled) return;
        settled = true;
        socket.destroy();
        reject(new ServiceUnavailableException({
          code: "STORIES_SCANNER_UNAVAILABLE",
          message: "Stories security scanning is unavailable.",
        }));
      };
      socket.setTimeout(this.timeoutMs, fail);
      socket.on("data", (chunk: Buffer) => { response += chunk.toString("utf8"); });
      socket.on("error", fail);
      socket.on("connect", () => {
        socket.write(Buffer.from("zINSTREAM\0", "binary"));
        for (let offset = 0; offset < bytes.length; offset += SCAN_CHUNK_BYTES) {
          const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + SCAN_CHUNK_BYTES));
          const length = Buffer.alloc(4);
          length.writeUInt32BE(chunk.length, 0);
          socket.write(length);
          socket.write(chunk);
        }
        const end = Buffer.alloc(4);
        end.writeUInt32BE(0, 0);
        socket.end(end);
      });
      socket.on("end", () => {
        if (settled) return;
        settled = true;
        if (response.includes("FOUND")) resolve(false);
        else if (response.includes("OK")) resolve(true);
        else reject(new ServiceUnavailableException({
          code: "STORIES_SCANNER_INVALID_RESPONSE",
          message: "Stories security scanner returned an invalid response.",
        }));
      });
    });
  }
}
