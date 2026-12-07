import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { PoolClient } from "pg";
import { DatabaseService } from "../database/database.service";

type GroupRole = "owner" | "admin" | "member";

@Injectable()
export class GroupManagementService {
  constructor(private readonly db: DatabaseService) {}

  private async assertActiveAccount(client: PoolClient, userId: string) {
    const result = await client.query(
      "SELECT id FROM users WHERE id = $1::uuid AND status = 'active' AND age_verified_at IS NOT NULL FOR SHARE",
      [userId],
    );
    if (!result.rowCount) throw new ForbiddenException({ code: "ACCOUNT_NOT_ELIGIBLE" });
  }

  private async lockGroup(client: PoolClient, conversationId: string) {
    const result = await client.query<{ id: string; title: string }>(
      "SELECT id, title FROM conversations WHERE id = $1::uuid AND kind = 'group' FOR UPDATE",
      [conversationId],
    );
    if (!result.rowCount) throw new NotFoundException({ code: "GROUP_NOT_FOUND" });
    return result.rows[0];
  }

  private async actorRole(client: PoolClient, conversationId: string, userId: string): Promise<GroupRole> {
    const result = await client.query<{ member_role: GroupRole }>(
      "SELECT member_role FROM conversation_members WHERE conversation_id = $1::uuid AND user_id = $2::uuid AND left_at IS NULL FOR UPDATE",
      [conversationId, userId],
    );
    const role = result.rows[0]?.member_role;
    if (!role) throw new NotFoundException({ code: "GROUP_NOT_AVAILABLE" });
    return role;
  }

  private async requireManager(client: PoolClient, conversationId: string, actorId: string) {
    const role = await this.actorRole(client, conversationId, actorId);
    if (role !== "owner" && role !== "admin") throw new ForbiddenException({ code: "GROUP_ADMIN_REQUIRED" });
    return role;
  }

  async listMembers(userId: string, conversationId: string) {
    return this.db.transaction(async (client) => {
      await this.assertActiveAccount(client, userId);
      await this.lockGroup(client, conversationId);
      await this.actorRole(client, conversationId, userId);
      const result = await client.query(
        'SELECT u.username, cm.member_role AS "role", (EXTRACT(EPOCH FROM cm.joined_at) * 1000)::bigint AS "joinedAt" FROM conversation_members cm JOIN users u ON u.id = cm.user_id WHERE cm.conversation_id = $1::uuid AND cm.left_at IS NULL ORDER BY CASE cm.member_role WHEN \'owner\' THEN 0 WHEN \'admin\' THEN 1 ELSE 2 END, cm.joined_at ASC, u.username ASC',
        [conversationId],
      );
      return { members: result.rows };
    });
  }

