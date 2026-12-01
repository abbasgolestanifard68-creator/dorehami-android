export interface AuthConfig {
  databaseUrl: string;
  otpHashSecret: string;
  port: number;
}

function integerSetting(
  env: NodeJS.ProcessEnv,
  key: string,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const raw = env[key];
  const value = raw === undefined || raw === "" ? fallback : Number(raw);
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${key} must be an integer between ${minimum} and ${maximum}`);
  }
  return value;
}

export function validateAuthConfig(env: NodeJS.ProcessEnv): AuthConfig {
  const databaseUrl = env.DATABASE_URL ?? "";
  if (!/^postgres(?:ql)?:\/\//i.test(databaseUrl)) {
    throw new Error("DATABASE_URL must be a PostgreSQL connection URL");
  }

  const otpHashSecret = env.OTP_HASH_SECRET ?? "";
  if (otpHashSecret.length < 32) {
    throw new Error("OTP_HASH_SECRET must contain at least 32 characters");
  }

  const port = integerSetting(env, "PORT", 3100, 1, 65535);
  integerSetting(env, "OTP_TTL_SECONDS", 300, 60, 600);
  integerSetting(env, "OTP_RESEND_COOLDOWN_SECONDS", 60, 30, 300);
  integerSetting(env, "OTP_MAX_ATTEMPTS", 5, 3, 10);
  integerSetting(env, "OTP_RATE_LIMIT_WINDOW_SECONDS", 900, 60, 3600);
  integerSetting(env, "OTP_MAX_PHONE_REQUESTS", 5, 1, 10);
  integerSetting(env, "OTP_MAX_IP_REQUESTS", 20, 1, 100);
  integerSetting(env, "OTP_MAX_VERIFY_PHONE_REQUESTS", 10, 1, 30);
  integerSetting(env, "OTP_MAX_VERIFY_IP_REQUESTS", 60, 1, 300);

  return { databaseUrl, otpHashSecret, port };
}
