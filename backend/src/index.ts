import { buildApp } from './app';
import { loadConfig } from './config';
import { createPool, migrate } from './db';

async function main(): Promise<void> {
  const cfg = loadConfig();
  const pool = createPool(cfg.databaseUrl);
  await migrate(pool);
  const app = await buildApp(cfg, pool);
  await app.listen({ port: cfg.port, host: '0.0.0.0' });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
