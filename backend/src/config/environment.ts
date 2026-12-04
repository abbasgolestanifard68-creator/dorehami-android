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
  REDIS_URL?: string;
  OBJECT_STORAGE_ENDPOINT?: string;
  OBJECT_STORAGE_BUCKET?: string;
  OBJECT_STORAGE_REGION?: string;
  OBJECT_STORAGE_ACCESS_KEY?: string;
  OBJECT_STORAGE_SECRET_KEY?: string;
  OBJECT_STORAGE_SESSION_TOKEN?: string;
  CLAMAV_HOST?: string;
  CLAMAV_PORT: number;
  EVIDENCE_SCAN_INTERVAL_MS: number;\n  CHAT_MEDIA_CLEANUP_INTERVAL_MS: number;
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
  const storageKeys=["OBJECT_STORAGE_ENDPOINT","OBJECT_STORAGE_BUCKET","OBJECT_STORAGE_ACCESS_KEY","OBJECT_STORAGE_SECRET_KEY"];
  const storageValues=storageKeys.map(key=>typeof input[key]==="string"?(input[key] as string).trim():"");
  const storageConfigured=storageValues.some(Boolean);
  if(storageConfigured && storageValues.some(value=>!value)) throw new Error("OBJECT_STORAGE_ENDPOINT, OBJECT_STORAGE_BUCKET, OBJECT_STORAGE_ACCESS_KEY and OBJECT_STORAGE_SECRET_KEY must be configured together");
  let storageEndpoint:string|undefined;
  if(storageConfigured){
    let parsed:URL;
    try{parsed=new URL(storageValues[0]);}catch{throw new Error("OBJECT_STORAGE_ENDPOINT must be a valid URL");}
    if(!["https:","http:"].includes(parsed.protocol)||parsed.username||parsed.password||parsed.search||parsed.hash) throw new Error("OBJECT_STORAGE_ENDPOINT must be an HTTP(S) URL without credentials, query, or fragment");
    if(nodeEnv==="production"&&parsed.protocol!=="https:") throw new Error("Production object storage requires HTTPS");
    if(!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/i.test(storageValues[1])) throw new Error("OBJECT_STORAGE_BUCKET is invalid");
    storageEndpoint=parsed.toString().replace(/\/$/,"");
  }
  const clamavHost=typeof input.CLAMAV_HOST==="string"&&input.CLAMAV_HOST.trim()?input.CLAMAV_HOST.trim():undefined;
  if(clamavHost&&!/^[a-zA-Z0-9.-]{1,253}$/.test(clamavHost)) throw new Error("CLAMAV_HOST must be an internal hostname or IPv4 address without a scheme");
  if(storageConfigured&&nodeEnv==="production"&&!clamavHost) throw new Error("CLAMAV_HOST is required when private evidence storage is enabled in production");
  const clamavPort=parseInteger(input.CLAMAV_PORT,3310,"CLAMAV_PORT",1,65535);
  const evidenceScanInterval=parseInteger(input.EVIDENCE_SCAN_INTERVAL_MS,10_000,"EVIDENCE_SCAN_INTERVAL_MS",5_000,300_000);\n  const chatMediaCleanupInterval=parseInteger(input.CHAT_MEDIA_CLEANUP_INTERVAL_MS,30_000,"CHAT_MEDIA_CLEANUP_INTERVAL_MS",5_000,300_000);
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
    REDIS_URL: redisUrl,
    OBJECT_STORAGE_ENDPOINT: storageEndpoint,
    OBJECT_STORAGE_BUCKET: storageConfigured?storageValues[1]:undefined,
    OBJECT_STORAGE_REGION: typeof input.OBJECT_STORAGE_REGION==="string"&&input.OBJECT_STORAGE_REGION.trim()?input.OBJECT_STORAGE_REGION.trim():"us-east-1",
    OBJECT_STORAGE_ACCESS_KEY: storageConfigured?storageValues[2]:undefined,
    OBJECT_STORAGE_SECRET_KEY: storageConfigured?storageValues[3]:undefined,
    OBJECT_STORAGE_SESSION_TOKEN: typeof input.OBJECT_STORAGE_SESSION_TOKEN==="string"?input.OBJECT_STORAGE_SESSION_TOKEN:undefined,
    CLAMAV_HOST: clamavHost,
    CLAMAV_PORT: clamavPort,
    EVIDENCE_SCAN_INTERVAL_MS: evidenceScanInterval,\n    CHAT_MEDIA_CLEANUP_INTERVAL_MS: chatMediaCleanupInterval,
  };
}
