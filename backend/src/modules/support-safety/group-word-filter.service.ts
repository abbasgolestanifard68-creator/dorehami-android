import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { PoolClient } from "pg";
import { DatabaseService } from "../database/database.service";

export function normalizeModerationText(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[\u0640\u064B-\u065F\u0670]/g, "")
    .replace(/[\u200B-\u200F\u2060]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

@Injectable()
export class GroupWordFilterService {
  constructor(private readonly db: DatabaseService) {}

  async assertAllowed(client: PoolClient, message: string): Promise<void> {
    const terms = await client.query<{ normalized_term: string }>(
      "SELECT normalized_term FROM group_chat_blocked_terms WHERE is_active = true",
    );
    if (!terms.rowCount) {
      throw new ServiceUnavailableException({ code: "GROUP_WORD_FILTER_NOT_CONFIGURED" });
    }

    const normalizedMessage = ` ${normalizeModerationText(message)} `;
    const blocked = terms.rows.some((row) =>
      normalizedMessage.includes(` ${row.normalized_term} `),
    );
    if (blocked) {
      throw new BadRequestException({ code: "GROUP_MESSAGE_CONTAINS_BLOCKED_TERM" });
    }
  }

  async listTerms(staffId: string) {
    await this.requireModerator(staffId);
    const result = await this.db.transaction((client) =>
      client.query(
        `SELECT id, term, is_active, created_by, updated_by, created_at, updated_at
         FROM group_chat_blocked_terms
         ORDER BY is_active DESC, term ASC`,
      ),
    );
    return { terms: result.rows };
  }

  async addTerm(staffId: string, term: string) {
    await this.requireModerator(staffId);
    const normalized = normalizeModerationText(term);
    if (normalized.length < 2 || normalized.length > 160) {
      throw new BadRequestException({ code: "INVALID_BLOCKED_TERM" });
    }
    try {
      const result = await this.db.transaction((client) =>
        client.query(
          `INSERT INTO group_chat_blocked_terms (term, normalized_term, created_by)
           VALUES ($1, $2, $3)
           RETURNING id, term, is_active, created_at`,
          [term.trim(), normalized, staffId],
        ),
      );
      return result.rows[0];
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
        throw new ConflictException({ code: "BLOCKED_TERM_ALREADY_EXISTS" });
      }
      throw error;
    }
  }

  async deactivateTerm(staffId: string, termId: string) {
    await this.requireModerator(staffId);
    const result = await this.db.transaction((client) =>
      client.query(
        `UPDATE group_chat_blocked_terms
         SET is_active = false, updated_at = now(), updated_by = $2
         WHERE id = $1 AND is_active = true
         RETURNING id, term, is_active, created_by, updated_by, updated_at`,
        [termId, staffId],
      ),
    );
    if (!result.rowCount) throw new NotFoundException({ code: "BLOCKED_TERM_NOT_FOUND" });
    return result.rows[0];
  }

  private async requireModerator(staffId: string): Promise<void> {
    const result = await this.db.transaction((client) =>
      client.query<{ role: string }>(
        "SELECT role FROM support_staff WHERE user_id = $1 AND active = true",
        [staffId],
      ),
    );
    if (!["owner", "moderator"].includes(result.rows[0]?.role ?? "")) {
      throw new ForbiddenException({ code: "STAFF_CAPABILITY_REQUIRED" });
    }
  }
}
