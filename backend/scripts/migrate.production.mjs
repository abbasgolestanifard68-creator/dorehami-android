import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";

const { Pool } = pg;
const LOCK_ID = 7241938601201n;

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required to run migrations.");

  const useTls = process.env.DATABASE_SSL === "true";
  const tlsHost = process.env.DATABASE_TLS_HOST?.trim();
  const resolvedConnectionString = useTls && tlsHost
    ? (() => {
        const url = new URL(connectionString);
        url.hostname = tlsHost;
        url.searchParams.delete("sslmode");
        url.searchParams.delete("sslrootcert");
        return url.toString();
      })()
    : connectionString;

  const pool = new Pool({
    connectionString: resolvedConnectionString,
    max: 1,
    connectionTimeoutMillis: 10000,
    ssl: useTls ? { rejectUnauthorized: true } : undefined,
  });

  const client = await pool.connect();
  let locked = false;
  try {
    await client.query("SELECT pg_advisory_lock($1::bigint)", [LOCK_ID.toString()]);
    locked = true;
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"
    );

    const directory = join(process.cwd(), "database", "migrations");
    const migrations = (await readdir(directory))
      .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/.test(name))
      .sort();

    for (const name of migrations) {
      const existing = await client.query("SELECT 1 FROM schema_migrations WHERE name = $1", [name]);
      if (existing.rowCount) continue;

      const sql = await readFile(join(directory, name), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
        await client.query("COMMIT");
        process.stdout.write("applied " + name + "\n");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      }
    }
  } finally {
    if (locked) await client.query("SELECT pg_advisory_unlock($1::bigint)", [LOCK_ID.toString()]).catch(() => undefined);
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  process.stderr.write((error instanceof Error ? error.message : "Migration failed") + "\n");
  process.exitCode = 1;
});
