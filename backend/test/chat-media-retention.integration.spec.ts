import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";

test("chat attachment delivery starts direct retention only after complete recipient delivery", {
  skip: !process.env.DATABASE_URL,
}, async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  const client = await pool.connect();
  const suffix = randomUUID().replace(/-/g, "").slice(0, 20);
  try {
    await client.query("BEGIN");
    const users = await client.query(
      `INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'test'), ($2, now(), 'test'), ($3, now(), 'test')
       RETURNING id, username`,
      [`s_${suffix}`, `r_${suffix}`, `o_${suffix}`],
    );
    const [sender, recipient, outsider] = users.rows;
    const direct = await client.query(
      "INSERT INTO conversations (kind, created_by) VALUES ('direct', $1) RETURNING id",
      [sender.id],
    );
    await client.query(
      "INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1,$2),($1,$3)",
      [direct.rows[0].id, sender.id, recipient.id],
    );
    const directMessage = await client.query(
      "INSERT INTO chat_messages (conversation_id, sender_user_id, client_message_id, body) VALUES ($1,$2,$3,'test attachment') RETURNING id",
      [direct.rows[0].id, sender.id, randomUUID()],
    );
    const directAttachment = await client.query(
      `INSERT INTO chat_attachments
       (conversation_id, sender_user_id, message_id, storage_key, object_version_id, mime_type, size_bytes, scan_status)
       VALUES ($1,$2,$3,$4,'test-version','application/octet-stream',12,'clean')
       RETURNING id, first_delivered_at, expires_at`,
      [direct.rows[0].id, sender.id, directMessage.rows[0].id, `test/${suffix}/direct`],
    );
    const attachmentId = directAttachment.rows[0].id;
    assert.equal(directAttachment.rows[0].first_delivered_at, null);
    assert.equal(directAttachment.rows[0].expires_at, null);

    const expectDeliveryRejected = async (recipientId: string, bytes: number, message: RegExp) => {
      await client.query("SAVEPOINT expected_delivery_rejection");
      try {
        await assert.rejects(
          client.query("SELECT * FROM record_chat_attachment_delivery($1,$2,$3)", [attachmentId, recipientId, bytes]),
          message,
        );
      } finally {
        // PostgreSQL marks the current transaction failed after a statement error.
        // Roll back only the expected failure so the remaining assertions can continue.
        await client.query("ROLLBACK TO SAVEPOINT expected_delivery_rejection");
        await client.query("RELEASE SAVEPOINT expected_delivery_rejection");
      }
    };
    await expectDeliveryRejected(recipient.id, 11, /content delivery is incomplete/);
    await expectDeliveryRejected(sender.id, 12, /sender cannot trigger recipient delivery retention/);
    await expectDeliveryRejected(outsider.id, 12, /attachment unavailable/);
    const first = await client.query(
      "SELECT * FROM record_chat_attachment_delivery($1,$2,$3)",
      [attachmentId, recipient.id, 12],
    );
    assert.ok(first.rows[0].first_delivered_at);
    const firstExpiry = new Date(first.rows[0].expires_at).getTime();
    const firstDelivery = new Date(first.rows[0].first_delivered_at).getTime();
    assert.ok(Math.abs((firstExpiry - firstDelivery) - 24 * 60 * 60 * 1000) < 5000);

    const repeated = await client.query(
      "SELECT * FROM record_chat_attachment_delivery($1,$2,$3)",
      [attachmentId, recipient.id, 12],
    );
    assert.equal(new Date(repeated.rows[0].expires_at).getTime(), firstExpiry);
    const deliveryCount = await client.query(
      "SELECT count(*)::int AS count FROM chat_attachment_deliveries WHERE attachment_id=$1",
      [attachmentId],
    );
    assert.equal(deliveryCount.rows[0].count, 1);

    const group = await client.query(
      "INSERT INTO conversations (kind, created_by) VALUES ('group', $1) RETURNING id",
      [sender.id],
    );
    await client.query(
      "INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1,$2),($1,$3)",
      [group.rows[0].id, sender.id, recipient.id],
    );
    const groupMessage = await client.query(
      `INSERT INTO chat_messages (conversation_id, sender_user_id, client_message_id, body, created_at)
       VALUES ($1,$2,$3,'group attachment',now()-interval '30 minutes') RETURNING id, created_at`,
      [group.rows[0].id, sender.id, randomUUID()],
    );
    const groupAttachment = await client.query(
      `INSERT INTO chat_attachments
       (conversation_id, sender_user_id, message_id, storage_key, object_version_id, mime_type, size_bytes, scan_status)
       VALUES ($1,$2,$3,$4,'test-version','application/octet-stream',12,'clean')
       RETURNING id, first_delivered_at, expires_at`,
      [group.rows[0].id, sender.id, groupMessage.rows[0].id, `test/${suffix}/group`],
    );
    const expectedGroupExpiry = new Date(groupMessage.rows[0].created_at).getTime() + 24 * 60 * 60 * 1000;
    assert.equal(new Date(groupAttachment.rows[0].expires_at).getTime(), expectedGroupExpiry);
    const groupDelivery = await client.query(
      "SELECT * FROM record_chat_attachment_delivery($1,$2,$3)",
      [groupAttachment.rows[0].id, recipient.id, 12],
    );
    assert.equal(groupDelivery.rows[0].first_delivered_at, null);
    assert.equal(new Date(groupDelivery.rows[0].expires_at).getTime(), expectedGroupExpiry);
  } finally {
    await client.query("ROLLBACK");
    client.release();
    await pool.end();
  }
});
