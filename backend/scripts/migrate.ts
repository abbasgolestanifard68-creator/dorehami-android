import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Pool } from "pg";

// A session-level advisory lock serializes independent deploy processes. Use a
// fixed two-int key so all versions of this runner contend on the same lock.
const MIGRATION_LOCK_NAMESPACE = 20_261_228;
const MIGRATION_LOCK_ID = 1;

function checksum(sql: string): string {
  return createHash("sha256").update(sql, "utf8").digest("hex");
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required to run migrations.");

  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 5000,
    ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined,
  });

  const client = await pool.connect();
  let lockAcquired = false;
  try {
    await client.query("SELECT pg_advisory_lock($1, $2)", [MIGRATION_LOCK_NAMESPACE, MIGRATION_LOCK_ID]);
    lockAcquired = true;

    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    await client.query("ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum text");

    const directory = join(process.cwd(), "database", "migrations");
    const migrations = (await readdir(directory))
      .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/.test(name))
      .sort();
    const migrationNames = new Set(migrations);
    const appliedRows = await client.query<{ name: string }>("SELECT name FROM schema_migrations");
    const missingFile = appliedRows.rows.find((row) => !migrationNames.has(row.name));
    if (missingFile) {
      throw new Error("Applied migration file is missing: " + missingFile.name);
    }

    for (const name of migrations) {
      const sql = await readFile(join(directory, name), "utf8");
      const digest = checksum(sql);
      const existing = await client.query<{ checksum: string | null }>(
        "SELECT checksum FROM schema_migrations WHERE name = $1",
        [name],
      );

      if (existing.rowCount) {
        const recorded = existing.rows[0]?.checksum;
        if (recorded === null || recorded === undefined) {
          // One-time baseline for migrations applied before checksum tracking
          // existed. Future edits to this migration are detected on every run.
          await client.query(
            "UPDATE schema_migrations SET checksum = $2 WHERE name = $1 AND checksum IS NULL",
            [name, digest],
          );
        } else if (recorded !== digest) {
          throw new Error(
            "Migration checksum mismatch for " + name +
            ". Applied migration files are immutable; create a new migration instead.",
          );
        }
        continue;
      }

      try {
        await client.query("BEGIN");
        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)",
          [name, digest],
        );
        await client.query("COMMIT");
        process.stdout.write("applied " + name + "\n");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      }
    }
    await client.query("ALTER TABLE schema_migrations ALTER COLUMN checksum SET NOT NULL");
  } finally {
    if (lockAcquired) {
      await client.query("SELECT pg_advisory_unlock($1, $2)", [MIGRATION_LOCK_NAMESPACE, MIGRATION_LOCK_ID]).catch(() => undefined);
    }
    client.release();
    await pool.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write((error instanceof Error ? error.message : "Migration failed") + "\n");
  process.exitCode = 1;
});
