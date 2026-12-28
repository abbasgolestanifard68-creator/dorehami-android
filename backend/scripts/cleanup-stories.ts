import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../src/app.module";
import { StoriesExpiryWorker } from "../src/modules/stories/stories-expiry.worker";

function batchSize(): number {
  const value = Number(process.env.STORIES_EXPIRY_BATCH_SIZE ?? 50);
  if (!Number.isInteger(value) || value < 1 || value > 200) {
    throw new Error("STORIES_EXPIRY_BATCH_SIZE must be an integer between 1 and 200.");
  }
  return value;
}

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ["error", "warn"] });
  try {
    const result = await app.get(StoriesExpiryWorker).runBatch(batchSize());
    process.stdout.write(JSON.stringify(result) + "\n");
    if (result.failed > 0) process.exitCode = 2;
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  process.stderr.write((error instanceof Error ? error.message : "Stories expiry worker failed") + "\n");
  process.exitCode = 1;
});