  async addMember(actorId: string, conversationId: string, rawUsername: string) {
    const username = rawUsername.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(username)) throw new BadRequestException({ code: "INVALID_USERNAME" });
    return this.db.transaction(async (client) => {
      await this.assertActiveAccount(client, actorId);
      await this.lockGroup(client, conversationId);
      await this.requireManager(client, conversationId, actorId);
      const target = await client.query<{ id: string }>(
        "SELECT id FROM users WHERE lower(username) = $1 AND status = 'active' AND age_verified_at IS NOT NULL FOR SHARE",
        [username],
      );
      const targetId = target.rows[0]?.id;
      if (!targetId) throw new NotFoundException({ code: "GROUP_MEMBER_NOT_AVAILABLE" });
      if (targetId === actorId) throw new BadRequestException({ code: "ALREADY_A_GROUP_MEMBER" });
      const existing = await client.query<{ left_at: Date | null }>(
        "SELECT left_at FROM conversation_members WHERE conversation_id = $1::uuid AND user_id = $2::uuid FOR UPDATE",
        [conversationId, targetId],
      );
      if (existing.rows[0] && existing.rows[0].left_at === null) throw new BadRequestException({ code: "ALREADY_A_GROUP_MEMBER" });
      const count = await client.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM conversation_members WHERE conversation_id = $1::uuid AND left_at IS NULL",
        [conversationId],
      );
      if (count.rows[0].count >= 100) throw new BadRequestException({ code: "GROUP_MEMBER_LIMIT_EXCEEDED" });
      if (existing.rows[0]) {
        await client.query("UPDATE conversation_members SET member_role = 'member', joined_at = now(), left_at = NULL WHERE conversation_id = $1::uuid AND user_id = $2::uuid", [conversationId, targetId]);
      } else {
        await client.query("INSERT INTO conversation_members (conversation_id, user_id, member_role) VALUES ($1::uuid, $2::uuid, 'member')", [conversationId, targetId]);
      }
      await client.query("INSERT INTO group_membership_events (conversation_id, actor_user_id, target_user_id, event_type) VALUES ($1::uuid, $2::uuid, $3::uuid, 'member_added')", [conversationId, actorId, targetId]);
      return { added: true, username };
    });
  }

  async removeMember(actorId: string, conversationId: string, rawUsername: string) {
    const username = rawUsername.trim().toLowerCase();
    return this.db.transaction(async (client) => {
      await this.assertActiveAccount(client, actorId);
      await this.lockGroup(client, conversationId);
      const actorRole = await this.requireManager(client, conversationId, actorId);
      const target = await client.query<{ id: string; member_role: GroupRole }>(
        "SELECT u.id, cm.member_role FROM conversation_members cm JOIN users u ON u.id = cm.user_id WHERE cm.conversation_id = $1::uuid AND lower(u.username) = $2 AND cm.left_at IS NULL FOR UPDATE OF cm",
        [conversationId, username],
      );
      const member = target.rows[0];
      if (!member) throw new NotFoundException({ code: "GROUP_MEMBER_NOT_FOUND" });
      if (member.id === actorId) throw new BadRequestException({ code: "USE_LEAVE_GROUP" });
      if (member.member_role === "owner") throw new ForbiddenException({ code: "GROUP_OWNER_CANNOT_BE_REMOVED" });
      if (actorRole === "admin" && member.member_role !== "member") throw new ForbiddenException({ code: "ADMIN_CANNOT_REMOVE_ADMIN" });
      await client.query("UPDATE conversation_members SET left_at = now() WHERE conversation_id = $1::uuid AND user_id = $2::uuid", [conversationId, member.id]);
      await client.query("INSERT INTO group_membership_events (conversation_id, actor_user_id, target_user_id, event_type) VALUES ($1::uuid, $2::uuid, $3::uuid, 'member_removed')", [conversationId, actorId, member.id]);
      return { removed: true, username };
    });
  }

  async leaveGroup(userId: string, conversationId: string) {
    return this.db.transaction(async (client) => {
      await this.assertActiveAccount(client, userId);
      await this.lockGroup(client, conversationId);
      const role = await this.actorRole(client, conversationId, userId);
      if (role === "owner") throw new BadRequestException({ code: "OWNER_MUST_TRANSFER_OWNERSHIP" });
      await client.query("UPDATE conversation_members SET left_at = now() WHERE conversation_id = $1::uuid AND user_id = $2::uuid AND left_at IS NULL", [conversationId, userId]);
      await client.query("INSERT INTO group_membership_events (conversation_id, actor_user_id, target_user_id, event_type) VALUES ($1::uuid, $2::uuid, $2::uuid, 'member_left')", [conversationId, userId]);
      return { left: true };
    });
  }

  async renameGroup(actorId: string, conversationId: string, rawTitle: string) {
    const title = rawTitle.trim();
    if (!title || title.length > 80) throw new BadRequestException({ code: "INVALID_GROUP_TITLE" });
    return this.db.transaction(async (client) => {
      await this.assertActiveAccount(client, actorId);
      await this.lockGroup(client, conversationId);
      await this.requireManager(client, conversationId, actorId);
      await client.query("UPDATE conversations SET title = $2, updated_at = now() WHERE id = $1::uuid", [conversationId, title]);
      await client.query("INSERT INTO group_membership_events (conversation_id, actor_user_id, target_user_id, event_type, metadata) VALUES ($1::uuid, $2::uuid, $2::uuid, 'title_changed', jsonb_build_object('title', $3::text))", [conversationId, actorId, title]);
      return { title };
    });
  }

  async transferOwnership(ownerId: string, conversationId: string, rawUsername: string) {
    const username = rawUsername.trim().toLowerCase();
    return this.db.transaction(async (client) => {
      await this.assertActiveAccount(client, ownerId);
      await this.lockGroup(client, conversationId);
      if (await this.actorRole(client, conversationId, ownerId) !== "owner") throw new ForbiddenException({ code: "GROUP_OWNER_REQUIRED" });
      const target = await client.query<{ id: string }>(
        "SELECT u.id FROM users u JOIN conversation_members cm ON cm.user_id = u.id WHERE cm.conversation_id = $1::uuid AND lower(u.username) = $2 AND cm.left_at IS NULL AND u.status = 'active' AND u.age_verified_at IS NOT NULL FOR UPDATE OF cm",
        [conversationId, username],
      );
      const targetId = target.rows[0]?.id;
      if (!targetId || targetId === ownerId) throw new NotFoundException({ code: "GROUP_MEMBER_NOT_FOUND" });
      await client.query("UPDATE conversation_members SET member_role = 'admin' WHERE conversation_id = $1::uuid AND user_id = $2::uuid", [conversationId, ownerId]);
      await client.query("UPDATE conversation_members SET member_role = 'owner' WHERE conversation_id = $1::uuid AND user_id = $2::uuid", [conversationId, targetId]);
      await client.query("INSERT INTO group_membership_events (conversation_id, actor_user_id, target_user_id, event_type) VALUES ($1::uuid, $2::uuid, $3::uuid, 'owner_transferred')", [conversationId, ownerId, targetId]);
      return { transferred: true, newOwner: username };
    });
  }
}