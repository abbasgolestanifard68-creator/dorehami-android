import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { PoolClient } from "pg";
import { DatabaseService } from "../database/database.service";
const DISALLOWED_LINK = /(?:https?:\/\/|ftp:\/\/|www\.|\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}\b|\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}\b|\b(?:\d{1,3}\.){3}\d{1,3}\b)/i;

export function containsDisallowedLink(value: string): boolean {
  return DISALLOWED_LINK.test(value);
}

type ConversationRow = {
  id: string;
  kind: "direct" | "group";
  title: string;
  lastMessage: string;
  lastMessageAt: string | number;
  unread: number;
};

@Injectable()
export class MessagingService {
  constructor(private readonly db: DatabaseService) {}

  private async assertActiveAccount(client: PoolClient, userId: string) {
    const result = await client.query(
      "SELECT id FROM users WHERE id = $1::uuid AND status = 'active' AND age_verified_at IS NOT NULL FOR SHARE",
      [userId],
    );
    if (!result.rowCount) throw new ForbiddenException({ code: "ACCOUNT_NOT_ELIGIBLE" });
  }

  private async assertCanSendMessage(client: PoolClient, userId: string) {
    const restriction = await client.query<{ restricted: boolean }>(
      `SELECT EXISTS (
         SELECT 1
         FROM user_message_restrictions
         WHERE user_id = $1::uuid
           AND lifted_at IS NULL
           AND starts_at <= now()
           AND ends_at > now()
       ) AS restricted`,
      [userId],
    );
    if (restriction.rows[0]?.restricted) {
      throw new ForbiddenException({
        code: "MESSAGE_SENDING_RESTRICTED",
        message: "ارسال پیام برای این حساب تا پایان محدودیت موقتاً غیرفعال است.",
      });
    }
  }

  async listConversations(userId: string) {
    const result = await this.db.transaction(async (client) => {
      await this.assertActiveAccount(client, userId);
      return client.query<ConversationRow>(
        `SELECT
           c.id,
           c.kind,
           CASE
             WHEN c.kind = 'group' THEN c.title
             ELSE COALESCE(other_user.username, 'گفتگوی خصوصی')
           END AS title,
           COALESCE(latest.body, '') AS "lastMessage",
           COALESCE((EXTRACT(EPOCH FROM latest.created_at) * 1000)::bigint, 0) AS "lastMessageAt",
           COALESCE((
             SELECT count(*)::int
             FROM messages unread_message
             LEFT JOIN conversation_read_receipts receipt
               ON receipt.conversation_id = c.id
              AND receipt.user_id = mine.user_id
             WHERE unread_message.conversation_id = c.id
               AND unread_message.sender_user_id <> mine.user_id
               AND (
                 receipt.last_read_at IS NULL
                 OR (unread_message.created_at, unread_message.id) >
                    (receipt.last_read_at, receipt.last_read_message_id)
               )
           ), 0)::int AS unread
         FROM conversation_members mine
         JOIN conversations c ON c.id = mine.conversation_id
         LEFT JOIN conversation_members other_member
           ON c.kind = 'direct'
          AND other_member.conversation_id = c.id
          AND other_member.user_id <> mine.user_id
          AND other_member.left_at IS NULL
         LEFT JOIN users other_user ON other_user.id = other_member.user_id
         LEFT JOIN LATERAL (
           SELECT m.body, m.created_at
           FROM messages m
           WHERE m.conversation_id = c.id
           ORDER BY m.created_at DESC, m.id DESC
           LIMIT 1
         ) latest ON true
         WHERE mine.user_id = $1::uuid
           AND mine.left_at IS NULL
         ORDER BY COALESCE(latest.created_at, c.updated_at) DESC
         LIMIT 500`,
        [userId],
      );
    });
    return { conversations: result.rows };
  }

