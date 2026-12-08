import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DatabaseService } from "../database/database.service";
import type { PoolClient } from "pg";

type FriendshipRow = {
  id: string;
  requester_user_id: string;
  addressee_user_id: string;
  status: "pending" | "accepted" | "rejected" | "canceled" | "removed";
};

@Injectable()
export class FriendsService {
  constructor(private readonly db: DatabaseService) {}

  async getFriendRequestVisibility(userId: string) {
    const result = await this.db.transaction((client) => client.query<{ friend_request_visibility: "everyone" | "friends_of_friends" | "nobody" }>(
      "SELECT friend_request_visibility FROM user_privacy_settings WHERE user_id = $1",
      [userId],
    ));
    return { friendRequestVisibility: result.rows[0]?.friend_request_visibility ?? "everyone" };
  }

  async getMessagingVisibility(userId: string) {
    const result = await this.db.transaction((client) => client.query<{
      direct_message_visibility: "everyone" | "friends_only" | "nobody";
      call_visibility: "everyone" | "friends_only" | "nobody";
    }>(
      "SELECT direct_message_visibility, call_visibility FROM user_privacy_settings WHERE user_id = $1",
      [userId],
    ));
    return {
      directMessageVisibility: result.rows[0]?.direct_message_visibility ?? "everyone",
      callVisibility: result.rows[0]?.call_visibility ?? "everyone",
    };
  }

  async setMessagingVisibility(
    userId: string,
    directMessageVisibility: "everyone" | "friends_only" | "nobody",
    callVisibility: "everyone" | "friends_only" | "nobody",
  ) {
    await this.db.transaction(async (client) => {
      // The same account-row lock is taken by direct-message authorization.
      const account = await client.query(
        "SELECT id FROM users WHERE id = $1 FOR UPDATE",
        [userId],
      );
      if (!account.rowCount) throw new NotFoundException({ code: "ACCOUNT_NOT_FOUND" });
      await client.query(
        `INSERT INTO user_privacy_settings (user_id, direct_message_visibility, call_visibility, updated_at)
         VALUES ($1, $2, $3, now())
         ON CONFLICT (user_id) DO UPDATE
         SET direct_message_visibility = EXCLUDED.direct_message_visibility,
             call_visibility = EXCLUDED.call_visibility,
             updated_at = now()`,
        [userId, directMessageVisibility, callVisibility],
      );
    });
    return { directMessageVisibility, callVisibility };
  }

  async getProfileVisibility(userId: string) {
    const result = await this.db.transaction((client) => client.query<{
      online_status_visibility: "everyone" | "friends_only" | "nobody";
      instagram_visibility: "everyone" | "friends_only" | "nobody";
      story_viewer_list_visibility: "everyone" | "friends_only" | "nobody";
    }>(
      `SELECT online_status_visibility, instagram_visibility, story_viewer_list_visibility
       FROM user_privacy_settings WHERE user_id = $1`,
      [userId],
    ));
    return {
      onlineStatusVisibility: result.rows[0]?.online_status_visibility ?? "everyone",
      instagramVisibility: result.rows[0]?.instagram_visibility ?? "everyone",
      storyViewerListVisibility: result.rows[0]?.story_viewer_list_visibility ?? "everyone",
    };
  }

