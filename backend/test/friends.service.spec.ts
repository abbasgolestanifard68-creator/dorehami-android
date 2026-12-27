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
    if (sql.includes("WHERE id = ANY($1::uuid[])")) return { rows: [{ id: "sender" }, { id: "target" }], rowCount: 2 };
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
    if (sql.includes("WHERE id = ANY($1::uuid[])")) return { rows: [{ id: "sender" }, { id: "target" }], rowCount: 2 };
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
    if (sql.includes("WHERE id = ANY($1::uuid[])")) return { rows: [{ id: "sender" }, { id: "target" }], rowCount: 2 };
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


test("only the addressee can accept a pending request", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("SELECT id, requester_user_id, addressee_user_id, status FROM friendship_requests WHERE id = $1")) {
      return { rows: [{ id: "request-2", requester_user_id: "sender", addressee_user_id: "recipient", status: "pending" }], rowCount: 1 };
    }
    throw new Error("Unexpected query: " + sql);
  });

  await assert.rejects(
    () => service.acceptRequest("sender", "request-2"),
    (error: unknown) => typeof error === "object" && error !== null && "status" in error && error.status === 404,
  );
});

test("acceptance rechecks blocks while holding the pair lock", async () => {
  const seen: string[] = [];
  const service = serviceWithQuery(async (sql) => {
    seen.push(sql);
    if (sql.includes("SELECT id, requester_user_id, addressee_user_id, status FROM friendship_requests WHERE id = $1")) {
      if (sql.includes("FOR UPDATE")) return { rows: [{ id: "request-3", requester_user_id: "sender", addressee_user_id: "recipient", status: "pending" }], rowCount: 1 };
      return { rows: [{ id: "request-3", requester_user_id: "sender", addressee_user_id: "recipient", status: "pending" }], rowCount: 1 };
    }
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("FROM user_blocks")) return { rows: [], rowCount: 0 };
    if (sql.includes("UPDATE friendship_requests")) return { rows: [], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  });

  assert.deepEqual(await service.acceptRequest("recipient", "request-3"), { status: "friends" });
  assert.ok(seen.findIndex((sql) => sql.includes("pg_advisory_xact_lock")) < seen.findIndex((sql) => sql.includes("FOR UPDATE")));
  assert.ok(seen.some((sql) => sql.includes("FROM user_blocks")));
});

test("friends-of-friends privacy requires an unblocked mutual friend", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 0 };
    if (sql.includes("WHERE id = ANY($1::uuid[])")) return { rows: [{ id: "sender" }, { id: "target" }], rowCount: 2 };
    if (sql.includes("SELECT id FROM users WHERE lower(username)")) return { rows: [{ id: "target" }], rowCount: 1 };
    if (sql.includes("FROM user_blocks")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT friend_request_visibility")) return { rows: [{ friend_request_visibility: "friends_of_friends" }], rowCount: 1 };
    if (sql.includes("FROM friendship_requests sender_edge")) return { rows: [], rowCount: 0 };
    throw new Error("Unexpected query: " + sql);
  });

  await assert.rejects(
    () => service.sendRequest("sender", "target"),
    (error: unknown) => typeof error === "object" && error !== null && "status" in error && error.status === 404,
  );
});

test("blocking a user removes accepted friendship and cancels pending requests", async () => {
  const statements: string[] = [];
  const service = serviceWithQuery(async (sql) => {
    statements.push(sql);
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("SELECT id FROM users WHERE id")) return { rows: [{ id: "target" }], rowCount: 1 };
    if (sql.includes("INSERT INTO user_blocks")) return { rows: [], rowCount: 1 };
    if (sql.includes("UPDATE friendship_requests")) return { rows: [], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  });

  assert.deepEqual(await service.blockUser("sender", "target"), { status: "user_blocked" });
  assert.equal(statements.filter((sql) => sql.includes("UPDATE friendship_requests")).length, 2);
  assert.ok(statements.indexOf(statements.find((sql) => sql.includes("pg_advisory_xact_lock"))!) < statements.indexOf(statements.find((sql) => sql.includes("INSERT INTO user_blocks"))!));
});


test("privacy reads default to everyone when no row exists", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("SELECT friend_request_visibility FROM user_privacy_settings")) return { rows: [], rowCount: 0 };
    throw new Error("Unexpected query: " + sql);
  });
  assert.deepEqual(await service.getFriendRequestVisibility("user-1"), { friendRequestVisibility: "everyone" });
});

test("blocked-user list is scoped to the authenticated blocker", async () => {
  const service = serviceWithQuery(async (sql, values) => {
    if (sql.includes("FROM user_blocks b")) {
      assert.deepEqual(values, ["owner-1"]);
      return { rows: [{ id: "blocked-1", username: "blocked_user" }], rowCount: 1 };
    }
    throw new Error("Unexpected query: " + sql);
  });
  assert.deepEqual(await service.listBlockedUsers("owner-1"), {
    blockedUsers: [{ id: "blocked-1", username: "blocked_user" }],
  });
});