  async createDirectConversation(userId: string, rawUsername: string) {
    const username = rawUsername.trim().toLowerCase();
    if (!username) throw new BadRequestException({ code: "INVALID_USERNAME" });

    const conversation = await this.db.transaction(async (client) => {
      await this.assertActiveAccount(client, userId);
      const targetResult = await client.query<{ id: string }>(
        "SELECT id FROM users WHERE lower(username) = $1 AND status = 'active' AND age_verified_at IS NOT NULL",
        [username],
      );
      const targetId = targetResult.rows[0]?.id;
      if (!targetId || targetId === userId) {
        throw new NotFoundException({ code: "USER_NOT_AVAILABLE" });
      }

      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended(LEAST($1::text, $2::text) || ':' || GREATEST($1::text, $2::text), 0))",
        [userId, targetId],
      );

      const participants = await client.query<{ id: string }>(
        `SELECT id
         FROM users
         WHERE id = ANY($1::uuid[])
           AND status = 'active'
           AND age_verified_at IS NOT NULL
         ORDER BY id
         FOR UPDATE`,
        [[userId, targetId]],
      );
      if (participants.rowCount !== 2) {
        throw new ForbiddenException({ code: "DIRECT_CONVERSATION_NOT_AVAILABLE" });
      }

      const blocked = await client.query<{ blocked: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM user_blocks
           WHERE (blocker_user_id = $1::uuid AND blocked_user_id = $2::uuid)
              OR (blocker_user_id = $2::uuid AND blocked_user_id = $1::uuid)
         ) AS blocked`,
        [userId, targetId],
      );
      if (blocked.rows[0]?.blocked) {
        throw new ForbiddenException({ code: "DIRECT_CONVERSATION_NOT_AVAILABLE" });
      }

      const pair = await client.query<{ low: string; high: string }>(
        "SELECT LEAST($1::uuid, $2::uuid)::text AS low, GREATEST($1::uuid, $2::uuid)::text AS high",
        [userId, targetId],
      );
      const low = pair.rows[0].low;
      const high = pair.rows[0].high;
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO conversations (kind, direct_user_low, direct_user_high, created_by_user_id)
         VALUES ('direct', $1::uuid, $2::uuid, $3::uuid)
         ON CONFLICT (direct_user_low, direct_user_high) WHERE kind = 'direct'
         DO NOTHING
         RETURNING id`,
        [low, high, userId],
      );
      let conversationId = inserted.rows[0]?.id;
      if (!conversationId) {
        const existing = await client.query<{ id: string }>(
          "SELECT id FROM conversations WHERE kind = 'direct' AND direct_user_low = $1::uuid AND direct_user_high = $2::uuid",
          [low, high],
        );
        conversationId = existing.rows[0]?.id;
      }
      if (!conversationId) throw new NotFoundException({ code: "CONVERSATION_NOT_AVAILABLE" });

