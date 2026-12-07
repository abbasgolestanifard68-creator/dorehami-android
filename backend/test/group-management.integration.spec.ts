import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";
import { DatabaseService } from "../src/modules/database/database.service";
import { MessagingService } from "../src/modules/messaging/messaging.service";
import { GroupManagementService } from "../src/modules/messaging/group-management.service";

const databaseUrl = process.env.DATABASE_URL;
function status(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const e = error as { getStatus?: () => number; status?: number };
  return e.getStatus?.() ?? e.status;
}
function code(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const response = (error as { getResponse?: () => unknown }).getResponse?.();
  return typeof response === "object" && response !== null && "code" in response
    ? String((response as { code: unknown }).code) : undefined;
}

test("group administration enforces roles, membership revocation and ownership transfer", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;
  const pool = new Pool({ connectionString: databaseUrl, max: 5 });
  const config = { get: (key: string) => key === "DATABASE_URL" ? databaseUrl : undefined } as unknown as ConfigService;
  const db = new DatabaseService(config);
  const messaging = new MessagingService(db);
  const groups = new GroupManagementService(db);
  const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
  const names = [`ga${suffix}`, `gb${suffix}`, `gc${suffix}`, `gd${suffix}`, `ge${suffix}`];
  let ids: string[] = [];
  let groupId: string | undefined;
  try {
    const inserted = await pool.query(
      "INSERT INTO users (username, age_verified_at, age_policy_version, status) SELECT username, now(), 'test', 'active' FROM unnest($1::varchar[]) AS names(username) RETURNING id, username",
      [names],
    );
    ids = inserted.rows.map((row) => row.id);
    const [owner, adminCandidate, member, outsider, newMember] = inserted.rows;
    const created = await messaging.createGroupConversation(owner.id, "گروه مدیریت آزمایشی", [adminCandidate.username, member.username]);
    groupId = created.conversation.id;

    const initial = await groups.listMembers(owner.id, groupId);
    assert.equal(initial.members.length, 3);
    assert.equal(initial.members.find((m: { username: string }) => m.username === owner.username)?.role, "owner");

    await assert.rejects(() => groups.addMember(member.id, groupId!, outsider.username),
      (e: unknown) => status(e) === 403 && code(e) === "GROUP_ADMIN_REQUIRED");
    await groups.addMember(owner.id, groupId, newMember.username);
    await assert.rejects(() => groups.addMember(owner.id, groupId!, newMember.username),
      (e: unknown) => status(e) === 400 && code(e) === "ALREADY_A_GROUP_MEMBER");

    await groups.renameGroup(owner.id, groupId, "عنوان تازه");
    await assert.rejects(() => groups.renameGroup(member.id, groupId!, "عنوان غیرمجاز"),
      (e: unknown) => status(e) === 403 && code(e) === "GROUP_ADMIN_REQUIRED");

    await groups.removeMember(owner.id, groupId, member.username);
    await assert.rejects(() => messaging.listMessages(member.id, groupId!),
      (e: unknown) => status(e) === 404);
    await assert.rejects(() => messaging.sendMessage(member.id, groupId!, "نباید ارسال شود"),
      (e: unknown) => status(e) === 404);
    await groups.addMember(owner.id, groupId, member.username);
    const restored = await groups.listMembers(owner.id, groupId);
    assert.equal(restored.members.length, 4);

    await groups.transferOwnership(owner.id, groupId, adminCandidate.username);
    const transferred = await groups.listMembers(adminCandidate.id, groupId);
    assert.equal(transferred.members.find((m: { username: string }) => m.username === adminCandidate.username)?.role, "owner");
    assert.equal(transferred.members.find((m: { username: string }) => m.username === owner.username)?.role, "admin");
    await assert.rejects(() => groups.transferOwnership(owner.id, groupId!, member.username),
      (e: unknown) => status(e) === 403 && code(e) === "GROUP_OWNER_REQUIRED");
    await assert.rejects(() => groups.removeMember(owner.id, groupId!, adminCandidate.username),
      (e: unknown) => status(e) === 403 && code(e) === "GROUP_OWNER_CANNOT_BE_REMOVED");
    await assert.rejects(() => groups.leaveGroup(adminCandidate.id, groupId!),
      (e: unknown) => status(e) === 400 && code(e) === "OWNER_MUST_TRANSFER_OWNERSHIP");

    await groups.leaveGroup(member.id, groupId);
    await assert.rejects(() => groups.listMembers(member.id, groupId!),
      (e: unknown) => status(e) === 404);
    await groups.transferOwnership(adminCandidate.id, groupId, owner.username);
    const audit = await pool.query(
      "SELECT event_type FROM group_membership_events WHERE conversation_id = $1::uuid ORDER BY created_at, id",
      [groupId],
    );
    assert.ok(audit.rows.some((row) => row.event_type === "member_added"));
    assert.ok(audit.rows.some((row) => row.event_type === "member_removed"));
    assert.ok(audit.rows.some((row) => row.event_type === "member_left"));
    assert.ok(audit.rows.some((row) => row.event_type === "title_changed"));
    assert.equal(audit.rows.filter((row) => row.event_type === "owner_transferred").length, 2);

    await messaging.sendMessage(owner.id, groupId, "outbox test");
    const outbox = await pool.query(
      "SELECT event_type, payload FROM messaging_outbox WHERE conversation_id = $1::uuid",
      [groupId],
    );
    assert.equal(outbox.rowCount, 1);
    assert.equal(outbox.rows[0].event_type, "message.created");
    assert.equal(outbox.rows[0].payload.messageId !== undefined, true);
    assert.equal(outbox.rows[0].payload.text, undefined, "outbox must not contain message body");
    await assert.rejects(() => groups.listMembers(outsider.id, groupId!),
      (e: unknown) => status(e) === 404);
  } finally {
    if (groupId) {
      await pool.query("DELETE FROM messaging_outbox WHERE conversation_id = $1::uuid", [groupId]);
      await pool.query("DELETE FROM group_membership_events WHERE conversation_id = $1::uuid", [groupId]);
      await pool.query("DELETE FROM conversation_members WHERE conversation_id = $1::uuid", [groupId]);
      await pool.query("DELETE FROM messages WHERE conversation_id = $1::uuid", [groupId]);
      await pool.query("DELETE FROM conversations WHERE id = $1::uuid", [groupId]);
    }
    if (ids.length) await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [ids]);
    await db.onModuleDestroy();
    await pool.end();
  }
});
