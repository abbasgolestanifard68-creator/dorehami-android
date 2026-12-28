import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";
import { DatabaseService } from "../src/modules/database/database.service";
import { StoriesService } from "../src/modules/stories/stories.service";

const databaseUrl = process.env.DATABASE_URL;

test("Stories feed returns only current, active, unblocked mutual friends", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;
  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const suffix = randomUUID().replace(/-/g, "").slice(0, 10);
  const usernames = ["viewer", "friend", "blocked", "stranger", "expired", "suspended"].map((name, i) => `st_${name}_${i}_${suffix}`);
  let userIds: string[] = [];
  let storyIds: string[] = [];
  try {
    const users = await pool.query(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       SELECT username, now(), 'test' FROM unnest($1::varchar[]) AS names(username)
       RETURNING id, username`,
      [usernames],
    );
    const userByName = new Map(users.rows.map((row) => [row.username, row.id]));
    userIds = usernames.map((username) => userByName.get(username)!);
    assert.equal(userIds.length, 6);
    const [viewer, friend, blocked, stranger, expired, suspended] = userIds;

    await pool.query(
      `INSERT INTO friendship_requests (requester_user_id, addressee_user_id, status, accepted_at)
       VALUES ($1, $2, 'accepted', now()), ($1, $3, 'accepted', now()), ($1, $4, 'accepted', now()), ($1, $5, 'accepted', now())`,
      [viewer, friend, blocked, expired, suspended],
    );
    await pool.query("INSERT INTO user_blocks (blocker_user_id, blocked_user_id) VALUES ($1, $2)", [blocked, viewer]);
    await pool.query("UPDATE users SET status = 'suspended' WHERE id = $1", [suspended]);

    const storyRows = await pool.query(
      `INSERT INTO stories (owner_user_id, status, object_key, object_version_id, media_type, size_bytes, created_at, published_at, expires_at)
       VALUES
         ($1, 'published', $6, 'v1', 'image/jpeg', 100, now() - interval '2 hours', now() - interval '1 hour', now() + interval '23 hours'),
         ($2, 'published', $7, 'v1', 'image/jpeg', 100, now() - interval '2 hours', now() - interval '1 hour', now() + interval '23 hours'),
         ($3, 'published', $8, 'v1', 'image/jpeg', 100, now() - interval '2 hours', now() - interval '1 hour', now() + interval '23 hours'),
         ($4, 'published', $9, 'v1', 'image/jpeg', 100, now() - interval '26 hours', now() - interval '25 hours', now() - interval '1 hour'),
         ($5, 'published', $10, 'v1', 'image/jpeg', 100, now() - interval '2 hours', now() - interval '1 hour', now() + interval '23 hours')
       RETURNING id`,
      [friend, blocked, stranger, expired, suspended,
       `stories/${suffix}/friend`, `stories/${suffix}/blocked`, `stories/${suffix}/stranger`,
       `stories/${suffix}/expired`, `stories/${suffix}/suspended`],
    );
    storyIds = storyRows.rows.map((row) => row.id);

    const config = { get: (key: string) => key === "DATABASE_URL" ? databaseUrl : undefined,
      getOrThrow: () => "test-only-cursor-signing-secret-32chars" } as unknown as ConfigService;
    const database = new DatabaseService(config);
    try {
      const service = new StoriesService(database, config);
      const feed = await service.getFeed(viewer);
      assert.deepEqual(feed.items.map((group) => group.ownerId), [friend]);
      assert.equal(feed.items[0].stories.length, 1);
      assert.equal(feed.items[0].stories[0].mediaType, "image/jpeg");
    } finally {
      await database.onModuleDestroy();
    }
  } finally {
    if (storyIds.length) await pool.query("DELETE FROM stories WHERE id = ANY($1::uuid[])", [storyIds]);
    if (userIds.length) {
      await pool.query("DELETE FROM friendship_requests WHERE requester_user_id = ANY($1::uuid[]) OR addressee_user_id = ANY($1::uuid[])", [userIds]);
      await pool.query("DELETE FROM user_blocks WHERE blocker_user_id = ANY($1::uuid[]) OR blocked_user_id = ANY($1::uuid[])", [userIds]);
      await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
    }
    await pool.end();
  }
});
