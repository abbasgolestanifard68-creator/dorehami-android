import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";
import { DatabaseService } from "../src/modules/database/database.service";
import { StoriesMediaService } from "../src/modules/stories/stories-media.service";
import { StoriesExpiryWorker } from "../src/modules/stories/stories-expiry.worker";
import type {
  StoryMediaType,
  StoryObjectVersion,
  StoryReadGrant,
  StoryScanResult,
  StoryStoragePort,
  StoryUploadGrant,
} from "../src/modules/stories/stories-media.ports";

const databaseUrl = process.env.DATABASE_URL;
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2sAAAAASUVORK5CYII=",
  "base64",
);

class FakeStoryStorage implements StoryStoragePort {
  deleted: Array<{ objectKey: string; versionId: string }> = [];
  failDeletes = false;
  constructor(private readonly bytes: Uint8Array, private readonly mediaType: StoryMediaType) {}
  async createUploadGrant(): Promise<StoryUploadGrant> {
    return { url: "https://storage.invalid/upload-once", method: "PUT", headers: { "content-type": this.mediaType }, expiresAt: new Date(Date.now() + 120_000) };
  }
  async inspectLatestVersion(): Promise<StoryObjectVersion> {
    return { versionId: "test-version-1", contentLength: this.bytes.byteLength, contentType: this.mediaType, checksumSha256: createHash("sha256").update(this.bytes).digest("hex") };
  }
  async readExactVersion(): Promise<Uint8Array> { return this.bytes; }
  async markVersionPublished(): Promise<void> { return; }
  async markVersionQuarantine(): Promise<void> { return; }
  async createReadGrant(): Promise<StoryReadGrant> {
    return { url: "https://storage.invalid/read-once", expiresAt: new Date(Date.now() + 30_000) };
  }
  async deleteExactVersion(input: { objectKey: string; versionId: string }): Promise<void> {
    if (this.failDeletes) throw new Error("synthetic storage delete failure");
    this.deleted.push(input);
  }
}

class FakeStoryScanner {
  constructor(private readonly mediaType: StoryMediaType, private readonly digest: string) {}
  async scan(): Promise<StoryScanResult> {
    return { verdict: "clean", detectedMediaType: this.mediaType, width: 1, height: 1, sha256: this.digest };
  }
}

class InfectedStoryScanner {
  async scan(): Promise<StoryScanResult> {
    return { verdict: "infected", detectedMediaType: "image/png", width: 1, height: 1, sha256: createHash("sha256").update(png).digest("hex") };
  }
}

