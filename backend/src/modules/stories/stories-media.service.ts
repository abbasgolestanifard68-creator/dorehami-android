import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { DatabaseService } from "../database/database.service";
import {
  STORY_SCANNER,
  STORY_STORAGE,
  type StoryMediaType,
  type StoryScannerPort,
  type StoryStoragePort,
} from "./stories-media.ports";

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 12_000;
const MAX_IMAGE_PIXELS = 40_000_000;
const UPLOAD_GRANT_TTL_SECONDS = 300;
const READ_GRANT_TTL_SECONDS = 60;
const ALLOWED_TYPES = new Set<StoryMediaType>(["image/jpeg", "image/png", "image/webp"]);

function detectImageType(bytes: Uint8Array): StoryMediaType | null {
  if (bytes.length >= 8 &&
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 &&
      String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

function safeDigestEqual(left: string, right: string): boolean {
  if (!/^[a-f0-9]{64}$/.test(left) || !/^[a-f0-9]{64}$/.test(right)) return false;
  return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}

@Injectable()
export class StoriesMediaService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(STORY_STORAGE) private readonly storage: StoryStoragePort,
    @Inject(STORY_SCANNER) private readonly scanner: StoryScannerPort,
  ) {}

  async createUploadIntent(ownerId: string, input: { mediaType: StoryMediaType; sizeBytes: number }) {
    if (!ALLOWED_TYPES.has(input.mediaType) || !Number.isInteger(input.sizeBytes) ||
        input.sizeBytes < 1 || input.sizeBytes > MAX_BYTES) {
      throw new BadRequestException({ code: "INVALID_STORY_MEDIA", message: "Only JPEG, PNG or WebP images up to 10 MiB are accepted." });
    }

    const storyId = randomUUID();
    const intentId = randomUUID();
    const objectKey = `stories/quarantine/${randomUUID()}`;

    await this.database.transaction(async (client) => {
      const eligible = await client.query(
        "SELECT id FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL FOR SHARE",
        [ownerId],
      );
      if (!eligible.rows[0]) throw new ForbiddenException({ code: "ACCOUNT_NOT_ELIGIBLE" });
      await client.query(
        `INSERT INTO stories (id, owner_user_id, status, object_key, media_type, size_bytes)
         VALUES ($1, $2, 'upload_pending', $3, $4, $5)`,
        [storyId, ownerId, objectKey, input.mediaType, input.sizeBytes],
      );
      await client.query(
        `INSERT INTO story_upload_intents
           (id, story_id, owner_user_id, expected_media_type, expected_size_bytes, object_key, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, now() + interval '5 minutes')`,
        [intentId, storyId, ownerId, input.mediaType, input.sizeBytes, objectKey],
      );
    });

    try {
      const grant = await this.storage.createUploadGrant({
        objectKey,
        contentType: input.mediaType,
        contentLength: input.sizeBytes,
        expiresInSeconds: UPLOAD_GRANT_TTL_SECONDS,
        ifNoneMatch: "*",
      });
      if (grant.method !== "PUT" || !(grant.url.startsWith("https://") || grant.url.startsWith("http://localhost")) ||
          !Number.isFinite(grant.expiresAt.getTime()) || grant.expiresAt.getTime() <= Date.now() ||
          grant.expiresAt.getTime() > Date.now() + UPLOAD_GRANT_TTL_SECONDS * 1000) {
        throw new ServiceUnavailableException({ code: "STORIES_STORAGE_INVALID_GRANT" });
      }
      return {
        storyId,
        uploadIntentId: intentId,
        uploadUrl: grant.url,
        uploadMethod: grant.method,
        uploadHeaders: grant.headers,
        uploadExpiresAt: grant.expiresAt.toISOString(),
      };
    } catch (error) {
      await this.database.transaction(async (client) => {
        await client.query("UPDATE stories SET status = 'rejected' WHERE id = $1 AND owner_user_id = $2 AND status = 'upload_pending'", [storyId, ownerId]);
        await client.query("UPDATE story_upload_intents SET consumed_at = now() WHERE id = $1 AND owner_user_id = $2", [intentId, ownerId]);
      });
      throw error;
    }
  }

  async completeUpload(ownerId: string, intentId: string) {
    const intent = await this.database.transaction(async (client) => {
      const result = await client.query<{
        story_id: string; object_key: string; expected_media_type: StoryMediaType;
        expected_size_bytes: string; consumed_at: Date | null;
      }>(
        `SELECT i.story_id, i.object_key, i.expected_media_type, i.expected_size_bytes, i.consumed_at
         FROM story_upload_intents i
         JOIN stories s ON s.id = i.story_id
         WHERE i.id = $1 AND i.owner_user_id = $2 AND s.owner_user_id = $2
           AND s.status IN ('upload_pending','pending_scan')
           AND i.expires_at > now() AND i.consumed_at IS NULL
         FOR UPDATE OF i, s`,
        [intentId, ownerId],
      );
      const row = result.rows[0];
      if (!row) throw new ConflictException({ code: "STORY_UPLOAD_INTENT_INVALID" });
      await client.query("UPDATE stories SET status = 'scanning' WHERE id = $1 AND owner_user_id = $2", [row.story_id, ownerId]);
      return row;
    });

    try {
      const object = await this.storage.inspectLatestVersion({ objectKey: intent.object_key });
      if (!object.versionId || object.contentLength !== Number(intent.expected_size_bytes) ||
          object.contentType !== intent.expected_media_type) {
        await this.rejectUpload(intent.story_id, intentId, intent.object_key, object.versionId);
        throw new BadRequestException({ code: "STORY_UPLOAD_OBJECT_MISMATCH" });
      }
      await this.database.transaction((client) =>
        client.query(
          "UPDATE stories SET object_version_id = $2 WHERE id = $1 AND owner_user_id = $3 AND status = 'scanning'",
          [intent.story_id, object.versionId, ownerId],
        ),
      );
      const bytes = await this.storage.readExactVersion({ objectKey: intent.object_key, versionId: object.versionId });
      if (bytes.byteLength !== Number(intent.expected_size_bytes) || bytes.byteLength > MAX_BYTES) {
        await this.rejectUpload(intent.story_id, intentId, intent.object_key, object.versionId);
        throw new BadRequestException({ code: "STORY_UPLOAD_SIZE_MISMATCH" });
      }
      const actualType = detectImageType(bytes);
      const digest = createHash("sha256").update(bytes).digest("hex");
      if (actualType !== intent.expected_media_type ||
          (object.checksumSha256 && !safeDigestEqual(object.checksumSha256.toLowerCase(), digest))) {
        await this.rejectUpload(intent.story_id, intentId, intent.object_key, object.versionId);
        throw new BadRequestException({ code: "STORY_UPLOAD_CONTENT_MISMATCH" });
      }

      const scan = await this.scanner.scan({
        bytes,
        expectedMediaType: intent.expected_media_type,
        expectedSha256: digest,
      });
      if (scan.verdict !== "clean") {
        await this.rejectUpload(intent.story_id, intentId, intent.object_key, object.versionId);
        throw new BadRequestException({ code: "STORY_MEDIA_REJECTED" });
      }
      if (scan.detectedMediaType !== intent.expected_media_type || !safeDigestEqual(scan.sha256.toLowerCase(), digest) ||
          !Number.isInteger(scan.width) || !Number.isInteger(scan.height) ||
          scan.width < 1 || scan.height < 1 || scan.width > MAX_IMAGE_DIMENSION ||
          scan.height > MAX_IMAGE_DIMENSION || scan.width * scan.height > MAX_IMAGE_PIXELS) {
        await this.rejectUpload(intent.story_id, intentId, intent.object_key, object.versionId);
        throw new BadRequestException({ code: "STORY_MEDIA_VALIDATION_FAILED" });
      }

      await this.storage.markVersionPublished({
        objectKey: intent.object_key,
        versionId: object.versionId,
      });

      try {
        await this.database.transaction(async (client) => {
          const locked = await client.query(
          `SELECT i.id FROM story_upload_intents i
           JOIN stories s ON s.id = i.story_id
           WHERE i.id = $1 AND i.story_id = $2 AND i.owner_user_id = $3
             AND i.consumed_at IS NULL AND i.expires_at > now() AND s.status = 'scanning'
           FOR UPDATE OF i, s`,
          [intentId, intent.story_id, ownerId],
        );
        if (!locked.rows[0]) throw new ConflictException({ code: "STORY_UPLOAD_INTENT_INVALID" });
        await client.query(
          `UPDATE stories SET status = 'published', object_version_id = $2,
             checksum_sha256 = $3, published_at = now(), expires_at = now() + interval '24 hours'
           WHERE id = $1 AND owner_user_id = $4 AND status = 'scanning'`,
          [intent.story_id, object.versionId, digest, ownerId],
        );
          await client.query("UPDATE story_upload_intents SET consumed_at = now() WHERE id = $1", [intentId]);
        });
      } catch (publishError) {
        try {
          await this.storage.markVersionQuarantine({
            objectKey: intent.object_key,
            versionId: object.versionId,
          });
        } catch {
          await this.rejectUpload(intent.story_id, intentId, intent.object_key, object.versionId);
          throw new ServiceUnavailableException({ code: "STORIES_STORAGE_TAG_ROLLBACK_FAILED" });
        }
        throw publishError;
      }
      return { storyId: intent.story_id, status: "published", expiresInSeconds: 24 * 60 * 60 };
    } catch (error) {
      await this.database.transaction((client) =>
        client.query("UPDATE stories SET status = 'pending_scan' WHERE id = $1 AND status = 'scanning'", [intent.story_id]),
      );
      throw error;
    }
  }

  private async rejectUpload(
    storyId: string,
    intentId: string,
    objectKey?: string,
    versionId?: string,
  ): Promise<void> {
    await this.database.transaction(async (client) => {
      await client.query(
        `UPDATE stories SET status = 'rejected',
           object_version_id = COALESCE($2, object_version_id)
         WHERE id = $1 AND status IN ('upload_pending','pending_scan','scanning')`,
        [storyId, versionId ?? null],
      );
      await client.query("UPDATE story_upload_intents SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL", [intentId]);
      if (objectKey && versionId) {
        await client.query(
          `INSERT INTO story_cleanup_queue (story_id, object_key, object_version_id)
           VALUES ($1, $2, $3) ON CONFLICT (story_id) DO NOTHING`,
          [storyId, objectKey, versionId],
        );
      }
    });
  }

  async getMedia(viewerId: string, storyId: string) {
    const authorized = await this.database.transaction(async (client) => {
      const viewer = await client.query(
        "SELECT id FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL",
        [viewerId],
      );
      if (!viewer.rows[0]) throw new ForbiddenException({ code: "ACCOUNT_NOT_ELIGIBLE" });
      const result = await client.query<{ object_key: string; object_version_id: string; owner_user_id: string }>(
        `SELECT s.object_key, s.object_version_id, s.owner_user_id
         FROM stories s
         JOIN users owner ON owner.id = s.owner_user_id
           AND owner.status = 'active' AND owner.age_verified_at IS NOT NULL
         WHERE s.id = $1 AND s.status = 'published' AND s.expires_at > now()
           AND (
             s.owner_user_id = $2 OR (
               EXISTS (SELECT 1 FROM friendship_requests fr WHERE fr.status = 'accepted'
                 AND ((fr.requester_user_id = $2 AND fr.addressee_user_id = s.owner_user_id)
                   OR (fr.addressee_user_id = $2 AND fr.requester_user_id = s.owner_user_id)))
               AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE
                 (b.blocker_user_id = $2 AND b.blocked_user_id = s.owner_user_id)
                 OR (b.blocker_user_id = s.owner_user_id AND b.blocked_user_id = $2))
             )
           )
         FOR SHARE OF s`,
        [storyId, viewerId],
      );
      const row = result.rows[0];
      if (!row) throw new NotFoundException({ code: "STORY_NOT_FOUND" });
      return row;
    });
    const grant = await this.storage.createReadGrant({
      objectKey: authorized.object_key,
      versionId: authorized.object_version_id,
      expiresInSeconds: READ_GRANT_TTL_SECONDS,
    });
    if (!(grant.url.startsWith("https://") || grant.url.startsWith("http://localhost")) ||
        !Number.isFinite(grant.expiresAt.getTime()) || grant.expiresAt.getTime() <= Date.now() ||
        grant.expiresAt.getTime() > Date.now() + READ_GRANT_TTL_SECONDS * 1000) {
      throw new ServiceUnavailableException({ code: "STORIES_STORAGE_INVALID_READ_GRANT" });
    }
    if (authorized.owner_user_id !== viewerId) {
      await this.database.transaction((client) =>
        client.query(
          "INSERT INTO story_views (story_id, viewer_user_id) VALUES ($1, $2) ON CONFLICT (story_id, viewer_user_id) DO NOTHING",
          [storyId, viewerId],
        ),
      );
    }
    return { mediaUrl: grant.url, expiresAt: grant.expiresAt.toISOString() };
  }

  async deleteStory(ownerId: string, storyId: string) {
    return this.database.transaction(async (client) => {
      const result = await client.query<{ object_key: string; object_version_id: string | null; status: string }>(
        "SELECT object_key, object_version_id, status FROM stories WHERE id = $1 AND owner_user_id = $2 FOR UPDATE",
        [storyId, ownerId],
      );
      const story = result.rows[0];
      if (!story) throw new NotFoundException({ code: "STORY_NOT_FOUND" });
      if (story.status === "deleted") return { deleted: true, duplicate: true };
      await client.query("UPDATE stories SET status = 'deleted', deleted_at = now() WHERE id = $1", [storyId]);
      await client.query("UPDATE story_upload_intents SET consumed_at = now() WHERE story_id = $1 AND consumed_at IS NULL", [storyId]);
      if (story.object_version_id) {
        await client.query(
          `INSERT INTO story_cleanup_queue (story_id, object_key, object_version_id)
           VALUES ($1, $2, $3) ON CONFLICT (story_id) DO NOTHING`,
          [storyId, story.object_key, story.object_version_id],
        );
      }
      return { deleted: true, duplicate: false };
    });
  }

  async listViewers(ownerId: string, storyId: string) {
    return this.database.transaction(async (client) => {
      const owner = await client.query("SELECT id FROM stories WHERE id = $1 AND owner_user_id = $2", [storyId, ownerId]);
      if (!owner.rows[0]) throw new NotFoundException({ code: "STORY_NOT_FOUND" });
      const viewers = await client.query(
        `SELECT u.id, COALESCE(NULLIF(BTRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), u.username) AS display_name,
                sv.viewed_at
         FROM story_views sv JOIN users u ON u.id = sv.viewer_user_id
         WHERE sv.story_id = $1 ORDER BY sv.viewed_at DESC LIMIT 100`,
        [storyId],
      );
      return { items: viewers.rows };
    });
  }
}
