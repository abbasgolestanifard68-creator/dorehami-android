import { BadRequestException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DatabaseService } from "../database/database.service";

type FeedCursor = { publishedAt: string; id: string };
type StoryFeedRow = {
  storyId: string;
  ownerUserId: string;
  username: string;
  publishedAt: string;
  expiresAt: string;
  mediaType: "image/jpeg" | "image/png" | "image/webp";
  viewedByMe: boolean;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class StoriesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly config: ConfigService,
  ) {}

  private decodeCursor(value?: string): FeedCursor | null {
    if (!value) return null;
    try {
      if (value.length > 512 || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("invalid");
      const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Record<string, unknown>;
      if (typeof parsed.publishedAt !== "string" || typeof parsed.id !== "string" || !UUID_PATTERN.test(parsed.id)) {
        throw new Error("invalid");
      }
      const date = new Date(parsed.publishedAt);
      if (!Number.isFinite(date.getTime()) || date.toISOString() !== parsed.publishedAt) throw new Error("invalid");
      return { publishedAt: parsed.publishedAt, id: parsed.id };
    } catch {
      throw new BadRequestException({ code: "INVALID_STORIES_CURSOR" });
    }
  }

  private encodeCursor(cursor: FeedCursor): string {
    return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
  }

  async getFeed(viewerUserId: string, rawCursor?: string, requestedLimit = 20) {
    // Closed by default until the upload, quarantine, and publication gates pass.
    if (this.config.get<string>("STORIES_ENABLED", "false") !== "true") {
      throw new ServiceUnavailableException({ code: "STORIES_NOT_ENABLED" });
    }
    const cursor = this.decodeCursor(rawCursor);
    const limit = Math.max(1, Math.min(50, requestedLimit));
    const result = await this.db.transaction((client) => client.query<StoryFeedRow>(
      `SELECT
         s.id AS "storyId",
         s.owner_user_id AS "ownerUserId",
         u.username AS "username",
         s.published_at AS "publishedAt",
         s.expires_at AS "expiresAt",
         s.media_type AS "mediaType",
         EXISTS (
           SELECT 1 FROM story_views v
           WHERE v.story_id = s.id AND v.viewer_user_id = $1
         ) AS "viewedByMe"
       FROM stories s
       JOIN users u ON u.id = s.owner_user_id
       WHERE s.status = 'published'
         AND s.expires_at > now()
         AND u.status = 'active'
         AND EXISTS (
           SELECT 1 FROM friendship_requests fr
           WHERE fr.status = 'accepted'
             AND (
               (fr.requester_user_id = $1 AND fr.addressee_user_id = s.owner_user_id)
               OR (fr.addressee_user_id = $1 AND fr.requester_user_id = s.owner_user_id)
             )
         )
         AND NOT EXISTS (
           SELECT 1 FROM user_blocks b
           WHERE (b.blocker_user_id = $1 AND b.blocked_user_id = s.owner_user_id)
              OR (b.blocker_user_id = s.owner_user_id AND b.blocked_user_id = $1)
         )
         AND ($2::timestamptz IS NULL OR (s.published_at, s.id) < ($2::timestamptz, $3::uuid))
       ORDER BY s.published_at DESC, s.id DESC
       LIMIT $4`,
      [viewerUserId, cursor?.publishedAt ?? null, cursor?.id ?? null, limit + 1],
    ));

    const hasMore = result.rows.length > limit;
    const page = hasMore ? result.rows.slice(0, limit) : result.rows;
    const groups = new Map<string, {
      owner: { userId: string; username: string };
      stories: Array<{ id: string; publishedAt: string; expiresAt: string; mediaType: string; viewedByMe: boolean }>;
    }>();
    for (const row of page) {
      let group = groups.get(row.ownerUserId);
      if (!group) {
        group = { owner: { userId: row.ownerUserId, username: row.username }, stories: [] };
        groups.set(row.ownerUserId, group);
      }
      group.stories.push({
        id: row.storyId,
        publishedAt: row.publishedAt,
        expiresAt: row.expiresAt,
        mediaType: row.mediaType,
        viewedByMe: row.viewedByMe,
      });
    }

    const last = page[page.length - 1];
    return {
      groups: [...groups.values()],
      nextCursor: hasMore && last
        ? this.encodeCursor({ publishedAt: new Date(last.publishedAt).toISOString(), id: last.storyId })
        : null,
    };
  }
}
