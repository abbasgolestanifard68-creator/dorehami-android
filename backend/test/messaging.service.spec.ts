import { test } from "node:test";
import assert from "node:assert/strict";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { MessagingService } from "../src/modules/messaging/messaging.service";
import type { DatabaseService } from "../src/modules/database/database.service";

function serviceWithQuery(handler: (sql: string, values?: unknown[]) => Promise<{ rows: any[]; rowCount: number }>) {
  const database = {
    transaction: async (work: (client: { query: typeof handler }) => Promise<unknown>) =>
      work({ query: handler }),
  } as unknown as DatabaseService;
  return new MessagingService(database);
}

test("direct conversation is rejected when either participant is blocked", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 0 };
    if (sql.includes("FROM users") && sql.includes("FOR UPDATE")) return { rows: [{ id: "sender" }, { id: "recipient" }], rowCount: 2 };
    if (sql.includes("FROM user_blocks")) return { rows: [{ "?column?": 1 }], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  });
  await assert.rejects(() => service.createDirectConversation("sender", "recipient"), (error: unknown) => error instanceof NotFoundException);
});

test("friends-only privacy requires accepted friendship before direct conversation creation", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 0 };
    if (sql.includes("FROM users") && sql.includes("FOR UPDATE")) return { rows: [{ id: "sender" }, { id: "recipient" }], rowCount: 2 };
    if (sql.includes("FROM user_blocks")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT private_message_visibility")) return { rows: [{ private_message_visibility: "friends_only" }], rowCount: 1 };
    if (sql.includes("FROM friendship_requests")) return { rows: [], rowCount: 0 };
    throw new Error("Unexpected query: " + sql);
  });
  await assert.rejects(() => service.createDirectConversation("sender", "recipient"), (error: unknown) => error instanceof NotFoundException);
});

test("direct conversation creates a canonical participant pair and both memberships", async () => {
  const statements: Array<{ sql: string; values?: unknown[] }> = [];
  const service = serviceWithQuery(async (sql, values) => {
    statements.push({ sql, values });
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 0 };
    if (sql.includes("FROM users") && sql.includes("FOR UPDATE")) return { rows: [{ id: "a-user" }, { id: "z-user" }], rowCount: 2 };
    if (sql.includes("FROM user_blocks")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT private_message_visibility")) return { rows: [], rowCount: 0 };
    if (sql.includes("INSERT INTO conversations")) return { rows: [{ id: "conversation-1" }], rowCount: 1 };
    if (sql.includes("INSERT INTO conversation_members")) return { rows: [], rowCount: 2 };
    throw new Error("Unexpected query: " + sql);
  });
  assert.deepEqual(await service.createDirectConversation("z-user", "a-user"), { conversationId: "conversation-1", type: "direct" });
  const insert = statements.find((entry) => entry.sql.includes("INSERT INTO conversations"))!;
  assert.deepEqual(insert.values, ["z-user", "a-user", "z-user"]);
});

test("external URLs are rejected before database access", async () => {
  const service = serviceWithQuery(async () => { throw new Error("Database must not be queried"); });
  await assert.rejects(
    () => service.sendMessage("sender", "conversation", "client-message-id-0001", "visit https://example.com"),
    (error: unknown) => error instanceof BadRequestException,
  );
});

test("valid internal profile links pass message validation", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("FROM conversations") && !sql.includes("FOR UPDATE")) return { rows: [{ id: "c1", conversation_type: "direct", direct_user_low: "sender", direct_user_high: "recipient" }], rowCount: 1 };
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("FROM users") && sql.includes("FOR UPDATE")) return { rows: [{ id: "sender" }, { id: "recipient" }], rowCount: 2 };
    if (sql.includes("FROM conversations") && sql.includes("FOR UPDATE")) return { rows: [{ id: "c1", conversation_type: "direct", direct_user_low: "sender", direct_user_high: "recipient" }], rowCount: 1 };
    if (sql.includes("FROM conversation_members")) return { rows: [{ user_id: "sender" }, { user_id: "recipient" }], rowCount: 2 };
    if (sql.includes("FROM user_blocks")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT private_message_visibility")) return { rows: [], rowCount: 0 };
    if (sql.includes("FROM conversation_messages")) return { rows: [], rowCount: 0 };
    if (sql.includes("UPDATE conversations")) return { rows: [{ sequence: 1 }], rowCount: 1 };
    if (sql.includes("INSERT INTO conversation_messages")) return { rows: [{ id: "m1", body: "see dorehami://profile/ali" }], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  });
  const result = await service.sendMessage("sender", "c1", "client-message-id-0001", "see dorehami://profile/ali");
  assert.equal((result as any).duplicate, false);
});

