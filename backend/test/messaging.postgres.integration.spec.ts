import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool, PoolClient } from "pg";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { DatabaseService } from "../src/modules/database/database.service";
import { MessagingService } from "../src/modules/messaging/messaging.service";
import { FriendsService } from "../src/modules/friends/friends.service";

const databaseUrl = process.env.DATABASE_URL;

test("direct messaging enforces PostgreSQL privacy, membership, block, cursor, and idempotency rules", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, max: 2 });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Run the real service queries on one outer transaction so every fixture is rolled back.
    const database = {
      transaction: async <T>(work: (txClient: PoolClient) => Promise<T>) => work(client),
    } as unknown as DatabaseService;
    const messaging = new MessagingService(database);

    const suffix = randomUUID().replace(/-/g, "").slice(0, 16);
    const inserted = await client.query<{ id: string; username: string }>(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'messaging-test'), ($2, now(), 'messaging-test'), ($3, now(), 'messaging-test')
       RETURNING id, username`,
      [`m_sender_${suffix}`, `m_recipient_${suffix}`, `m_outsider_${suffix}`],
    );
    const byName = new Map(inserted.rows.map((row) => [row.username, row.id]));
    const senderId = byName.get(`m_sender_${suffix}`)!;
    const recipientId = byName.get(`m_recipient_${suffix}`)!;
    const outsiderId = byName.get(`m_outsider_${suffix}`)!;

    assert.deepEqual(
      await messaging.getPrivateMessageVisibility(recipientId),
      { privateMessageVisibility: "everyone" },
    );

    const created = await messaging.createDirectConversation(senderId, recipientId);
    const conversationId = created.conversationId;
    const members = await client.query(
      "SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND left_at IS NULL",
      [conversationId],
    );
    assert.equal(members.rowCount, 2);

    const clientMessageId = randomUUID();
    const first = await messaging.sendMessage(senderId, conversationId, clientMessageId, "hello");
    assert.equal(first.duplicate, false);
    assert.equal(String(first.message.sequence), "1");

    const retry = await messaging.sendMessage(senderId, conversationId, clientMessageId, "hello");
    assert.equal(retry.duplicate, true);
    assert.equal(retry.message.id, first.message.id);

    await assert.rejects(
      () => messaging.sendMessage(senderId, conversationId, clientMessageId, "different body"),
      (error: unknown) => error instanceof ConflictException,
    );

    const senderHistory = await messaging.getMessages(senderId, conversationId, 0, 100);
    assert.equal(senderHistory.messages.length, 1);
    assert.equal(senderHistory.messages[0].mine, true);
    assert.equal(senderHistory.messages[0].text, "hello");

    const recipientList = await messaging.listConversations(recipientId);
    assert.equal(recipientList.conversations.length, 1);
    assert.equal(recipientList.conversations[0].unread, 1);

    assert.deepEqual(
      await messaging.markRead(recipientId, conversationId, 1),
      { lastReadSequence: 1 },
    );
    const afterRead = await messaging.listConversations(recipientId);
    assert.equal(afterRead.conversations[0].unread, 0);
    await assert.rejects(
      () => messaging.markRead(recipientId, conversationId, 2),
      (error: unknown) => error instanceof BadRequestException,
    );

    await messaging.setPrivateMessageVisibility(recipientId, "nobody");
    await assert.rejects(
      () => messaging.sendMessage(senderId, conversationId, randomUUID(), "blocked by nobody"),
      (error: unknown) => error instanceof NotFoundException,
    );

    await messaging.setPrivateMessageVisibility(recipientId, "friends_only");
    await assert.rejects(
      () => messaging.sendMessage(senderId, conversationId, randomUUID(), "friends only"),
      (error: unknown) => error instanceof NotFoundException,
    );
    await client.query(
      `INSERT INTO friendship_requests
       (requester_user_id, addressee_user_id, status, accepted_at)
       VALUES ($1, $2, 'accepted', now())`,
      [senderId, recipientId],
    );
    const friendMessage = await messaging.sendMessage(senderId, conversationId, randomUUID(), "friend message");
    assert.equal(friendMessage.duplicate, false);

    await assert.rejects(
      () => messaging.getMessages(outsiderId, conversationId, 0, 100),
      (error: unknown) => error instanceof NotFoundException,
    );
    await assert.rejects(
      () => messaging.sendMessage(senderId, conversationId, randomUUID(), "visit https://example.com"),
      (error: unknown) => error instanceof BadRequestException,
    );

    await client.query(
      "INSERT INTO user_blocks (blocker_user_id, blocked_user_id) VALUES ($1, $2)",
      [recipientId, senderId],
    );
    await assert.rejects(
      () => messaging.sendMessage(senderId, conversationId, randomUUID(), "blocked after friendship"),
      (error: unknown) => error instanceof NotFoundException,
    );
    await assert.rejects(
      () => messaging.getMessages(senderId, conversationId, 0, 100),
      (error: unknown) => error instanceof NotFoundException,
    );
    assert.equal((await messaging.listConversations(senderId)).conversations.length, 0);
    await assert.rejects(
      () => messaging.createDirectConversation(senderId, recipientId),
      (error: unknown) => error instanceof NotFoundException,
    );
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
    client.release();
    await pool.end();
  }
});


test("concurrent direct creation and identical sends remain unique across PostgreSQL connections", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;

  // Unlike the rollback-only test above, this test deliberately uses independent
  // committed transactions so PostgreSQL advisory/row locks are exercised across
  // separate connections. Fixtures are uniquely named and explicitly cleaned up.
  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const suffix = randomUUID().replace(/-/g, "").slice(0, 16);
  let userIds: string[] = [];

  const database = {
    transaction: async <T>(work: (txClient: PoolClient) => Promise<T>): Promise<T> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  } as unknown as DatabaseService;

  try {
    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'messaging-concurrency-test'),
              ($2, now(), 'messaging-concurrency-test')
       RETURNING id`,
      [`mc_sender_${suffix}`, `mc_recipient_${suffix}`],
    );
    userIds = inserted.rows.map((row) => row.id);
    assert.equal(userIds.length, 2);

    const [senderId, recipientId] = userIds;
    const messaging = new MessagingService(database);

    const [createdA, createdB] = await Promise.all([
      messaging.createDirectConversation(senderId, recipientId),
      messaging.createDirectConversation(recipientId, senderId),
    ]);
    assert.equal(createdA.conversationId, createdB.conversationId);

    const pairCount = await pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
       FROM conversations
       WHERE conversation_type = 'direct'
         AND direct_user_low = LEAST($1::uuid, $2::uuid)
         AND direct_user_high = GREATEST($1::uuid, $2::uuid)`,
      [senderId, recipientId],
    );
    assert.equal(pairCount.rows[0].total, 1);

    const clientMessageId = randomUUID();
    const [sendA, sendB] = await Promise.all([
      messaging.sendMessage(senderId, createdA.conversationId, clientMessageId, "concurrent hello"),
      messaging.sendMessage(senderId, createdA.conversationId, clientMessageId, "concurrent hello"),
    ]);

    assert.equal(sendA.message.id, sendB.message.id);
    assert.deepEqual(
      [sendA.duplicate, sendB.duplicate].sort(),
      [false, true],
    );

    const persisted = await pool.query<{ total: number; sequence: string }>(
      `SELECT COUNT(*)::int AS total, MIN(sequence)::text AS sequence
       FROM conversation_messages
       WHERE conversation_id = $1 AND sender_user_id = $2 AND client_message_id = $3`,
      [createdA.conversationId, senderId, clientMessageId],
    );
    assert.equal(persisted.rows[0].total, 1);
    assert.equal(persisted.rows[0].sequence, "1");
  } finally {
    // CI uses an ephemeral PostgreSQL service database; committed fixtures are
    // intentionally left to the job teardown because message history is append-only.
    await pool.end();
  }
});


test("a concurrent block and send serialize so no message can be sent after the block commits", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const suffix = randomUUID().replace(/-/g, "").slice(0, 16);
  let userIds: string[] = [];
  let conversationId: string | undefined;

  const database = {
    transaction: async <T>(work: (txClient: PoolClient) => Promise<T>): Promise<T> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  } as unknown as DatabaseService;

  const messaging = new MessagingService(database);
  const friends = new FriendsService(database);

  try {
    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'messaging-block-race-test'),
              ($2, now(), 'messaging-block-race-test')
       RETURNING id`,
      [`mbr_sender_${suffix}`, `mbr_recipient_${suffix}`],
    );
    userIds = inserted.rows.map((row) => row.id);
    assert.equal(userIds.length, 2);
    const [senderId, recipientId] = userIds;

    const created = await messaging.createDirectConversation(senderId, recipientId);
    conversationId = created.conversationId;

    const race = await Promise.allSettled([
      messaging.sendMessage(senderId, conversationId, randomUUID(), "racing send"),
      friends.blockUser(recipientId, senderId),
    ]);
    assert.equal(race[1].status, "fulfilled");
    if (race[0].status === "rejected") {
      assert.ok(race[0].reason instanceof NotFoundException);
    }

    const blocked = await pool.query(
      "SELECT 1 FROM user_blocks WHERE blocker_user_id = $1 AND blocked_user_id = $2",
      [recipientId, senderId],
    );
    assert.equal(blocked.rowCount, 1);

    await assert.rejects(
      () => messaging.sendMessage(senderId, conversationId!, randomUUID(), "after block"),
      (error: unknown) => error instanceof NotFoundException,
    );
    await assert.rejects(
      () => messaging.getMessages(senderId, conversationId!, 0, 100),
      (error: unknown) => error instanceof NotFoundException,
    );
    assert.equal((await messaging.listConversations(senderId)).conversations.length, 0);
  } finally {
    // CI uses an ephemeral PostgreSQL service database; committed fixtures are
    // intentionally left to the job teardown because message history is append-only.
    await pool.end();
  }
});


