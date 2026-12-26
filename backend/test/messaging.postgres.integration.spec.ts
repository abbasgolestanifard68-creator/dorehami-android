import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool, PoolClient } from "pg";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { DatabaseService } from "../src/modules/database/database.service";
import { MessagingService } from "../src/modules/messaging/messaging.service";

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
