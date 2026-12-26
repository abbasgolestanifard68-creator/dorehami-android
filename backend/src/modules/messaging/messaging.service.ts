import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { PoolClient } from "pg";
import { parseInternalDorehamiLink } from "../../common/security/internal-dorehami-link";
import { DatabaseService } from "../database/database.service";

type MessageRow = {
  id: string;
  conversationId: string;
  sequence: string | number;
  senderUserId: string;
  clientMessageId: string;
  text: string;
  mine: boolean;
  createdAt: Date;
};

function assertAllowedMessageBody(raw: string): string {
  const body = raw.trim();
  if (!body || body.length > 4000) {
    throw new BadRequestException({ code: "INVALID_MESSAGE_BODY" });
  }

  const uriTokens = body.match(/[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s]+/g) ?? [];
  for (const token of uriTokens) {
    const normalized = token.replace(/[),.!?]+$/, "");
    if (!normalized.startsWith("dorehami://") || !parseInternalDorehamiLink(normalized)) {
      throw new BadRequestException({ code: "INVALID_OR_EXTERNAL_LINK" });
    }
  }

  // Remove only successfully parsed internal links before detecting bare hosts.
  // This avoids misclassifying a valid profile URI such as dorehami://profile/ali.com.
  const plainText = body.replace(/[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s]+/g, "");
  if (
    /\b(?:https?:\/\/|www\.)/i.test(plainText) ||
    /\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?(?:\/[^\s]*)?/i.test(plainText) ||
    /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?(?:\/[^\s]*)?/i.test(plainText) ||
    /\[[0-9a-f:]{3,}\](?::\d+)?/i.test(plainText)
  ) {
    throw new BadRequestException({ code: "EXTERNAL_LINKS_NOT_ALLOWED" });
  }
  return body;
}

@Injectable()
export class MessagingService {
  constructor(private readonly db: DatabaseService) {}

