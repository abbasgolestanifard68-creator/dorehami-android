import { test } from "node:test";
import assert from "node:assert/strict";
import { BadRequestException, ServiceUnavailableException } from "@nestjs/common";
import { StoriesService } from "../src/modules/stories/stories.service";
import type { DatabaseService } from "../src/modules/database/database.service";
import type { ConfigService } from "@nestjs/config";

function makeService(
  enabled: string,
  handler: (sql: string, values?: unknown[]) => Promise<{ rows: any[]; rowCount: number }>,
) {
  const database = {
    transaction: async (work: (client: { query: typeof handler }) => Promise<unknown>) => work({ query: handler }),
  } as unknown as DatabaseService;
  const config = {
    get: (key: string, fallback?: string) => key === "STORIES_ENABLED" ? enabled : fallback,
  } as unknown as ConfigService;
  return new StoriesService(database, config);
}

test("Stories feed stays disabled unless explicitly enabled", async () => {
  const service = makeService("false", async () => { throw new Error("database must not be queried"); });
  await assert.rejects(() => service.getFeed("viewer"), (error: unknown) =>
    error instanceof ServiceUnavailableException);
});

test("feed query enforces published expiry, accepted friendship and either-direction blocks", async () => {
  const storyId = "11111111-1111-4111-8111-111111111111";
  const seen: { sql: string; values?: unknown[] }[] = [];
  const service = makeService("true", async (sql, values) => {
    seen.push({ sql, values });
    return { rows: [{
      storyId,
      ownerUserId: "22222222-2222-4222-8222-222222222222",
      username: "friend",
      publishedAt: "2026-12-28T08:00:00.000Z",
      expiresAt: "2026-12-29T08:00:00.000Z",
      mediaType: "image/webp",
      viewedByMe: false,
    }], rowCount: 1 };
  });

  const result = await service.getFeed("viewer", undefined, 20);
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].stories[0].id, storyId);
  assert.equal(result.nextCursor, null);
  assert.ok(seen[0].sql.includes("s.status = 'published'"));
  assert.ok(seen[0].sql.includes("s.expires_at > now()"));
  assert.ok(seen[0].sql.includes("fr.status = 'accepted'"));
  assert.ok(seen[0].sql.includes("b.blocker_user_id = $1 AND b.blocked_user_id = s.owner_user_id"));
  assert.ok(seen[0].sql.includes("b.blocker_user_id = s.owner_user_id AND b.blocked_user_id = $1"));
  assert.deepEqual(seen[0].values, ["viewer", null, null, 21]);
  assert.equal("objectKey" in result.groups[0].stories[0], false);
});

test("feed rejects malformed opaque cursors before database access", async () => {
  const service = makeService("true", async () => { throw new Error("database must not be queried"); });
  await assert.rejects(() => service.getFeed("viewer", "not a cursor"), (error: unknown) =>
    error instanceof BadRequestException);
});
