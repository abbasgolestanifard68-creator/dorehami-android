import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;
const MIGRATION_ADVISORY_LOCK_KEY = 20261228;

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function waitForExit(child: ReturnType<typeof spawn>): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
}

test("all applied migrations have the SHA-256 of their checked-in SQL file", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    const directory = join(process.cwd(), "database", "migrations");
    const files = (await readdir(directory))
      .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/.test(name))
      .sort();
    const result = await pool.query<{ name: string; checksum: string | null }>(
      "SELECT name, checksum FROM schema_migrations ORDER BY name",
    );
    assert.equal(result.rows.length, files.length, "every checked-in migration must be tracked");
    const byName = new Map(result.rows.map((row) => [row.name, row.checksum]));
    for (const name of files) {
      const sql = await readFile(join(directory, name), "utf8");
      const expected = createHash("sha256").update(sql.replace(/\r\n/g, "\n"), "utf8").digest("hex");
      assert.equal(byName.get(name), expected, "checksum mismatch for " + name);
    }
  } finally {
    await pool.end();
  }
});

test("a second migration process waits for the PostgreSQL advisory lock", {
  skip: !databaseUrl,
  timeout: 30_000,
}, async () => {
  if (!databaseUrl) return;
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  const client = await pool.connect();
  let lockAcquired = false;
  let child: ReturnType<typeof spawn> | undefined;

  try {
    await client.query("SELECT pg_advisory_lock($1::bigint)", [MIGRATION_ADVISORY_LOCK_KEY]);
    lockAcquired = true;

    child = spawn(
      process.platform === "win32" ? "npm.cmd" : "npm",
      ["run", "migrate"],
      {
        cwd: process.cwd(),
        env: process.env,
        stdio: "ignore",
      },
    );
    const childExit = waitForExit(child);

    // Without runner serialization the child completes because CI has already
    // applied all migrations. With the lock it remains blocked until release.
    await delay(1500);
    const remainedBlocked = child.exitCode === null;

    await client.query(
      "SELECT pg_advisory_unlock($1::bigint)",
      [MIGRATION_ADVISORY_LOCK_KEY],
    );
    lockAcquired = false;

    const outcome = await childExit;
    assert.equal(remainedBlocked, true, "the second migration runner must wait for the lock");
    assert.equal(outcome.code, 0, "the waiting runner should finish after the lock is released");
  } finally {
    if (lockAcquired) {
      await client.query(
        "SELECT pg_advisory_unlock($1::bigint)",
        [MIGRATION_ADVISORY_LOCK_KEY],
      ).catch(() => undefined);
    }
    if (child && child.exitCode === null) child.kill();
    client.release();
    await pool.end();
  }
});
