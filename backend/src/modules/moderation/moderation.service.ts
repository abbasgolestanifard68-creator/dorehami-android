import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DatabaseService } from "../database/database.service";
import type { PoolClient } from "pg";

type ModerationNotificationType = "moderation.report_result" | "moderation.appeal_result";

export type ModerationReportStatus = "pending" | "confirmed" | "rejected";

@Injectable()
export class ModerationService {
  constructor(private readonly database: DatabaseService) {}

  private async createNotification(
    client: PoolClient,
    userId: string,
    eventKey: string,
    notificationType: ModerationNotificationType,
    title: string,
    body: string,
    data: Record<string, string | number | boolean>,
  ) {
    await client.query(
      `INSERT INTO user_notifications
         (user_id, event_key, notification_type, title, body, data)
       VALUES ($1::uuid, $2, $3, $4, $5, $6::jsonb)
       ON CONFLICT (user_id, event_key) DO NOTHING`,
      [userId, eventKey, notificationType, title, body, JSON.stringify(data)],
    );
  }

  async listNotifications(userId: string) {
    return this.database.transaction(async (client) => {
      const account = await client.query(
        "SELECT id FROM users WHERE id = $1::uuid AND status = 'active' AND age_verified_at IS NOT NULL",
        [userId],
      );
      if (!account.rowCount) throw new ForbiddenException({ code: "ACCOUNT_NOT_ELIGIBLE" });
      const result = await client.query(
        `SELECT id, notification_type AS "type", title, body, data,
                created_at AS "createdAt", read_at AS "readAt"
         FROM user_notifications
         WHERE user_id = $1::uuid
         ORDER BY created_at DESC, id DESC
         LIMIT 50`,
        [userId],
      );
      const unread = await client.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM user_notifications WHERE user_id = $1::uuid AND read_at IS NULL",
        [userId],
      );
      return { notifications: result.rows, unreadCount: Number(unread.rows[0]?.count ?? 0) };
    });
  }

  async markNotificationRead(userId: string, notificationId: string) {
    return this.database.transaction(async (client) => {
      const updated = await client.query(
        `UPDATE user_notifications SET read_at = COALESCE(read_at, now())
         WHERE id = $1::uuid AND user_id = $2::uuid
         RETURNING id, read_at AS "readAt"`,
        [notificationId, userId],
      );
      if (!updated.rowCount) throw new NotFoundException({ code: "NOTIFICATION_NOT_FOUND" });
      return { notification: updated.rows[0] };
    });
  }

  async markAllNotificationsRead(userId: string) {
    return this.database.transaction(async (client) => {
      const updated = await client.query(
        `UPDATE user_notifications SET read_at = now()
         WHERE user_id = $1::uuid AND read_at IS NULL
         RETURNING id`,
        [userId],
      );
      return { markedRead: updated.rowCount ?? 0 };
    });
  }

  async listCapabilities(userId: string) {
    const result = await this.database.transaction((client) =>
      client.query<{ capability_key: string }>(
        `SELECT DISTINCT rc.capability_key
         FROM user_role_assignments ura
         JOIN role_capabilities rc ON rc.role_key = ura.role_key
         WHERE ura.user_id = $1::uuid
           AND ura.revoked_at IS NULL
         ORDER BY rc.capability_key`,
        [userId],
      ),
    );
    return { capabilities: result.rows.map((row) => row.capability_key) };
  }
  async listReports(status?: ModerationReportStatus) {
    const result = await this.database.transaction((client) =>
      client.query(
        `SELECT
           r.id,
           r.reporter_user_id AS "reporterUserId",
           reporter.username AS "reporterUsername",
           r.target_user_id AS "targetUserId",
           target.username AS "targetUsername",
           r.conversation_id AS "conversationId",
           r.message_id AS "messageId",
           m.body AS "messageText",
           r.reason_key AS "reasonKey",
           r.details,
           r.status,
           r.decision_reason AS "decisionReason",
           r.decided_at AS "decidedAt",
           r.created_at AS "createdAt"
         FROM message_moderation_reports r
         JOIN users reporter ON reporter.id = r.reporter_user_id
         JOIN users target ON target.id = r.target_user_id
         JOIN messages m ON m.id = r.message_id
         WHERE ($1::varchar IS NULL OR r.status = $1)
         ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.created_at ASC
         LIMIT 100`,
        [status ?? null],
      ),
    );
    return { reports: result.rows };
  }

  async submitAppeal(appellantUserId: string, reportId: string, appealReason: string) {
    try {
      return await this.database.transaction(async (client) => {
        const account = await client.query(
          `SELECT id FROM users WHERE id = $1::uuid AND status = 'active' AND age_verified_at IS NOT NULL FOR SHARE`,
          [appellantUserId],
        );
        if (!account.rowCount) throw new ForbiddenException({ code: "ACCOUNT_NOT_ELIGIBLE" });
        const report = await client.query(
          `SELECT id FROM message_moderation_reports WHERE id = $1::uuid AND target_user_id = $2::uuid AND status = 'confirmed' FOR SHARE`,
          [reportId, appellantUserId],
        );
        if (!report.rowCount) throw new NotFoundException({ code: "APPEAL_NOT_AVAILABLE" });
        const inserted = await client.query(
          `INSERT INTO message_moderation_appeals (report_id, appellant_user_id, appeal_reason) VALUES ($1::uuid, $2::uuid, $3) RETURNING id, report_id AS "reportId", status, created_at AS "createdAt"`,
          [reportId, appellantUserId, appealReason.trim()],
        );
        return { appeal: inserted.rows[0] };
      });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "23505") {
        throw new ConflictException({ code: "APPEAL_ALREADY_SUBMITTED" });
      }
      throw error;
    }
  }

  async listReportsAgainstMe(userId: string) {
    const result = await this.database.transaction(async (client) => {
      const account = await client.query(
        "SELECT id FROM users WHERE id = $1::uuid AND status = 'active' AND age_verified_at IS NOT NULL",
        [userId],
      );
      if (!account.rowCount) throw new ForbiddenException({ code: "ACCOUNT_NOT_ELIGIBLE" });
      return client.query(
        `SELECT
           r.id AS "reportId",
           r.message_id AS "messageId",
           m.body AS "messageText",
           r.reason_key AS "reasonKey",
           r.decision_reason AS "decisionReason",
           r.decided_at AS "decidedAt",
           a.id AS "appealId",
           a.status AS "appealStatus",
           a.decision_reason AS "appealDecisionReason",
           a.decided_at AS "appealDecidedAt"
         FROM message_moderation_reports r
         JOIN messages m ON m.id = r.message_id
         LEFT JOIN message_moderation_appeals a ON a.report_id = r.id
         WHERE r.target_user_id = $1::uuid AND r.status = 'confirmed'
         ORDER BY r.decided_at DESC NULLS LAST, r.created_at DESC
         LIMIT 100`,
        [userId],
      );
    });
    return { reports: result.rows };
  }

  async listMyAppeals(userId: string) {
    const result = await this.database.transaction(async (client) => {
      const account = await client.query(
        "SELECT id FROM users WHERE id = $1::uuid AND status = 'active' AND age_verified_at IS NOT NULL",
        [userId],
      );
      if (!account.rowCount) throw new ForbiddenException({ code: "ACCOUNT_NOT_ELIGIBLE" });
      return client.query(
        `SELECT
           a.id,
           a.report_id AS "reportId",
           r.message_id AS "messageId",
           m.body AS "messageText",
           r.reason_key AS "reportReasonKey",
           a.appeal_reason AS "appealReason",
           a.status,
           a.decision_reason AS "decisionReason",
           a.decided_at AS "decidedAt",
           a.created_at AS "createdAt"
         FROM message_moderation_appeals a
         JOIN message_moderation_reports r ON r.id = a.report_id
         JOIN messages m ON m.id = r.message_id
         WHERE a.appellant_user_id = $1::uuid
         ORDER BY a.created_at DESC
         LIMIT 100`,
        [userId],
      );
    });
    return { appeals: result.rows };
  }

  async listAppeals(status?: "pending" | "upheld" | "overturned") {
    const result = await this.database.transaction((client) => client.query(
      `SELECT a.id, a.report_id AS "reportId", a.appellant_user_id AS "appellantUserId", appellant.username AS "appellantUsername", r.target_user_id AS "targetUserId", target.username AS "targetUsername", r.message_id AS "messageId", m.body AS "messageText", r.reason_key AS "reportReasonKey", r.details AS "reportDetails", a.appeal_reason AS "appealReason", a.status, a.decision_reason AS "decisionReason", a.decided_at AS "decidedAt", a.created_at AS "createdAt"
       FROM message_moderation_appeals a
       JOIN message_moderation_reports r ON r.id = a.report_id
       JOIN users appellant ON appellant.id = a.appellant_user_id
       JOIN users target ON target.id = r.target_user_id
       JOIN messages m ON m.id = r.message_id
       WHERE ($1::varchar IS NULL OR a.status = $1)
       ORDER BY CASE WHEN a.status = 'pending' THEN 0 ELSE 1 END, a.created_at ASC LIMIT 100`,
      [status ?? null],
    ));
    return { appeals: result.rows };
  }

  async decideAppeal(actorUserId: string, appealId: string, status: "upheld" | "overturned", decisionReason: string) {
    return this.database.transaction(async (client) => {
      const selected = await client.query<{ id: string; report_id: string; target_user_id: string; appellant_user_id: string; original_decider_user_id: string; status: "pending" | "upheld" | "overturned" }>(
        `SELECT a.id, a.report_id, r.target_user_id, a.appellant_user_id, r.decided_by_user_id AS original_decider_user_id, a.status
         FROM message_moderation_appeals a JOIN message_moderation_reports r ON r.id = a.report_id
         WHERE a.id = $1::uuid FOR UPDATE OF a, r`,
        [appealId],
      );
      const appeal = selected.rows[0];
      if (!appeal) throw new NotFoundException({ code: "MODERATION_APPEAL_NOT_FOUND" });
      if (appeal.status !== "pending") throw new ConflictException({ code: "MODERATION_APPEAL_ALREADY_DECIDED" });
      if (appeal.original_decider_user_id === actorUserId) {
        throw new ForbiddenException({ code: "APPEAL_REVIEWER_MUST_BE_INDEPENDENT", message: "اعتراض باید توسط مالک یا ناظری غیر از تصمیم‌گیرنده اولیه بررسی شود." });
      }
      await client.query("SELECT id FROM users WHERE id = $1::uuid FOR UPDATE", [appeal.target_user_id]);
      const authority = await client.query(
        `SELECT 1 FROM user_role_assignments WHERE user_id = $1::uuid AND role_key IN ('owner', 'moderator') AND revoked_at IS NULL LIMIT 1`,
        [actorUserId],
      );
      if (!authority.rowCount) throw new ForbiddenException({ code: "INSUFFICIENT_PERMISSIONS" });
      const updated = await client.query(
        `UPDATE message_moderation_appeals SET status = $2, decided_by_user_id = $3::uuid, decision_reason = $4, decided_at = now() WHERE id = $1::uuid AND status = 'pending' RETURNING id, report_id AS "reportId", status, decided_at AS "decidedAt"`,
        [appealId, status, actorUserId, decisionReason.trim()],
      );
      if (!updated.rowCount) throw new ConflictException({ code: "MODERATION_APPEAL_ALREADY_DECIDED" });
      const count = await client.query<{ confirmed_count: string }>(
        `SELECT count(DISTINCT r.message_id)::text AS confirmed_count
         FROM message_moderation_reports r
         WHERE r.target_user_id = $1::uuid AND r.status = 'confirmed'
         AND NOT EXISTS (SELECT 1 FROM message_moderation_appeals a WHERE a.report_id = r.id AND a.status = 'overturned')`,
        [appeal.target_user_id],
      );
      const confirmedViolationCount = Number(count.rows[0]?.confirmed_count ?? 0);
      let liftedRestrictionIds: string[] = [];
      if (status === "overturned" && confirmedViolationCount < 3) {
        const lifted = await client.query<{ id: string }>(
          `UPDATE user_message_restrictions SET lifted_at = now(), lifted_by_user_id = $2::uuid, lift_reason = $3
           WHERE user_id = $1::uuid AND source_report_id IS NOT NULL AND lifted_at IS NULL AND starts_at <= now() AND ends_at > now() RETURNING id`,
          [appeal.target_user_id, actorUserId, `Restriction lifted after appeal ${appealId} overturned a confirmed report`],
        );
        liftedRestrictionIds = lifted.rows.map((row) => row.id);
      }
      await this.createNotification(
        client,
        appeal.appellant_user_id,
        `moderation:appeal:${appealId}:decision`,
        "moderation.appeal_result",
        "نتیجه بررسی اعتراض",
        status === "overturned"
          ? "اعتراض شما پذیرفته شد و تصمیم گزارش بازبینی شد."
          : "اعتراض شما بررسی شد و تصمیم اولیه پابرجا ماند.",
        { appealId, reportId: appeal.report_id, status },
      );
      return { appeal: updated.rows[0], confirmedViolationCount, liftedRestrictionIds };
    });
  }
  async decideReport(
    actorUserId: string,
    reportId: string,
    status: Exclude<ModerationReportStatus, "pending">,
    decisionReason: string,
    restrictionDurationMinutes?: number,
  ) {
    return this.database.transaction(async (client) => {
      const selected = await client.query<{
        id: string;
        target_user_id: string;
        reporter_user_id: string;
        status: ModerationReportStatus;
      }>(
        `SELECT id, target_user_id, reporter_user_id, status
         FROM message_moderation_reports
         WHERE id = $1::uuid
         FOR UPDATE`,
        [reportId],
      );
      const report = selected.rows[0];
      if (!report) {
        throw new NotFoundException({ code: "MODERATION_REPORT_NOT_FOUND" });
      }
      if (report.status !== "pending") {
        throw new ConflictException({ code: "MODERATION_REPORT_ALREADY_DECIDED" });
      }

      // Serialize all confirmed decisions for one target account. This also
      // coordinates with the message-restriction trigger and concurrent sends.
      await client.query(
        "SELECT id FROM users WHERE id = $1::uuid FOR UPDATE",
        [report.target_user_id],
      );

      const updated = await client.query(
        `UPDATE message_moderation_reports
         SET status = $2,
             decided_by_user_id = $3::uuid,
             decision_reason = $4,
             decided_at = now()
         WHERE id = $1::uuid
           AND status = 'pending'
         RETURNING id, target_user_id AS "targetUserId", status, decided_at AS "decidedAt"`,
        [reportId, status, actorUserId, decisionReason.trim()],
      );
      if (!updated.rowCount) {
        throw new ConflictException({ code: "MODERATION_REPORT_ALREADY_DECIDED" });
      }

      const count = await client.query<{ confirmed_count: string }>(
        `SELECT count(DISTINCT message_id)::text AS confirmed_count
         FROM message_moderation_reports
         WHERE target_user_id = $1::uuid
           AND status = 'confirmed'
           AND NOT EXISTS (SELECT 1 FROM message_moderation_appeals a WHERE a.report_id = message_moderation_reports.id AND a.status = 'overturned')`,
        [report.target_user_id],
      );
      const confirmedViolationCount = Number(count.rows[0]?.confirmed_count ?? 0);
      let restriction: { id: string; endsAt: Date | string } | null = null;

      if (status === "confirmed" && confirmedViolationCount >= 3) {
        if (restrictionDurationMinutes === undefined) {
          throw new BadRequestException({
            code: "RESTRICTION_DURATION_REQUIRED",
            confirmedViolationCount,
            message: "سه تخلف متمایز تأیید شده است؛ مدت محدودیت موقت باید توسط ناظر تعیین شود.",
          });
        }

        const active = await client.query<{ id: string; ends_at: Date | string }>(
          `SELECT id, ends_at
           FROM user_message_restrictions
           WHERE user_id = $1::uuid
             AND lifted_at IS NULL
             AND starts_at <= now()
             AND ends_at > now()
           ORDER BY ends_at DESC
           LIMIT 1
           FOR UPDATE`,
          [report.target_user_id],
        );

        if (active.rowCount) {
          restriction = {
            id: active.rows[0].id,
            endsAt: active.rows[0].ends_at,
          };
        } else {
          const created = await client.query<{ id: string; ends_at: Date | string }>(
            `INSERT INTO user_message_restrictions (
               user_id, created_by_user_id, reason, starts_at, ends_at, source_report_id
             )
             VALUES (
               $1::uuid, $2::uuid, $3, now(),
               now() + make_interval(mins => $4::int), $5::uuid
             )
             RETURNING id, ends_at`,
            [
              report.target_user_id,
              actorUserId,
              `Three distinct confirmed message violations; report ${reportId}`,
              restrictionDurationMinutes,
              reportId,
            ],
          );
          restriction = {
            id: created.rows[0].id,
            endsAt: created.rows[0].ends_at,
          };
        }
      }

      const reportBody = status === "confirmed"
        ? "گزارش شما پس از بررسی ناظر تأیید شد."
        : "گزارش شما پس از بررسی ناظر تأیید نشد.";
      await this.createNotification(
        client,
        report.reporter_user_id,
        `moderation:report:${reportId}:reporter-result`,
        "moderation.report_result",
        "نتیجه بررسی گزارش شما",
        reportBody,
        { reportId, status },
      );
      if (status === "confirmed" && report.target_user_id !== report.reporter_user_id) {
        await this.createNotification(
          client,
          report.target_user_id,
          `moderation:report:${reportId}:target-result`,
          "moderation.report_result",
          "اطلاع‌رسانی درباره بررسی گزارش",
          "گزارشی درباره یکی از پیام‌های شما بررسی و تأیید شده است.",
          { reportId, status },
        );
      }

      return {
        report: updated.rows[0],
        confirmedViolationCount,
        restriction,
      };
    });
  }
}