test("unblocking serializes on the friendship pair lock", async () => {
  const seen: string[] = [];
  const service = serviceWithQuery(async (sql, values) => {
    seen.push(sql);
    if (sql.includes("pg_advisory_xact_lock")) {
      assert.deepEqual(values, ["owner", "blocked"]);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("DELETE FROM user_blocks")) {
      return { rows: [{ blocked_user_id: "blocked" }], rowCount: 1 };
    }
    throw new Error("Unexpected query: " + sql);
  });

  assert.deepEqual(await service.unblockUser("owner", "blocked"), { status: "user_unblocked" });
  assert.equal(seen.length, 2);
  assert.ok(seen[0].includes("pg_advisory_xact_lock"));
  assert.ok(seen[1].includes("DELETE FROM user_blocks"));
});

test("a user cannot unblock themselves", async () => {
  const service = serviceWithQuery(async () => {
    throw new Error("No database query should run");
  });

  await assert.rejects(
    () => service.unblockUser("same-user", "same-user"),
    (error: unknown) => typeof error === "object" && error !== null && "status" in error && error.status === 400,
  );
});

test("privacy updates lock the account row before changing request visibility", async () => {
  const seen: string[] = [];
  const service = serviceWithQuery(async (sql, values) => {
    seen.push(sql);
    if (sql.includes("SELECT id FROM users WHERE id = $1 FOR UPDATE")) {
      assert.deepEqual(values, ["owner"]);
      return { rows: [{ id: "owner" }], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO user_privacy_settings")) {
      assert.deepEqual(values, ["owner", "nobody"]);
      return { rows: [], rowCount: 1 };
    }
    throw new Error("Unexpected query: " + sql);
  });

  assert.deepEqual(await service.setFriendRequestVisibility("owner", "nobody"), {
    friendRequestVisibility: "nobody",
  });
  assert.equal(seen.length, 2);
  assert.ok(seen[0].includes("FOR UPDATE"));
  assert.ok(seen[1].includes("INSERT INTO user_privacy_settings"));
});

test("privacy update fails closed when the account row is missing", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("SELECT id FROM users WHERE id = $1 FOR UPDATE")) {
      return { rows: [], rowCount: 0 };
    }
    throw new Error("Privacy upsert must not run for a missing account");
  });

  await assert.rejects(
    () => service.setFriendRequestVisibility("missing-user", "nobody"),
    (error: unknown) => typeof error === "object" && error !== null && "status" in error && error.status === 404,
  );
});

test("friends-of-friends requires the mutual friend account to be active and age-verified", async () => {
  let mutualFriendGateChecked = false;
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 0 };
    if (sql.includes("WHERE id = ANY($1::uuid[])")) return { rows: [{ id: "sender" }, { id: "target" }], rowCount: 2 };
    if (sql.includes("SELECT id FROM users WHERE lower(username)")) return { rows: [{ id: "target" }], rowCount: 1 };
    if (sql.includes("FROM friendship_requests sender_edge")) {
      mutualFriendGateChecked =
        sql.includes("FROM users mutual_user") &&
        sql.includes("mutual_user.status = 'active'") &&
        sql.includes("mutual_user.age_verified_at IS NOT NULL");
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes("FROM user_blocks")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT friend_request_visibility")) return { rows: [{ friend_request_visibility: "friends_of_friends" }], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  });

  await assert.rejects(
    () => service.sendRequest("sender", "target"),
    (error: unknown) => typeof error === "object" && error !== null && "status" in error && error.status === 404,
  );
  assert.equal(mutualFriendGateChecked, true);
});



test("search by account ID returns only a safe active profile", async () => {
  const service = serviceWithQuery(async (sql, values) => {
    if (sql.includes("FROM users u") && sql.includes("lower(u.username)")) {
      assert.deepEqual(values, ["friend_1", "requester"]);
      assert.ok(sql.includes("u.id <> $2"));
      assert.ok(sql.includes("FROM user_blocks"));
      return { rows: [{ id: "target", username: "friend_1", firstName: "Sara", lastName: "Test" }], rowCount: 1 };
    }
    throw new Error("Unexpected query: " + sql);
  });
  assert.deepEqual(await service.searchUser("requester", "username", "@Friend_1"), {
    user: { id: "target", username: "friend_1", firstName: "Sara", lastName: "Test" },
  });
});

test("search by Iranian mobile normalizes Persian digits and requires prior verification", async () => {
  const service = serviceWithQuery(async (sql, values) => {
    if (sql.includes("FROM users u") && sql.includes("u.phone_e164 = $1")) {
      assert.deepEqual(values, ["+989121234567", "requester"]);
      assert.ok(sql.includes("u.phone_verified_at IS NOT NULL"));
      assert.ok(!sql.includes("SELECT u.phone_e164"));
      return { rows: [{ id: "target", username: "friend_2", firstName: "Ali", lastName: "Test" }], rowCount: 1 };
    }
    throw new Error("Unexpected query: " + sql);
  });
  assert.deepEqual(await service.searchUser("requester", "phone", "۰۹۱۲۱۲۳۴۵۶۷"), {
    user: { id: "target", username: "friend_2", firstName: "Ali", lastName: "Test" },
  });
});

test("phone search rejects malformed values before querying the database", async () => {
  const service = serviceWithQuery(async () => { throw new Error("No database query should run"); });
  await assert.rejects(
    () => service.searchUser("requester", "phone", "not-a-phone"),
    (error: unknown) => typeof error === "object" && error !== null && "status" in error && error.status === 400,
  );
});