test("same idempotency key with different content returns conflict", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("FROM conversations") && !sql.includes("FOR UPDATE")) return { rows: [{ id: "c1", conversation_type: "direct", direct_user_low: "sender", direct_user_high: "recipient" }], rowCount: 1 };
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("FROM users") && sql.includes("FOR UPDATE")) return { rows: [{ id: "sender" }, { id: "recipient" }], rowCount: 2 };
    if (sql.includes("FROM conversations") && sql.includes("FOR UPDATE")) return { rows: [{ id: "c1", conversation_type: "direct", direct_user_low: "sender", direct_user_high: "recipient" }], rowCount: 1 };
    if (sql.includes("FROM conversation_members")) return { rows: [{ user_id: "sender" }, { user_id: "recipient" }], rowCount: 2 };
    if (sql.includes("FROM user_blocks")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT private_message_visibility")) return { rows: [], rowCount: 0 };
    if (sql.includes("FROM conversation_messages")) return { rows: [{ id: "m1", text: "original" }], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  });
  await assert.rejects(() => service.sendMessage("sender", "c1", "client-message-id-0001", "different"), (error: unknown) => error instanceof ConflictException);
});

test("read cursor cannot move beyond latest sequence and cannot move backwards", async () => {
  let saved = 8;
  const seen: string[] = [];
  const service = serviceWithQuery(async (sql, values) => {
    seen.push(sql);
    if (sql.includes("SELECT conversation_type, direct_user_low, direct_user_high FROM conversations WHERE id = $1")) {
      return { rows: [{ conversation_type: "direct", direct_user_low: "user-1", direct_user_high: "user-2" }], rowCount: 1 };
    }
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("FROM user_blocks")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT id FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL FOR UPDATE")) {
      return { rows: [{ id: "user-1" }], rowCount: 1 };
    }
    if (sql.includes("FROM conversations") && sql.includes("FOR UPDATE")) {
      return { rows: [{ conversation_type: "direct", direct_user_low: "user-1", direct_user_high: "user-2" }], rowCount: 1 };
    }
    if (sql.includes("FROM conversation_members cm")) {
      return { rows: [{ last_read_sequence: saved, latest_sequence: 12 }], rowCount: 1 };
    }
    if (sql.includes("UPDATE conversation_members")) { saved = Number(values?.[2]); return { rows: [], rowCount: 1 }; }
    throw new Error("Unexpected query: " + sql);
  });
  await assert.rejects(() => service.markRead("user-1", "c1", 13), (error: unknown) => error instanceof BadRequestException);
  assert.deepEqual(await service.markRead("user-1", "c1", 5), { lastReadSequence: 8 });
  assert.equal(saved, 8);
  const pairLock = seen.findIndex((sql) => sql.includes("pg_advisory_xact_lock"));
  const accountLock = seen.findIndex((sql) => sql.includes("SELECT id FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL FOR UPDATE"));
  const conversationLock = seen.findIndex((sql) => sql.includes("FROM conversations") && sql.includes("FOR UPDATE"));
  const membershipLock = seen.findIndex((sql) => sql.includes("FROM conversation_members cm"));
  assert.ok(pairLock >= 0 && pairLock < accountLock && accountLock < conversationLock && conversationLock < membershipLock);
});


test("recipient privacy set to nobody prevents creating a direct conversation", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 0 };
    if (sql.includes("FROM users") && sql.includes("FOR UPDATE")) return { rows: [{ id: "sender" }, { id: "recipient" }], rowCount: 2 };
    if (sql.includes("FROM user_blocks")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT private_message_visibility")) return { rows: [{ private_message_visibility: "nobody" }], rowCount: 1 };
    throw new Error("Conversation must not be inserted when privacy is nobody");
  });
  await assert.rejects(() => service.createDirectConversation("sender", "recipient"), (error: unknown) => error instanceof NotFoundException);
});

