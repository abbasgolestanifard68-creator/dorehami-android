import { Injectable, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DatabaseService } from "../database/database.service";
import { ReportEvidenceStorageService } from "../support-safety/report-evidence-storage.service";

@Injectable()
export class ChatAttachmentExpiryWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly storage: ReportEvidenceStorageService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  onModuleInit(): void {
    if (!this.config || !this.config.get<string>("OBJECT_STORAGE_ENDPOINT") || !this.db.isConfigured) return;
    const intervalMs = this.config.get<number>("CHAT_MEDIA_CLEANUP_INTERVAL_MS", 30_000)!;
    this.timer = setInterval(() => { void this.processNext().catch(() => undefined); }, intervalMs);
    this.timer.unref();
    void this.processNext().catch(() => undefined);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async processNext(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const claimed = await this.db.transaction(async client => {
        const result = await client.query(
          "SELECT id,storage_key,object_version_id FROM chat_attachments WHERE expires_at IS NOT NULL AND expires_at<=now() AND expired_at IS NULL AND next_delete_at<=now() AND (deletion_started_at IS NULL OR deletion_started_at<now()-interval '10 minutes') ORDER BY expires_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED",
        );
        if (!result.rowCount) return null;
        const row = result.rows[0];
        await client.query("UPDATE chat_attachments SET deletion_started_at=now() WHERE id=$1", [row.id]);
        return row as {id:string;storage_key:string;object_version_id:string|null};
      });
      if (!claimed) return;

      try {
        if (!claimed.object_version_id || claimed.object_version_id === "null") {
          throw new Error("Pinned object version is missing; refusing an unsafe unversioned delete");
        }
        await this.storage.deleteObjectVersion(claimed.storage_key, claimed.object_version_id);
        await this.db.transaction(client => client.query(
          "UPDATE chat_attachments SET expired_at=now(),deletion_started_at=NULL,last_delete_error=NULL WHERE id=$1 AND expired_at IS NULL",
          [claimed.id],
        ));
      } catch (error) {
        const message = (error instanceof Error ? error.message : "Chat attachment deletion failed").slice(0, 450);
        await this.db.transaction(client => client.query(
          "UPDATE chat_attachments SET deletion_attempts=deletion_attempts+1,deletion_started_at=NULL,next_delete_at=now()+LEAST(interval '6 hours',interval '1 minute' * power(2,LEAST(deletion_attempts,8))),last_delete_error=$2 WHERE id=$1 AND expired_at IS NULL",
          [claimed.id, message],
        ));
      }
    } finally {
      this.running = false;
    }
  }
}
