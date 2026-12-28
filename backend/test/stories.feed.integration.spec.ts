import { ForbiddenException } from "@nestjs/common";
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
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6);
  const usernames = [
    "viewer", "friend", "blocked_by_owner", "blocked_by_viewer",
    "stranger", "pending", "removed", "expired", "suspended",
  ].map((name, i) => `st_${name}_${i}_${suffix}`);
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
    assert.equal(userIds.length, 9);
    const [viewer, friend, blockedByOwner, blockedByViewer, , pending, removed, expired, suspended] = userIds;

    await pool.query(
      `INSERT INTO friendship_requests (requester_user_id, addressee_user_id, status, accepted_at)
       VALUES
         ($1, $2, 'accepted', now()),
         ($1, $3, 'accepted', now()),
         ($1, $4, 'accepted', now()),
         ($1, $5, 'pending', NULL),
         ($1, $6, 'removed', NULL),
         ($1, $7, 'accepted', now()),
         ($1, $8, 'accepted', now())`,
      [viewer, friend, blockedByOwner, blockedByViewer, pending, removed, expired, suspended],
    );
    await pool.query(
      "INSERT INTO user_blocks (blocker_user_id, blocked_user_id) VALUES ($1, $2), ($3, $4)",
      [blockedByOwner, viewer, viewer, blockedByViewer],
    );
    await pool.query("UPDATE users SET status = 'suspended' WHERE id = $1", [suspended]);

    const storyRows = await pool.query(
      `INSERT INTO stories (owner_user_id, status, object_key, object_version_id, media_type, size_bytes, created_at, published_at, expires_at)
       VALUES
         ($1, 'published', $9, 'v1', 'image/jpeg', 100, now() - interval '2 hours', now() - interval '1 hour', now() + interval '23 hours'),
         ($2, 'published', $10, 'v1', 'image/jpeg', 100, now() - interval '2 hours', now() - interval '1 hour', now() + interval '23 hours'),
         ($3, 'published', $11, 'v1', 'image/jpeg', 100, now() - interval '2 hours', now() - interval '1 hour', now() + interval '23 hours'),
         ($4, 'published', $12, 'v1', 'image/jpeg', 100, now() - interval '2 hours', now() - interval '1 hour', now() + interval '23 hours'),
         ($5, 'published', $13, 'v1', 'image/jpeg', 100, now() - interval '2 hours', now() - interval '1 hour', now() + interval '23 hours'),
         ($6, 'published', $14, 'v1', 'image/jpeg', 100, now() - interval '2 hours', now() - interval '1 hour', now() + interval '23 hours'),
         ($7, 'published', $15, 'v1', 'image/jpeg', 100, now() - interval '26 hours', now() - interval '25 hours', now() - interval '1 hour'),
         ($8, 'published', $16, 'v1', 'image/jpeg', 100, now() - interval '2 hours', now() - interval '1 hour', now() + interval '23 hours')
       RETURNING id`,
      [friend, blockedByOwner, blockedByViewer, userByName.get(usernames[4])!, pending, removed, expired, suspended,
       `stories/${suffix}/friend`, `stories/${suffix}/blocked-by-owner`, `stories/${suffix}/blocked-by-viewer`,
       `stories/${suffix}/stranger`, `stories/${suffix}/pending`, `stories/${suffix}/removed`,
       `stories/${suffix}/expired`, `stories/${suffix}/suspended`],
    );
    storyIds = storyRows.rows.map((row) => row.id);

    const config = {
      get: (key: string) => key === "DATABASE_URL" ? databaseUrl : undefined,
      getOrThrow: () => "test-only-cursor-signing-secret-32chars",
    } as unknown as ConfigService;
    const database = new DatabaseService(config);
    try {
      const service = new StoriesService(database, config);
      const feed = await service.getFeed(viewer);
      assert.deepEqual(feed.items.map((group) => group.ownerId), [friend]);
      assert.equal(feed.items[0].stories.length, 1);
      assert.equal(feed.items[0].stories[0].mediaType, "image/jpeg");

      await pool.query("UPDATE users SET status = 'suspended' WHERE id = $1", [viewer]);
      await assert.rejects(
        () => service.getFeed(viewer),
        (error: unknown) => error instanceof ForbiddenException && error.getStatus() === 403,
      );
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


test("feed cursor does not duplicate an owner viewed after the first page snapshot", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;
  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6);
  const usernames = ["viewer", ...Array.from({ length: 21 }, (_, index) => `owner_${index}`)]
    .map((name, index) => `pg_${name}_${index}_${suffix}`);
  let userIds: string[] = [];
  let storyIds: string[] = [];
  let viewedStoryId: string | undefined;
  try {
    const users = await pool.query(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       SELECT username, now(), 'test' FROM unnest($1::varchar[]) AS names(username)
       RETURNING id, username`,
      [usernames],
    );
    const byName = new Map(users.rows.map((row) => [row.username, row.id]));
    userIds = usernames.map((username) => byName.get(username)!);
    const viewer = userIds[0];
    const ownerIds = userIds.slice(1);
    await pool.query(
      `INSERT INTO friendship_requests (requester_user_id, addressee_user_id, status, accepted_at)
       SELECT $1, owner_id, 'accepted', now()
       FROM unnest($2::uuid[]) AS owners(owner_id)`,
      [viewer, ownerIds],
    );
    const stories = await pool.query(
      `INSERT INTO stories
         (owner_user_id, status, object_key, object_version_id, media_type, size_bytes, created_at, published_at, expires_at)
       SELECT owner_id, 'published', 'stories/' || $2 || '/' || owner_id::text, 'v1', 'image/jpeg', 100,
         now() - (ord * interval '1 minute') - interval '1 hour',
         now() - (ord * interval '1 minute'),
         now() - (ord * interval '1 minute') + interval '24 hours'
       FROM unnest($1::uuid[]) WITH ORDINALITY AS owners(owner_id, ord)
       RETURNING id, owner_user_id`,
      [ownerIds, suffix],
    );
    storyIds = stories.rows.map((row) => row.id);
    viewedStoryId = stories.rows.find((row) => row.owner_user_id === ownerIds[0])?.id;
    assert.ok(viewedStoryId);

    const config = {
      get: (key: string) => key === "DATABASE_URL" ? databaseUrl : undefined,
      getOrThrow: () => "test-only-cursor-signing-secret-32chars",
    } as unknown as ConfigService;
    const database = new DatabaseService(config);
    try {
      const service = new StoriesService(database, config);
      const firstPage = await service.getFeed(viewer);
      assert.equal(firstPage.items.length, 20);
      assert.ok(firstPage.nextCursor);
      assert.ok(firstPage.items.some((group) => group.ownerId === ownerIds[0]));

      await pool.query(
        "INSERT INTO story_views (story_id, viewer_user_id, viewed_at) VALUES ($1, $2, clock_timestamp())",
        [viewedStoryId, viewer],
      );

      const secondPage = await service.getFeed(viewer, firstPage.nextCursor!);
      assert.ok(secondPage.items.some((group) => group.ownerId === ownerIds[20]));
      assert.ok(!secondPage.items.some((group) => group.ownerId === ownerIds[0]));
    } finally {
      await database.onModuleDestroy();
    }
  } finally {
    if (viewedStoryId) await pool.query("DELETE FROM story_views WHERE story_id = $1", [viewedStoryId]);
    if (storyIds.length) await pool.query("DELETE FROM stories WHERE id = ANY($1::uuid[])", [storyIds]);
    if (userIds.length) {
      await pool.query("DELETE FROM friendship_requests WHERE requester_user_id = ANY($1::uuid[]) OR addressee_user_id = ANY($1::uuid[])", [userIds]);
      await pool.query("DELETE FROM user_blocks WHERE blocker_user_id = ANY($1::uuid[]) OR blocked_user_id = ANY($1::uuid[])", [userIds]);
      await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
    }
    await pool.end();
  }
});