test("direct send acquires pair lock before participant and conversation row locks", async () => {
  const seen: string[] = [];
  const service = serviceWithQuery(async (sql) => {
    seen.push(sql);
    if (sql.includes("FROM conversations") && !sql.includes("FOR UPDATE")) return { rows: [{ id: "c1", conversation_type: "direct", direct_user_low: "sender", direct_user_high: "recipient" }], rowCount: 1 };
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("FROM users") && sql.includes("FOR UPDATE")) return { rows: [{ id: "sender" }, { id: "recipient" }], rowCount: 2 };
    if (sql.includes("FROM conversations") && sql.includes("FOR UPDATE")) return { rows: [{ id: "c1", conversation_type: "direct", direct_user_low: "sender", direct_user_high: "recipient" }], rowCount: 1 };
    if (sql.includes("FROM conversation_members")) return { rows: [{ user_id: "sender" }, { user_id: "recipient" }], rowCount: 2 };
    if (sql.includes("FROM user_blocks")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT private_message_visibility")) return { rows: [], rowCount: 0 };
    if (sql.includes("FROM conversation_messages")) return { rows: [], rowCount: 0 };
    if (sql.includes("UPDATE conversations")) return { rows: [{ sequence: 1 }], rowCount: 1 };
    if (sql.includes("INSERT INTO conversation_messages")) return { rows: [{ id: "m2", body: "hello" }], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  });
  await service.sendMessage("sender", "c1", "client-message-id-0002", "hello");
  const pairLock = seen.findIndex((sql) => sql.includes("pg_advisory_xact_lock"));
  const userLock = seen.findIndex((sql) => sql.includes("FROM users") && sql.includes("FOR UPDATE"));
  const conversationLock = seen.findIndex((sql) => sql.includes("FROM conversations") && sql.includes("FOR UPDATE"));
  assert.ok(pairLock >= 0 && pairLock < userLock && userLock < conversationLock);
});

test("history read locks the active reader account after pair lock and before membership access", async () => {
  const seen: string[] = [];
  const service = serviceWithQuery(async (sql) => {
    seen.push(sql);
    if (sql.includes("SELECT conversation_type, direct_user_low, direct_user_high FROM conversations WHERE id = $1")) {
      return { rows: [{ conversation_type: "direct", direct_user_low: "reader", direct_user_high: "other" }], rowCount: 1 };
    }
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("SELECT id FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL FOR UPDATE")) {
      return { rows: [{ id: "reader" }], rowCount: 1 };
    }
    if (sql.includes("FROM conversation_members cm")) return { rows: [{ "?column?": 1 }], rowCount: 1 };
    if (sql.includes("FROM conversations c") && sql.includes("NOT EXISTS")) return { rows: [{ "?column?": 1 }], rowCount: 1 };
    if (sql.includes("FROM conversation_messages")) return { rows: [], rowCount: 0 };
    throw new Error("Unexpected query: " + sql);
  });
  assert.deepEqual(await service.getMessages("reader", "c1", 0, 20), { messages: [], nextAfter: 0 });
  const pairLock = seen.findIndex((sql) => sql.includes("pg_advisory_xact_lock"));
  const accountLock = seen.findIndex((sql) => sql.includes("SELECT id FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL FOR UPDATE"));
  const membershipCheck = seen.findIndex((sql) => sql.includes("FROM conversation_members cm"));
  const historyQuery = seen.findIndex((sql) => sql.includes("FROM conversation_messages"));
  assert.ok(pairLock >= 0 && pairLock < accountLock && accountLock < membershipCheck && membershipCheck < historyQuery);
});

test("non-members cannot read direct message history", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("FROM conversations WHERE id = $1")) return { rows: [{ conversation_type: "direct", direct_user_low: "owner", direct_user_high: "other" }], rowCount: 1 };
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("FROM conversation_members cm")) return { rows: [], rowCount: 0 };
    throw new Error("Message history query must not run for a non-member");
  });
  await assert.rejects(() => service.getMessages("outsider", "c1", 0, 20), (error: unknown) => error instanceof NotFoundException);
});


test("bare external domains, IP addresses, and email domains are rejected", async () => {
  const service = serviceWithQuery(async () => { throw new Error("Database must not be queried"); });
  for (const body of ["visit example.com", "connect to 192.0.2.10:8080", "mail user@example.org"]) {
    await assert.rejects(
      () => service.sendMessage("sender", "conversation", "client-message-id-0003", body),
      (error: unknown) => error instanceof BadRequestException,
    );
  }
});


test("private message visibility defaults to everyone", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("SELECT private_message_visibility")) return { rows: [], rowCount: 0 };
    throw new Error("Unexpected query: " + sql);
  });
  assert.deepEqual(await service.getPrivateMessageVisibility("user-1"), { privateMessageVisibility: "everyone" });
});

