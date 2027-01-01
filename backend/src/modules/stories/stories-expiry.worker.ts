import { Inject, Injectable } from "@nestjs/common";
import { randomInt } from "node:crypto";
import { DatabaseService } from "../database/database.service";
import { STORY_STORAGE, type StoryStoragePort } from "./stories-media.ports";

const MAX_BATCH_SIZE = 200;
const MAX_DELETE_RETRIES = 20;

@Injectable()
export class StoriesExpiryWorker {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(STORY_STORAGE) private readonly storage: StoryStoragePort,
  ) {}

  async runBatch(requestedBatchSize = 50) {
    const batchSize = Number.isInteger(requestedBatchSize)
      ? Math.min(MAX_BATCH_SIZE, Math.max(1, requestedBatchSize))
      : 50;

    const claimed = await this.database.transaction(async (client) => {
      const staleIntents = await client.query<{
        intent_id: string; story_id: string; object_key: string; object_version_id: string | null;
      }>(
        `SELECT i.id AS intent_id, s.id AS story_id, s.object_key, s.object_version_id
         FROM story_upload_intents i
         JOIN stories s ON s.id = i.story_id
         WHERE i.consumed_at IS NULL AND i.expires_at <= now()
           AND s.status IN ('upload_pending','pending_scan')
         ORDER BY i.expires_at ASC
         LIMIT $1
         FOR UPDATE OF i, s SKIP LOCKED`,
        [batchSize],
      );
      // If no version was pinned, the private bucket quarantine lifecycle owns the orphan; never delete by key.
      for (const intent of staleIntents.rows) {
        await client.query("UPDATE stories SET status = 'expired' WHERE id = $1 AND status IN ('upload_pending','pending_scan')", [intent.story_id]);
        await client.query("UPDATE story_upload_intents SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL", [intent.intent_id]);
        if (intent.object_version_id) {
          await client.query(
            `INSERT INTO story_cleanup_queue (story_id, object_key, object_version_id)
             VALUES ($1, $2, $3) ON CONFLICT (story_id) DO NOTHING`,
            [intent.story_id, intent.object_key, intent.object_version_id],
          );
        }
      }

      const expired = await client.query<{ id: string; object_key: string; object_version_id: string | null }>(
        `WITH due AS (
           SELECT id FROM stories
           WHERE status = 'published' AND expires_at <= now()
           ORDER BY expires_at ASC
           LIMIT $1
           FOR UPDATE SKIP LOCKED
         )
         UPDATE stories s SET status = 'expired'
         FROM due WHERE s.id = due.id
         RETURNING s.id, s.object_key, s.object_version_id`,
        [batchSize],
      );

      for (const story of expired.rows) {
        if (story.object_version_id) {
          await client.query(
            `INSERT INTO story_cleanup_queue (story_id, object_key, object_version_id)
             VALUES ($1, $2, $3) ON CONFLICT (story_id) DO NOTHING`,
            [story.id, story.object_key, story.object_version_id],
          );
        }
      }

      // Reserve each row for five minutes before leaving the transaction.
      // A crashed worker therefore releases the lease automatically.
      const queue = await client.query<{
        id: string; story_id: string; object_key: string; object_version_id: string; retry_count: number;
      }>(
        `WITH due AS (
           SELECT id FROM story_cleanup_queue
           WHERE deleted_at IS NULL AND next_retry_at <= now()
           ORDER BY next_retry_at ASC, id ASC
           LIMIT $1
           FOR UPDATE SKIP LOCKED
         )
         UPDATE story_cleanup_queue q
         SET next_retry_at = now() + interval '5 minutes'
         FROM due WHERE q.id = due.id
         RETURNING q.id, q.story_id, q.object_key, q.object_version_id, q.retry_count`,
        [batchSize],
      );
      return { expiredCount: expired.rowCount ?? 0, staleIntentCount: staleIntents.rowCount ?? 0, queue: queue.rows };
    });

    let deleted = 0;
    let failed = 0;
    for (const item of claimed.queue) {
      try {
        await this.storage.deleteExactVersion({
          objectKey: item.object_key,
          versionId: item.object_version_id,
        });
        await this.database.transaction(async (client) => {
          await client.query(
            "UPDATE story_cleanup_queue SET deleted_at = now(), last_error_code = NULL WHERE id = $1 AND deleted_at IS NULL",
            [item.id],
          );
          await client.query(
            "UPDATE stories SET deleted_at = now() WHERE id = $1 AND status IN ('expired','deleted','rejected')",
            [item.story_id],
          );
        });
        deleted += 1;
      } catch {
        failed += 1;
        const retryLimitReached = item.retry_count + 1 >= MAX_DELETE_RETRIES;
        const retryDelaySeconds = Math.min(24 * 60 * 60, 60 * (2 ** Math.min(10, item.retry_count)) + randomInt(0, 30));
        await this.database.transaction((client) =>
          client.query(
            `UPDATE story_cleanup_queue
             SET retry_count = retry_count + 1,
                 next_retry_at = CASE WHEN $2::boolean
                   THEN now() + interval '365 days'
                   ELSE now() + ($3::integer * interval '1 second') END,
                 last_error_code = CASE WHEN $2::boolean
                   THEN 'STORAGE_DELETE_RETRY_LIMIT'
                   ELSE 'STORAGE_DELETE_FAILED' END
             WHERE id = $1 AND deleted_at IS NULL`,
            [item.id, retryLimitReached, retryDelaySeconds],
          ),
        );
      }
    }

    return {
      expired: claimed.expiredCount,
      staleIntents: claimed.staleIntentCount,
      attempted: claimed.queue.length,
      deleted,
      failed,
      moreMayRemain: claimed.expiredCount === batchSize || claimed.staleIntentCount === batchSize || claimed.queue.length === batchSize,
    };
  }
}
