import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const required = ["DATABASE_URL", "OTP_HASH_SECRET"];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }
  if ((process.env.OTP_HASH_SECRET ?? "").length < 32) {
    throw new Error("OTP_HASH_SECRET must contain at least 32 characters");
  }

  const app = await NestFactory.create(AppModule, { logger: ["error", "warn", "log"] });
  app.enableShutdownHooks();
  const port = Number(process.env.PORT ?? 3100);
  await app.listen(port, "0.0.0.0");
}

void bootstrap();
