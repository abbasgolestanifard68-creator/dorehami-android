import { test } from "node:test";
import assert from "node:assert/strict";
import { FriendsService } from "../src/modules/friends/friends.service";
import type { DatabaseService } from "../src/modules/database/database.service";

function serviceWithQuery(handler: (sql: string, values?: unknown[]) => Promise<{ rows: any[]; rowCount: number }>) {
  const database = {
    transaction: async (work: (client: { query: typeof handler }) => Promise<unknown>) =>
      work({ query: handler }),
  } as unknown as DatabaseService;
  return new FriendsService(database);
}

test("sending a friend request creates one pending request", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT id FROM users WHERE id")) return { rows: [{ id: "sender" }], rowCount: 1 };
    if (sql.includes("SELECT id FROM users WHERE lower(username)")) return { rows: [{ id: "target" }], rowCount: 1 };
    if (sql.includes("FROM user_blocks")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT friend_request_visibility")) return { rows: [], rowCount: 0 };
    if (sql.includes("INSERT INTO friendship_requests")) return { rows: [{ id: "request-1", requester_user_id: "sender", addressee_user_id: "target", status: "pending" }], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  });

  assert.deepEqual(await service.sendRequest("sender", " Target "), {
    status: "request_sent",
    requestId: "request-1",
  });
});

test("a reverse pending request is not silently auto-accepted", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT id FROM users WHERE id")) return { rows: [{ id: "sender" }], rowCount: 1 };
    if (sql.includes("SELECT id FROM users WHERE lower(username)")) return { rows: [{ id: "target" }], rowCount: 1 };
    if (sql.includes("FROM user_blocks")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT friend_request_visibility")) return { rows: [], rowCount: 0 };
    if (sql.includes("INSERT INTO friendship_requests")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT id, requester_user_id, addressee_user_id, status")) {
      return { rows: [{ id: "existing", requester_user_id: "target", addressee_user_id: "sender", status: "pending" }], rowCount: 1 };
    }
    throw new Error("Unexpected query: " + sql);
  });

  assert.deepEqual(await service.sendRequest("sender", "target"), {
    status: "incoming_request_already_pending",
    requestId: "existing",
  });
});

test("friend request privacy set to nobody hides request eligibility", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT id FROM users WHERE id")) return { rows: [{ id: "sender" }], rowCount: 1 };
    if (sql.includes("SELECT id FROM users WHERE lower(username)")) return { rows: [{ id: "target" }], rowCount: 1 };
    if (sql.includes("FROM user_blocks")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT friend_request_visibility")) return { rows: [{ friend_request_visibility: "nobody" }], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  });

  await assert.rejects(
    () => service.sendRequest("sender", "target"),
    (error: unknown) => typeof error === "object" && error !== null && "status" in error && error.status === 404,
  );
});
