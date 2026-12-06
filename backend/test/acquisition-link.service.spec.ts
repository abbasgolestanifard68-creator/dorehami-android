import { test } from "node:test";
import assert from "node:assert/strict";
import { BadRequestException, ConflictException } from "@nestjs/common";
import { AcquisitionLinkService } from "../src/modules/finance/acquisition-link.service";
import type { DatabaseService } from "../src/modules/database/database.service";

type QueryResult = { rows: any[]; rowCount: number };
type QueryHandler = (sql: string, values?: unknown[]) => Promise<QueryResult>;

function fixture(handler: QueryHandler) {
  const seen: Array<{ sql: string; values?: unknown[] }> = [];
  const database = {
    transaction: async (work: (client: { query: QueryHandler }) => Promise<unknown>) =>
      work({
        query: async (sql: string, values?: unknown[]) => {
          seen.push({ sql, values });
          return handler(sql, values);
        },
      }),
  } as unknown as DatabaseService;
  return { service: new AcquisitionLinkService(database), seen };
}

test("owner creates a dedicated shareable link only for an active acquisition manager", async () => {
  const f = fixture(async (sql) => {
    if (sql.includes("JOIN user_role_assignments")) return { rows: [{ id: "manager-1" }], rowCount: 1 };
    if (sql.includes("INSERT INTO acquisition_links")) {
      return { rows: [{ id: "link-1", managerUserId: "manager-1", code: "LINK_001" }], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO audit_logs")) return { rows: [], rowCount: 1 };
    throw new Error("Unexpected SQL: " + sql);
  });

  const result = await f.service.create("owner-1", {
    managerUserId: "manager-1",
    code: "LINK_001",
    title: "مدیر جذب اول",
  });

  assert.equal(result.shareUri, "dorehami://join?ref=LINK_001");
  assert.ok(f.seen.some((x) => x.sql.includes("growth.acquisition_link.created")));
});

test("owner cannot create a link for an account without an active acquisition-manager role", async () => {
  const f = fixture(async () => ({ rows: [], rowCount: 0 }));
  await assert.rejects(
    () => f.service.create("owner-1", { managerUserId: "manager-2", code: "LINK_002" }),
    (error: unknown) => error instanceof BadRequestException,
  );
});

test("one manager cannot receive a second active link", async () => {
  const duplicate = Object.assign(new Error("duplicate active link"), {
    code: "23505",
    constraint: "uq_acquisition_links_one_active_per_manager",
  });
  const f = fixture(async (sql) => {
    if (sql.includes("JOIN user_role_assignments")) return { rows: [{ id: "manager-1" }], rowCount: 1 };
    if (sql.includes("INSERT INTO acquisition_links")) throw duplicate;
    throw new Error("Unexpected SQL: " + sql);
  });
  await assert.rejects(
    () => f.service.create("owner-1", { managerUserId: "manager-1", code: "LINK_003" }),
    (error: unknown) => error instanceof ConflictException &&
      (error.getResponse() as { code?: string }).code === "ACQUISITION_MANAGER_ALREADY_HAS_ACTIVE_LINK",
  );
});
