export interface Config {
  databaseUrl: string;
  jwtSecret: string;
  port: number;
  minAge: number;
  accessTtlSeconds: number;
  refreshTtlDays: number;
  rateLimitMax: number;
  trustProxy: boolean;
  nodeEnv: string;
}

function num(value: string | undefined, fallback: number): number {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new Error(`Invalid number in environment: ${value}`);
  return n;
}

/** Reads configuration from environment variables. There are no default secrets: a missing or short JWT_SECRET stops the server. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const jwtSecret = env.JWT_SECRET ?? '';
  if (jwtSecret.length < 32) throw new Error('JWT_SECRET must be set and at least 32 characters long');
  const databaseUrl = env.DATABASE_URL ?? '';
  if (!databaseUrl) throw new Error('DATABASE_URL must be set');
  return {
    databaseUrl,
    jwtSecret,
    port: num(env.PORT, 3000),
    minAge: num(env.MIN_AGE, 18),
    accessTtlSeconds: num(env.ACCESS_TTL_SECONDS, 900),
    refreshTtlDays: num(env.REFRESH_TTL_DAYS, 60),
    rateLimitMax: num(env.RATE_LIMIT_MAX, 100),
    trustProxy: env.TRUST_PROXY === 'true',
    nodeEnv: env.NODE_ENV ?? 'development',
  };
}
