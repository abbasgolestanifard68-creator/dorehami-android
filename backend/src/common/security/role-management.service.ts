import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DatabaseService } from "../../modules/database/database.service";

export type ManagedRoleKey = "finance_manager" | "acquisition_manager" | "moderator";

type AssignmentRow = {
  id: string;
  user_id: string;
  role_key: ManagedRoleKey | "owner" | "member";
  assigned_at: Date | string;
  revoked_at: Date | string | null;
};

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error &&
    (error as { code?: unknown }).code === "23505";
}

@Injectable()
export class RoleManagementService {
  constructor(private readonly database: DatabaseService) {}

  async assign(
    actorUserId: string,
    targetUserId: string,
    roleKey: ManagedRoleKey,
    reason: string,
  ) {
    try {
      return await this.database.transaction(async (client) => {
        const user = await client.query<{ id: string }>(
          `SELECT id
           FROM users
           WHERE id = $1::uuid
             AND status = 'active'
             AND age_verified_at IS NOT NULL
           FOR UPDATE`,
          [targetUserId],
        );
        if (!user.rowCount) {
          throw new NotFoundException({
            code: "ROLE_TARGET_USER_UNAVAILABLE",
            message: "The target account does not exist, is inactive, or is not eligible.",
          });
        }

        const result = await client.query<AssignmentRow>(
          `INSERT INTO user_role_assignments (
             user_id, role_key, assigned_by_user_id, assignment_reason
           )
           VALUES ($1::uuid, $2, $3::uuid, $4)
           RETURNING id, user_id, role_key, assigned_at, revoked_at`,
          [targetUserId, roleKey, actorUserId, reason.trim()],
        );

        return {
          status: "assigned" as const,
          assignment: result.rows[0],
        };
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({
          code: "ACTIVE_ROLE_ALREADY_ASSIGNED",
          message: "This account already has this active role.",
        });
      }
      throw error;
    }
  }

  async revoke(actorUserId: string, assignmentId: string, reason: string) {
    return this.database.transaction(async (client) => {
      const existing = await client.query<AssignmentRow>(
        `SELECT id, user_id, role_key, assigned_at, revoked_at
         FROM user_role_assignments
         WHERE id = $1::uuid
         FOR UPDATE`,
        [assignmentId],
      );
      const assignment = existing.rows[0];
      if (!assignment) {
        throw new NotFoundException({
          code: "ROLE_ASSIGNMENT_NOT_FOUND",
          message: "The role assignment was not found.",
        });
      }

      if (assignment.role_key === "owner") {
        throw new ConflictException({
          code: "OWNER_ROLE_REQUIRES_SEPARATE_RECOVERY",
          message: "Owner role changes are not available through ordinary role-management APIs.",
        });
      }
      if (assignment.revoked_at) {
        throw new ConflictException({
          code: "ROLE_ASSIGNMENT_ALREADY_REVOKED",
          message: "This role assignment has already been revoked.",
        });
      }

      const result = await client.query<AssignmentRow>(
        `UPDATE user_role_assignments
         SET revoked_at = now(),
             revoked_by_user_id = $2::uuid,
             revocation_reason = $3
         WHERE id = $1::uuid
           AND revoked_at IS NULL
         RETURNING id, user_id, role_key, assigned_at, revoked_at`,
        [assignmentId, actorUserId, reason.trim()],
      );
      if (!result.rowCount) {
        throw new ConflictException({
          code: "ROLE_ASSIGNMENT_ALREADY_REVOKED",
          message: "This role assignment has already been revoked.",
        });
      }

      return {
        status: "revoked" as const,
        assignment: result.rows[0],
      };
    });
  }
}
