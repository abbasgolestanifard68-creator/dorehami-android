import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { test } from "node:test";
import assert from "node:assert/strict";
import { StoriesService } from "../src/modules/stories/stories.service";
import type { DatabaseService } from "../src/modules/database/database.service";
import type { ConfigService } from "@nestjs/config";

function makeService(rows: any[], viewerEligible = true) {
  let seenSql = "";
  let seenValues: unknown[] = [];
  const database = {
    transaction: async (work: (client: any) => Promise<unknown>) => work({
      query: async (sql: string, values: unknown[]) => {
        seenSql = sql;
        seenValues = values;
        if (sql.includes("FOR SHARE")) return { rows: viewerEligible ? [{ id: values[0] }] : [] };
        return { rows };
      },
    }),
  } as unknown as DatabaseService;
  const config = { getOrThrow: () => "test-only-cursor-signing-secret-32chars" } as unknown as ConfigService;
  return { service: new StoriesService(database, config), getQuery: () => ({ sql: seenSql, values: seenValues }) };
}

test("feed groups all rows per owner and returns safe metadata only", async () => {
  const { service, getQuery } = makeService([
    { id: "11111111-1111-4111-8111-111111111111", owner_id: "owner-a", owner_display_name: "A", media_type: "image/jpeg", published_at: new Date("2026-12-28T10:00:00Z"), expires_at: new Date("2026-12-29T10:00:00Z"), viewed_by_me: false, latest_published_at: new Date("2026-12-28T10:00:00Z"), has_unread: true, snapshot_at: new Date("2026-12-28T11:00:00Z") },
    { id: "22222222-2222-4222-8222-222222222222", owner_id: "owner-a", owner_display_name: "A", media_type: "image/webp", published_at: new Date("2026-12-28T09:00:00Z"), expires_at: new Date("2026-12-29T09:00:00Z"), viewed_by_me: true, has_unread: true, latest_published_at: new Date("2026-12-28T10:00:00Z"), snapshot_at: new Date("2026-12-28T11:00:00Z") },
    { id: "33333333-3333-4333-8333-333333333333", owner_id: "owner-b", owner_display_name: "B", media_type: "image/png", published_at: new Date("2026-12-28T08:00:00Z"), expires_at: new Date("2026-12-29T08:00:00Z"), viewed_by_me: false, latest_published_at: new Date("2026-12-28T08:00:00Z"), has_unread: true, snapshot_at: new Date("2026-12-28T11:00:00Z") },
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
  assert.match(query.sql, /eligible_owners/);
  assert.match(query.sql, /sv\\.viewed_at <= fs\\.snapshot_at/);
  assert.match(query.sql, /BOOL_OR\(NOT viewed_by_me\)/);
  assert.match(query.sql, /sv\.viewed_at <= fs\.snapshot_at/);
  assert.match(query.sql, /ORDER BY has_unread DESC, latest_published_at DESC, owner_id ASC/);
  assert.doesNotMatch(query.sql, /object_key|object_version_id|signed_url/i);
  assert.equal(query.values[0], "viewer-id");
});

test("feed pagination is by complete owner groups with a signed snapshot cursor", async () => {
  const rows = Array.from({ length: 31 }, (_, index) => {
    const publishedAt = new Date(Date.UTC(2026, 11, 28, 10, 0, 0) - index * 1000);
    return {
      id: `11111111-1111-4111-8111-${String(index + 1).padStart(12, "0")}`,
      owner_id: `22222222-2222-4222-8222-${String(index + 1).padStart(12, "0")}`,
      owner_display_name: `Owner ${index}`,
      media_type: "image/jpeg",
      published_at: publishedAt,
      expires_at: new Date(publishedAt.getTime() + 24 * 60 * 60 * 1000),
      viewed_by_me: false,
      latest_published_at: publishedAt,
      has_unread: true,
      snapshot_at: new Date("2026-12-28T11:00:00Z"),
    };
  });
  const { service, getQuery } = makeService(rows);
  const result = await service.getFeed("viewer-id");
  assert.equal(result.items.length, 20);
  assert.equal(result.items[0].stories.length, 1);
  assert.ok(result.nextCursor);
  await service.getFeed("viewer-id", result.nextCursor!);
  const query = getQuery();
  assert.equal(typeof query.values[1], "string");
  assert.equal(query.values[2], true);
  assert.equal(typeof query.values[3], "string");
  assert.match(String(query.values[4]), /^[0-9a-f-]{36}$/i);

  await assert.rejects(
    () => service.getFeed("different-viewer", result.nextCursor!),
    (error: unknown) => error instanceof BadRequestException && error.getStatus() === 400,
  );
});

test("ineligible viewers receive the documented 403 response", async () => {
  const { service } = makeService([], false);
  await assert.rejects(
    () => service.getFeed("suspended-viewer"),
    (error: unknown) => error instanceof ForbiddenException && error.getStatus() === 403,
  );
});

test("feed rejects tampered cursors before database access", async () => {
  const { service } = makeService([]);
  await assert.rejects(
    () => service.getFeed("viewer-id", "eyJpZCI6ImZha2UifQ.bad-signature"),
    (error: unknown) => error instanceof BadRequestException && error.getStatus() === 400,
  );
});