  private async lockPair(client: PoolClient, firstId: string, secondId: string) {
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended(LEAST($1::text, $2::text) || ':' || GREATEST($1::text, $2::text), 0))",
      [firstId, secondId],
    );
  }

  async getPrivateMessageVisibility(userId: string) {
    const result = await this.db.transaction((client) => client.query<{
      private_message_visibility: "everyone" | "friends_only" | "nobody";
    }>(
      "SELECT private_message_visibility FROM user_privacy_settings WHERE user_id = $1",
      [userId],
    ));
    return { privateMessageVisibility: result.rows[0]?.private_message_visibility ?? "everyone" };
  }

  async setPrivateMessageVisibility(
    userId: string,
    visibility: "everyone" | "friends_only" | "nobody",
  ) {
    await this.db.transaction(async (client) => {
      // Sends and direct-conversation creation lock both participant account rows.
      // Locking this account row serializes privacy changes with those operations.
      const account = await client.query(
        "SELECT id FROM users WHERE id = $1 AND status = 'active' FOR UPDATE",
        [userId],
      );
      if (!account.rowCount) throw new NotFoundException({ code: "ACCOUNT_NOT_FOUND" });

      await client.query(
        `INSERT INTO user_privacy_settings (user_id, private_message_visibility, updated_at)
         VALUES ($1, $2, now())
         ON CONFLICT (user_id) DO UPDATE
         SET private_message_visibility = EXCLUDED.private_message_visibility, updated_at = now()`,
        [userId, visibility],
      );
    });
    return { privateMessageVisibility: visibility };
  }

  async createDirectConversation(userId: string, recipientUserId: string) {
    if (userId === recipientUserId) throw new BadRequestException({ code: "INVALID_RECIPIENT" });

    return this.db.transaction(async (client) => {
      await this.lockPair(client, userId, recipientUserId);
      const participants = await client.query<{ id: string }>(
        `SELECT id FROM users
         WHERE id = ANY($1::uuid[]) AND status = 'active' AND age_verified_at IS NOT NULL
         ORDER BY id FOR UPDATE`,
        [[userId, recipientUserId]],
      );
      const activeIds = new Set(participants.rows.map((row) => row.id));
      if (!activeIds.has(userId)) throw new NotFoundException({ code: "ACCOUNT_NOT_FOUND" });
      if (!activeIds.has(recipientUserId)) throw new NotFoundException({ code: "USER_NOT_AVAILABLE" });

      const blocked = await client.query(
        `SELECT 1 FROM user_blocks
         WHERE (blocker_user_id = $1 AND blocked_user_id = $2)
            OR (blocker_user_id = $2 AND blocked_user_id = $1)
         LIMIT 1`,
        [userId, recipientUserId],
      );
      if (blocked.rowCount) throw new NotFoundException({ code: "USER_NOT_AVAILABLE" });

      const privacy = await client.query<{ private_message_visibility: string }>(
        "SELECT private_message_visibility FROM user_privacy_settings WHERE user_id = $1",
        [recipientUserId],
      );
      const visibility = privacy.rows[0]?.private_message_visibility ?? "everyone";
      if (visibility === "nobody") throw new NotFoundException({ code: "USER_NOT_AVAILABLE" });
      if (visibility === "friends_only") {
        const friendship = await client.query(
          `SELECT 1 FROM friendship_requests
           WHERE status = 'accepted'
             AND ((requester_user_id = $1 AND addressee_user_id = $2)
               OR (requester_user_id = $2 AND addressee_user_id = $1))
           LIMIT 1`,
          [userId, recipientUserId],
        );
        if (!friendship.rowCount) throw new NotFoundException({ code: "USER_NOT_AVAILABLE" });
      }

      const low = userId < recipientUserId ? userId : recipientUserId;
      const high = userId < recipientUserId ? recipientUserId : userId;
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO conversations (conversation_type, created_by_user_id, direct_user_low, direct_user_high)
         VALUES ('direct', $1, $2, $3)
         ON CONFLICT (direct_user_low, direct_user_high) WHERE conversation_type = 'direct'
         DO NOTHING RETURNING id`,
        [userId, low, high],
      );
      const conversationId = inserted.rows[0]?.id ?? (await client.query<{ id: string }>(
        "SELECT id FROM conversations WHERE conversation_type = 'direct' AND direct_user_low = $1 AND direct_user_high = $2",
        [low, high],
      )).rows[0]?.id;
      if (!conversationId) throw new ConflictException({ code: "CONVERSATION_CREATE_CONFLICT" });

      await client.query(
        `INSERT INTO conversation_members (conversation_id, user_id, member_role)
         VALUES ($1, $2, 'member'), ($1, $3, 'member')
         ON CONFLICT (conversation_id, user_id) DO UPDATE SET left_at = NULL`,
        [conversationId, low, high],
      );
      return { conversationId, type: "direct" as const };
    });
  }

  async listConversations(userId: string) {
    const result = await this.db.transaction((client) => client.query(
      `SELECT c.id AS id, c.conversation_type AS type,
              COALESCE(c.title, NULLIF(btrim(concat_ws(' ', other.first_name, other.last_name)), ''), other.username) AS title,
              c.last_message_at AS "lastMessageAt", cm.member_role AS "memberRole",
              cm.last_read_sequence AS "lastReadSequence",
              COALESCE(lm.body, '') AS "lastMessage", lm.sequence AS "lastMessageSequence",
              COALESCE(unread_count.total, 0)::int AS unread
       FROM conversation_members cm
       JOIN conversations c ON c.id = cm.conversation_id
       LEFT JOIN users other ON other.id =
         CASE WHEN c.direct_user_low = $1 THEN c.direct_user_high ELSE c.direct_user_low END
       LEFT JOIN LATERAL (
         SELECT body, sequence FROM conversation_messages
         WHERE conversation_id = c.id ORDER BY sequence DESC LIMIT 1
       ) lm ON true
       LEFT JOIN LATERAL (
         SELECT COUNT(*) AS total FROM conversation_messages unread_message
         WHERE unread_message.conversation_id = c.id
           AND unread_message.sequence > cm.last_read_sequence
           AND unread_message.sender_user_id <> $1
       ) unread_count ON true
       WHERE cm.user_id = $1 AND cm.left_at IS NULL
         AND c.conversation_type = 'direct'
         AND (cm.user_id = c.direct_user_low OR cm.user_id = c.direct_user_high)
         AND NOT EXISTS (
           SELECT 1 FROM user_blocks b
           WHERE c.conversation_type = 'direct'
             AND ((b.blocker_user_id = $1 AND b.blocked_user_id =
                    CASE WHEN c.direct_user_low = $1 THEN c.direct_user_high ELSE c.direct_user_low END)
               OR (b.blocker_user_id =
                    CASE WHEN c.direct_user_low = $1 THEN c.direct_user_high ELSE c.direct_user_low END
                   AND b.blocked_user_id = $1))
         )
       ORDER BY c.last_message_at DESC NULLS LAST, c.id DESC
       LIMIT 200`,
      [userId],
    ));
    return { conversations: result.rows };
  }

  async sendMessage(userId: string, conversationId: string, clientMessageId: string, rawBody: string) {
    const body = assertAllowedMessageBody(rawBody);
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(clientMessageId)) {
      throw new BadRequestException({ code: "INVALID_CLIENT_MESSAGE_ID" });
    }

    return this.db.transaction(async (client) => {
      const snapshot = await client.query<{
        id: string; conversation_type: "direct" | "group" | "channel";
        direct_user_low: string | null; direct_user_high: string | null;
      }>(
        "SELECT id, conversation_type, direct_user_low, direct_user_high FROM conversations WHERE id = $1",
        [conversationId],
      );
      const initial = snapshot.rows[0];
      if (!initial || initial.conversation_type !== "direct") throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });
      if (initial.direct_user_low !== userId && initial.direct_user_high !== userId) {
        throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });
      }
      const recipientId = initial.direct_user_low === userId ? initial.direct_user_high : initial.direct_user_low;
      if (!recipientId) throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });

      // Use the same pair lock as block/unblock and direct-conversation creation.
      // Then lock both accounts before the conversation row to serialize privacy changes.
      await this.lockPair(client, userId, recipientId);
      const participants = await client.query<{ id: string }>(
        `SELECT id FROM users
         WHERE id = ANY($1::uuid[]) AND status = 'active' AND age_verified_at IS NOT NULL
         ORDER BY id FOR UPDATE`,
        [[userId, recipientId]],
      );
      const activeIds = new Set(participants.rows.map((participant) => participant.id));
      if (!activeIds.has(userId) || !activeIds.has(recipientId)) throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });

      const conversation = await client.query<{
        id: string; conversation_type: "direct" | "group" | "channel";
        direct_user_low: string | null; direct_user_high: string | null;
      }>(
        "SELECT id, conversation_type, direct_user_low, direct_user_high FROM conversations WHERE id = $1 FOR UPDATE",
        [conversationId],
      );
      const row = conversation.rows[0];
      if (!row || row.conversation_type !== "direct" ||
          !((row.direct_user_low === userId && row.direct_user_high === recipientId) ||
            (row.direct_user_high === userId && row.direct_user_low === recipientId))) {
        throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });
      }

      const members = await client.query<{ user_id: string }>(
        `SELECT cm.user_id FROM conversation_members cm
         JOIN users u ON u.id = cm.user_id
         JOIN conversations c ON c.id = cm.conversation_id AND c.conversation_type = 'direct'
         WHERE cm.conversation_id = $1 AND cm.left_at IS NULL
           AND u.status = 'active' AND u.age_verified_at IS NOT NULL
         ORDER BY cm.user_id FOR UPDATE OF cm`,
        [conversationId],
      );
      const memberIds = new Set(members.rows.map((member) => member.user_id));
      if (!memberIds.has(userId)) throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });

      {
        if (!memberIds.has(recipientId)) throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });
        const blocked = await client.query(
          `SELECT 1 FROM user_blocks
           WHERE (blocker_user_id = $1 AND blocked_user_id = $2)
              OR (blocker_user_id = $2 AND blocked_user_id = $1) LIMIT 1`,
          [userId, recipientId],
        );
        if (blocked.rowCount) throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });

        const privacy = await client.query<{ private_message_visibility: string }>(
          "SELECT private_message_visibility FROM user_privacy_settings WHERE user_id = $1",
          [recipientId],
        );
        const visibility = privacy.rows[0]?.private_message_visibility ?? "everyone";
        if (visibility === "nobody") throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });
        if (visibility === "friends_only") {
          const friendship = await client.query(
            `SELECT 1 FROM friendship_requests
             WHERE status = 'accepted'
               AND ((requester_user_id = $1 AND addressee_user_id = $2)
                 OR (requester_user_id = $2 AND addressee_user_id = $1))
             LIMIT 1`,
            [userId, recipientId],
          );
          if (!friendship.rowCount) throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });
        }
      }

      const existing = await client.query<MessageRow>(
        `SELECT id, conversation_id AS "conversationId", sequence,
                sender_user_id AS "senderUserId", client_message_id AS "clientMessageId",
                body AS text, true AS mine, created_at AS "createdAt"
         FROM conversation_messages
         WHERE conversation_id = $1 AND sender_user_id = $2 AND client_message_id = $3`,
        [conversationId, userId, clientMessageId],
      );
      if (existing.rowCount) {
        const prior = existing.rows[0];
        if (prior.text !== body) throw new ConflictException({ code: "IDEMPOTENCY_KEY_REUSED" });
        return { message: prior, duplicate: true };
      }

      const sequenceResult = await client.query<{ sequence: string | number }>(
        `UPDATE conversations
         SET next_message_sequence = next_message_sequence + 1,
             last_message_at = now(), updated_at = now()
         WHERE id = $1 RETURNING next_message_sequence - 1 AS sequence`,
        [conversationId],
      );
      const sequence = sequenceResult.rows[0]?.sequence;
      if (sequence === undefined) throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });

      const inserted = await client.query<MessageRow>(
        `INSERT INTO conversation_messages
           (conversation_id, sequence, sender_user_id, client_message_id, message_type, body)
         VALUES ($1, $2, $3, $4, 'text', $5)
         RETURNING id, conversation_id AS "conversationId", sequence,
                   sender_user_id AS "senderUserId", client_message_id AS "clientMessageId",
                   body AS text, true AS mine, created_at AS "createdAt"`,
        [conversationId, sequence, userId, clientMessageId, body],
      );
      return { message: inserted.rows[0], duplicate: false };
    });
  }

  async getMessages(userId: string, conversationId: string, after: number, limit: number) {
    return this.db.transaction(async (client) => {
      const snapshot = await client.query<{
        conversation_type: "direct" | "group" | "channel";
        direct_user_low: string | null;
        direct_user_high: string | null;
      }>(
        "SELECT conversation_type, direct_user_low, direct_user_high FROM conversations WHERE id = $1",
        [conversationId],
      );
      const conversation = snapshot.rows[0];
      if (!conversation || conversation.conversation_type !== "direct") {
        throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });
      }
      if (conversation.direct_user_low !== userId && conversation.direct_user_high !== userId) {
        throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });
      }
      const recipientId = conversation.direct_user_low === userId
        ? conversation.direct_user_high
        : conversation.direct_user_low;
      if (!recipientId) throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });
      // Serialize history reads with block/unblock operations for this pair.
      await this.lockPair(client, userId, recipientId);

      // Lock the reader account so deactivation or loss of age eligibility
      // cannot race the authorization check and history read.
      const account = await client.query(
        "SELECT id FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL FOR UPDATE",
        [userId],
      );
      if (!account.rowCount) throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });

      const membership = await client.query(
        `SELECT 1 FROM conversation_members cm
         JOIN users u ON u.id = cm.user_id
         JOIN conversations c ON c.id = cm.conversation_id AND c.conversation_type = 'direct'
         WHERE cm.conversation_id = $1 AND cm.user_id = $2 AND cm.left_at IS NULL
           AND (cm.user_id = c.direct_user_low OR cm.user_id = c.direct_user_high)
           AND u.status = 'active' AND u.age_verified_at IS NOT NULL`,
        [conversationId, userId],
      );
      if (!membership.rowCount) throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });

      const access = await client.query(
        `SELECT 1 FROM conversations c
         WHERE c.id = $1 AND (
           c.conversation_type <> 'direct' OR NOT EXISTS (
             SELECT 1 FROM user_blocks b
             WHERE (b.blocker_user_id = $2 AND b.blocked_user_id =
                      CASE WHEN c.direct_user_low = $2 THEN c.direct_user_high ELSE c.direct_user_low END)
                OR (b.blocker_user_id =
                      CASE WHEN c.direct_user_low = $2 THEN c.direct_user_high ELSE c.direct_user_low END
                    AND b.blocked_user_id = $2)
           )
         )`,
        [conversationId, userId],
      );
      if (!access.rowCount) throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });

      const result = await client.query(
        `SELECT id, conversation_id AS "conversationId", sequence,
                sender_user_id AS "senderUserId", (sender_user_id = $2) AS mine,
                body AS text, created_at AS "createdAt"
         FROM conversation_messages
         WHERE conversation_id = $1 AND sequence > $3
         ORDER BY sequence ASC LIMIT $4`,
        [conversationId, userId, after, limit],
      );
      return { messages: result.rows, nextAfter: result.rows.length ? Number(result.rows[result.rows.length - 1].sequence) : after };
    });
  }

  async markRead(userId: string, conversationId: string, sequence: number) {
    return this.db.transaction(async (client) => {
      // Read the direct pair without locking first, then acquire the same pair
      // lock used by block/unblock/send before locking the conversation row.
      // This preserves the global pair -> conversation lock order.
      const snapshot = await client.query<{
        conversation_type: "direct" | "group" | "channel";
        direct_user_low: string | null;
        direct_user_high: string | null;
      }>(
        "SELECT conversation_type, direct_user_low, direct_user_high FROM conversations WHERE id = $1",
        [conversationId],
      );
      const initial = snapshot.rows[0];
      if (!initial || initial.conversation_type !== "direct" ||
          (initial.direct_user_low !== userId && initial.direct_user_high !== userId)) {
        throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });
      }
      const recipientId = initial.direct_user_low === userId
        ? initial.direct_user_high
        : initial.direct_user_low;
      if (!recipientId) throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });

      await this.lockPair(client, userId, recipientId);
      const blocked = await client.query(
        `SELECT 1 FROM user_blocks
         WHERE (blocker_user_id = $1 AND blocked_user_id = $2)
            OR (blocker_user_id = $2 AND blocked_user_id = $1)
         LIMIT 1`,
        [userId, recipientId],
      );
      if (blocked.rowCount) throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });

      // Lock the reader account before the conversation row so account
      // deactivation/age-eligibility changes cannot race a read-cursor update.
      const account = await client.query(
        "SELECT id FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL FOR UPDATE",
        [userId],
      );
      if (!account.rowCount) throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });

      const conversation = await client.query<{
        conversation_type: "direct" | "group" | "channel";
        direct_user_low: string | null;
        direct_user_high: string | null;
      }>(
        "SELECT conversation_type, direct_user_low, direct_user_high FROM conversations WHERE id = $1 FOR UPDATE",
        [conversationId],
      );
      const rowConversation = conversation.rows[0];
      if (!rowConversation || rowConversation.conversation_type !== "direct" ||
          !((rowConversation.direct_user_low === userId && rowConversation.direct_user_high === recipientId) ||
            (rowConversation.direct_user_high === userId && rowConversation.direct_user_low === recipientId))) {
        throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });
      }

      const member = await client.query<{ last_read_sequence: number; latest_sequence: string | number }>(
        `SELECT cm.last_read_sequence,
                COALESCE(c.next_message_sequence - 1, 0) AS latest_sequence
         FROM conversation_members cm
         JOIN conversations c ON c.id = cm.conversation_id
         JOIN users u ON u.id = cm.user_id
         WHERE cm.conversation_id = $1 AND cm.user_id = $2 AND cm.left_at IS NULL
           AND c.conversation_type = 'direct'
           AND (cm.user_id = c.direct_user_low OR cm.user_id = c.direct_user_high)
           AND u.status = 'active' AND u.age_verified_at IS NOT NULL
         FOR UPDATE OF cm`,
        [conversationId, userId],
      );
      const row = member.rows[0];
      if (!row) throw new NotFoundException({ code: "CONVERSATION_NOT_FOUND" });
      if (sequence > Number(row.latest_sequence)) throw new BadRequestException({ code: "READ_CURSOR_AHEAD_OF_HISTORY" });
      const updated = Math.max(Number(row.last_read_sequence), sequence);
      await client.query(
        "UPDATE conversation_members SET last_read_sequence = $3 WHERE conversation_id = $1 AND user_id = $2",
        [conversationId, userId, updated],
      );
      return { lastReadSequence: updated };
    });
  }
}
