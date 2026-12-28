import { URL } from "node:url";
import { Inject, Injectable, OnModuleDestroy, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Pool, PoolClient } from "pg";

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool: Pool | null;

  constructor(@Inject(ConfigService) config: ConfigService) {
    const rawConnectionString = config.get<string>("DATABASE_URL");
    const databaseSsl = config.get<boolean>("DATABASE_SSL", false);
    const tlsHost = config.get<string>("DATABASE_TLS_HOST");
    const connectionString = rawConnectionString ? resolveDatabaseConnectionString(rawConnectionString, databaseSsl, tlsHost) : undefined;
    this.pool = connectionString ? new Pool({
      connectionString,
      max: config.get<number>("DB_POOL_MAX", 10),
      connectionTimeoutMillis: 3000,
      idleTimeoutMillis: 30000,
      ssl: databaseSsl ? { rejectUnauthorized: true } : undefined,
    }) : null;
  }

  get isConfigured(): boolean {
    return this.pool !== null;
  }

  async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    if (!this.pool) throw new ServiceUnavailableException({ code: "DATABASE_NOT_CONFIGURED", message: "Database is not configured." });
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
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


function resolveDatabaseConnectionString(connectionString: string, useTls: boolean, tlsHost?: string): string {
  if (!useTls || !tlsHost) return connectionString;
  const url = new URL(connectionString);
  url.hostname = tlsHost;
  // node-postgres lets URI sslmode override the explicit ssl object. Keep TLS
  // policy in code so certificate and hostname verification cannot be bypassed.
  url.searchParams.delete("sslmode");
  url.searchParams.delete("sslrootcert");
  return url.toString();
}
