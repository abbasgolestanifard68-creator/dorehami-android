import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { DatabaseService } from "../database/database.service";
import type { CreateAcquisitionLinkDto } from "./dto/acquisition-link.dto";

@Injectable()
export class AcquisitionLinkService {
  constructor(private readonly database: DatabaseService) {}

  async create(actorUserId: string, input: CreateAcquisitionLinkDto) {
    try {
      return await this.database.transaction(async (client) => {
        const manager = await client.query(
          `SELECT u.id FROM users u
           JOIN user_role_assignments ura ON ura.user_id = u.id
           WHERE u.id = $1::uuid AND u.status = 'active'
             AND ura.role_key = 'acquisition_manager' AND ura.revoked_at IS NULL
           FOR SHARE OF u, ura`,
          [input.managerUserId],
        );
        if (!manager.rowCount) {
          throw new BadRequestException({
            code: "ACQUISITION_MANAGER_ROLE_REQUIRED",
            message: "The selected account must be active and have an active acquisition-manager role.",
          });
        }
        const inserted = await client.query(
          `INSERT INTO acquisition_links (manager_user_id, code, title, created_by_user_id)
           VALUES ($1::uuid, $2, $3, $4::uuid)
           RETURNING id, manager_user_id AS "managerUserId", code, title,
                     created_at AS "createdAt", disabled_at AS "disabledAt"`,
          [input.managerUserId, input.code, input.title?.trim() || null, actorUserId],
        );
        const link = inserted.rows[0];
        await client.query(
          `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata)
           VALUES ($1::uuid, 'growth.acquisition_link.created', 'acquisition_link', $2,
                   jsonb_build_object('managerUserId', $3::text, 'code', $4))`,
          [actorUserId, link.id, input.managerUserId, input.code],
        );
        return { ...link, shareUri: "dorehami://join?ref=" + link.code };
      });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error &&
          (error as { code?: unknown }).code === "23505") {
        const constraint = "constraint" in error ? String(error.constraint) : "";
        if (constraint === "uq_acquisition_links_one_active_per_manager") {
          throw new ConflictException({ code: "ACQUISITION_MANAGER_ALREADY_HAS_ACTIVE_LINK", message: "This acquisition manager already has an active dedicated link." });
        }
        throw new ConflictException({ code: "ACQUISITION_LINK_CODE_ALREADY_EXISTS", message: "This acquisition link code is already in use." });
      }
      throw error;
    }
  }

  async list() {
    return this.database.transaction(async (client) => {
      const result = await client.query(
        `SELECT al.id, al.manager_user_id AS "managerUserId",
                COALESCE(NULLIF(BTRIM(u.first_name || ' ' || u.last_name), ''), u.username) AS "managerLabel",
                al.code, ('dorehami://join?ref=' || al.code) AS "shareUri",
                al.title, al.created_at AS "createdAt", al.disabled_at AS "disabledAt"
         FROM acquisition_links al JOIN users u ON u.id = al.manager_user_id
         ORDER BY al.created_at DESC, al.id DESC`,
      );
      return { rows: result.rows };
    });
  }

  async disable(actorUserId: string, linkId: string, reason: string) {
    return this.database.transaction(async (client) => {
      const current = await client.query<{ id: string; disabled_at: Date | null }>(
        "SELECT id, disabled_at FROM acquisition_links WHERE id = $1::uuid FOR UPDATE",
        [linkId],
      );
      const link = current.rows[0];
      if (!link) throw new NotFoundException({ code: "ACQUISITION_LINK_NOT_FOUND" });
      if (link.disabled_at) return { status: "already_disabled" as const, id: link.id, disabledAt: link.disabled_at };
      const updated = await client.query(
        `UPDATE acquisition_links SET disabled_at = now()
         WHERE id = $1::uuid RETURNING id, disabled_at AS "disabledAt"`,
        [linkId],
      );
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata)
         VALUES ($1::uuid, 'growth.acquisition_link.disabled', 'acquisition_link', $2, jsonb_build_object('reason', $3))`,
        [actorUserId, linkId, reason],
      );
      return { status: "disabled" as const, ...updated.rows[0] };
    });
  }
}
