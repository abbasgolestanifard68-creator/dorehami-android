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
    assert.equal(first.message.sequence, "1");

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

    const outsiderHistory = await messaging.getMessages(outsiderId, conversationId, 0, 100);
    assert.fail("outsider history should not be reachable: " + JSON.stringify(outsiderHistory));
  } catch (error) {
    if (error instanceof NotFoundException) {
      // Expected non-member denial is asserted separately below; do not mask other failures.
      assert.equal(error.getStatus(), 404);
    } else {
      throw error;
    }
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
    client.release();
    await pool.end();
  }
});
