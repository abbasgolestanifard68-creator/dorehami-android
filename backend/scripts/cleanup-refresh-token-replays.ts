import { Pool } from "pg";

function cleanupBatchSize(): number {
  const raw = process.env.REFRESH_REPLAY_CLEANUP_BATCH_SIZE;
  const value = raw === undefined || raw === "" ? 5_000 : Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 20_000) {
    throw new Error("REFRESH_REPLAY_CLEANUP_BATCH_SIZE must be an integer between 1 and 20000.");
  }
  return value;
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required to clean refresh replay records.");

  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 5_000,
    ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined,
  });

  try {
    const batchSize = cleanupBatchSize();
    const result = await pool.query(
      `WITH expired AS (
         SELECT ctid
         FROM refresh_token_replays
         WHERE expires_at <= now()
         ORDER BY expires_at ASC
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       DELETE FROM refresh_token_replays AS replay
       USING expired
       WHERE replay.ctid = expired.ctid
       RETURNING 1`,
      [batchSize],
    );
    process.stdout.write(JSON.stringify({
      deleted: result.rowCount ?? 0,
      batchSize,
      moreMayRemain: (result.rowCount ?? 0) === batchSize,
    }) + "\\n");
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write((error instanceof Error ? error.message : "Refresh replay cleanup failed") + "\\n");
  process.exitCode = 1;
});
