import { Injectable, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { Pool } from 'pg';

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool: Pool | null;

  constructor() {
    const connectionString = process.env.DATABASE_URL;
    this.pool = connectionString
      ? new Pool({
          connectionString,
          max: Number(process.env.DB_POOL_MAX ?? 10),
          connectionTimeoutMillis: 3000,
          idleTimeoutMillis: 30000,
          ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
        })
      : null;
  }

  get isConfigured(): boolean {
    return this.pool !== null;
  }

  async checkReadiness(): Promise<{ database: 'ok' }> {
    if (!this.pool) {
      throw new ServiceUnavailableException({
        status: 'not_ready',
        reason: 'database_not_configured',
      });
    }

    try {
      await this.pool.query('SELECT 1');
      return { database: 'ok' };
    } catch {
      throw new ServiceUnavailableException({
        status: 'not_ready',
        reason: 'database_unavailable',
      });
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool?.end();
  }
}