test("private message privacy update locks the account before upsert", async () => {
  const seen: string[] = [];
  const service = serviceWithQuery(async (sql, values) => {
    seen.push(sql);
    if (sql.includes("SELECT id FROM users WHERE id = $1 AND status = 'active' FOR UPDATE")) {
      assert.deepEqual(values, ["owner"]);
      return { rows: [{ id: "owner" }], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO user_privacy_settings")) {
      assert.deepEqual(values, ["owner", "friends_only"]);
      return { rows: [], rowCount: 1 };
    }
    throw new Error("Unexpected query: " + sql);
  });
  assert.deepEqual(await service.setPrivateMessageVisibility("owner", "friends_only"), {
    privateMessageVisibility: "friends_only",
  });
  assert.equal(seen.length, 2);
  assert.ok(seen[0].includes("FOR UPDATE"));
  assert.ok(seen[1].includes("INSERT INTO user_privacy_settings"));
});

test("private message privacy cannot be changed for an unavailable account", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("SELECT id FROM users WHERE id = $1 AND status = 'active' FOR UPDATE")) return { rows: [], rowCount: 0 };
    throw new Error("Privacy upsert must not run");
  });
  await assert.rejects(
    () => service.setPrivateMessageVisibility("missing-user", "nobody"),
    (error: unknown) => error instanceof NotFoundException,
  );
});


test("dotted profile usernames remain valid internal links", async () => {
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("FROM conversations") && !sql.includes("FOR UPDATE")) return { rows: [{ id: "c1", conversation_type: "direct", direct_user_low: "sender", direct_user_high: "recipient" }], rowCount: 1 };
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("FROM users") && sql.includes("FOR UPDATE")) return { rows: [{ id: "sender" }, { id: "recipient" }], rowCount: 2 };
    if (sql.includes("FROM conversations") && sql.includes("FOR UPDATE")) return { rows: [{ id: "c1", conversation_type: "direct", direct_user_low: "sender", direct_user_high: "recipient" }], rowCount: 1 };
    if (sql.includes("FROM conversation_members")) return { rows: [{ user_id: "sender" }, { user_id: "recipient" }], rowCount: 2 };
    if (sql.includes("FROM user_blocks")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT private_message_visibility")) return { rows: [], rowCount: 0 };
    if (sql.includes("FROM conversation_messages")) return { rows: [], rowCount: 0 };
    if (sql.includes("UPDATE conversations")) return { rows: [{ sequence: 2 }], rowCount: 1 };
    if (sql.includes("INSERT INTO conversation_messages")) return { rows: [{ id: "m3", body: "dorehami://profile/ali.com" }], rowCount: 1 };
    throw new Error("Unexpected query: " + sql);
  });
  const result = await service.sendMessage("sender", "c1", "client-message-id-0004", "dorehami://profile/ali.com");
  assert.equal((result as any).duplicate, false);
});


test("identical idempotent retry returns the original message without allocating a new sequence", async () => {
  let sequenceAllocated = false;
  const service = serviceWithQuery(async (sql) => {
    if (sql.includes("FROM conversations") && !sql.includes("FOR UPDATE")) return { rows: [{ id: "c1", conversation_type: "direct", direct_user_low: "sender", direct_user_high: "recipient" }], rowCount: 1 };
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 1 };
    if (sql.includes("FROM users") && sql.includes("FOR UPDATE")) return { rows: [{ id: "sender" }, { id: "recipient" }], rowCount: 2 };
    if (sql.includes("FROM conversations") && sql.includes("FOR UPDATE")) return { rows: [{ id: "c1", conversation_type: "direct", direct_user_low: "sender", direct_user_high: "recipient" }], rowCount: 1 };
    if (sql.includes("FROM conversation_members")) return { rows: [{ user_id: "sender" }, { user_id: "recipient" }], rowCount: 2 };
    if (sql.includes("FROM user_blocks")) return { rows: [], rowCount: 0 };
    if (sql.includes("SELECT private_message_visibility")) return { rows: [], rowCount: 0 };
    if (sql.includes("FROM conversation_messages")) return { rows: [{ id: "existing", text: "same text", mine: true }], rowCount: 1 };
    if (sql.includes("UPDATE conversations")) { sequenceAllocated = true; return { rows: [{ sequence: 99 }], rowCount: 1 }; }
    throw new Error("Unexpected query: " + sql);
  });
  const result = await service.sendMessage("sender", "c1", "client-message-id-0005", "same text");
  assert.equal((result as any).duplicate, true);
  assert.equal(sequenceAllocated, false);
});
