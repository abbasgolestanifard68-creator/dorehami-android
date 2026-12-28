import { test } from "node:test";
import assert from "node:assert/strict";
import { StoriesService } from "../src/modules/stories/stories.service";
import type { DatabaseService } from "../src/modules/database/database.service";
import type { ConfigService } from "@nestjs/config";

function makeService(rows: any[]) {
  let seenSql = "";
  let seenValues: unknown[] = [];
  const database = {
    transaction: async (work: (client: any) => Promise<unknown>) => work({
      query: async (sql: string, values: unknown[]) => { seenSql = sql; seenValues = values; return { rows }; },
    }),
  } as unknown as DatabaseService;
  const config = { getOrThrow: () => "test-only-cursor-signing-secret-32chars" } as unknown as ConfigService;
  return { service: new StoriesService(database, config), getQuery: () => ({ sql: seenSql, values: seenValues }) };
}

test("feed groups authorized story rows by owner and exposes safe metadata", async () => {
  const { service, getQuery } = makeService([
    { id: "11111111-1111-4111-8111-111111111111", owner_id: "owner-a", owner_display_name: "A", media_type: "image/jpeg", published_at: new Date("2026-12-28T10:00:00Z"), expires_at: new Date("2026-12-29T10:00:00Z"), viewed_by_me: false },
    { id: "22222222-2222-4222-8222-222222222222", owner_id: "owner-a", owner_display_name: "A", media_type: "image/webp", published_at: new Date("2026-12-28T09:00:00Z"), expires_at: new Date("2026-12-29T09:00:00Z"), viewed_by_me: true },
    { id: "33333333-3333-4333-8333-333333333333", owner_id: "owner-b", owner_display_name: "B", media_type: "image/png", published_at: new Date("2026-12-28T08:00:00Z"), expires_at: new Date("2026-12-29T08:00:00Z"), viewed_by_me: false },
  ]);
  const result = await service.getFeed("viewer-id");
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].stories.length, 2);
  assert.equal(result.items[0].stories[1].viewedByMe, true);
  assert.equal(result.nextCursor, null);
  const query = getQuery();
  assert.match(query.sql, /fr\.status = 'accepted'/);
  assert.match(query.sql, /NOT EXISTS\s*\(\s*SELECT 1 FROM user_blocks/);
  assert.match(query.sql, /s\.expires_at > now\(\)/);
  assert.equal(query.values[0], "viewer-id");
});

test("feed pagination emits a signed opaque cursor when more rows exist", async () => {
  const rows = Array.from({ length: 31 }, (_, index) => ({
    id: `11111111-1111-4111-8111-${String(index + 1).padStart(12, "0")}`,
    owner_id: "owner", owner_display_name: "Owner", media_type: "image/jpeg",
    published_at: new Date(Date.UTC(2026, 11, 28, 10, 0, 0) - index * 1000),
    expires_at: new Date(Date.UTC(2026, 11, 29, 10, 0, 0) - index * 1000), viewed_by_me: false,
  }));
  const { service, getQuery } = makeService(rows);
  const result = await service.getFeed("viewer-id");
  assert.equal(result.items[0].stories.length, 30);
  assert.ok(result.nextCursor);
  await service.getFeed("viewer-id", result.nextCursor!);
  const query = getQuery();
  assert.equal(typeof query.values[1], "string");
  assert.match(String(query.values[2]), /^[0-9a-f-]{36}$/i);
});

test("feed rejects tampered cursors before database access", async () => {
  const { service } = makeService([]);
  await assert.rejects(() => service.getFeed("viewer-id", "eyJpZCI6ImZha2UifQ.bad-signature"), (error: unknown) => typeof error === "object" && error !== null && "getStatus" in error && typeof error.getStatus === "function" && error.getStatus() === 400);
});
