import { test } from "node:test";
import assert from "node:assert/strict";
import { MessagingService } from "../src/modules/messaging/messaging.service";
import { FriendsService } from "../src/modules/friends/friends.service";
import type { GroupWordFilterService } from "../src/modules/support-safety/group-word-filter.service";
import type { DatabaseService } from "../src/modules/database/database.service";

type QueryResult = { rows: any[]; rowCount: number };
type QueryHandler = (sql: string, values?: unknown[]) => Promise<QueryResult>;

function messagingService(handler: QueryHandler) {
  const database = {
    transaction: async (work: (client: { query: QueryHandler }) => Promise<unknown>) =>
      work({ query: handler }),
  } as unknown as DatabaseService;
  return new MessagingService(database, { assertAllowed: async () => undefined } as unknown as GroupWordFilterService);
}

function friendsService(handler: QueryHandler) {
  const database = {
    transaction: async (work: (client: { query: QueryHandler }) => Promise<unknown>) =>
      work({ query: handler }),
  } as unknown as DatabaseService;
  return new FriendsService(database);
}

function createDirectHandler(options: {
  visibility?: "everyone" | "friends_only" | "nobody";
  blocked?: boolean;
  friends?: boolean;
}) {
  const statements: string[] = [];
  const handler: QueryHandler = async (sql) => {
    statements.push(sql);
    if (sql.includes("WHERE id = ANY($1::uuid[])")) {
      return { rows: [{ id: "sender" }, { id: "recipient" }], rowCount: 2 };
    }
    if (sql.includes("SELECT id FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL")) {
      return { rows: [{ id: "sender" }], rowCount: 1 };
    }
    if (sql.includes("SELECT id, lower(username) AS username")) {
      return { rows: [{ id: "recipient", username: "bob" }], rowCount: 1 };
    }
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("FROM user_blocks")) return { rows: options.blocked ? [{ blocked: 1 }] : [], rowCount: options.blocked ? 1 : 0 };
    if (sql.includes("SELECT direct_message_visibility")) {
      return options.visibility
        ? { rows: [{ direct_message_visibility: options.visibility }], rowCount: 1 }
        : { rows: [], rowCount: 0 };
    }
    if (sql.includes("FROM friendship_requests")) return { rows: options.friends ? [{ ok: 1 }] : [], rowCount: options.friends ? 1 : 0 };
    if (sql.includes("SELECT cm.conversation_id")) return { rows: [], rowCount: 0 };
    if (sql.includes("INSERT INTO conversations")) {
      return { rows: [{ id: "conversation-1", kind: "direct", title: null, created_at: new Date() }], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO conversation_members")) return { rows: [], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  };
  return { handler, statements };
}

test("direct-message privacy defaults to everyone and allows a new direct conversation", async () => {
  const { handler } = createDirectHandler({});
  const service = messagingService(handler);
  const result = await service.createConversation("sender", { kind: "direct", usernames: ["bob"] });
  assert.equal(result.existing, false);
  assert.equal(result.kind, "direct");
});

test("a block in either direction prevents starting a direct conversation", async () => {
  const { handler, statements } = createDirectHandler({ blocked: true });
  const service = messagingService(handler);
  await assert.rejects(() => service.createConversation("sender", { kind: "direct", usernames: ["bob"] }));
  assert.equal(statements.some((sql) => sql.includes("INSERT INTO conversations")), false);
});

test("direct-message visibility nobody prevents a new direct conversation", async () => {
  const { handler, statements } = createDirectHandler({ visibility: "nobody" });
  const service = messagingService(handler);
  await assert.rejects(() => service.createConversation("sender", { kind: "direct", usernames: ["bob"] }));
  assert.equal(statements.some((sql) => sql.includes("INSERT INTO conversations")), false);
});

test("friends_only permits direct messages only between accepted friends", async () => {
  const denied = createDirectHandler({ visibility: "friends_only", friends: false });
  await assert.rejects(() => messagingService(denied.handler).createConversation("sender", { kind: "direct", usernames: ["bob"] }));

  const allowed = createDirectHandler({ visibility: "friends_only", friends: true });
  const result = await messagingService(allowed.handler).createConversation("sender", { kind: "direct", usernames: ["bob"] });
  assert.equal(result.existing, false);
});

test("sending to an existing direct conversation rechecks recipient privacy and blocks", async () => {
  const statements: string[] = [];
  const handler: QueryHandler = async (sql) => {
    statements.push(sql);
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("AS restricted")) return { rows: [{ restricted: false }], rowCount: 1 };
    if (sql.includes("SELECT conversation.kind")) return { rows: [{ kind: "direct" }], rowCount: 1 };
    if (sql.includes("SELECT user_id FROM conversation_members")) return { rows: [{ user_id: "recipient" }], rowCount: 1 };
    if (sql.includes("WHERE id = ANY($1::uuid[])")) return { rows: [{ id: "sender" }, { id: "recipient" }], rowCount: 2 };
    if (sql.includes("FROM user_blocks")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT direct_message_visibility")) return { rows: [{ direct_message_visibility: "nobody" }], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  };
  const service = messagingService(handler);
  await assert.rejects(() => service.sendMessage("sender", "conversation-1", {
    clientMessageId: "a7b5fca0-5d1b-4e31-b49d-9c2a08a2f5c2",
    text: "سلام",
  }));
  assert.equal(statements.some((sql) => sql.includes("INSERT INTO chat_messages")), false);
});

test("messaging privacy settings default to everyone", async () => {
  const service = friendsService(async (sql) => {
    if (sql.includes("SELECT direct_message_visibility, call_visibility")) return { rows: [], rowCount: 0 };
    throw new Error("Unexpected query: " + sql);
  });
  assert.deepEqual(await service.getMessagingVisibility("user-1"), {
    directMessageVisibility: "everyone",
    callVisibility: "everyone",
  });
});

test("messaging privacy updates serialize on the account row and save both settings", async () => {
  const statements: string[] = [];
  const service = friendsService(async (sql, values) => {
    statements.push(sql);
    if (sql.includes("SELECT id FROM users WHERE id = $1 FOR UPDATE")) {
      assert.deepEqual(values, ["user-1"]);
      return { rows: [{ id: "user-1" }], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO user_privacy_settings")) {
      assert.deepEqual(values, ["user-1", "friends_only", "nobody"]);
      return { rows: [], rowCount: 1 };
    }
    throw new Error("Unexpected query: " + sql);
  });
  assert.deepEqual(await service.setMessagingVisibility("user-1", "friends_only", "nobody"), {
    directMessageVisibility: "friends_only",
    callVisibility: "nobody",
  });
  assert.ok(statements[0].includes("FOR UPDATE"));
  assert.ok(statements[1].includes("INSERT INTO user_privacy_settings"));
});

test("direct/private messages bypass the group-only word filter", async () => {
  const statements: string[] = [];
  let filterCalled = false;
  const handler: QueryHandler = async (sql) => {
    statements.push(sql);
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("AS restricted")) return { rows: [{ restricted: false }], rowCount: 1 };
    if (sql.includes("SELECT conversation.kind")) return { rows: [{ kind: "direct" }], rowCount: 1 };
    if (sql.includes("SELECT user_id FROM conversation_members")) return { rows: [{ user_id: "recipient" }], rowCount: 1 };
    if (sql.includes("WHERE id = ANY($1::uuid[])")) return { rows: [{ id: "sender" }, { id: "recipient" }], rowCount: 2 };
    if (sql.includes("FROM user_blocks")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT direct_message_visibility")) return { rows: [{ direct_message_visibility: "everyone" }], rowCount: 1 };
    if (sql.includes("INSERT INTO chat_messages")) return { rows: [{ id: "message-1", sender_user_id: "sender", body: "سلام", created_at: new Date() }], rowCount: 1 };
    if (sql.includes("UPDATE conversations")) return { rows: [], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  };
  const database = {
    transaction: async (work: (client: { query: QueryHandler }) => Promise<unknown>) => work({ query: handler }),
  } as unknown as DatabaseService;
  const wordFilter = { assertAllowed: async () => { filterCalled = true; } };
  const service = new MessagingService(database, wordFilter as unknown as GroupWordFilterService);
  await service.sendMessage("sender", "conversation-1", {
    clientMessageId: "a7b5fca0-5d1b-4e31-b49d-9c2a08a2f5c2",
    text: "سلام",
  });
  assert.equal(filterCalled, false);
  assert.ok(statements.some((sql) => sql.includes("INSERT INTO chat_messages")));
});

test("group messages invoke the configured word filter before insertion", async () => {
  const statements: string[] = [];
  let filterCalled = false;
  const handler: QueryHandler = async (sql) => {
    statements.push(sql);
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("AS restricted")) return { rows: [{ restricted: false }], rowCount: 1 };
    if (sql.includes("SELECT conversation.kind")) return { rows: [{ kind: "group" }], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  };
  const database = {
    transaction: async (work: (client: { query: QueryHandler }) => Promise<unknown>) => work({ query: handler }),
  } as unknown as DatabaseService;
  const wordFilter = {
    assertAllowed: async () => {
      filterCalled = true;
      throw new Error("GROUP_MESSAGE_CONTAINS_BLOCKED_TERM");
    },
  };
  const service = new MessagingService(database, wordFilter as unknown as GroupWordFilterService);
  await assert.rejects(() => service.sendMessage("sender", "group-1", {
    clientMessageId: "a7b5fca0-5d1b-4e31-b49d-9c2a08a2f5c2",
    text: "متن گروه",
  }));
  assert.equal(filterCalled, true);
  assert.equal(statements.some((sql) => sql.includes("INSERT INTO chat_messages")), false);
});

test("profile privacy settings default to everyone", async () => {
  const service = friendsService(async (sql) => {
    if (sql.includes("SELECT online_status_visibility")) return { rows: [], rowCount: 0 };
    throw new Error("Unexpected query: " + sql);
  });
  assert.deepEqual(await service.getProfileVisibility("user-1"), {
    onlineStatusVisibility: "everyone",
    instagramVisibility: "everyone",
    storyViewerListVisibility: "everyone",
  });
});

test("profile privacy updates save online, Instagram and story-viewer visibility", async () => {
  const statements: string[] = [];
  const service = friendsService(async (sql, values) => {
    statements.push(sql);
    if (sql.includes("SELECT id FROM users WHERE id = $1 FOR UPDATE")) return { rows: [{ id: "user-1" }], rowCount: 1 };
    if (sql.includes("INSERT INTO user_privacy_settings")) {
      assert.deepEqual(values, ["user-1", "friends_only", "nobody", "friends_only"]);
      return { rows: [], rowCount: 1 };
    }
    throw new Error("Unexpected query: " + sql);
  });
  assert.deepEqual(await service.setProfileVisibility("user-1", "friends_only", "nobody", "friends_only"), {
    onlineStatusVisibility: "friends_only",
    instagramVisibility: "nobody",
    storyViewerListVisibility: "friends_only",
  });
  assert.ok(statements[0].includes("FOR UPDATE"));
});
