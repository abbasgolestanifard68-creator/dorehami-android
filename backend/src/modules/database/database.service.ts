import { Inject, Injectable, OnModuleDestroy, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool: Pool | null;

  constructor(@Inject(ConfigService) config: ConfigService) {
    const connectionString = config.get<string>("DATABASE_URL");
    this.pool = connectionString ? new Pool({
      connectionString,
      max: config.get<number>("DB_POOL_MAX", 10),
      connectionTimeoutMillis: 3000,
      idleTimeoutMillis: 30000,
      ssl: config.get<boolean>("DATABASE_SSL", false) ? { rejectUnauthorized: true } : undefined,
    }) : null;
  }

  get isConfigured(): boolean {
    return this.pool !== null;
  }

  async checkReadiness(): Promise<{ database: "ok" }> {
    if (!this.pool) throw new ServiceUnavailableException({ code: "DATABASE_NOT_CONFIGURED", message: "Database is not configured." });
    try {
      await this.pool.query("SELECT 1");
      return { database: "ok" };
    } catch {
      throw new ServiceUnavailableException({ code: "DATABASE_UNAVAILABLE", message: "Database is unavailable." });
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool?.end();
  }
}
