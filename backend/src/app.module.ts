import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { createClient } from "redis";
import { validateEnvironment } from "./config/environment";
import { RedisThrottlerStorage, type RedisEvalClient } from "./common/security/redis-throttler.storage";
import { AuthModule } from "./modules/auth/auth.module";
import { DatabaseModule } from "./modules/database/database.module";
import { HealthModule } from "./modules/health/health.module";
import { AppVersionModule } from "./modules/app-version/app-version.module";
import { SupportSafetyModule } from "./modules/support-safety/support-safety.module";
import { MessagingModule } from "./modules/messaging/messaging.module";
import { FriendsModule } from "./modules/friends/friends.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: async (config: ConfigService) => {
        if (config.get<string>("RATE_LIMIT_STORAGE", "memory") === "redis") {
          const client = createClient({ url: config.getOrThrow<string>("REDIS_URL") });
          client.on("error", () => undefined);
          await client.connect();
          return {
            throttlers: [{ name: "default", ttl: 60_000, limit: 100 }],
            storage: new RedisThrottlerStorage(client as unknown as RedisEvalClient, config.get<string>("NODE_ENV", "development")),
          };
        }
        return { throttlers: [{ name: "default", ttl: 60_000, limit: 100 }] };
      },
    }),
    DatabaseModule,
    HealthModule,
    AuthModule,
    AppVersionModule,
    SupportSafetyModule,
    MessagingModule,
    FriendsModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
