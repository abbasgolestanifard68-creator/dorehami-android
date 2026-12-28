import { BadRequestException, ForbiddenException, Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, timingSafeEqual } from "node:crypto";
import { DatabaseService } from "../database/database.service";

type FeedCursor = { viewerId: string; snapshotAt: string; hasUnread: boolean; publishedAt: string; ownerId: string };
type StoryFeedRow = {
  id: string;
  owner_id: string;
  owner_display_name: string;
  media_type: "image/jpeg" | "image/png" | "image/webp";
  published_at: Date;
  expires_at: Date;
  viewed_by_me: boolean;
  has_unread: boolean;
  latest_published_at: Date;
  snapshot_at: Date;
};

@Injectable()
export class StoriesService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(ConfigService) config: ConfigService,
  ) {
    this.cursorSecret = config.getOrThrow<string>("RATE_LIMIT_KEY_SECRET");
  }

  private readonly cursorSecret: string;

  private sign(value: string): string {
    return createHmac("sha256", this.cursorSecret)
      .update("dorehami:stories:feed-cursor:v1:")
      .update(value)
      .digest("base64url");
  }

  private encodeCursor(cursor: FeedCursor): string {
    const payload = Buffer.from(JSON.stringify(cursor)).toString("base64url");
    return payload + "." + this.sign(payload);
  }

  private decodeCursor(token: string | undefined, expectedViewerId: string): FeedCursor | null {
    if (!token) return null;
    const [payload, signature, extra] = token.split(".");
    if (!payload || !signature || extra !== undefined) {
      throw new BadRequestException({ code: "INVALID_CURSOR" });
    }
    const expected = Buffer.from(this.sign(payload));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      throw new BadRequestException({ code: "INVALID_CURSOR" });
    }
    try {
      const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<FeedCursor>;
      const validDate = (value: unknown) => typeof value === "string" && !Number.isNaN(Date.parse(value));
      const validUuid = (value: unknown) => typeof value === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
      if (typeof parsed.viewerId !== "string" || parsed.viewerId !== expectedViewerId ||
          !validDate(parsed.snapshotAt) || !validDate(parsed.publishedAt) ||
          !validUuid(parsed.ownerId) || typeof parsed.hasUnread !== "boolean") {
        throw new Error("invalid");
      }
      return {
        viewerId: parsed.viewerId!,
        snapshotAt: new Date(parsed.snapshotAt!).toISOString(),
        hasUnread: parsed.hasUnread,
        publishedAt: new Date(parsed.publishedAt!).toISOString(),
        ownerId: parsed.ownerId!,
      };
    } catch {
      throw new BadRequestException({ code: "INVALID_CURSOR" });
    }
  }

  async getFeed(viewerId: string, rawCursor?: string, requestedLimit = 20) {
    const limit = Number.isInteger(requestedLimit) ? Math.min(100, Math.max(1, requestedLimit)) : 20;
    const cursor = this.decodeCursor(rawCursor, viewerId);
    const result = await this.db.transaction(async (client) => {
      const eligibleViewer = await client.query<{ id: string }>(
        "SELECT id FROM users WHERE id = $1 AND status = 'active' AND age_verified_at IS NOT NULL FOR SHARE",
        [viewerId],
      );
      if (eligibleViewer.rows.length === 0) {
        throw new ForbiddenException({ code: "ACCOUNT_NOT_ELIGIBLE" });
      }
      return client.query<StoryFeedRow>(
      `WITH feed_snapshot AS (
         SELECT COALESCE($2::timestamptz, now()) AS snapshot_at
       ),
       eligible_stories AS (
         SELECT s.id, owner.id AS owner_id,
           COALESCE(NULLIF(BTRIM(CONCAT_WS(' ', owner.first_name, owner.last_name)), ''), owner.username, 'کاربر دورهمی') AS owner_display_name,
           s.media_type, s.published_at, s.expires_at,
           (sv.viewer_user_id IS NOT NULL) AS viewed_by_me
         FROM stories s
         JOIN users owner ON owner.id = s.owner_user_id
           AND owner.status = 'active' AND owner.age_verified_at IS NOT NULL
         JOIN users viewer ON viewer.id = $1
           AND viewer.status = 'active' AND viewer.age_verified_at IS NOT NULL
         CROSS JOIN feed_snapshot fs
         LEFT JOIN story_views sv ON sv.story_id = s.id AND sv.viewer_user_id = viewer.id AND sv.viewed_at <= fs.snapshot_at AND sv.viewed_at <= fs.snapshot_at
         WHERE s.status = 'published'
           AND s.expires_at > now()
           AND s.published_at <= fs.snapshot_at
           AND EXISTS (
             SELECT 1 FROM friendship_requests fr
             WHERE fr.status = 'accepted'
               AND (
                 (fr.requester_user_id = viewer.id AND fr.addressee_user_id = owner.id)
                 OR (fr.addressee_user_id = viewer.id AND fr.requester_user_id = owner.id)
               )
           )
           AND NOT EXISTS (
             SELECT 1 FROM user_blocks b
             WHERE (b.blocker_user_id = viewer.id AND b.blocked_user_id = owner.id)
                OR (b.blocker_user_id = owner.id AND b.blocked_user_id = viewer.id)
           )
       ),
       eligible_owners AS (
         SELECT owner_id, owner_display_name, MAX(published_at) AS latest_published_at,
           BOOL_OR(NOT viewed_by_me) AS has_unread
         FROM eligible_stories
         GROUP BY owner_id, owner_display_name
       ),
       ranked_owners AS (
         SELECT owner_id, owner_display_name, latest_published_at, has_unread,
           ROW_NUMBER() OVER (ORDER BY has_unread DESC, latest_published_at DESC, owner_id ASC) AS owner_rank
         FROM eligible_owners
         WHERE $3::boolean IS NULL
            OR has_unread < $3::boolean
            OR (has_unread = $3::boolean AND latest_published_at < $4::timestamptz)
            OR (has_unread = $3::boolean AND latest_published_at = $4::timestamptz AND owner_id > $5::uuid)
       ),
       page_owners AS (
         SELECT * FROM ranked_owners WHERE owner_rank <= $6
       )
       SELECT es.*, po.latest_published_at, po.has_unread, fs.snapshot_at
       FROM eligible_stories es
       JOIN page_owners po ON po.owner_id = es.owner_id
       CROSS JOIN feed_snapshot fs
       ORDER BY po.owner_rank ASC, es.published_at ASC, es.id ASC`,
      [viewerId, cursor?.snapshotAt ?? null, cursor?.hasUnread ?? null, cursor?.publishedAt ?? null, cursor?.ownerId ?? null, limit + 1],
      );
    });

    const groups = new Map<string, {
      ownerId: string;
      ownerDisplayName: string;
      latestPublishedAt: Date;
      snapshotAt: Date;
      hasUnread: boolean;
      stories: Array<{
        id: string;
        mediaType: string;
        publishedAtMs: number;
        expiresAtMs: number;
        viewedByMe: boolean;
      }>;
    }>();

    for (const row of result.rows) {
      let group = groups.get(row.owner_id);
      if (!group) {
        group = {
          ownerId: row.owner_id,
          ownerDisplayName: row.owner_display_name,
          latestPublishedAt: row.latest_published_at,
          snapshotAt: row.snapshot_at,
          hasUnread: row.has_unread,
          stories: [],
        };
        groups.set(row.owner_id, group);
      }
      group.stories.push({
        id: row.id,
        mediaType: row.media_type,
        publishedAtMs: new Date(row.published_at).getTime(),
        expiresAtMs: new Date(row.expires_at).getTime(),
        viewedByMe: row.viewed_by_me,
      });
    }

    const allGroups = [...groups.values()];
    const hasMore = allGroups.length > limit;
    const page = allGroups.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map(({ ownerId, ownerDisplayName, stories }) => ({ ownerId, ownerDisplayName, stories })),
      nextCursor: hasMore && last
        ? this.encodeCursor({
            viewerId,
          snapshotAt: new Date(last.snapshotAt).toISOString(),
            hasUnread: last.hasUnread,
            publishedAt: new Date(last.latestPublishedAt).toISOString(),
            ownerId: last.ownerId,
          })
        : null,
    };
  }
}