      await client.query(
        `INSERT INTO conversation_members (conversation_id, user_id, member_role)
         VALUES ($1::uuid, $2::uuid, 'member'), ($1::uuid, $3::uuid, 'member')
         ON CONFLICT (conversation_id, user_id) DO NOTHING`,
        [conversationId, userId, targetId],
      );
      return { id: conversationId, kind: "direct" as const };
    });
    return { conversation };
  }

  async createGroupConversation(userId: string, title: string, rawMemberUsernames: string[]) {
    const normalizedTitle = title.trim();
    const usernames = [...new Set(rawMemberUsernames.map((value) => value.trim().toLowerCase()).filter(Boolean))];
    if (!normalizedTitle || normalizedTitle.length > 80) {
      throw new BadRequestException({ code: "INVALID_GROUP_TITLE" });
    }
    if (usernames.length > 99) {
      throw new BadRequestException({ code: "GROUP_MEMBER_LIMIT_EXCEEDED" });
    }

    return this.db.transaction(async (client) => {
      await this.assertActiveAccount(client, userId);
      const membersResult = await client.query<{ id: string; username: string }>(
        `SELECT id, lower(username) AS username
         FROM users
         WHERE lower(username) = ANY($1::text[])
           AND status = 'active'
           AND age_verified_at IS NOT NULL
         FOR SHARE`,
        [usernames],
      );
      const found = new Set(membersResult.rows.map((row) => row.username));
      const missing = usernames.filter((name) => !found.has(name));
      if (missing.length) {
        throw new NotFoundException({ code: "GROUP_MEMBER_NOT_AVAILABLE" });
      }
      const memberIds = [...new Set([userId, ...membersResult.rows.map((row) => row.id)])];
      if (memberIds.length < 2) {
        throw new BadRequestException({ code: "GROUP_REQUIRES_ANOTHER_MEMBER" });
      }

      const created = await client.query<{ id: string }>(
        "INSERT INTO conversations (kind, title, created_by_user_id) VALUES ('group', $1, $2::uuid) RETURNING id",
        [normalizedTitle, userId],
      );
      const conversationId = created.rows[0].id;
      await client.query(
        `INSERT INTO conversation_members (conversation_id, user_id, member_role)
         SELECT $1::uuid, member_id, CASE WHEN member_id = $2::uuid THEN 'owner' ELSE 'member' END
         FROM unnest($3::uuid[]) AS members(member_id)`,
        [conversationId, userId, memberIds],
      );
      return { conversation: { id: conversationId, kind: "group" as const, title: normalizedTitle } };
    });
  }

  async listMessages(userId: string, conversationId: string, beforeMessageId?: string, requestedLimit = 50) {
    if (beforeMessageId && !new RegExp("^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$", "i").test(beforeMessageId)) {
      throw new BadRequestException({ code: "INVALID_MESSAGE_CURSOR" });
    }
    const limit = Math.min(Math.max(Number.isInteger(requestedLimit) ? requestedLimit : 50, 1), 100);
    return this.db.transaction(async (client) => {
      await this.assertActiveAccount(client, userId);
      const membership = await client.query(
        "SELECT 1 FROM conversation_members WHERE conversation_id = $1::uuid AND user_id = $2::uuid AND left_at IS NULL FOR SHARE",
        [conversationId, userId],
      );
      if (!membership.rowCount) throw new NotFoundException({ code: "CONVERSATION_NOT_AVAILABLE" });

      const blocked = await client.query<{ blocked: boolean }>(
        "SELECT EXISTS (SELECT 1 FROM conversations c JOIN conversation_members other_member ON other_member.conversation_id = c.id AND other_member.user_id <> $2::uuid AND other_member.left_at IS NULL JOIN user_blocks b ON (b.blocker_user_id = $2::uuid AND b.blocked_user_id = other_member.user_id) OR (b.blocker_user_id = other_member.user_id AND b.blocked_user_id = $2::uuid) WHERE c.id = $1::uuid AND c.kind = $3) AS blocked",
        [conversationId, userId, "direct"],
      );
      if (blocked.rows[0]?.blocked) throw new ForbiddenException({ code: "DIRECT_CONVERSATION_NOT_AVAILABLE" });

      if (beforeMessageId) {
        const cursor = await client.query(
          "SELECT 1 FROM messages WHERE id = $1::uuid AND conversation_id = $2::uuid",
          [beforeMessageId, conversationId],
        );
        if (!cursor.rowCount) throw new BadRequestException({ code: "INVALID_MESSAGE_CURSOR" });
      }

      const result = await client.query(
        "SELECT m.id, m.body AS text, m.sender_user_id AS \"senderUserId\", u.username AS \"senderUsername\", (m.sender_user_id = $2::uuid) AS mine, (EXTRACT(EPOCH FROM m.created_at) * 1000)::bigint AS \"createdAt\", CASE WHEN m.sender_user_id = $2::uuid AND NOT EXISTS (SELECT 1 FROM conversation_members recipient LEFT JOIN conversation_read_receipts receipt ON receipt.conversation_id = recipient.conversation_id AND receipt.user_id = recipient.user_id WHERE recipient.conversation_id = $1::uuid AND recipient.user_id <> $2::uuid AND recipient.left_at IS NULL AND (receipt.last_read_at IS NULL OR (receipt.last_read_at, receipt.last_read_message_id) < (m.created_at, m.id))) THEN $5 ELSE $6 END AS status, EXISTS (SELECT 1 FROM user_role_assignments ura WHERE ura.user_id = m.sender_user_id AND ura.role_key = $7 AND ura.revoked_at IS NULL) AS \"senderIsVerified\" FROM (SELECT * FROM messages WHERE conversation_id = $1::uuid AND ($3::uuid IS NULL OR (created_at, id) < (SELECT cursor_message.created_at, cursor_message.id FROM messages cursor_message WHERE cursor_message.id = $3::uuid AND cursor_message.conversation_id = $1::uuid)) ORDER BY created_at DESC, id DESC LIMIT $4) m JOIN users u ON u.id = m.sender_user_id ORDER BY m.created_at ASC, m.id ASC",
        [conversationId, userId, beforeMessageId ?? null, limit + 1, "read", "sent", "owner"],
      );
      const hasMore = result.rows.length > limit;
      const rows = hasMore ? result.rows.slice(1) : result.rows;
      return { messages: rows, hasMore, nextCursor: hasMore ? (rows[0]?.id ?? null) : null };
    });
  }

  async markConversationRead(userId: string, conversationId: string, messageId: string) {
    return this.db.transaction(async (client) => {
      await this.assertActiveAccount(client, userId);
      const membership = await client.query(
        "SELECT 1 FROM conversation_members WHERE conversation_id = $1::uuid AND user_id = $2::uuid AND left_at IS NULL FOR SHARE",
        [conversationId, userId],
      );
      if (!membership.rowCount) throw new NotFoundException({ code: "CONVERSATION_NOT_AVAILABLE" });
      const advanced = await client.query<{ last_read_message_id: string }>(
        "INSERT INTO conversation_read_receipts (conversation_id, user_id, last_read_message_id, last_read_at) SELECT $1::uuid, $2::uuid, m.id, m.created_at FROM messages m WHERE m.id = $3::uuid AND m.conversation_id = $1::uuid ON CONFLICT (conversation_id, user_id) DO UPDATE SET last_read_message_id = EXCLUDED.last_read_message_id, last_read_at = EXCLUDED.last_read_at, updated_at = now() WHERE (EXCLUDED.last_read_at, EXCLUDED.last_read_message_id) > (conversation_read_receipts.last_read_at, conversation_read_receipts.last_read_message_id) RETURNING last_read_message_id",
        [conversationId, userId, messageId],
      );
      if (!advanced.rowCount) {
        const exists = await client.query(
          "SELECT 1 FROM messages WHERE id = $1::uuid AND conversation_id = $2::uuid",
          [messageId, conversationId],
        );
        if (!exists.rowCount) throw new NotFoundException({ code: "MESSAGE_NOT_FOUND" });
      }
      return { conversationId, lastReadMessageId: messageId };
    });
  }

  async reportMessage(
    reporterUserId: string,
    conversationId: string,
    messageId: string,
    reasonKey: string,
    details?: string,
  ) {
    return this.db.transaction(async (client) => {
      await this.assertActiveAccount(client, reporterUserId);
      const target = await client.query<{ sender_user_id: string }>(
        `SELECT m.sender_user_id
         FROM messages m
         JOIN conversation_members cm
           ON cm.conversation_id = m.conversation_id
          AND cm.user_id = $2::uuid
          AND cm.left_at IS NULL
         WHERE m.id = $1::uuid
           AND m.conversation_id = $3::uuid
           AND m.sender_user_id <> $2::uuid
         FOR SHARE OF m, cm`,
        [messageId, reporterUserId, conversationId],
      );
      const targetUserId = target.rows[0]?.sender_user_id;
      if (!targetUserId) {
        throw new NotFoundException({ code: "REPORTABLE_MESSAGE_NOT_FOUND" });
      }

      const inserted = await client.query(
        `INSERT INTO message_moderation_reports (
           reporter_user_id, target_user_id, conversation_id, message_id, reason_key, details
         )
         VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6)
         ON CONFLICT (reporter_user_id, message_id) DO NOTHING
         RETURNING id, status, created_at AS "createdAt"`,
        [reporterUserId, targetUserId, conversationId, messageId, reasonKey, details?.trim() || null],
      );
      if (!inserted.rowCount) {
        throw new BadRequestException({ code: "MESSAGE_ALREADY_REPORTED" });
      }
      return { report: inserted.rows[0] };
    });
  }

  async sendMessage(userId: string, conversationId: string, rawText: string) {
    const text = rawText.trim();
    if (!text || text.length > 4000) {
      throw new BadRequestException({ code: "INVALID_MESSAGE_LENGTH" });
    }
    if (containsDisallowedLink(text)) {
      throw new BadRequestException({ code: "LINKS_NOT_ALLOWED", message: "ارسال لینک در گفت‌وگوها مجاز نیست." });
    }

    const message = await this.db.transaction(async (client) => {
      await this.assertActiveAccount(client, userId);
      await this.assertCanSendMessage(client, userId);
      const membership = await client.query<{ kind: "direct" | "group"; other_user_id: string | null }>(
        `SELECT c.kind, other_member.user_id AS other_user_id
         FROM conversation_members cm
         JOIN conversations c ON c.id = cm.conversation_id
         LEFT JOIN conversation_members other_member
           ON c.kind = 'direct'
          AND other_member.conversation_id = c.id
          AND other_member.user_id <> cm.user_id
          AND other_member.left_at IS NULL
         WHERE cm.conversation_id = $1::uuid
           AND cm.user_id = $2::uuid
           AND cm.left_at IS NULL
         FOR SHARE OF cm`,
        [conversationId, userId],
      );
      const conversation = membership.rows[0];
      if (!conversation) throw new NotFoundException({ code: "CONVERSATION_NOT_AVAILABLE" });

      if (conversation.kind === "direct") {
        if (!conversation.other_user_id) {
          throw new NotFoundException({ code: "CONVERSATION_NOT_AVAILABLE" });
        }
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended(LEAST($1::text, $2::text) || ':' || GREATEST($1::text, $2::text), 0))",
          [userId, conversation.other_user_id],
        );
        const blocked = await client.query<{ blocked: boolean }>(
          `SELECT EXISTS (
             SELECT 1
             FROM conversation_members other_member
             JOIN user_blocks b
               ON (b.blocker_user_id = $2::uuid AND b.blocked_user_id = other_member.user_id)
               OR (b.blocker_user_id = other_member.user_id AND b.blocked_user_id = $2::uuid)
             WHERE other_member.conversation_id = $1::uuid
               AND other_member.user_id <> $2::uuid
               AND other_member.left_at IS NULL
           ) AS blocked`,
          [conversationId, userId],
        );
        if (blocked.rows[0]?.blocked) {
          throw new ForbiddenException({ code: "DIRECT_CONVERSATION_NOT_AVAILABLE" });
        }
      }

      const inserted = await client.query(
        `INSERT INTO messages (conversation_id, sender_user_id, body)
         VALUES ($1::uuid, $2::uuid, $3)
         RETURNING
           id,
           body AS text,
           sender_user_id AS "senderUserId",
           (SELECT username FROM users WHERE id = sender_user_id) AS "senderUsername",
           (sender_user_id = $2::uuid) AS mine,
           (EXTRACT(EPOCH FROM created_at) * 1000)::bigint AS "createdAt",
           'sent'::text AS status,
           EXISTS (
             SELECT 1 FROM user_role_assignments ura
             WHERE ura.user_id = sender_user_id
               AND ura.role_key = 'owner'
               AND ura.revoked_at IS NULL
           ) AS "senderIsVerified"`,
        [conversationId, userId, text],
      );
      await client.query(
        "UPDATE conversations SET updated_at = now() WHERE id = $1::uuid",
        [conversationId],
      );
      return inserted.rows[0];
    });
    return { message };
  }
}
