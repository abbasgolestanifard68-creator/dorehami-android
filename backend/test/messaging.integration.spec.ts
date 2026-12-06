import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";
import { DatabaseService } from "../src/modules/database/database.service";
import { MessagingService } from "../src/modules/messaging/messaging.service";

const databaseUrl = process.env.DATABASE_URL;

function httpStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const value = error as { getStatus?: () => number; status?: number };
  return value.getStatus?.() ?? value.status;
}

function httpCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const value = error as { getResponse?: () => unknown };
  const response = value.getResponse?.();
  return typeof response === "object" && response !== null && "code" in response
    ? String((response as { code: unknown }).code)
    : undefined;
}

test("messaging enforces membership, direct blocks, link policy and server-derived owner badge", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, max: 6 });
  const config = {
    get: (key: string) => key === "DATABASE_URL" ? databaseUrl : undefined,
  } as unknown as ConfigService;
  const database = new DatabaseService(config);
  const messaging = new MessagingService(database);
  const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
  const usernames = [`ma${suffix}`, `mb${suffix}`, `mc${suffix}`];
  let userIds: string[] = [];
  let conversationIds: string[] = [];

  try {
    const inserted = await pool.query(
      `INSERT INTO users (username, age_verified_at, age_policy_version, status)
       SELECT username, now(), 'test', 'active'
       FROM unnest($1::varchar[]) AS names(username)
       RETURNING id, username`,
      [usernames],
    );
    userIds = inserted.rows.map((row) => row.id);
    assert.equal(userIds.length, 3);

    const [alice, bob, carol] = inserted.rows;
    const direct = await messaging.createDirectConversation(alice.id, bob.username);
    const sameDirect = await messaging.createDirectConversation(bob.id, alice.username);
    assert.equal(direct.conversation.id, sameDirect.conversation.id);
    conversationIds.push(direct.conversation.id);

    await messaging.sendMessage(alice.id, direct.conversation.id, "سلام، پیام آزمایشی");
    await assert.rejects(
      () => messaging.sendMessage(alice.id, direct.conversation.id, "example.com"),
      (error: unknown) => httpStatus(error) === 400,
    );

    await pool.query(
      `INSERT INTO user_role_assignments (user_id, role_key, assignment_reason)
       VALUES ($1::uuid, 'owner', 'messaging badge integration test')`,
      [alice.id],
    );
    await messaging.sendMessage(alice.id, direct.conversation.id, "پیام حساب رسمی");
    const directMessages = await messaging.listMessages(bob.id, direct.conversation.id);
    assert.equal(directMessages.messages.length, 2);
    assert.equal(directMessages.messages[0].senderUsername, alice.username);
    assert.equal(directMessages.messages[0].senderIsVerified, true);
    assert.equal(directMessages.messages[1].senderIsVerified, true);

    await assert.rejects(
      () => messaging.listMessages(carol.id, direct.conversation.id),
      (error: unknown) => httpStatus(error) === 404,
    );

    await pool.query(
      "INSERT INTO user_blocks (blocker_user_id, blocked_user_id) VALUES ($1::uuid, $2::uuid)",
      [alice.id, bob.id],
    );
    await assert.rejects(
      () => messaging.listMessages(bob.id, direct.conversation.id),
      (error: unknown) => httpStatus(error) === 403,
    );
    await assert.rejects(
      () => messaging.sendMessage(alice.id, direct.conversation.id, "پیام پس از مسدودسازی"),
      (error: unknown) => httpStatus(error) === 403,
    );

    const group = await messaging.createGroupConversation(
      alice.id,
      "گروه آزمایشی",
      [bob.username, carol.username],
    );
    conversationIds.push(group.conversation.id);
    await messaging.sendMessage(alice.id, group.conversation.id, "سلام به گروه");
    const groupMessages = await messaging.listMessages(carol.id, group.conversation.id);
    assert.equal(groupMessages.messages.length, 1);
    assert.equal(groupMessages.messages[0].senderIsVerified, true);

    const restriction = await pool.query(
      `INSERT INTO user_message_restrictions (
         user_id, created_by_user_id, reason, ends_at
       )
       VALUES ($1::uuid, $2::uuid, 'Three confirmed policy violations', now() + interval '1 hour')
       RETURNING id`,
      [bob.id, alice.id],
    );
    await assert.rejects(
      () => messaging.sendMessage(bob.id, group.conversation.id, "پیام در زمان محدودیت"),
      (error: unknown) => httpStatus(error) === 403 &&
        typeof error === "object" && error !== null &&
        "response" in error &&
        httpCode(error) === "MESSAGE_SENDING_RESTRICTED",
    );

    await pool.query(
      `UPDATE user_message_restrictions
       SET lifted_at = now(), lifted_by_user_id = $2::uuid, lift_reason = 'Restriction review completed'
       WHERE id = $1::uuid`,
      [restriction.rows[0].id, alice.id],
    );
    await messaging.sendMessage(bob.id, group.conversation.id, "پیام پس از رفع محدودیت");

    const outsider = await pool.query(
      `INSERT INTO users (username, age_verified_at, age_policy_version, status)
       VALUES ($1, now(), 'test', 'active')
       RETURNING id`,
      [`mx${suffix}`],
    );
    userIds.push(outsider.rows[0].id);
    await assert.rejects(
      () => messaging.listMessages(outsider.rows[0].id, group.conversation.id),
      (error: unknown) => httpStatus(error) === 404,
    );
  } finally {
    if (conversationIds.length) {
      await pool.query("DELETE FROM conversation_members WHERE conversation_id = ANY($1::uuid[])", [conversationIds]);
      await pool.query("DELETE FROM messages WHERE conversation_id = ANY($1::uuid[])", [conversationIds]);
      await pool.query("DELETE FROM conversations WHERE id = ANY($1::uuid[])", [conversationIds]);
    }
    if (userIds.length) {
      await pool.query("DELETE FROM user_message_restrictions WHERE user_id = ANY($1::uuid[]) OR created_by_user_id = ANY($1::uuid[]) OR lifted_by_user_id = ANY($1::uuid[])", [userIds]);
      await pool.query("DELETE FROM user_blocks WHERE blocker_user_id = ANY($1::uuid[]) OR blocked_user_id = ANY($1::uuid[])", [userIds]);
      await pool.query("DELETE FROM user_role_assignments WHERE user_id = ANY($1::uuid[])", [userIds]);
      await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
    }
    await database.onModuleDestroy();
    await pool.end();
  }
});