  async setProfileVisibility(
    userId: string,
    onlineStatusVisibility: "everyone" | "friends_only" | "nobody",
    instagramVisibility: "everyone" | "friends_only" | "nobody",
    storyViewerListVisibility: "everyone" | "friends_only" | "nobody",
  ) {
    await this.db.transaction(async (client) => {
      const account = await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]);
      if (!account.rowCount) throw new NotFoundException({ code: "ACCOUNT_NOT_FOUND" });
      await client.query(
        `INSERT INTO user_privacy_settings
           (user_id, online_status_visibility, instagram_visibility, story_viewer_list_visibility, updated_at)
         VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (user_id) DO UPDATE
         SET online_status_visibility = EXCLUDED.online_status_visibility,
             instagram_visibility = EXCLUDED.instagram_visibility,
             story_viewer_list_visibility = EXCLUDED.story_viewer_list_visibility,
             updated_at = now()`,
        [userId, onlineStatusVisibility, instagramVisibility, storyViewerListVisibility],
      );
    });
    return { onlineStatusVisibility, instagramVisibility, storyViewerListVisibility };
  }

  async listBlockedUsers(userId: string) {
    const result = await this.db.transaction((client) => client.query(
      `SELECT u.id, u.username, b.created_at AS "blockedAt"
       FROM user_blocks b
       JOIN users u ON u.id = b.blocked_user_id
       WHERE b.blocker_user_id = $1 AND u.status = 'active'
       ORDER BY b.created_at DESC
       LIMIT 500`,
      [userId],
    ));
    return { blockedUsers: result.rows };
  }

  async setFriendRequestVisibility(userId: string, visibility: "everyone" | "friends_of_friends" | "nobody") {
    await this.db.transaction(async (client) => {
      // sendRequest locks both participant rows before reading this setting.
      // Taking the same account-row lock makes privacy changes and request
      // eligibility checks serializable with respect to this user's setting.
      const account = await client.query(
        "SELECT id FROM users WHERE id = $1 FOR UPDATE",
        [userId],
      );
      if (!account.rowCount) throw new NotFoundException({ code: "ACCOUNT_NOT_FOUND" });

      await client.query(
        `INSERT INTO user_privacy_settings (user_id, friend_request_visibility, updated_at)
         VALUES ($1, $2, now())
         ON CONFLICT (user_id) DO UPDATE
         SET friend_request_visibility = EXCLUDED.friend_request_visibility, updated_at = now()`,
        [userId, visibility],
      );
    });
    return { friendRequestVisibility: visibility };
  }

  private async lockPair(client: PoolClient, firstId: string, secondId: string) {
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended(LEAST($1::text, $2::text) || ':' || GREATEST($1::text, $2::text), 0))",
      [firstId, secondId],
    );
  }

  async listFriends(userId: string) {
    const result = await this.db.transaction((client) => client.query(
      `SELECT u.id, u.username, fr.accepted_at AS "friendsSince"
       FROM friendship_requests fr
       JOIN users u ON u.id = CASE WHEN fr.requester_user_id = $1 THEN fr.addressee_user_id ELSE fr.requester_user_id END
       WHERE fr.status = 'accepted'
         AND (fr.requester_user_id = $1 OR fr.addressee_user_id = $1)
         AND u.status = 'active'
         AND NOT EXISTS (
           SELECT 1 FROM user_blocks b
           WHERE (b.blocker_user_id = $1 AND b.blocked_user_id = u.id)
              OR (b.blocker_user_id = u.id AND b.blocked_user_id = $1)
         )
       ORDER BY fr.accepted_at DESC NULLS LAST, u.username ASC
       LIMIT 500`,
      [userId],
    ));
    return { friends: result.rows };
  }

  async listIncomingRequests(userId: string) {
    const result = await this.db.transaction((client) => client.query(
      `SELECT fr.id, fr.created_at AS "createdAt", u.id AS "userId", u.username
       FROM friendship_requests fr
       JOIN users u ON u.id = fr.requester_user_id
       WHERE fr.addressee_user_id = $1 AND fr.status = 'pending'
         AND u.status = 'active'
         AND NOT EXISTS (
           SELECT 1 FROM user_blocks b
           WHERE (b.blocker_user_id = $1 AND b.blocked_user_id = u.id)
              OR (b.blocker_user_id = u.id AND b.blocked_user_id = $1)
         )
       ORDER BY fr.created_at DESC
       LIMIT 100`,
      [userId],
    ));
    return { requests: result.rows };
  }

  async listOutgoingRequests(userId: string) {
    const result = await this.db.transaction((client) => client.query(
      `SELECT fr.id, fr.created_at AS "createdAt", u.id AS "userId", u.username
       FROM friendship_requests fr
       JOIN users u ON u.id = fr.addressee_user_id
       WHERE fr.requester_user_id = $1 AND fr.status = 'pending'
         AND u.status = 'active'
         AND NOT EXISTS (
           SELECT 1 FROM user_blocks b
           WHERE (b.blocker_user_id = $1 AND b.blocked_user_id = u.id)
              OR (b.blocker_user_id = u.id AND b.blocked_user_id = $1)
         )
       ORDER BY fr.created_at DESC
       LIMIT 100`,
      [userId],
    ));
    return { requests: result.rows };
  }

  async sendRequest(userId: string, rawUsername: string) {
    const username = rawUsername.trim().toLowerCase();
    if (!username) throw new BadRequestException({ code: "INVALID_USERNAME" });

    return this.db.transaction(async (client) => {
      // Resolve the target without taking row locks first. Every relationship
      // mutation must acquire the pair advisory lock before locking user rows;
      // otherwise reciprocal sends can each hold one user row and deadlock
      // while the winner inserts against the other's uncommitted unique key.
      const target = await client.query<{ id: string }>(
        "SELECT id FROM users WHERE lower(username) = $1",
        [username],
      );
      const targetId = target.rows[0]?.id;
      if (!targetId || targetId === userId) {
        throw new NotFoundException({ code: "USER_NOT_AVAILABLE" });
      }

      await this.lockPair(client, userId, targetId);

      // Lock both participants in a deterministic order after the pair lock,
      // then revalidate account eligibility under those row locks.
      const participants = await client.query<{ id: string }>(
        `SELECT id FROM users
         WHERE id = ANY($1::uuid[])
           AND status = 'active'
           AND age_verified_at IS NOT NULL
         ORDER BY id
         FOR UPDATE`,
        [[userId, targetId]],
      );
      const activeIds = new Set(participants.rows.map((row) => row.id));
      if (!activeIds.has(userId)) throw new NotFoundException({ code: "ACCOUNT_NOT_FOUND" });
      if (!activeIds.has(targetId)) throw new NotFoundException({ code: "USER_NOT_AVAILABLE" });
      const blocked = await client.query(
        `SELECT 1 FROM user_blocks
         WHERE (blocker_user_id = $1 AND blocked_user_id = $2)
            OR (blocker_user_id = $2 AND blocked_user_id = $1)
         LIMIT 1`,
        [userId, targetId],
      );
      if (blocked.rowCount) throw new NotFoundException({ code: "USER_NOT_AVAILABLE" });

      const visibility = await client.query<{ friend_request_visibility: string }>(
        "SELECT friend_request_visibility FROM user_privacy_settings WHERE user_id = $1",
        [targetId],
      );
      const setting = visibility.rows[0]?.friend_request_visibility ?? "everyone";
      if (setting === "nobody") throw new NotFoundException({ code: "USER_NOT_AVAILABLE" });
      if (setting === "friends_of_friends") {
        const commonFriend = await client.query(
          `SELECT 1
           FROM friendship_requests sender_edge
           JOIN friendship_requests target_edge
             ON target_edge.status = 'accepted'
            AND (
              (target_edge.requester_user_id = $2 AND target_edge.addressee_user_id =
                CASE WHEN sender_edge.requester_user_id = $1 THEN sender_edge.addressee_user_id ELSE sender_edge.requester_user_id END)
              OR
              (target_edge.addressee_user_id = $2 AND target_edge.requester_user_id =
                CASE WHEN sender_edge.requester_user_id = $1 THEN sender_edge.addressee_user_id ELSE sender_edge.requester_user_id END)
            )
           WHERE sender_edge.status = 'accepted'
             AND (sender_edge.requester_user_id = $1 OR sender_edge.addressee_user_id = $1)
             AND EXISTS (
               SELECT 1 FROM users mutual_user
               WHERE mutual_user.id = CASE
                 WHEN sender_edge.requester_user_id = $1
                 THEN sender_edge.addressee_user_id
                 ELSE sender_edge.requester_user_id
               END
                 AND mutual_user.status = 'active'
                 AND mutual_user.age_verified_at IS NOT NULL
             )
             AND NOT EXISTS (
               SELECT 1 FROM user_blocks blocked_edge
               WHERE (blocked_edge.blocker_user_id = $1 AND blocked_edge.blocked_user_id =
                 CASE WHEN sender_edge.requester_user_id = $1 THEN sender_edge.addressee_user_id ELSE sender_edge.requester_user_id END)
                  OR (blocked_edge.blocker_user_id =
                 CASE WHEN sender_edge.requester_user_id = $1 THEN sender_edge.addressee_user_id ELSE sender_edge.requester_user_id END
                 AND blocked_edge.blocked_user_id = $1)
                  OR (blocked_edge.blocker_user_id = $2 AND blocked_edge.blocked_user_id =
                 CASE WHEN sender_edge.requester_user_id = $1 THEN sender_edge.addressee_user_id ELSE sender_edge.requester_user_id END)
                  OR (blocked_edge.blocker_user_id =
                 CASE WHEN sender_edge.requester_user_id = $1 THEN sender_edge.addressee_user_id ELSE sender_edge.requester_user_id END
                 AND blocked_edge.blocked_user_id = $2)
             )
           LIMIT 1`,
          [userId, targetId],
        );
        if (!commonFriend.rowCount) throw new NotFoundException({ code: "USER_NOT_AVAILABLE" });
      }

      const inserted = await client.query<FriendshipRow>(
        `INSERT INTO friendship_requests (requester_user_id, addressee_user_id)
         VALUES ($1, $2)
         ON CONFLICT DO NOTHING
         RETURNING id, requester_user_id, addressee_user_id, status`,
        [userId, targetId],
      );
      if (inserted.rowCount) return { status: "request_sent" as const, requestId: inserted.rows[0].id };

      const existing = await client.query<FriendshipRow>(
        `SELECT id, requester_user_id, addressee_user_id, status
         FROM friendship_requests
         WHERE LEAST(requester_user_id, addressee_user_id) = LEAST($1::uuid, $2::uuid)
           AND GREATEST(requester_user_id, addressee_user_id) = GREATEST($1::uuid, $2::uuid)
           AND status IN ('pending','accepted')
         LIMIT 1`,
        [userId, targetId],
      );
      const row = existing.rows[0];
      if (row?.status === "accepted") return { status: "already_friends" as const };
      if (row?.status === "pending") {
        return {
          status: row.requester_user_id === userId ? "request_already_pending" as const : "incoming_request_already_pending" as const,
          requestId: row.id,
        };
      }
      throw new ForbiddenException({ code: "REQUEST_NOT_AVAILABLE" });
    });
  }

  async acceptRequest(userId: string, requestId: string) {
    return this.changePendingRequest(userId, requestId, "accept");
  }

  async rejectRequest(userId: string, requestId: string) {
    return this.changePendingRequest(userId, requestId, "reject");
  }

  async cancelRequest(userId: string, requestId: string) {
    return this.changePendingRequest(userId, requestId, "cancel");
  }

  private async changePendingRequest(
    userId: string,
    requestId: string,
    action: "accept" | "reject" | "cancel",
  ) {
    return this.db.transaction(async (client) => {
      // Read the pair first, acquire the same pair lock as send/block, then lock the row.
      // This consistent lock order prevents accept-vs-block deadlocks.
      const snapshot = await client.query<FriendshipRow>(
        "SELECT id, requester_user_id, addressee_user_id, status FROM friendship_requests WHERE id = $1",
        [requestId],
      );
      const initial = snapshot.rows[0];
      if (!initial || initial.status !== "pending") throw new NotFoundException({ code: "REQUEST_NOT_FOUND" });
      const expectedActor = action === "cancel" ? initial.requester_user_id : initial.addressee_user_id;
      if (expectedActor !== userId) throw new NotFoundException({ code: "REQUEST_NOT_FOUND" });

      await this.lockPair(client, initial.requester_user_id, initial.addressee_user_id);
      const locked = await client.query<FriendshipRow>(
        "SELECT id, requester_user_id, addressee_user_id, status FROM friendship_requests WHERE id = $1 FOR UPDATE",
        [requestId],
      );
      const row = locked.rows[0];
      if (!row || row.status !== "pending") throw new NotFoundException({ code: "REQUEST_NOT_FOUND" });
      const lockedActor = action === "cancel" ? row.requester_user_id : row.addressee_user_id;
      if (lockedActor !== userId) throw new NotFoundException({ code: "REQUEST_NOT_FOUND" });

      if (action === "accept") {
        const blocked = await client.query(
          `SELECT 1 FROM user_blocks
           WHERE (blocker_user_id = $1 AND blocked_user_id = $2)
              OR (blocker_user_id = $2 AND blocked_user_id = $1)
           LIMIT 1`,
          [row.requester_user_id, row.addressee_user_id],
        );
        if (blocked.rowCount) throw new NotFoundException({ code: "REQUEST_NOT_FOUND" });
      }

      const nextStatus = action === "accept" ? "accepted" : action === "reject" ? "rejected" : "canceled";
      await client.query(
        `UPDATE friendship_requests
         SET status = $2::varchar,
             updated_at = now(),
             accepted_at = CASE WHEN $2::varchar = 'accepted'::varchar THEN now() ELSE NULL::timestamptz END
         WHERE id = $1 AND status = 'pending'`,
        [requestId, nextStatus],
      );
      return { status: action === "accept" ? "friends" as const : action === "reject" ? "request_rejected" as const : "request_canceled" as const };
    });
  }

  async removeFriend(userId: string, friendId: string) {
    if (userId === friendId) throw new BadRequestException({ code: "INVALID_USER" });
    const result = await this.db.transaction(async (client) => {
      await this.lockPair(client, userId, friendId);
      return client.query(
        `UPDATE friendship_requests
         SET status = 'removed', updated_at = now()
         WHERE status = 'accepted'
           AND LEAST(requester_user_id, addressee_user_id) = LEAST($1::uuid, $2::uuid)
           AND GREATEST(requester_user_id, addressee_user_id) = GREATEST($1::uuid, $2::uuid)
         RETURNING id`,
        [userId, friendId],
      );
    });
    if (!result.rowCount) throw new NotFoundException({ code: "FRIEND_NOT_FOUND" });
    return { status: "friend_removed" as const };
  }

  async blockUser(userId: string, blockedUserId: string) {
    if (userId === blockedUserId) throw new BadRequestException({ code: "INVALID_USER" });
    return this.db.transaction(async (client) => {
      await this.lockPair(client, userId, blockedUserId);
      const target = await client.query(
        "SELECT id FROM users WHERE id = $1 AND status = 'active'",
        [blockedUserId],
      );
      if (!target.rowCount) throw new NotFoundException({ code: "USER_NOT_AVAILABLE" });

      await client.query(
        "INSERT INTO user_blocks (blocker_user_id, blocked_user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [userId, blockedUserId],
      );
      await client.query(
        `UPDATE friendship_requests SET status = 'canceled', updated_at = now()
         WHERE status = 'pending'
           AND ((requester_user_id = $1 AND addressee_user_id = $2)
             OR (requester_user_id = $2 AND addressee_user_id = $1))`,
        [userId, blockedUserId],
      );
      await client.query(
        `UPDATE friendship_requests SET status = 'removed', updated_at = now()
         WHERE status = 'accepted'
           AND ((requester_user_id = $1 AND addressee_user_id = $2)
             OR (requester_user_id = $2 AND addressee_user_id = $1))`,
        [userId, blockedUserId],
      );
      return { status: "user_blocked" as const };
    });
  }

  async unblockUser(userId: string, blockedUserId: string) {
    if (userId === blockedUserId) throw new BadRequestException({ code: "INVALID_USER" });
    const result = await this.db.transaction(async (client) => {
      // Serialize unblock with send/accept/remove/block for this pair. Without
      // the shared lock, a concurrent block can interleave its relationship
      // cleanup with this DELETE and leave a pending edge behind a block.
      await this.lockPair(client, userId, blockedUserId);
      return client.query(
        "DELETE FROM user_blocks WHERE blocker_user_id = $1 AND blocked_user_id = $2 RETURNING blocked_user_id",
        [userId, blockedUserId],
      );
    });
    if (!result.rowCount) throw new NotFoundException({ code: "BLOCK_NOT_FOUND" });
    return { status: "user_unblocked" as const };
  }
}