test("a concurrent privacy change and send serialize so nobody prevents later messages", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const suffix = randomUUID().replace(/-/g, "").slice(0, 16);
  const database = {
    transaction: async <T>(work: (txClient: PoolClient) => Promise<T>): Promise<T> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  } as unknown as DatabaseService;

  const messaging = new MessagingService(database);
  try {
    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'messaging-privacy-race-test'),
              ($2, now(), 'messaging-privacy-race-test')
       RETURNING id`,
      [`mpr_sender_${suffix}`, `mpr_recipient_${suffix}`],
    );
    assert.equal(inserted.rows.length, 2);
    const [senderId, recipientId] = inserted.rows.map((row) => row.id);
    const created = await messaging.createDirectConversation(senderId, recipientId);

    const race = await Promise.allSettled([
      messaging.sendMessage(senderId, created.conversationId, randomUUID(), "racing privacy send"),
      messaging.setPrivateMessageVisibility(recipientId, "nobody"),
    ]);
    assert.equal(race[1].status, "fulfilled");
    assert.deepEqual(
      await messaging.getPrivateMessageVisibility(recipientId),
      { privateMessageVisibility: "nobody" },
    );

    if (race[0].status === "rejected") {
      assert.ok(race[0].reason instanceof NotFoundException);
    }
    await assert.rejects(
      () => messaging.sendMessage(senderId, created.conversationId, randomUUID(), "after nobody privacy"),
      (error: unknown) => error instanceof NotFoundException,
    );
  } finally {
    // CI uses an ephemeral PostgreSQL service database; committed fixtures are
    // intentionally left to the job teardown because message history is append-only.
    await pool.end();
  }
});


test("a concurrent read cursor and send cannot advance beyond committed history", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const suffix = randomUUID().replace(/-/g, "").slice(0, 16);
  const database = {
    transaction: async <T>(work: (txClient: PoolClient) => Promise<T>): Promise<T> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  } as unknown as DatabaseService;

  const messaging = new MessagingService(database);
  try {
    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'messaging-read-race-test'),
              ($2, now(), 'messaging-read-race-test')
       RETURNING id`,
      [`mrr_sender_${suffix}`, `mrr_recipient_${suffix}`],
    );
    assert.equal(inserted.rows.length, 2);
    const [senderId, recipientId] = inserted.rows.map((row) => row.id);
    const created = await messaging.createDirectConversation(senderId, recipientId);
    await messaging.sendMessage(senderId, created.conversationId, randomUUID(), "first committed message");

    const race = await Promise.allSettled([
      messaging.markRead(recipientId, created.conversationId, 2),
      messaging.sendMessage(senderId, created.conversationId, randomUUID(), "second concurrent message"),
    ]);
    assert.equal(race[1].status, "fulfilled");
    if (race[0].status === "rejected") {
      assert.ok(race[0].reason instanceof BadRequestException);
    }

    const state = await pool.query<{ last_read_sequence: string; latest_sequence: string }>(
      `SELECT cm.last_read_sequence::text AS last_read_sequence,
              (c.next_message_sequence - 1)::text AS latest_sequence
       FROM conversation_members cm
       JOIN conversations c ON c.id = cm.conversation_id
       WHERE cm.conversation_id = $1 AND cm.user_id = $2`,
      [created.conversationId, recipientId],
    );
    assert.equal(state.rowCount, 1);
    assert.equal(state.rows[0].latest_sequence, "2");
    assert.ok(Number(state.rows[0].last_read_sequence) <= Number(state.rows[0].latest_sequence));
    if (race[0].status === "fulfilled") {
      assert.equal(race[0].value.lastReadSequence, 2);
      assert.equal(state.rows[0].last_read_sequence, "2");
    } else {
      assert.equal(state.rows[0].last_read_sequence, "0");
    }
  } finally {
    // CI uses an ephemeral PostgreSQL service database; committed fixtures are
    // intentionally left to the job teardown because message history is append-only.
    await pool.end();
  }
});


