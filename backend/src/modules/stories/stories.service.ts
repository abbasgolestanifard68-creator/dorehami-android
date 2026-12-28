import { BadRequestException, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, timingSafeEqual } from "node:crypto";
import { DatabaseService } from "../database/database.service";

type FeedCursor = { publishedAt: string; id: string };
type StoryFeedRow = {
  id: string; owner_id: string; owner_display_name: string;
  media_type: "image/jpeg" | "image/png" | "image/webp";
  published_at: Date; expires_at: Date; viewed_by_me: boolean;
};

@Injectable()
export class StoriesService {
  private readonly cursorSecret: string;
  private readonly pageSize = 30;
  constructor(private readonly db: DatabaseService, config: ConfigService) {
    this.cursorSecret = config.getOrThrow<string>("RATE_LIMIT_KEY_SECRET");
  }

  private sign(value: string): string {
    return createHmac("sha256", this.cursorSecret).update(value).digest("base64url");
  }
  private encodeCursor(cursor: FeedCursor): string {
    const payload = Buffer.from(JSON.stringify(cursor)).toString("base64url");
    return payload + "." + this.sign(payload);
  }
  private decodeCursor(token?: string): FeedCursor | null {
    if (!token) return null;
    const [payload, signature, extra] = token.split(".");
    if (!payload || !signature || extra !== undefined) throw new BadRequestException({ code: "INVALID_STORY_CURSOR" });
    const expected = Buffer.from(this.sign(payload));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw new BadRequestException({ code: "INVALID_STORY_CURSOR" });
    try {
      const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<FeedCursor>;
      if (typeof parsed.publishedAt !== "string" || Number.isNaN(Date.parse(parsed.publishedAt)) ||
          typeof parsed.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(parsed.id)) throw new Error("invalid");
      return { publishedAt: new Date(parsed.publishedAt).toISOString(), id: parsed.id };
    } catch { throw new BadRequestException({ code: "INVALID_STORY_CURSOR" }); }
  }

  async getFeed(viewerId: string, rawCursor?: string) {
    const cursor = this.decodeCursor(rawCursor);
    const result = await this.db.transaction((client) => client.query<StoryFeedRow>(
      `SELECT s.id, owner.id AS owner_id,
         COALESCE(NULLIF(BTRIM(CONCAT_WS(' ', owner.first_name, owner.last_name)), ''), owner.username, 'کاربر دورهمی') AS owner_display_name,
         s.media_type, s.published_at, s.expires_at,
         (sv.viewer_user_id IS NOT NULL) AS viewed_by_me
       FROM stories s
       JOIN users owner ON owner.id = s.owner_user_id AND owner.status = 'active' AND owner.age_verified_at IS NOT NULL
       JOIN users viewer ON viewer.id = $1 AND viewer.status = 'active' AND viewer.age_verified_at IS NOT NULL
       LEFT JOIN story_views sv ON sv.story_id = s.id AND sv.viewer_user_id = viewer.id
       WHERE s.status = 'published' AND s.expires_at > now()
         AND (s.published_at, s.id) < (COALESCE($2::timestamptz, 'infinity'::timestamptz), COALESCE($3::uuid, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
         AND EXISTS (
           SELECT 1 FROM friendship_requests fr WHERE fr.status = 'accepted'
             AND ((fr.requester_user_id = viewer.id AND fr.addressee_user_id = owner.id)
               OR (fr.addressee_user_id = viewer.id AND fr.requester_user_id = owner.id))
         )
         AND NOT EXISTS (
           SELECT 1 FROM user_blocks b
           WHERE (b.blocker_user_id = viewer.id AND b.blocked_user_id = owner.id)
              OR (b.blocker_user_id = owner.id AND b.blocked_user_id = viewer.id)
         )
       ORDER BY s.published_at DESC, s.id DESC LIMIT $4`,
      [viewerId, cursor?.publishedAt ?? null, cursor?.id ?? null, this.pageSize + 1],
    ));
    const hasMore = result.rows.length > this.pageSize;
    const page = result.rows.slice(0, this.pageSize);
    const groups = new Map<string, { ownerId: string; ownerDisplayName: string; stories: Array<{ id: string; mediaType: string; publishedAtMs: number; expiresAtMs: number; viewedByMe: boolean }> }>();
    for (const row of page) {
      let group = groups.get(row.owner_id);
      if (!group) {
        group = { ownerId: row.owner_id, ownerDisplayName: row.owner_display_name, stories: [] };
        groups.set(row.owner_id, group);
      }
      group.stories.push({ id: row.id, mediaType: row.media_type, publishedAtMs: new Date(row.published_at).getTime(), expiresAtMs: new Date(row.expires_at).getTime(), viewedByMe: row.viewed_by_me });
    }
    const last = page.at(-1);
    return {
      items: [...groups.values()],
      nextCursor: hasMore && last ? this.encodeCursor({ publishedAt: new Date(last.published_at).toISOString(), id: last.id }) : null,
    };
  }
}
