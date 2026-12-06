import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DatabaseService } from "../database/database.service";

export type ModerationReportStatus = "pending" | "confirmed" | "rejected";

@Injectable()
export class ModerationService {
  constructor(private readonly database: DatabaseService) {}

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
        status: ModerationReportStatus;
      }>(
        `SELECT id, target_user_id, status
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
           AND status = 'confirmed'`,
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
               user_id, created_by_user_id, reason, starts_at, ends_at
             )
             VALUES (
               $1::uuid, $2::uuid, $3, now(),
               now() + make_interval(mins => $4::int)
             )
             RETURNING id, ends_at`,
            [
              report.target_user_id,
              actorUserId,
              `Three distinct confirmed message violations; report ${reportId}`,
              restrictionDurationMinutes,
            ],
          );
          restriction = {
            id: created.rows[0].id,
            endsAt: created.rows[0].ends_at,
          };
        }
      }

      return {
        report: updated.rows[0],
        confirmedViolationCount,
        restriction,
      };
    });
  }
}