test("a concurrent friendship removal and friends-only send serialize safely", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const suffix = randomUUID().replace(/-/g, "").slice(0, 16);
  const database = {
    transaction: async <T>(work: (txClient: PoolClient) => Promise<T>): Promise<T> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  } as unknown as DatabaseService;

  const messaging = new MessagingService(database);
  const friends = new FriendsService(database);
  try {
    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'messaging-friendship-race-test'),
              ($2, now(), 'messaging-friendship-race-test')
       RETURNING id`,
      [`mfr_sender_${suffix}`, `mfr_recipient_${suffix}`],
    );
    assert.equal(inserted.rows.length, 2);
    const [senderId, recipientId] = inserted.rows.map((row) => row.id);
    const created = await messaging.createDirectConversation(senderId, recipientId);
    await pool.query(
      `INSERT INTO friendship_requests
       (requester_user_id, addressee_user_id, status, accepted_at)
       VALUES ($1, $2, 'accepted', now())`,
      [senderId, recipientId],
    );
    await messaging.setPrivateMessageVisibility(recipientId, "friends_only");

    const race = await Promise.allSettled([
      messaging.sendMessage(senderId, created.conversationId, randomUUID(), "racing friends-only message"),
      friends.removeFriend(senderId, recipientId),
    ]);
    assert.equal(race[1].status, "fulfilled");
    if (race[0].status === "rejected") {
      assert.ok(race[0].reason instanceof NotFoundException);
    }

    const relationship = await pool.query<{ status: string }>(
      `SELECT status FROM friendship_requests
       WHERE (requester_user_id = $1 AND addressee_user_id = $2)
          OR (requester_user_id = $2 AND addressee_user_id = $1)`,
      [senderId, recipientId],
    );
    assert.equal(relationship.rows[0]?.status, "removed");
    await assert.rejects(
      () => messaging.sendMessage(senderId, created.conversationId, randomUUID(), "after friendship removal"),
      (error: unknown) => error instanceof NotFoundException,
    );
  } finally {
    // CI uses an ephemeral PostgreSQL service database; committed fixtures are
    // intentionally left to the job teardown because message history is append-only.
    await pool.end();
  }
});


test("concurrent friendship acceptance and cancellation resolve one pending request exactly once", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const suffix = randomUUID().replace(/-/g, "").slice(0, 16);
  const database = {
    transaction: async <T>(work: (txClient: PoolClient) => Promise<T>): Promise<T> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  } as unknown as DatabaseService;

  const friends = new FriendsService(database);
  try {
    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'friend-request-race-test'),
              ($2, now(), 'friend-request-race-test')
       RETURNING id`,
      [`frr_sender_${suffix}`, `frr_recipient_${suffix}`],
    );
    assert.equal(inserted.rows.length, 2);
    const [senderId, recipientId] = inserted.rows.map((row) => row.id);
    const request = await pool.query<{ id: string }>(
      `INSERT INTO friendship_requests (requester_user_id, addressee_user_id, status)
       VALUES ($1, $2, 'pending')
       RETURNING id`,
      [senderId, recipientId],
    );
    const requestId = request.rows[0].id;

    const race = await Promise.allSettled([
      friends.acceptRequest(recipientId, requestId),
      friends.cancelRequest(senderId, requestId),
    ]);
    const fulfilled = race.filter((result) => result.status === "fulfilled");
    const rejected = race.filter((result) => result.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.ok(
      rejected[0].status === "rejected" &&
      rejected[0].reason instanceof NotFoundException,
    );

    const finalState = await pool.query<{ status: string; accepted_at: Date | null }>(
      "SELECT status, accepted_at FROM friendship_requests WHERE id = $1",
      [requestId],
    );
    assert.equal(finalState.rowCount, 1);
    assert.ok(["accepted", "canceled"].includes(finalState.rows[0].status));
    if (finalState.rows[0].status === "accepted") {
      assert.ok(finalState.rows[0].accepted_at instanceof Date);
      assert.equal(fulfilled[0].status, "fulfilled");
      assert.deepEqual(fulfilled[0].value, { status: "friends" });
    } else {
      assert.equal(finalState.rows[0].accepted_at, null);
      assert.deepEqual(fulfilled[0].value, { status: "request_canceled" });
    }
  } finally {
    // CI database is ephemeral; job teardown removes these uniquely named fixtures.
    await pool.end();
  }
});


