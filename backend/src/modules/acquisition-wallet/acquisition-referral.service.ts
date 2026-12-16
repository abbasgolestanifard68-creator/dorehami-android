import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService } from "../database/database.service";

@Injectable()
export class AcquisitionReferralService {
  constructor(
    private readonly database: DatabaseService,
    private readonly authorization: AuthorizationService,
  ) {}

  async createLink(actorUserId: string, managerUserId: string, label?: string) {
    if (!(await this.authorization.hasRole(managerUserId, "acquisition_manager"))) {
      throw new ConflictException({ code: "ACQUISITION_MANAGER_ROLE_REQUIRED", message: "The selected account is not an active acquisition manager." });
    }
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const code = randomBytes(8).toString("base64url");
      try {
        return await this.database.transaction(async (client) => {
          const inserted = await client.query(
            \`INSERT INTO acquisition_links(manager_user_id, code, label, created_by_user_id)
             VALUES ($1, $2, $3, $4)
             RETURNING id, manager_user_id, code, label, status, created_at\`,
            [managerUserId, code, label?.trim().slice(0, 80) || null, actorUserId],
          );
          await client.query(
            \`INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, metadata)
             VALUES ($1, 'acquisition.link.created', 'acquisition_link', $2, $3::jsonb)\`,
            [actorUserId, inserted.rows[0].id, JSON.stringify({ managerUserId, code })],
          );
          return inserted.rows[0];
        });
      } catch (error) {
        if (!(typeof error === "object" && error !== null && "code" in error && error.code === "23505")) throw error;
      }
    }
    throw new ConflictException({ code: "ACQUISITION_LINK_CODE_COLLISION", message: "A unique acquisition link could not be generated." });
  }

  async listMyLinks(managerUserId: string) {
    const result = await this.database.transaction((client) =>
      client.query(
        \`SELECT id, code, label, status, created_at
         FROM acquisition_links
         WHERE manager_user_id = $1
         ORDER BY created_at DESC\`,
        [managerUserId],
      ),
    );
    return result.rows;
  }

  async attributeSelf(userId: string, code: string) {
    const normalized = code.trim();
    const result = await this.database.transaction(async (client) => {
      const linkResult = await client.query(
        \`SELECT id, manager_user_id
         FROM acquisition_links
         WHERE code = $1 AND status = 'active'
         FOR SHARE\`,
        [normalized],
      );
      const link = linkResult.rows[0] as { id: string; manager_user_id: string } | undefined;
      if (!link || link.manager_user_id === userId) {
        throw new NotFoundException({ code: "ACQUISITION_LINK_UNAVAILABLE", message: "This acquisition link is not available." });
      }
      const inserted = await client.query(
        \`INSERT INTO referral_attributions
           (referred_user_id, acquisition_link_id, manager_user_id, attribution_source)
         VALUES ($1, $2, $3, 'signup')
         ON CONFLICT (referred_user_id) DO NOTHING
         RETURNING id, acquisition_link_id, manager_user_id, attributed_at\`,
        [userId, link.id, link.manager_user_id],
      );
      if (!inserted.rows[0]) {
        const existing = await client.query(
          "SELECT acquisition_link_id, manager_user_id, attributed_at FROM referral_attributions WHERE referred_user_id = $1",
          [userId],
        );
        const prior = existing.rows[0] as { acquisition_link_id: string; manager_user_id: string; attributed_at: Date } | undefined;
        if (prior?.acquisition_link_id === link.id) {
          return { attributed: true, duplicate: true, attributedAt: prior.attributed_at };
        }
        throw new ConflictException({ code: "REFERRAL_ATTRIBUTION_LOCKED", message: "Referral attribution has already been recorded and cannot be changed." });
      }
      await client.query(
        \`INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, metadata)
         VALUES ($1, 'acquisition.referral.attributed', 'user', $2, $3::jsonb)\`,
        [userId, userId, JSON.stringify({ acquisitionLinkId: link.id, managerUserId: link.manager_user_id })],
      );
      return { attributed: true, duplicate: false, attributedAt: inserted.rows[0].attributed_at };
    });
    return result;
  }
}