test("Stories private media lifecycle publishes only clean exact versions and cleans exact versions", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;
  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const userId = randomUUID();
  const username = `st_media_${userId.replace(/-/g, "").slice(0, 12)}`;
  const digest = createHash("sha256").update(png).digest("hex");
  const config = {
    get: (key: string) => key === "DATABASE_URL" ? databaseUrl : undefined,
    getOrThrow: () => "test-only-cursor-signing-secret-32chars",
  } as unknown as ConfigService;
  const database = new DatabaseService(config);
  const storage = new FakeStoryStorage(png, "image/png");
  const scanner = new FakeStoryScanner("image/png", digest);
  const storyIds: string[] = [];
  try {
    await pool.query(
      "INSERT INTO users (id, username, age_verified_at, age_policy_version) VALUES ($1, $2, now(), 'test')",
      [userId, username],
    );
    const media = new StoriesMediaService(database, storage, scanner);
    const intent = await media.createUploadIntent(userId, { mediaType: "image/png", sizeBytes: png.byteLength });
    storyIds.push(intent.storyId);
    assert.equal(intent.uploadMethod, "PUT");
    assert.ok(intent.uploadExpiresAt);

    const completed = await media.completeUpload(userId, intent.uploadIntentId);
    assert.equal(completed.status, "published");

    const published = await pool.query(
      "SELECT status, object_version_id, expires_at = published_at + interval '24 hours' AS exact_expiry FROM stories WHERE id = $1",
      [intent.storyId],
    );
    assert.equal(published.rows[0].status, "published");
    assert.equal(published.rows[0].object_version_id, "test-version-1");
    assert.equal(published.rows[0].exact_expiry, true);

    const mediaGrant = await media.getMedia(userId, intent.storyId);
    assert.equal(mediaGrant.mediaUrl, "https://storage.invalid/read-once");
    const views = await pool.query("SELECT count(*)::int AS count FROM story_views WHERE story_id = $1", [intent.storyId]);
    assert.equal(views.rows[0].count, 0, "the owner must not count as a story viewer");

    const deleted = await media.deleteStory(userId, intent.storyId);
    assert.equal(deleted.deleted, true);
    const worker = new StoriesExpiryWorker(database, storage);
    const cleanup = await worker.runBatch(10);
    assert.equal(cleanup.deleted, 1);
    assert.equal(storage.deleted.length, 1);
    assert.equal(storage.deleted[0].versionId, "test-version-1");
    const queue = await pool.query("SELECT deleted_at IS NOT NULL AS done FROM story_cleanup_queue WHERE story_id = $1", [intent.storyId]);
    assert.equal(queue.rows[0].done, true);

    const infectedMedia = new StoriesMediaService(database, storage, new InfectedStoryScanner());
    const infectedIntent = await infectedMedia.createUploadIntent(userId, { mediaType: "image/png", sizeBytes: png.byteLength });
    storyIds.push(infectedIntent.storyId);
    await assert.rejects(() => infectedMedia.completeUpload(userId, infectedIntent.uploadIntentId));
    const rejected = await pool.query(
      "SELECT status, object_version_id FROM stories WHERE id = $1",
      [infectedIntent.storyId],
    );
    assert.equal(rejected.rows[0].status, "rejected");
    assert.equal(rejected.rows[0].object_version_id, "test-version-1");
    const rejectedCleanup = await worker.runBatch(10);
    assert.equal(rejectedCleanup.deleted, 1);
    const rejectedQueue = await pool.query(
      "SELECT deleted_at IS NOT NULL AS done FROM story_cleanup_queue WHERE story_id = $1",
      [infectedIntent.storyId],
    );
    assert.equal(rejectedQueue.rows[0].done, true);

    const staleIntent = await media.createUploadIntent(userId, { mediaType: "image/png", sizeBytes: png.byteLength });
    storyIds.push(staleIntent.storyId);
    await pool.query(
      `UPDATE stories SET status = 'pending_scan', object_version_id = 'test-version-1' WHERE id = $1`,
      [staleIntent.storyId],
    );
    await pool.query(
      "UPDATE story_upload_intents SET created_at = now() - interval '10 minutes', expires_at = now() - interval '9 minutes' WHERE id = $1",
      [staleIntent.uploadIntentId],
    );
    const staleCleanup = await worker.runBatch(10);
    assert.equal(staleCleanup.staleIntents, 1);
    assert.equal(staleCleanup.deleted, 1);
    const staleStory = await pool.query("SELECT status, deleted_at IS NOT NULL AS cleaned FROM stories WHERE id = $1", [staleIntent.storyId]);
    assert.equal(staleStory.rows[0].status, "expired");
    assert.equal(staleStory.rows[0].cleaned, true);

    const retryIntent = await media.createUploadIntent(userId, { mediaType: "image/png", sizeBytes: png.byteLength });
    storyIds.push(retryIntent.storyId);
    await pool.query(
      "UPDATE stories SET status = 'rejected', object_version_id = 'retry-version-1' WHERE id = $1",
      [retryIntent.storyId],
    );
    await pool.query(
      `INSERT INTO story_cleanup_queue (story_id, object_key, object_version_id, retry_count, next_retry_at)
       SELECT id, object_key, 'retry-version-1', 19, now() - interval '1 minute'
       FROM stories WHERE id = $1`,
      [retryIntent.storyId],
    );
    storage.failDeletes = true;
    const firstRetry = await worker.runBatch(10);
    assert.equal(firstRetry.failed, 1);
    const scheduledRetry = await pool.query(
      `SELECT retry_count, last_error_code,
              next_retry_at BETWEEN now() + interval '55 seconds' AND now() + interval '90 seconds' AS backoff_scheduled
       FROM story_cleanup_queue WHERE story_id = $1`,
      [retryIntent.storyId],
    );
    assert.equal(scheduledRetry.rows[0].retry_count, 1);
    assert.equal(scheduledRetry.rows[0].last_error_code, "STORAGE_DELETE_FAILED");
    assert.equal(scheduledRetry.rows[0].backoff_scheduled, true);

    await pool.query(
      "UPDATE story_cleanup_queue SET retry_count = 19, next_retry_at = now() - interval '1 minute' WHERE story_id = $1",
      [retryIntent.storyId],
    );
    const retryLimit = await worker.runBatch(10);
    assert.equal(retryLimit.failed, 1);
    const exhausted = await pool.query(
      `SELECT retry_count, last_error_code,
              next_retry_at > now() + interval '300 days' AS parked_for_manual_review
       FROM story_cleanup_queue WHERE story_id = $1`,
      [retryIntent.storyId],
    );
    assert.equal(exhausted.rows[0].retry_count, 20);
    assert.equal(exhausted.rows[0].last_error_code, "STORAGE_DELETE_RETRY_LIMIT");
    assert.equal(exhausted.rows[0].parked_for_manual_review, true);
    storage.failDeletes = false;
  } finally {
    for (const id of storyIds) {
      await pool.query("DELETE FROM story_cleanup_queue WHERE story_id = $1", [id]);
      await pool.query("DELETE FROM story_upload_intents WHERE story_id = $1", [id]);
      await pool.query("DELETE FROM story_views WHERE story_id = $1", [id]);
      await pool.query("DELETE FROM stories WHERE id = $1", [id]);
    }
    await pool.query("DELETE FROM users WHERE id = $1", [userId]);
    await database.onModuleDestroy();
    await pool.end();
  }
});