test("concurrent friendship acceptance and block cannot leave an accepted friendship behind a block", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const suffix = randomUUID().replace(/-/g, "").slice(0, 16);
  const database = {
    transaction: async <T>(work: (txClient: PoolClient) => Promise<T>): Promise<T> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  } as unknown as DatabaseService;

  const friends = new FriendsService(database);
  try {
    const inserted = await pool.query<{ id: string; username: string }>(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'friend-block-race-test'),
              ($2, now(), 'friend-block-race-test')
       RETURNING id, username`,
      [`fba_sender_${suffix}`, `fba_recipient_${suffix}`],
    );
    assert.equal(inserted.rows.length, 2);
    const senderId = inserted.rows.find((row) => row.username.startsWith("fba_sender_"))!.id;
    const recipientId = inserted.rows.find((row) => row.username.startsWith("fba_recipient_"))!.id;
    const request = await pool.query<{ id: string }>(
      `INSERT INTO friendship_requests (requester_user_id, addressee_user_id, status)
       VALUES ($1, $2, 'pending')
       RETURNING id`,
      [senderId, recipientId],
    );
    const requestId = request.rows[0].id;

    const race = await Promise.allSettled([
      friends.acceptRequest(recipientId, requestId),
      friends.blockUser(senderId, recipientId),
    ]);
    assert.equal(race[1].status, "fulfilled");
    assert.ok(
      race[0].status === "fulfilled" ||
      (race[0].status === "rejected" && race[0].reason instanceof NotFoundException),
    );

    const block = await pool.query(
      "SELECT 1 FROM user_blocks WHERE blocker_user_id = $1 AND blocked_user_id = $2",
      [senderId, recipientId],
    );
    assert.equal(block.rowCount, 1);
    const finalState = await pool.query<{ status: string }>(
      "SELECT status FROM friendship_requests WHERE id = $1",
      [requestId],
    );
    assert.equal(finalState.rowCount, 1);
    assert.ok(["canceled", "removed"].includes(finalState.rows[0].status));
    if (race[0].status === "fulfilled") {
      assert.equal(finalState.rows[0].status, "removed");
    } else {
      assert.equal(finalState.rows[0].status, "canceled");
    }
  } finally {
    // CI database is ephemeral; job teardown removes these uniquely named fixtures.
    await pool.end();
  }
});


test("concurrent friend-request creation and block never leave a pending request", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const suffix = randomUUID().replace(/-/g, "").slice(0, 16);
  const database = {
    transaction: async <T>(work: (txClient: PoolClient) => Promise<T>): Promise<T> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  } as unknown as DatabaseService;

  const friends = new FriendsService(database);
  try {
    const senderUsername = `frb_sender_${suffix}`;
    const recipientUsername = `frb_recipient_${suffix}`;
    const inserted = await pool.query<{ id: string; username: string }>(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'friend-request-block-race-test'),
              ($2, now(), 'friend-request-block-race-test')
       RETURNING id, username`,
      [senderUsername, recipientUsername],
    );
    assert.equal(inserted.rows.length, 2);
    const senderId = inserted.rows.find((row) => row.username === senderUsername)!.id;
    const recipientId = inserted.rows.find((row) => row.username === recipientUsername)!.id;

    const race = await Promise.allSettled([
      friends.sendRequest(senderId, recipientUsername),
      friends.blockUser(senderId, recipientId),
    ]);
    assert.equal(race[1].status, "fulfilled");
    assert.ok(
      race[0].status === "fulfilled" ||
      (race[0].status === "rejected" && race[0].reason instanceof NotFoundException),
    );

    const block = await pool.query(
      "SELECT 1 FROM user_blocks WHERE blocker_user_id = $1 AND blocked_user_id = $2",
      [senderId, recipientId],
    );
    assert.equal(block.rowCount, 1);
    const relationship = await pool.query<{ status: string }>(
      `SELECT status FROM friendship_requests
       WHERE (requester_user_id = $1 AND addressee_user_id = $2)
          OR (requester_user_id = $2 AND addressee_user_id = $1)`,
      [senderId, recipientId],
    );
    assert.ok(relationship.rows.every((row) => row.status !== "pending"));
    if (relationship.rows.length) {
      assert.equal(relationship.rows.length, 1);
      assert.equal(relationship.rows[0].status, "canceled");
    }
    await assert.rejects(
      () => friends.sendRequest(senderId, recipientUsername),
      (error: unknown) => error instanceof NotFoundException,
    );
  } finally {
    // CI database is ephemeral; job teardown removes these uniquely named fixtures.
    await pool.end();
  }
});


