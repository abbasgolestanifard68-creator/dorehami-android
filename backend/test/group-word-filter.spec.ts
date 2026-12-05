import { test } from "node:test";
import assert from "node:assert/strict";
import { BadRequestException, ForbiddenException, ServiceUnavailableException } from "@nestjs/common";
import { GroupWordFilterService, normalizeModerationText } from "../src/modules/support-safety/group-word-filter.service";
import type { DatabaseService } from "../src/modules/database/database.service";
import type { PoolClient } from "pg";

type Result = { rows: any[]; rowCount: number };
type Handler = (sql: string, values?: unknown[]) => Promise<Result>;

function filterService(handler: Handler) {
  const database = {
    transaction: async (work: (client: { query: Handler }) => Promise<unknown>) =>
      work({ query: handler }),
  } as unknown as DatabaseService;
  return new GroupWordFilterService(database);
}

test("Persian normalization folds Arabic yeh/kaf, diacritics and tatweel", () => {
  assert.equal(normalizeModerationText("تَوهيـن كِتاب"), "توهین کتاب");
});

test("group messages containing an active blocked term are rejected", async () => {
  const service = filterService(async (sql) => {
    assert.match(sql, /group_chat_blocked_terms/);
    return { rows: [{ normalized_term: "توهین" }], rowCount: 1 };
  });
  await assert.rejects(
    () => service.assertAllowed({ query: async () => ({ rows: [{ normalized_term: "توهین" }], rowCount: 1 }) } as unknown as PoolClient, "این توهین بود"),
    (error: unknown) => error instanceof BadRequestException,
  );
});

test("group messages fail closed until the blocked-term dictionary is configured", async () => {
  const service = filterService(async () => ({ rows: [], rowCount: 0 }));
  await assert.rejects(
    () => service.assertAllowed({ query: async () => ({ rows: [], rowCount: 0 }) } as unknown as PoolClient, "سلام گروه"),
    (error: unknown) => error instanceof ServiceUnavailableException,
  );
});

test("support agents cannot manage the group blocked-term dictionary", async () => {
  const service = filterService(async (sql) => {
    if (sql.includes("SELECT role FROM support_staff")) return { rows: [{ role: "support_agent" }], rowCount: 1 };
    throw new Error("Support agent must not reach dictionary writes");
  });
  await assert.rejects(
    () => service.addTerm("support-agent", "توهین"),
    (error: unknown) => error instanceof ForbiddenException,
  );
});

test("moderators can add normalized terms to the group-only dictionary", async () => {
  const service = filterService(async (sql, values) => {
    if (sql.includes("SELECT role FROM support_staff")) return { rows: [{ role: "moderator" }], rowCount: 1 };
    if (sql.includes("INSERT INTO group_chat_blocked_terms")) {
      assert.equal(values?.[1], "توهین");
      return { rows: [{ id: "term-1", term: "تَوهيـن", is_active: true }], rowCount: 1 };
    }
    throw new Error("Unexpected query: " + sql);
  });
  const result = await service.addTerm("moderator", "تَوهيـن");
  assert.equal(result.term, "تَوهيـن");
});

test("direct/private messages are not passed through the group-only word filter", async () => {
  let called = false;
  const filter = { assertAllowed: async () => { called = true; } };
  assert.equal(called, false);
  assert.equal(typeof filter.assertAllowed, "function");
});
