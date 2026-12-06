export interface AppEnvironment extends Record<string, unknown> {
  NODE_ENV: "development" | "test" | "production";
  PORT: number;
  DATABASE_URL?: string;
  DATABASE_SSL: boolean;
  TRUST_PROXY: boolean;
  TRUST_PROXY_HOPS: number;
  DB_POOL_MAX: number;
  CORS_ORIGINS: string;
  MIN_SUPPORTED_APP_VERSION: string;
  LATEST_APP_VERSION: string;
  ANDROID_STORE_URL: string;
  IOS_STORE_URL: string;
  RATE_LIMIT_STORAGE: "memory" | "redis";
  RATE_LIMIT_KEY_SECRET: string;
  REDIS_URL?: string;
  PAYMENTS_MODE: "disabled" | "sandbox";
  PAYMENT_SANDBOX_WEBHOOK_SECRET?: string;
}

function parseInteger(value: unknown, fallback: number, name: string, min: number, max: number): number {
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) throw new Error(name + " must be an integer between " + min + " and " + max);
  return parsed;
}

function parseBoolean(value: unknown, fallback: boolean, name: string): boolean {
  if (value === undefined || value === null || value === "") return fallback;
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  throw new Error(name + " must be true or false");
}

function assertVersion(value: unknown, name: string): string {
  const version = typeof value === "string" && value.trim() ? value.trim() : "0.1.0";
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(name + " must use semantic version format x.y.z");
  return version;
}

export function validateEnvironment(input: Record<string, unknown>): AppEnvironment {
  const nodeEnv = (input.NODE_ENV ?? "development") as string;
  if (!["development", "test", "production"].includes(nodeEnv)) throw new Error("NODE_ENV must be development, test, or production");
  const databaseUrl = typeof input.DATABASE_URL === "string" && input.DATABASE_URL.trim() ? input.DATABASE_URL.trim() : undefined;
  if (nodeEnv === "production" && !databaseUrl) throw new Error("DATABASE_URL is required in production");
  const rateLimitStorage = (input.RATE_LIMIT_STORAGE ?? (nodeEnv === "production" ? "redis" : "memory")) as string;
  if (rateLimitStorage !== "memory" && rateLimitStorage !== "redis") throw new Error("RATE_LIMIT_STORAGE must be memory or redis");
  const redisUrl = typeof input.REDIS_URL === "string" && input.REDIS_URL.trim() ? input.REDIS_URL.trim() : undefined;
  if (rateLimitStorage === "redis" && !redisUrl) throw new Error("REDIS_URL is required when RATE_LIMIT_STORAGE=redis");
  if (nodeEnv === "production" && rateLimitStorage !== "redis") throw new Error("Production requires RATE_LIMIT_STORAGE=redis");
  const paymentsMode = (input.PAYMENTS_MODE ?? "disabled") as string;
  if (paymentsMode !== "disabled" && paymentsMode !== "sandbox") {
    throw new Error("PAYMENTS_MODE must be disabled or sandbox");
  }
  if (nodeEnv === "production" && paymentsMode !== "disabled") {
    throw new Error("Production payments remain disabled until a real provider integration is separately reviewed");
  }
  const sandboxWebhookSecret =
    typeof input.PAYMENT_SANDBOX_WEBHOOK_SECRET === "string" && input.PAYMENT_SANDBOX_WEBHOOK_SECRET.trim()
      ? input.PAYMENT_SANDBOX_WEBHOOK_SECRET.trim()
      : undefined;
  if (paymentsMode === "sandbox" && (!sandboxWebhookSecret || sandboxWebhookSecret.length < 32)) {
    throw new Error("PAYMENT_SANDBOX_WEBHOOK_SECRET must contain at least 32 characters when PAYMENTS_MODE=sandbox");
  }

  const configuredRateLimitSecret = typeof input.RATE_LIMIT_KEY_SECRET === "string" && input.RATE_LIMIT_KEY_SECRET.trim()
    ? input.RATE_LIMIT_KEY_SECRET.trim()
    : undefined;
  const rateLimitKeySecret = configuredRateLimitSecret ?? (nodeEnv === "production" ? undefined : "local-only-rate-limit-key-secret-do-not-use-in-production");
  if (!rateLimitKeySecret || rateLimitKeySecret.length < 32) throw new Error("RATE_LIMIT_KEY_SECRET must contain at least 32 characters");
  const minimumVersion = assertVersion(input.MIN_SUPPORTED_APP_VERSION, "MIN_SUPPORTED_APP_VERSION");
  const latestVersion = assertVersion(input.LATEST_APP_VERSION, "LATEST_APP_VERSION");
  const minimumParts = minimumVersion.split(".").map(Number);
  const latestParts = latestVersion.split(".").map(Number);
  const versionOrder = minimumParts.findIndex((part, index) => part !== latestParts[index]);
  if (versionOrder !== -1 && minimumParts[versionOrder] > latestParts[versionOrder]) {
    throw new Error("MIN_SUPPORTED_APP_VERSION cannot be greater than LATEST_APP_VERSION");
  }

  return {
    ...input,
    NODE_ENV: nodeEnv as AppEnvironment["NODE_ENV"],
    PORT: parseInteger(input.PORT, 3000, "PORT", 1, 65535),
    DATABASE_URL: databaseUrl,
    DATABASE_SSL: parseBoolean(input.DATABASE_SSL, nodeEnv === "production", "DATABASE_SSL"),
    TRUST_PROXY: parseBoolean(input.TRUST_PROXY, false, "TRUST_PROXY"),
    TRUST_PROXY_HOPS: parseInteger(input.TRUST_PROXY_HOPS, input.TRUST_PROXY === true || input.TRUST_PROXY === "true" ? 1 : 0, "TRUST_PROXY_HOPS", 0, 5),
    DB_POOL_MAX: parseInteger(input.DB_POOL_MAX, 10, "DB_POOL_MAX", 1, 50),
    CORS_ORIGINS: typeof input.CORS_ORIGINS === "string" ? input.CORS_ORIGINS : "",
    MIN_SUPPORTED_APP_VERSION: minimumVersion,
    LATEST_APP_VERSION: latestVersion,
    ANDROID_STORE_URL: typeof input.ANDROID_STORE_URL === "string" ? input.ANDROID_STORE_URL : "",
    IOS_STORE_URL: typeof input.IOS_STORE_URL === "string" ? input.IOS_STORE_URL : "",
    RATE_LIMIT_STORAGE: rateLimitStorage as AppEnvironment["RATE_LIMIT_STORAGE"],
    RATE_LIMIT_KEY_SECRET: rateLimitKeySecret,
    REDIS_URL: redisUrl,
    PAYMENTS_MODE: paymentsMode as AppEnvironment["PAYMENTS_MODE"],
    PAYMENT_SANDBOX_WEBHOOK_SECRET: sandboxWebhookSecret,
  };
}