test("concurrent friendship acceptance and rejection resolve one pending request exactly once", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const suffix = randomUUID().replace(/-/g, "").slice(0, 16);
  const database = {
    transaction: async <T>(work: (txClient: PoolClient) => Promise<T>): Promise<T> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  } as unknown as DatabaseService;

  const friends = new FriendsService(database);
  try {
    const requesterUsername = `far_requester_${suffix}`;
    const addresseeUsername = `far_addressee_${suffix}`;
    const inserted = await pool.query<{ id: string; username: string }>(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'friend-accept-reject-race-test'),
              ($2, now(), 'friend-accept-reject-race-test')
       RETURNING id, username`,
      [requesterUsername, addresseeUsername],
    );
    assert.equal(inserted.rows.length, 2);
    const requesterId = inserted.rows.find((row) => row.username === requesterUsername)!.id;
    const addresseeId = inserted.rows.find((row) => row.username === addresseeUsername)!.id;
    const request = await pool.query<{ id: string }>(
      `INSERT INTO friendship_requests (requester_user_id, addressee_user_id, status)
       VALUES ($1, $2, 'pending')
       RETURNING id`,
      [requesterId, addresseeId],
    );
    const requestId = request.rows[0].id;

    const race = await Promise.allSettled([
      friends.acceptRequest(addresseeId, requestId),
      friends.rejectRequest(addresseeId, requestId),
    ]);
    const fulfilled = race.filter((result) => result.status === "fulfilled");
    const rejected = race.filter((result) => result.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.ok(
      rejected[0].status === "rejected" &&
      rejected[0].reason instanceof NotFoundException,
    );

    const finalState = await pool.query<{ status: string; accepted_at: Date | null }>(
      "SELECT status, accepted_at FROM friendship_requests WHERE id = $1",
      [requestId],
    );
    assert.equal(finalState.rowCount, 1);
    if (fulfilled[0].status === "fulfilled" && fulfilled[0].value.status === "friends") {
      assert.equal(finalState.rows[0].status, "accepted");
      assert.ok(finalState.rows[0].accepted_at instanceof Date);
    } else {
      assert.equal(finalState.rows[0].status, "rejected");
      assert.equal(finalState.rows[0].accepted_at, null);
    }
  } finally {
    // CI database is ephemeral; job teardown removes these uniquely named fixtures.
    await pool.end();
  }
});


test("concurrent friendship cancellation and rejection resolve one pending request exactly once", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const suffix = randomUUID().replace(/-/g, "").slice(0, 16);
  const database = {
    transaction: async <T>(work: (txClient: PoolClient) => Promise<T>): Promise<T> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  } as unknown as DatabaseService;

  const friends = new FriendsService(database);
  try {
    const requesterUsername = `fc_${suffix}`;
    const addresseeUsername = `fr_${suffix}`;
    const inserted = await pool.query<{ id: string; username: string }>(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'friend-cancel-reject-race-test'),
              ($2, now(), 'friend-cancel-reject-race-test')
       RETURNING id, username`,
      [requesterUsername, addresseeUsername],
    );
    assert.equal(inserted.rows.length, 2);
    const requesterId = inserted.rows.find((row) => row.username === requesterUsername)!.id;
    const addresseeId = inserted.rows.find((row) => row.username === addresseeUsername)!.id;
    const request = await pool.query<{ id: string }>(
      `INSERT INTO friendship_requests (requester_user_id, addressee_user_id, status)
       VALUES ($1, $2, 'pending')
       RETURNING id`,
      [requesterId, addresseeId],
    );
    const requestId = request.rows[0].id;

    const race = await Promise.allSettled([
      friends.cancelRequest(requesterId, requestId),
      friends.rejectRequest(addresseeId, requestId),
    ]);
    const fulfilled = race.filter((result) => result.status === "fulfilled");
    const rejected = race.filter((result) => result.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.ok(
      rejected[0].status === "rejected" &&
      rejected[0].reason instanceof NotFoundException,
    );

    const finalState = await pool.query<{ status: string; accepted_at: Date | null }>(
      "SELECT status, accepted_at FROM friendship_requests WHERE id = $1",
      [requestId],
    );
    assert.equal(finalState.rowCount, 1);
    if (fulfilled[0].status === "fulfilled" && fulfilled[0].value.status === "request_canceled") {
      assert.equal(finalState.rows[0].status, "canceled");
    } else {
      assert.equal(fulfilled[0].status, "fulfilled");
      assert.equal(fulfilled[0].value.status, "request_rejected");
      assert.equal(finalState.rows[0].status, "rejected");
    }
    assert.equal(finalState.rows[0].accepted_at, null);
  } finally {
    // CI database is ephemeral; job teardown removes these uniquely named fixtures.
    await pool.end();
  }
});


