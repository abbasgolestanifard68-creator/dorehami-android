import { Injectable } from "@nestjs/common";
import { DatabaseService } from "../database/database.service";
import { hasAllRequiredCapabilities } from "./capability-policy";

export type SupportQueueKey = "user_support" | "acquisition_support" | "finance" | "technical";

@Injectable()
export class AuthorizationService {
  constructor(private readonly database: DatabaseService) {}

  /** Resolve capabilities from live server-side assignments on every check; no client claims or stale cache. */
  async getCapabilities(userId: string): Promise<ReadonlySet<string>> {
    const result = await this.database.transaction((client) =>
      client.query<{ capability_key: string }>(
        `SELECT DISTINCT capability.capability_key
         FROM user_role_assignments assignment
         JOIN access_roles role ON role.id = assignment.role_id
         JOIN access_role_capabilities role_capability ON role_capability.role_id = role.id
         JOIN access_capabilities capability ON capability.id = role_capability.capability_id
         WHERE assignment.user_id = $1
           AND assignment.revoked_at IS NULL
           AND (assignment.expires_at IS NULL OR assignment.expires_at > now())`,
        [userId],
      ),
    );
    return new Set(result.rows.map((row) => row.capability_key));
  }

  async hasRole(userId: string, roleKey: string): Promise<boolean> {
    const result = await this.database.transaction((client) =>
      client.query<{ allowed: boolean }>(
        `SELECT EXISTS (
           SELECT 1
           FROM user_role_assignments assignment
           JOIN access_roles role ON role.id = assignment.role_id
           WHERE assignment.user_id = $1
             AND role.role_key = $2
             AND assignment.revoked_at IS NULL
             AND (assignment.expires_at IS NULL OR assignment.expires_at > now())
         ) AS allowed`,
        [userId, roleKey],
      ),
    );
    return result.rows[0]?.allowed === true;
  }

  async hasAllCapabilities(userId: string, required: readonly string[]): Promise<boolean> {
    if (required.length === 0) return true;
    const available = await this.getCapabilities(userId);
    return hasAllRequiredCapabilities(available, required);
  }

  /** A queue role is not enough: staff must also hold a current explicit queue assignment. */
  async hasQueueAssignment(userId: string, queue: SupportQueueKey): Promise<boolean> {
    const result = await this.database.transaction((client) =>
      client.query<{ allowed: boolean }>(
        `SELECT EXISTS (
           SELECT 1
           FROM staff_queue_assignments assignment
           WHERE assignment.staff_user_id = $1
             AND assignment.queue_key = $2
             AND assignment.revoked_at IS NULL
             AND (assignment.expires_at IS NULL OR assignment.expires_at > now())
         ) AS allowed`,
        [userId, queue],
      ),
    );
    return result.rows[0]?.allowed === true;
  }

  async canAccessQueue(
    userId: string,
    queue: SupportQueueKey,
    requiredCapability: string,
  ): Promise<boolean> {
    const capabilities = await this.getCapabilities(userId);
    if (!capabilities.has(requiredCapability)) return false;
    // The owner capability is deliberately seeded only for the owner role.
    if (capabilities.has("access.roles.manage")) return true;
    return this.hasQueueAssignment(userId, queue);
  }
}
