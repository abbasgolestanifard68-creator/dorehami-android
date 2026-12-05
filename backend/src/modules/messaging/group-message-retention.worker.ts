import { Injectable, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DatabaseService } from "../database/database.service";

/**
 * Redacts group message content after the approved 24-hour retention window.
 * Direct-message retention is intentionally unaffected.
 */
@Injectable()
export class GroupMessageRetentionWorker implements OnModuleInit, OnModuleDestroy {
  private timer?:NodeJS.Timeout;
  private running=false;

  constructor(
    @Optional() private readonly db?:DatabaseService,
    @Optional() private readonly config?:ConfigService,
  ) {}

  onModuleInit():void {
    if(!this.db?.isConfigured) return;
    const intervalMs=this.config?.get<number>("GROUP_MESSAGE_RETENTION_INTERVAL_MS",60_000) ?? 60_000;
    this.timer=setInterval(()=>{void this.processBatch().catch(()=>undefined);},intervalMs);
    this.timer.unref();
    void this.processBatch().catch(()=>undefined);
  }

  onModuleDestroy():void {
    if(this.timer) clearInterval(this.timer);
  }

  async processBatch():Promise<number> {
    if(this.running || !this.db?.isConfigured) return 0;
    this.running=true;
    try {
      const result=await this.db!.transaction(client=>client.query(
        `WITH expired AS (
          SELECT m.ctid
          FROM chat_messages m
          JOIN conversations cv ON cv.id=m.conversation_id
          WHERE cv.kind='group'
            AND m.created_at<=now()-interval '24 hours'
            AND m.body <> '[expired]'
          ORDER BY m.created_at ASC
          LIMIT 500
          FOR UPDATE OF m SKIP LOCKED
        )
        UPDATE chat_messages m
        SET body='[expired]'
        FROM expired e
        WHERE m.ctid=e.ctid AND m.body <> '[expired]'`,
      ));
      return result.rowCount ?? 0;
    } finally {
      this.running=false;
    }
  }
}