test("concurrent block and unblock serialize without leaving stale friendship state", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const suffix = randomUUID().replace(/-/g, "").slice(0, 16);
  const database = {
    transaction: async <T>(work: (txClient: PoolClient) => Promise<T>): Promise<T> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  } as unknown as DatabaseService;

  const friends = new FriendsService(database);
  try {
    const blockerUsername = `bub_${suffix}`;
    const blockedUsername = `bur_${suffix}`;
    const inserted = await pool.query<{ id: string; username: string }>(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'friend-block-unblock-race-test'),
              ($2, now(), 'friend-block-unblock-race-test')
       RETURNING id, username`,
      [blockerUsername, blockedUsername],
    );
    assert.equal(inserted.rows.length, 2);
    const blockerId = inserted.rows.find((row) => row.username === blockerUsername)!.id;
    const blockedId = inserted.rows.find((row) => row.username === blockedUsername)!.id;
    const request = await pool.query<{ id: string }>(
      `INSERT INTO friendship_requests (requester_user_id, addressee_user_id, status)
       VALUES ($1, $2, 'pending')
       RETURNING id`,
      [blockerId, blockedId],
    );
    const requestId = request.rows[0].id;

    const race = await Promise.allSettled([
      friends.blockUser(blockerId, blockedId),
      friends.unblockUser(blockerId, blockedId),
    ]);
    assert.equal(race[0].status, "fulfilled");
    if (race[1].status === "rejected") {
      assert.ok(race[1].reason instanceof NotFoundException);
    }

    const block = await pool.query(
      "SELECT 1 FROM user_blocks WHERE blocker_user_id = $1 AND blocked_user_id = $2",
      [blockerId, blockedId],
    );
    assert.equal(block.rowCount, race[1].status === "fulfilled" ? 0 : 1);

    const relationship = await pool.query<{ status: string }>(
      "SELECT status FROM friendship_requests WHERE id = $1",
      [requestId],
    );
    assert.equal(relationship.rowCount, 1);
    assert.equal(relationship.rows[0].status, "canceled");
    if (race[1].status === "rejected") {
      assert.ok(race[1].reason instanceof NotFoundException);
      await assert.rejects(
        () => friends.sendRequest(blockerId, blockedUsername),
        (error: unknown) => error instanceof NotFoundException,
      );
    } else {
      const afterUnblock = await friends.sendRequest(blockerId, blockedUsername);
      assert.equal(afterUnblock.status, "request_sent");
    }
  } finally {
    await pool.end();
  }
});


test("concurrent reciprocal friend requests create exactly one pending canonical request", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const suffix = randomUUID().replace(/-/g, "").slice(0, 16);
  const database = {
    transaction: async <T>(work: (txClient: PoolClient) => Promise<T>): Promise<T> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  } as unknown as DatabaseService;

  const friends = new FriendsService(database);
  try {
    const firstUsername = `rqa_${suffix}`;
    const secondUsername = `rqb_${suffix}`;
    const inserted = await pool.query<{ id: string; username: string }>(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'reciprocal-request-race-test'),
              ($2, now(), 'reciprocal-request-race-test')
       RETURNING id, username`,
      [firstUsername, secondUsername],
    );
    assert.equal(inserted.rows.length, 2);
    const firstId = inserted.rows.find((row) => row.username === firstUsername)!.id;
    const secondId = inserted.rows.find((row) => row.username === secondUsername)!.id;

    const race = await Promise.all([
      friends.sendRequest(firstId, secondUsername),
      friends.sendRequest(secondId, firstUsername),
    ]);

    assert.equal(
      race.filter((result) => result.status === "request_sent").length,
      1,
    );
    assert.equal(
      race.filter((result) => result.status === "incoming_request_already_pending").length,
      1,
    );
    const requestIds = new Set(race.map((result) => result.requestId));
    assert.equal(requestIds.size, 1);

    const rows = await pool.query<{
      id: string;
      requester_user_id: string;
      addressee_user_id: string;
      status: string;
    }>(
      `SELECT id, requester_user_id, addressee_user_id, status
       FROM friendship_requests
       WHERE LEAST(requester_user_id, addressee_user_id) = LEAST($1::uuid, $2::uuid)
         AND GREATEST(requester_user_id, addressee_user_id) = GREATEST($1::uuid, $2::uuid)
         AND status IN ('pending', 'accepted')`,
      [firstId, secondId],
    );
    assert.equal(rows.rowCount, 1);
    assert.equal(rows.rows[0].id, [...requestIds][0]);
    assert.equal(rows.rows[0].status, "pending");
  } finally {
    await pool.end();
  }
});


