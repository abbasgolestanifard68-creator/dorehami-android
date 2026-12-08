import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";
import { DatabaseService } from "../src/modules/database/database.service";
import { MessagingService } from "../src/modules/messaging/messaging.service";
import { ModerationService } from "../src/modules/moderation/moderation.service";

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
  const moderation = new ModerationService(database);
  const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
  const usernames = [`ma${suffix}`, `mb${suffix}`, `mc${suffix}`, `md${suffix}`];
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
    assert.equal(userIds.length, 4);

    const [alice, bob, carol, dave] = inserted.rows;
    await pool.query(
      `INSERT INTO user_role_assignments (user_id, role_key, assignment_reason)
       VALUES ($1::uuid, 'moderator', 'independent appeal reviewer integration test')`,
      [dave.id],
    );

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

    const bobInboxBeforeRead = await messaging.listConversations(bob.id);
    assert.equal(bobInboxBeforeRead.conversations.find((row: { id: string }) => row.id === direct.conversation.id)?.unread, 2);
    const latestPage = await messaging.listMessages(bob.id, direct.conversation.id, undefined, 1);
    assert.equal(latestPage.messages.length, 1);
    assert.equal(latestPage.hasMore, true);
    assert.ok(latestPage.nextCursor);
    const olderPage = await messaging.listMessages(bob.id, direct.conversation.id, latestPage.nextCursor, 1);
    assert.equal(olderPage.messages.length, 1);
    assert.equal(olderPage.hasMore, false);
    assert.notEqual(latestPage.messages[0].id, olderPage.messages[0].id);
    await messaging.markConversationRead(bob.id, direct.conversation.id, latestPage.messages[0].id);
    await messaging.markConversationRead(bob.id, direct.conversation.id, olderPage.messages[0].id);
    const bobInboxAfterRead = await messaging.listConversations(bob.id);
    assert.equal(bobInboxAfterRead.conversations.find((row: { id: string }) => row.id === direct.conversation.id)?.unread, 0);
    const aliceViewAfterRead = await messaging.listMessages(alice.id, direct.conversation.id);
    assert.ok(aliceViewAfterRead.messages.every((message: { status: string }) => message.status === "read"));
    const storedReceipt = await pool.query(
      "SELECT last_read_message_id FROM conversation_read_receipts WHERE conversation_id = $1::uuid AND user_id = $2::uuid",
      [direct.conversation.id, bob.id],
    );
    assert.equal(storedReceipt.rows[0].last_read_message_id, latestPage.messages[0].id);
    await assert.rejects(
      () => messaging.markConversationRead(carol.id, direct.conversation.id, latestPage.messages[0].id),
      (error: unknown) => httpStatus(error) === 404,
    );
    await assert.rejects(
      () => messaging.listMessages(bob.id, direct.conversation.id, randomUUID(), 20),
      (error: unknown) => httpStatus(error) === 400 && httpCode(error) === "INVALID_MESSAGE_CURSOR",
    );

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

    const reportedMessageIds: string[] = [];
    const reportIds: string[] = [];
    for (const text of ["پیام توهین‌آمیز اول", "پیام توهین‌آمیز دوم", "پیام توهین‌آمیز سوم"]) {
      const sent = await messaging.sendMessage(bob.id, group.conversation.id, text);
      reportedMessageIds.push(sent.message.id);
      const submitted = await messaging.reportMessage(
        carol.id,
        group.conversation.id,
        sent.message.id,
        "insult",
        "محتوای توهین‌آمیز برای بررسی ناظر",
      );
      reportIds.push(submitted.report.id);
    }

    // Exercise the real transactional outbox with concurrent claimers and lease recovery.
    const outboxRows = await pool.query(
      `SELECT id, attempts FROM messaging_outbox
       WHERE message_id = ANY($1::uuid[])
       ORDER BY created_at, id`,
      [reportedMessageIds],
    );
    assert.equal(outboxRows.rows.length, 3, "each inserted message must atomically enqueue one outbox event");

    const claimerA = await pool.connect();
    const claimerB = await pool.connect();
    const claimedA: Array<{ id: string; lock_token: string }> = [];
    const claimedB: Array<{ id: string; lock_token: string }> = [];
    try {
      await claimerA.query("BEGIN");
      const batchA = await claimerA.query(
        `SELECT id FROM messaging_outbox
         WHERE message_id = ANY($1::uuid[])
           AND published_at IS NULL AND dead_lettered_at IS NULL
           AND available_at <= now()
           AND (locked_until IS NULL OR locked_until < now())
         ORDER BY created_at, id LIMIT 2
         FOR UPDATE SKIP LOCKED`,
        [reportedMessageIds],
      );
      for (const row of batchA.rows) {
        const token = randomUUID();
        await claimerA.query(
          `UPDATE messaging_outbox SET lock_token = $2::uuid,
             locked_until = now() + interval '30 seconds'
           WHERE id = $1::uuid`,
          [row.id, token],
        );
        claimedA.push({ id: row.id, lock_token: token });
      }

      await claimerB.query("BEGIN");
      const batchB = await claimerB.query(
        `SELECT id FROM messaging_outbox
         WHERE message_id = ANY($1::uuid[])
           AND published_at IS NULL AND dead_lettered_at IS NULL
           AND available_at <= now()
           AND (locked_until IS NULL OR locked_until < now())
         ORDER BY created_at, id LIMIT 2
         FOR UPDATE SKIP LOCKED`,
        [reportedMessageIds],
      );
      for (const row of batchB.rows) {
        const token = randomUUID();
        await claimerB.query(
          `UPDATE messaging_outbox SET lock_token = $2::uuid,
             locked_until = now() + interval '30 seconds'
           WHERE id = $1::uuid`,
          [row.id, token],
        );
        claimedB.push({ id: row.id, lock_token: token });
      }
      await claimerA.query("COMMIT");
      await claimerB.query("COMMIT");
    } catch (error) {
      await claimerA.query("ROLLBACK").catch(() => undefined);
      await claimerB.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      claimerA.release();
      claimerB.release();
    }

    assert.equal(claimedA.length, 2);
    assert.equal(claimedB.length, 1);
    assert.equal(
      new Set([...claimedA, ...claimedB].map((row) => row.id)).size,
      3,
      "SKIP LOCKED must prevent two concurrent workers claiming the same event",
    );

    const expiredLease = claimedA[0];
    await pool.query(
      "UPDATE messaging_outbox SET locked_until = now() - interval '1 second' WHERE id = $1::uuid AND lock_token = $2::uuid",
      [expiredLease.id, expiredLease.lock_token],
    );
    const recoveryClient = await pool.connect();
    let recoveredToken = randomUUID();
    try {
      await recoveryClient.query("BEGIN");
      const recovered = await recoveryClient.query(
        `SELECT id FROM messaging_outbox
         WHERE id = $1::uuid AND published_at IS NULL AND dead_lettered_at IS NULL
           AND available_at <= now()
           AND (locked_until IS NULL OR locked_until < now())
         FOR UPDATE SKIP LOCKED`,
        [expiredLease.id],
      );
      assert.equal(recovered.rows.length, 1, "an expired lease must become claimable again");
      await recoveryClient.query(
        "UPDATE messaging_outbox SET lock_token = $2::uuid, locked_until = now() + interval '30 seconds' WHERE id = $1::uuid",
        [expiredLease.id, recoveredToken],
      );
      await recoveryClient.query("COMMIT");
    } catch (error) {
      await recoveryClient.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      recoveryClient.release();
    }

    await pool.query(
      `UPDATE messaging_outbox
       SET attempts = attempts + 1, available_at = now() + interval '60 seconds',
           locked_until = NULL, lock_token = NULL, last_error_code = 'REDIS_PUBLISH_FAILED'
       WHERE id = $1::uuid AND lock_token = $2::uuid AND published_at IS NULL`,
      [expiredLease.id, recoveredToken],
    );
    const deferredRetry = await pool.query(
      "SELECT id FROM messaging_outbox WHERE id = $1::uuid AND available_at <= now() AND dead_lettered_at IS NULL",
      [expiredLease.id],
    );
    assert.equal(deferredRetry.rows.length, 0, "backoff must keep a failed event out of the ready queue");

    const deadLetter = claimedB[0];
    await pool.query(
      "UPDATE messaging_outbox SET attempts = 11 WHERE id = $1::uuid AND lock_token = $2::uuid",
      [deadLetter.id, deadLetter.lock_token],
    );
    await pool.query(
      `UPDATE messaging_outbox
       SET attempts = attempts + 1,
           available_at = now() + interval '256 seconds',
           dead_lettered_at = CASE WHEN attempts + 1 >= 12 THEN now() ELSE NULL END,
           locked_until = NULL, lock_token = NULL,
           last_error_code = 'REDIS_PUBLISH_FAILED'
       WHERE id = $1::uuid AND lock_token = $2::uuid AND published_at IS NULL`,
      [deadLetter.id, deadLetter.lock_token],
    );
    const deadLetterState = await pool.query(
      "SELECT dead_lettered_at, attempts FROM messaging_outbox WHERE id = $1::uuid",
      [deadLetter.id],
    );
    assert.equal(deadLetterState.rows[0].attempts, 12);
    assert.ok(deadLetterState.rows[0].dead_lettered_at, "the bounded retry threshold must retain the event as dead-lettered");
    const deadLetterReady = await pool.query(
      "SELECT id FROM messaging_outbox WHERE id = $1::uuid AND published_at IS NULL AND dead_lettered_at IS NULL",
      [deadLetter.id],
    );
    assert.equal(deadLetterReady.rows.length, 0, "dead-lettered events must not return to the ready queue");

    const queue = await moderation.listReports("pending");
    const bobReports = await moderation.listReportsAgainstMe(bob.id);
    assert.equal(bobReports.reports.length, 0, "pending reports must not be exposed as appealable");
    const carolReports = await moderation.listReportsAgainstMe(carol.id);
    assert.equal(carolReports.reports.length, 0, "a different account must not see reports against Bob");
    assert.ok(reportIds.every((id) => queue.reports.some((report: { id: string }) => report.id === id)));

    await moderation.decideReport(alice.id, reportIds[0], "confirmed", "Confirmed after moderator review");
    await moderation.decideReport(alice.id, reportIds[1], "confirmed", "Confirmed after moderator review");
    await assert.rejects(
      () => moderation.decideReport(alice.id, reportIds[2], "confirmed", "Confirmed after moderator review"),
      (error: unknown) => httpStatus(error) === 400 &&
        httpCode(error) === "RESTRICTION_DURATION_REQUIRED",
    );
    const thirdDecision = await moderation.decideReport(
      alice.id,
      reportIds[2],
      "confirmed",
      "Confirmed after moderator review",
      60,
    );
    assert.equal(thirdDecision.confirmedViolationCount, 3);
    const appealableReports = await moderation.listReportsAgainstMe(bob.id);
    assert.equal(appealableReports.reports.length, 3);
    assert.ok(appealableReports.reports.every((report: { reportId: string }) => report.reportId));
    assert.ok(thirdDecision.restriction?.id);
    await assert.rejects(
      () => messaging.sendMessage(bob.id, group.conversation.id, "پیام در زمان محدودیت"),
      (error: unknown) => httpStatus(error) === 403 &&
        httpCode(error) === "MESSAGE_SENDING_RESTRICTED",
    );

    await assert.rejects(
      () => moderation.submitAppeal(carol.id, reportIds[2], "این حساب هدف گزارش نبوده و حق اعتراض ندارد."),
      (error: unknown) => httpStatus(error) === 404 &&
        httpCode(error) === "APPEAL_NOT_AVAILABLE",
    );
    const appeal = await moderation.submitAppeal(
      bob.id,
      reportIds[2],
      "این پیام در بافت گفتگو توهین‌آمیز نبوده و درخواست بازبینی مستقل دارم.",
    );
    const myAppeals = await moderation.listMyAppeals(bob.id);
    const reportWithAppeal = (await moderation.listReportsAgainstMe(bob.id)).reports
      .find((report: { reportId: string }) => report.reportId === reportIds[2]);
    assert.equal(reportWithAppeal?.appealStatus, "pending");
    assert.equal(myAppeals.appeals.length, 1);
    assert.equal(myAppeals.appeals[0].id, appeal.appeal.id);
    assert.equal(myAppeals.appeals[0].status, "pending");
    const carolAppeals = await moderation.listMyAppeals(carol.id);
    assert.equal(carolAppeals.appeals.length, 0, "appeal history must be scoped to the authenticated user");
    await assert.rejects(
      () => moderation.submitAppeal(
        bob.id,
        reportIds[2],
        "درخواست تکراری اعتراض برای همان تصمیم.",
      ),
      (error: unknown) => httpStatus(error) === 409 &&
        httpCode(error) === "APPEAL_ALREADY_SUBMITTED",
    );
    await assert.rejects(
      () => moderation.decideAppeal(
        alice.id,
        appeal.appeal.id,
        "overturned",
        "Independent appeal review confirms original decision should be overturned",
      ),
      (error: unknown) => httpStatus(error) === 403 &&
        httpCode(error) === "APPEAL_REVIEWER_MUST_BE_INDEPENDENT",
    );

    const appealDecision = await moderation.decideAppeal(
      dave.id,
      appeal.appeal.id,
      "overturned",
      "Independent review found the reported message did not violate policy",
    );
    const bobInbox = await moderation.listNotifications(bob.id);
    assert.equal(bobInbox.notifications.length, 4, "reported account receives three confirmed-report notices and one appeal outcome");
    assert.equal(bobInbox.unreadCount, 4);
    assert.ok(bobInbox.notifications.some((notification: { type: string; data: { status: string } }) =>
      notification.type === "moderation.appeal_result" && notification.data.status === "overturned"));
    const carolInbox = await moderation.listNotifications(carol.id);
    assert.equal(carolInbox.notifications.length, 3, "reporter receives one result for each decided report");
    assert.ok(carolInbox.notifications.every((notification: { type: string }) =>
      notification.type === "moderation.report_result"));
    const bobFirstNotificationId = bobInbox.notifications[0].id;
    await moderation.markNotificationRead(bob.id, bobFirstNotificationId);
    assert.equal((await moderation.listNotifications(bob.id)).unreadCount, 3);
    await assert.rejects(
      () => moderation.markNotificationRead(carol.id, bobFirstNotificationId),
      (error: unknown) => httpStatus(error) === 404 &&
        httpCode(error) === "NOTIFICATION_NOT_FOUND",
    );
    const marked = await moderation.markAllNotificationsRead(bob.id);
    assert.equal(marked.markedRead, 3);
    assert.equal((await moderation.listNotifications(bob.id)).unreadCount, 0);
    assert.equal(appealDecision.appeal.status, "overturned");
    assert.equal(appealDecision.confirmedViolationCount, 2);
    const resolvedAppeals = await moderation.listMyAppeals(bob.id);
    const resolvedReport = (await moderation.listReportsAgainstMe(bob.id)).reports
      .find((report: { reportId: string }) => report.reportId === reportIds[2]);
    assert.equal(resolvedReport?.appealStatus, "overturned");
    assert.equal(resolvedAppeals.appeals[0].status, "overturned");
    assert.match(resolvedAppeals.appeals[0].decisionReason, /Independent review/);
    assert.equal(appealDecision.liftedRestrictionIds.length, 1);
    await messaging.sendMessage(bob.id, group.conversation.id, "پیام پس از پذیرش اعتراض");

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
    if (userIds.length) {
      await pool.query("DELETE FROM user_message_restrictions WHERE user_id = ANY($1::uuid[]) OR created_by_user_id = ANY($1::uuid[]) OR lifted_by_user_id = ANY($1::uuid[])", [userIds]);
      await pool.query("DELETE FROM message_moderation_appeals WHERE appellant_user_id = ANY($1::uuid[]) OR report_id IN (SELECT id FROM message_moderation_reports WHERE reporter_user_id = ANY($1::uuid[]) OR target_user_id = ANY($1::uuid[]))", [userIds]);
      await pool.query("DELETE FROM message_moderation_reports WHERE reporter_user_id = ANY($1::uuid[]) OR target_user_id = ANY($1::uuid[])", [userIds]);
    }
    if (conversationIds.length) {
      await pool.query("DELETE FROM messaging_outbox WHERE conversation_id = ANY($1::uuid[])", [conversationIds]);
      await pool.query("DELETE FROM conversation_read_receipts WHERE conversation_id = ANY($1::uuid[])", [conversationIds]);
      await pool.query("DELETE FROM conversation_members WHERE conversation_id = ANY($1::uuid[])", [conversationIds]);
      await pool.query("DELETE FROM messages WHERE conversation_id = ANY($1::uuid[])", [conversationIds]);
      await pool.query("DELETE FROM conversations WHERE id = ANY($1::uuid[])", [conversationIds]);
    }
    if (userIds.length) {
      await pool.query("DELETE FROM user_blocks WHERE blocker_user_id = ANY($1::uuid[]) OR blocked_user_id = ANY($1::uuid[])", [userIds]);
      await pool.query("DELETE FROM user_role_assignments WHERE user_id = ANY($1::uuid[])", [userIds]);
      await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [userIds]);
    }
    await database.onModuleDestroy();
    await pool.end();
  }
});
