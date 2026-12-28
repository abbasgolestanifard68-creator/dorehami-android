import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";
import { DatabaseService } from "../src/modules/database/database.service";
import { StoriesService } from "../src/modules/stories/stories.service";

const databaseUrl = process.env.DATABASE_URL;

test("feed unread ordering stays stable when a view is recorded between cursor pages", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;
  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const suffix = randomUUID().replace(/-/g, "").slice(0, 8);
  const usernames = Array.from({ length: 22 }, (_, i) => `st_snap_${suffix}_${i}`);
  let userIds: string[] = [];
  let storyIds: string[] = [];
  try {
    const insertedUsers = await pool.query(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       SELECT username, now(), 'test' FROM unnest($1::varchar[]) AS names(username)
       RETURNING id, username`,
      [usernames],
    );
    const byName = new Map(insertedUsers.rows.map((row) => [row.username, row.id]));
    userIds = usernames.map((username) => byName.get(username)!);
    assert.equal(userIds.length, 22);
    const viewerId = userIds[0];
    const ownerIds = userIds.slice(1);

    await pool.query(
      `INSERT INTO friendship_requests (requester_user_id, addressee_user_id, status, accepted_at)
       SELECT $1, owner_id, 'accepted', now() FROM unnest($2::uuid[]) AS owners(owner_id)`,
      [viewerId, ownerIds],
    );

    const objectKeys = ownerIds.map((_, index) => `stories/${suffix}/${index}`);
    const insertedStories = await pool.query(
      `INSERT INTO stories
         (owner_user_id, status, object_key, object_version_id, media_type, size_bytes, created_at, published_at, expires_at)
       SELECT owner_id, 'published', object_key, 'v1', 'image/jpeg', 100,
              now() - interval '2 hours', now() - ord * interval '1 minute', (now() - ord * interval '1 minute') + interval '24 hours'
       FROM unnest($1::uuid[], $2::text[]) WITH ORDINALITY AS items(owner_id, object_key, ord)
       RETURNING id, owner_user_id`,
      [ownerIds, objectKeys],
    );
    storyIds = insertedStories.rows.map((row) => row.id);
    assert.equal(storyIds.length, 21);

    const config = {
      get: (key: string) => key === "DATABASE_URL" ? databaseUrl : undefined,
      getOrThrow: () => "test-only-cursor-signing-secret-32chars",
    } as unknown as ConfigService;
    const database = new DatabaseService(config);
    try {
      const service = new StoriesService(database, config);
      const firstPage = await service.getFeed(viewerId, undefined, 20);
      assert.equal(firstPage.items.length, 20);
      assert.ok(firstPage.nextCursor);

      const firstOwnerStoryId = insertedStories.rows.find((row) => row.owner_user_id === ownerIds[0])!.id;
      await pool.query(
        "INSERT INTO story_views (story_id, viewer_user_id, viewed_at) VALUES ($1, $2, clock_timestamp())",
        [firstOwnerStoryId, viewerId],
      );

      const secondPage = await service.getFeed(viewerId, firstPage.nextCursor!, 20);
      assert.equal(secondPage.items.length, 1);
      assert.equal(secondPage.items[0].ownerId, ownerIds[20]);
      assert.ok(!secondPage.items.some((group) => group.ownerId === ownerIds[0]));
      assert.equal(secondPage.nextCursor, null);
    } finally {
      await database.onModuleDestroy();
    }
  } finally {
    if (storyIds.length) {
      await pool.query("DELETE FROM story_views WHERE story_id = ANY($1::uuid[])", [storyIds]);
      await pool.query("DELETE FROM stories WHERE id = ANY($1::uuid[])", [storyIds]);
    }
    if (userIds.length) {
      await pool.query(
        "DELETE FROM friendship_requests WHERE requester_user_id = ANY($1::uuid[]) OR addressee_user_id = ANY($1::uuid[])",
        [userIds],
      );
      await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
    }
    await pool.end();
  }
});
