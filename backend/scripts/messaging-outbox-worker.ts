import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { createClient } from "redis";

type OutboxRow = {
  id: string;
  event_type: string;
  conversation_id: string;
  message_id: string;
  payload: Record<string, unknown>;
  attempts: number;
  lock_token: string;
};

const enabled = process.env.MESSAGING_OUTBOX_WORKER_ENABLED === "true";
const databaseUrl = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;
const channel = process.env.MESSAGING_OUTBOX_REDIS_CHANNEL ?? "dorehami:messaging:outbox";
const batchSize = boundedInteger(process.env.MESSAGING_OUTBOX_BATCH_SIZE, 25, 1, 100);
const leaseSeconds = boundedInteger(process.env.MESSAGING_OUTBOX_LEASE_SECONDS, 30, 10, 300);
const maxAttempts = boundedInteger(process.env.MESSAGING_OUTBOX_MAX_ATTEMPTS, 12, 1, 50);
const pollMs = boundedInteger(process.env.MESSAGING_OUTBOX_POLL_MS, 1000, 100, 30000);

function boundedInteger(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

async function claimBatch(pool: Pool): Promise<OutboxRow[]> {
  const client: PoolClient = await pool.connect();
  try {
    await client.query("BEGIN");
    const selected = await client.query< Omit<OutboxRow, "lock_token"> >(
      `SELECT id, event_type, conversation_id, message_id, payload, attempts
       FROM messaging_outbox
       WHERE published_at IS NULL
         AND dead_lettered_at IS NULL
         AND available_at <= now()
         AND (locked_until IS NULL OR locked_until < now())
       ORDER BY created_at, id
       FOR UPDATE SKIP LOCKED
       LIMIT $1`,
      [batchSize],
    );
    const claimed: OutboxRow[] = [];
    for (const row of selected.rows) {
      const lockToken = randomUUID();
      await client.query(
        `UPDATE messaging_outbox
         SET lock_token = $2, locked_until = now() + ($3 * interval '1 second')
         WHERE id = $1 AND published_at IS NULL AND dead_lettered_at IS NULL`,
        [row.id, lockToken, leaseSeconds],
      );
      claimed.push({ ...row, lock_token: lockToken });
    }
    await client.query("COMMIT");
    return claimed;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function markPublished(pool: Pool, row: OutboxRow): Promise<void> {
  const result = await pool.query(
    `UPDATE messaging_outbox
     SET published_at = now(), locked_until = NULL, lock_token = NULL, last_error_code = NULL
     WHERE id = $1 AND lock_token = $2 AND published_at IS NULL`,
    [row.id, row.lock_token],
  );
  if (result.rowCount !== 1) throw new Error("OUTBOX_LEASE_LOST");
}

async function markFailed(pool: Pool, row: OutboxRow): Promise<void> {
  const nextAttempt = row.attempts + 1;
  const delaySeconds = Math.min(300, 2 ** Math.min(nextAttempt, 8));
  await pool.query(
    `UPDATE messaging_outbox
     SET attempts = attempts + 1,
         available_at = now() + ($3 * interval '1 second'),
         dead_lettered_at = CASE WHEN attempts + 1 >= $4 THEN now() ELSE NULL END,
         locked_until = NULL,
         lock_token = NULL,
         last_error_code = 'REDIS_PUBLISH_FAILED'
     WHERE id = $1 AND lock_token = $2 AND published_at IS NULL`,
    [row.id, row.lock_token, delaySeconds, maxAttempts],
  );
}

async function main(): Promise<void> {
  if (!enabled) {
    process.stdout.write("messaging outbox worker disabled; set MESSAGING_OUTBOX_WORKER_ENABLED=true to run\n");
    return;
  }
  if (!databaseUrl || !redisUrl) throw new Error("DATABASE_URL and REDIS_URL are required when the outbox worker is enabled.");

  const pool = new Pool({
    connectionString: databaseUrl,
    max: 3,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined,
  });
  const redis = createClient({ url: redisUrl });
  redis.on("error", () => process.stderr.write("messaging outbox Redis connection error\n"));
  let stopping = false;
  process.once("SIGINT", () => { stopping = true; });
  process.once("SIGTERM", () => { stopping = true; });

  try {
    await redis.connect();
    process.stdout.write("messaging outbox worker connected; channel=" + channel + "\n");
    while (!stopping) {
      let rows: OutboxRow[] = [];
      try {
        rows = await claimBatch(pool);
      } catch {
        process.stderr.write("messaging outbox claim failed\n");
      }
      for (const row of rows) {
        if (stopping) break;
        try {
          if (row.event_type !== "message.created" || !row.payload || typeof row.payload !== "object" || Array.isArray(row.payload)) {
            throw new Error("OUTBOX_PAYLOAD_INVALID");
          }
          await redis.publish(channel, JSON.stringify({
            eventId: row.id,
            eventType: row.event_type,
            conversationId: row.conversation_id,
            messageId: row.message_id,
            createdAt: row.payload.createdAt,
          }));
          await markPublished(pool, row);
        } catch {
          await markFailed(pool, row).catch(() => {
            process.stderr.write("messaging outbox failure state update failed; lease will expire\n");
          });
          process.stderr.write("messaging outbox event failed; eventId=" + row.id + "\n");
        }
      }
      if (rows.length === 0) await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  } finally {
    if (redis.isOpen) await redis.quit().catch(() => undefined);
    await pool.end();
    process.stdout.write("messaging outbox worker stopped\n");
  }
}

main().catch((error: unknown) => {
  process.stderr.write((error instanceof Error ? error.message : "Messaging outbox worker failed") + "\n");
  process.exitCode = 1;
});
