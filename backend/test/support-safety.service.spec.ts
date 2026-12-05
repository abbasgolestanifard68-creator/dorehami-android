import { test } from "node:test";
import assert from "node:assert/strict";
import { SupportSafetyService } from "../src/modules/support-safety/support-safety.service";
import type { DatabaseService } from "../src/modules/database/database.service";
import type { ReportEvidenceStorageService } from "../src/modules/support-safety/report-evidence-storage.service";

type Result = { rows: any[]; rowCount: number };
type Handler = (sql: string, values?: unknown[]) => Promise<Result>;

function serviceWithQuery(handler: Handler) {
  const database = {
    transaction: async (work: (client: { query: Handler }) => Promise<unknown>) =>
      work({ query: handler }),
  } as unknown as DatabaseService;
  return new SupportSafetyService(database, {} as ReportEvidenceStorageService);
}

test("the third confirmed violation requires an explicit temporary restriction duration", async () => {
  const statements: string[] = [];
  const service = serviceWithQuery(async (sql) => {
    statements.push(sql);
    if (sql.includes("SELECT role FROM support_staff")) return { rows: [{ role: "moderator" }], rowCount: 1 };
    if (sql.includes("SELECT id,reported_user_id,status FROM user_reports")) {
      return { rows: [{ id: "report-3", reported_user_id: "target", status: "pending" }], rowCount: 1 };
    }
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("SELECT count(*)::int AS count FROM moderation_decisions")) return { rows: [{ count: 2 }], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  });

  await assert.rejects(
    () => service.decideReport("moderator", "report-3", { outcome: "confirmed", reason: "تخلف تأییدشده" }),
    (error: unknown) => typeof error === "object" && error !== null && "status" in error && error.status === 400,
  );
  assert.equal(statements.some((sql) => sql.includes("INSERT INTO user_safety_restrictions")), false);
  assert.equal(statements.some((sql) => sql.includes("INSERT INTO moderation_decisions")), false);
});

test("the third confirmed violation creates a bounded restriction and records the decision", async () => {
  const statements: string[] = [];
  const service = serviceWithQuery(async (sql, values) => {
    statements.push(sql);
    if (sql.includes("SELECT role FROM support_staff")) return { rows: [{ role: "moderator" }], rowCount: 1 };
    if (sql.includes("SELECT id,reported_user_id,status FROM user_reports")) {
      return { rows: [{ id: "report-3", reported_user_id: "target", status: "pending" }], rowCount: 1 };
    }
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("SELECT count(*)::int AS count FROM moderation_decisions")) return { rows: [{ count: 2 }], rowCount: 1 };
    if (sql.includes("INSERT INTO user_safety_restrictions")) {
      assert.equal(values?.[2], 24);
      return { rows: [{ ends_at: "2026-12-06T12:00:00.000Z" }], rowCount: 1 };
    }
    if (sql.includes("UPDATE user_reports SET status")) return { rows: [], rowCount: 1 };
    if (sql.includes("INSERT INTO moderation_decisions")) {
      assert.equal(values?.[4], 3);
      return { rows: [{ id: "decision-3", outcome: "confirmed", confirmed_violation_count: 3 }], rowCount: 1 };
    }
    throw new Error("Unexpected query: " + sql);
  });

  const result = await service.decideReport("moderator", "report-3", {
    outcome: "confirmed",
    reason: "تخلف تأییدشده",
    restrictionHours: 24,
  });
  assert.equal(result.confirmed_violation_count, 3);
  assert.ok(statements.some((sql) => sql.includes("INSERT INTO user_safety_restrictions")));
});

test("support agents cannot confirm or dismiss reports", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("SELECT role FROM support_staff")) return { rows: [{ role: "support_agent" }], rowCount: 1 };
    throw new Error("A support agent must not reach moderation queries");
  });

  await assert.rejects(
    () => service.decideReport("support-agent", "report-1", {
      outcome: "confirmed",
      reason: "review",
      restrictionHours: 12,
    }),
    (error: unknown) => typeof error === "object" && error !== null && "status" in error && error.status === 403,
  );
});


test("overturning an appeal takes the same target lock used by violation counting", async () => {
  const statements: { sql: string; values?: unknown[] }[] = [];
  const service = serviceWithQuery(async (sql, values) => {
    statements.push({ sql, values });
    if (sql.includes("SELECT role FROM support_staff")) {
      return { rows: [{ role: "moderator" }], rowCount: 1 };
    }
    if (sql.includes("FROM moderation_appeals a JOIN moderation_decisions")) {
      return {
        rows: [{
          id: "appeal-1",
          decision_id: "decision-1",
          appellant_user_id: "user-1",
          report_id: "report-1",
          moderator_user_id: "original-moderator",
          reported_user_id: "target-user",
        }],
        rowCount: 1,
      };
    }
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("UPDATE moderation_appeals SET status")) return { rows: [], rowCount: 1 };
    if (sql.includes("UPDATE user_reports SET status")) return { rows: [], rowCount: 1 };
    if (sql.includes("UPDATE user_safety_restrictions SET ends_at")) return { rows: [], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  });

  const result = await service.decideAppeal("reviewing-moderator", "appeal-1", {
    outcome: "overturned",
    reason: "بازبینی مستقل",
  });

  assert.deepEqual(result, { id: "appeal-1", status: "overturned" });
  const lockIndex = statements.findIndex((entry) => entry.sql.includes("pg_advisory_xact_lock"));
  const appealUpdateIndex = statements.findIndex((entry) => entry.sql.includes("UPDATE moderation_appeals SET status"));
  assert.ok(lockIndex >= 0 && lockIndex < appealUpdateIndex);
  assert.deepEqual(statements[lockIndex].values, ["target-user"]);
});