test("concurrent friend-request privacy change and send serialize on the recipient account", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const suffix = randomUUID().replace(/-/g, "").slice(0, 16);
  const database = {
    transaction: async <T>(work: (txClient: PoolClient) => Promise<T>): Promise<T> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  } as unknown as DatabaseService;

  const friends = new FriendsService(database);
  try {
    const senderUsername = `pvs_${suffix}`;
    const recipientUsername = `pvr_${suffix}`;
    const inserted = await pool.query<{ id: string; username: string }>(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'privacy-send-race-test'),
              ($2, now(), 'privacy-send-race-test')
       RETURNING id, username`,
      [senderUsername, recipientUsername],
    );
    assert.equal(inserted.rows.length, 2);
    const senderId = inserted.rows.find((row) => row.username === senderUsername)!.id;
    const recipientId = inserted.rows.find((row) => row.username === recipientUsername)!.id;

    const race = await Promise.allSettled([
      friends.setFriendRequestVisibility(recipientId, "nobody"),
      friends.sendRequest(senderId, recipientUsername),
    ]);
    assert.equal(race[0].status, "fulfilled");
    assert.deepEqual(await friends.getFriendRequestVisibility(recipientId), {
      friendRequestVisibility: "nobody",
    });

    const finalRequests = await pool.query<{ status: string }>(
      `SELECT status FROM friendship_requests
       WHERE requester_user_id = $1 AND addressee_user_id = $2`,
      [senderId, recipientId],
    );
    if (race[1].status === "fulfilled") {
      assert.equal(race[1].value.status, "request_sent");
      assert.equal(finalRequests.rowCount, 1);
      assert.equal(finalRequests.rows[0].status, "pending");
    } else {
      assert.ok(race[1].reason instanceof NotFoundException);
      assert.equal(finalRequests.rowCount, 0);
    }
  } finally {
    await pool.end();
  }
});


test("concurrent unblock and friend-request send serialize on the participant pair", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  const suffix = randomUUID().replace(/-/g, "").slice(0, 16);
  const database = {
    transaction: async <T>(work: (txClient: PoolClient) => Promise<T>): Promise<T> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  } as unknown as DatabaseService;

  const friends = new FriendsService(database);
  try {
    const senderUsername = `ubs_${suffix}`;
    const recipientUsername = `ubr_${suffix}`;
    const inserted = await pool.query<{ id: string; username: string }>(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'unblock-send-race-test'),
              ($2, now(), 'unblock-send-race-test')
       RETURNING id, username`,
      [senderUsername, recipientUsername],
    );
    assert.equal(inserted.rows.length, 2);
    const senderId = inserted.rows.find((row) => row.username === senderUsername)!.id;
    const recipientId = inserted.rows.find((row) => row.username === recipientUsername)!.id;

    await friends.blockUser(senderId, recipientId);
    const race = await Promise.allSettled([
      friends.unblockUser(senderId, recipientId),
      friends.sendRequest(senderId, recipientUsername),
    ]);

    assert.equal(race[0].status, "fulfilled");
    assert.equal(race[0].status === "fulfilled" ? race[0].value.status : "", "user_unblocked");
    const block = await pool.query(
      "SELECT 1 FROM user_blocks WHERE blocker_user_id = $1 AND blocked_user_id = $2",
      [senderId, recipientId],
    );
    assert.equal(block.rowCount, 0);

    const requests = await pool.query<{ status: string }>(
      `SELECT status FROM friendship_requests
       WHERE requester_user_id = $1 AND addressee_user_id = $2`,
      [senderId, recipientId],
    );
    if (race[1].status === "fulfilled") {
      assert.equal(race[1].value.status, "request_sent");
      assert.equal(requests.rowCount, 1);
      assert.equal(requests.rows[0].status, "pending");
    } else {
      assert.ok(race[1].reason instanceof NotFoundException);
      assert.equal(requests.rowCount, 0);
    }
  } finally {
    await pool.end();
  }
});
