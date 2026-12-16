import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { PoolClient } from "pg";
import { DatabaseService } from "../database/database.service";
import { GroupWordFilterService } from "../support-safety/group-word-filter.service";

const URL_PATTERN = /(?:https?:\/\/|ftp:\/\/|www\.)|(?:(?<![\p{L}\p{N}_-])(?:[\p{L}\p{N}](?:[\p{L}\p{N}\p{M}-]{0,61}[\p{L}\p{N}])?\.)+[\p{L}]{2,63}(?![\p{L}\p{N}_-]))|(?:\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?\b)/iu;

export function containsDisallowedLink(text: string): boolean {
  return URL_PATTERN.test(text);
}

type DirectMessageVisibility = "everyone" | "friends_only" | "nobody";

@Injectable()
export class MessagingService {
  constructor(private readonly db: DatabaseService, private readonly wordFilter: GroupWordFilterService) {}

  /**
   * The pair advisory lock is shared with FriendsService block/unblock and
   * relationship mutations. The recipient row lock is shared with privacy
   * updates, so a block/privacy change cannot race a direct-message send.
   */
  private async assertDirectMessageAllowed(
    client: PoolClient,
    senderId: string,
    recipientId: string,
  ): Promise<void> {
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended(LEAST($1::text, $2::text) || ':' || GREATEST($1::text, $2::text), 0))",
      [senderId, recipientId],
    );

    const participants = await client.query<{ id: string }>(
      `SELECT id FROM users
       WHERE id = ANY($1::uuid[])
         AND status = 'active'
         AND age_verified_at IS NOT NULL
       ORDER BY id
       FOR UPDATE`,
      [[senderId, recipientId]],
    );
    const eligibleIds = new Set(participants.rows.map((row) => row.id));
    if (!eligibleIds.has(senderId) || !eligibleIds.has(recipientId)) {
      throw new NotFoundException({ code: "USER_NOT_AVAILABLE" });
    }

    const blocked = await client.query(
      `SELECT 1 FROM user_blocks
       WHERE (blocker_user_id = $1 AND blocked_user_id = $2)
          OR (blocker_user_id = $2 AND blocked_user_id = $1)
       LIMIT 1`,
      [senderId, recipientId],
    );
    if (blocked.rowCount) throw new NotFoundException({ code: "USER_NOT_AVAILABLE" });

    const privacy = await client.query<{ direct_message_visibility: DirectMessageVisibility }>(
      "SELECT direct_message_visibility FROM user_privacy_settings WHERE user_id = $1",
      [recipientId],
    );
    const visibility = privacy.rows[0]?.direct_message_visibility ?? "everyone";
    if (visibility === "nobody") throw new NotFoundException({ code: "USER_NOT_AVAILABLE" });

    if (visibility === "friends_only") {
      const friendship = await client.query(
        `SELECT 1 FROM friendship_requests
         WHERE status = 'accepted'
           AND ((requester_user_id = $1 AND addressee_user_id = $2)
             OR (requester_user_id = $2 AND addressee_user_id = $1))
         LIMIT 1`,
        [senderId, recipientId],
      );
      if (!friendship.rowCount) throw new NotFoundException({ code: "USER_NOT_AVAILABLE" });
    }
  }

  async createConversation(
    userId: string,
    input: { kind: "direct" | "group"; title?: string; usernames: string[] },
  ) {
    const names = [...new Set(input.usernames.map((value) => value.trim().toLowerCase()))];
    if (names.length < 1 || names.length > (input.kind === "direct" ? 1 : 99)) {
      throw new BadRequestException({ code: "INVALID_PARTICIPANTS" });
    }
    if (input.kind === "direct" && input.title) {
      throw new BadRequestException({ code: "DIRECT_TITLE_NOT_ALLOWED" });
    }

    return this.db.transaction(async (client) => {
      const owner = await client.query(
        "SELECT id FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL",
        [userId],
      );
      if (!owner.rowCount) throw new NotFoundException({ code: "ACCOUNT_NOT_FOUND" });

      const found = await client.query(
        "SELECT id, lower(username) AS username FROM users WHERE lower(username) = ANY($1::text[]) AND status = 'active' AND age_verified_at IS NOT NULL",
        [names],
      );
      if (found.rowCount !== names.length) {
        throw new NotFoundException({ code: "PARTICIPANT_NOT_FOUND" });
      }

      const ids = [...new Set([userId, ...found.rows.map((row) => row.id as string)])];
      if (input.kind === "direct" && ids.length !== 2) {
        throw new BadRequestException({ code: "DIRECT_REQUIRES_ONE_OTHER_USER" });
      }
      if (input.kind === "group" && ids.length < 2) {
        throw new BadRequestException({ code: "GROUP_REQUIRES_MEMBERS" });
      }

      if (input.kind === "direct") {
        const recipientId = ids.find((id) => id !== userId)!;
        await this.assertDirectMessageAllowed(client, userId, recipientId);

        const existing = await client.query(
          `SELECT cm.conversation_id
           FROM conversation_members cm
           JOIN conversations cv ON cv.id = cm.conversation_id
           WHERE cv.kind = 'direct' AND cm.user_id = ANY($1::uuid[])
           GROUP BY cm.conversation_id
           HAVING count(*) = 2
             AND (SELECT count(*) FROM conversation_members x WHERE x.conversation_id = cm.conversation_id) = 2
           LIMIT 1`,
          [ids],
        );
        if (existing.rowCount) {
          return { id: existing.rows[0].conversation_id, kind: "direct", existing: true };
        }
      }

      const conversation = await client.query(
        "INSERT INTO conversations(kind, title, created_by) VALUES($1, $2, $3) RETURNING id, kind, title, created_at",
        [input.kind, input.title?.trim() || null, userId],
      );
      for (const id of ids) {
        await client.query(
          "INSERT INTO conversation_members(conversation_id, user_id, role) VALUES($1, $2, $3)",
          [conversation.rows[0].id, id, id === userId ? "owner" : "member"],
        );
      }
      return { ...conversation.rows[0], existing: false };
    });
  }

  async listConversations(userId: string) {
    const result = await this.db.transaction((client) =>
      client.query(
        `SELECT
           cv.id,
           cv.kind,
           COALESCE(
             cv.title,
             (SELECT string_agg(u.username, ', ')
              FROM conversation_members member
              JOIN users u ON u.id = member.user_id
              WHERE member.conversation_id = cv.id AND member.user_id <> $1)
           ) AS title,
           latest.body AS "lastMessage",
           latest.created_at AS "lastMessageAt",
           (SELECT count(*)::int
            FROM chat_messages unread
            WHERE unread.conversation_id = cv.id
              AND unread.sender_user_id <> $1
              AND unread.created_at > COALESCE(mine.last_read_at, 'epoch'::timestamptz)
              AND (cv.kind <> 'group' OR unread.created_at > now() - interval '24 hours')
           ) AS unread
         FROM conversation_members mine
         JOIN conversations cv ON cv.id = mine.conversation_id
         LEFT JOIN LATERAL (
           SELECT body, created_at
           FROM chat_messages
           WHERE conversation_id = cv.id
             AND (cv.kind <> 'group' OR created_at > now() - interval '24 hours')
           ORDER BY created_at DESC
           LIMIT 1
         ) latest ON true
         WHERE mine.user_id = $1
         ORDER BY COALESCE(latest.created_at, cv.created_at) DESC
         LIMIT 100`,
        [userId],
      ),
    );
    return {
      conversations: result.rows.map((row) => ({
        ...row,
        lastMessageAt: row.lastMessageAt ? new Date(row.lastMessageAt).getTime() : 0,
      })),
    };
  }

  async listMessages(userId: string, conversationId: string, before?: string, limit = 50) {
    const result = await this.db.transaction((client) =>
      client.query(
        `SELECT message.id, message.sender_user_id, message.body, message.created_at
         FROM chat_messages message
         JOIN conversation_members member
           ON member.conversation_id = message.conversation_id AND member.user_id = $1
         JOIN conversations conversation ON conversation.id = message.conversation_id
         WHERE message.conversation_id = $2
           AND (conversation.kind <> 'group' OR message.created_at > now() - interval '24 hours')
           AND ($3::timestamptz IS NULL OR message.created_at < $3::timestamptz)
         ORDER BY message.created_at DESC
         LIMIT $4`,
        [userId, conversationId, before ?? null, Math.min(Math.max(limit, 1), 100)],
      ),
    );

    if (!result.rowCount) {
      const member = await this.db.transaction((client) =>
        client.query(
          "SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2",
          [conversationId, userId],
        ),
      );
      if (!member.rowCount) throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });
    }

    await this.db.transaction((client) =>
      client.query(
        "UPDATE conversation_members SET last_read_at = now() WHERE conversation_id = $1 AND user_id = $2",
        [conversationId, userId],
      ),
    );

    return {
      messages: result.rows.reverse().map((message) => ({
        id: message.id,
        text: message.body,
        mine: message.sender_user_id === userId,
        createdAt: new Date(message.created_at).getTime(),
        status: "sent",
      })),
    };
  }

  async sendMessage(
    userId: string,
    conversationId: string,
    input: { clientMessageId: string; text: string },
  ) {
    const text = input.text.trim();
    if (!text) throw new BadRequestException({ code: "EMPTY_MESSAGE" });
    if (containsDisallowedLink(text)) throw new BadRequestException({ code: "LINKS_NOT_ALLOWED" });

    return this.db.transaction(async (client) => {
      // Share the moderation decision lock so a newly imposed restriction cannot race a send.
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))",
        [userId],
      );
      const restricted = await client.query(
        `SELECT EXISTS(
           SELECT 1 FROM user_safety_restrictions
           WHERE user_id = $1
             AND restriction_type = 'sending_messages'
             AND starts_at <= now()
             AND ends_at > now()
         ) AS restricted`,
        [userId],
      );
      if (restricted.rows[0]?.restricted === true) {
        throw new ForbiddenException({ code: "MESSAGE_SENDING_RESTRICTED" });
      }

      const membership = await client.query(
        `SELECT conversation.kind
         FROM conversations conversation
         JOIN conversation_members member ON member.conversation_id = conversation.id
         WHERE conversation.id = $1 AND member.user_id = $2`,
        [conversationId, userId],
      );
      if (!membership.rowCount) throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });

      if (membership.rows[0].kind === "group") {
        await this.wordFilter.assertAllowed(client, text);
      }

      if (membership.rows[0].kind === "direct") {
        const recipients = await client.query(
          "SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND user_id <> $2 LIMIT 2",
          [conversationId, userId],
        );
        if (recipients.rowCount !== 1) {
          throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });
        }
        await this.assertDirectMessageAllowed(client, userId, recipients.rows[0].user_id);
      }

      const inserted = await client.query(
        `INSERT INTO chat_messages(conversation_id, sender_user_id, client_message_id, body)
         VALUES($1, $2, $3, $4)
         ON CONFLICT(conversation_id, sender_user_id, client_message_id)
         DO UPDATE SET client_message_id = EXCLUDED.client_message_id
         RETURNING id, sender_user_id, body, created_at`,
        [conversationId, userId, input.clientMessageId, text],
      );
      await client.query("UPDATE conversations SET updated_at = now() WHERE id = $1", [conversationId]);
      const message = inserted.rows[0];
      return {
        message: {
          id: message.id,
          text: message.body,
          mine: true,
          createdAt: new Date(message.created_at).getTime(),
          status: "sent",
        },
      };
    });
  }
}
