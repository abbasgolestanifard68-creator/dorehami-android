import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Pool, type PoolClient } from "pg";

/**
 * Serialize migration runners across every application replica.
 * Keep this key stable across releases; it is a PostgreSQL advisory-lock key,
 * not a secret or an application/session identifier.
 */
const MIGRATION_ADVISORY_LOCK_KEY = 20261228;

function sha256(content: string): string {
  return createHash("sha256").update(content.replace(/\r\n/g, "\n"), "utf8").digest("hex");
}

async function applyMigrations(client: PoolClient): Promise<void> {
  await client.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name text PRIMARY KEY,
       checksum text,
       applied_at timestamptz NOT NULL DEFAULT now()
     )`,
  );
  // Upgrade databases created by the previous runner without rewriting history.
  await client.query(
    "ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum text",
  );

  const directory = join(process.cwd(), "database", "migrations");
  const migrations = (await readdir(directory))
    .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/.test(name))
    .sort();

  for (const name of migrations) {
    const sql = await readFile(join(directory, name), "utf8");
    const checksum = sha256(sql);
    const existing = await client.query<{ checksum: string | null }>(
      "SELECT checksum FROM schema_migrations WHERE name = $1",
      [name],
    );

    if (existing.rows[0]) {
      const recordedChecksum = existing.rows[0].checksum;
      if (recordedChecksum === null) {
        // Legacy rows predate checksums. Establish a one-time baseline from the
        // current checked-in file; all future edits to this migration will fail.
        await client.query(
          "UPDATE schema_migrations SET checksum = $2 WHERE name = $1 AND checksum IS NULL",
          [name, checksum],
        );
        process.stdout.write("baselined checksum " + name + "\n");
      } else if (recordedChecksum !== checksum) {
        throw new Error(
          `Migration checksum mismatch for ${name}. Applied migrations are immutable; create a new migration instead.`,
        );
      }
      continue;
    }

    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query(
        "INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)",
        [name, checksum],
      );
      await client.query("COMMIT");
      process.stdout.write("applied " + name + "\n");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    }
  }
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required to run migrations.");
  }

  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 5000,
    ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined,
  });

  let client: PoolClient | undefined;
  let lockAcquired = false;
  try {
    client = await pool.connect();
    await client.query(
      "SELECT pg_advisory_lock($1::bigint)",
      [MIGRATION_ADVISORY_LOCK_KEY],
    );
    lockAcquired = true;
    await applyMigrations(client);
  } finally {
    if (client) {
      if (lockAcquired) {
        await client.query(
          "SELECT pg_advisory_unlock($1::bigint)",
          [MIGRATION_ADVISORY_LOCK_KEY],
        ).catch(() => undefined);
      }
      client.release();
    }
    await pool.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write((error instanceof Error ? error.message : "Migration failed") + "\n");
  process.exitCode = 1;
});
