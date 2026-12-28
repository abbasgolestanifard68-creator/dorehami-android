import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { createClient } from "redis";
import { validateEnvironment } from "./config/environment";
import { RedisThrottlerStorage, type RedisEvalClient } from "./common/security/redis-throttler.storage";
import { getIdentityRateLimitTracker, hasIdentityRateLimitSubject, getInstallationRateLimitTracker, hasInstallationRateLimitSubject } from "./common/security/identity-rate-limit-tracker";
import { AuthModule } from "./modules/auth/auth.module";
import { DatabaseModule } from "./modules/database/database.module";
import { HealthModule } from "./modules/health/health.module";
import { AppVersionModule } from "./modules/app-version/app-version.module";
import { FriendsModule } from "./modules/friends/friends.module";
import { AuthorizationModule } from "./modules/authorization/authorization.module";
import { SubscriptionsModule } from "./modules/subscriptions/subscriptions.module";
import { SupportModule } from "./modules/support/support.module";
import { MapModule } from "./modules/map/map.module";
import { AcquisitionWalletModule } from "./modules/acquisition-wallet/acquisition-wallet.module";
import { MessagingModule } from "./modules/messaging/messaging.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: async (config: ConfigService) => {
        const keySecret = config.getOrThrow<string>("RATE_LIMIT_KEY_SECRET");
        const throttlers = [
          { name: "default", ttl: 60_000, limit: 100 },
          {
            name: "identity",
            ttl: 60_000,
            limit: 1_000,
            skipIf: (context: import("@nestjs/common").ExecutionContext) =>
              !hasIdentityRateLimitSubject(context.switchToHttp().getRequest()),
            getTracker: (request: Record<string, unknown>) =>
              getIdentityRateLimitTracker(request, keySecret),
          },
          {
            name: "installation",
            ttl: 60_000,
            limit: 1_000,
            skipIf: (context: import("@nestjs/common").ExecutionContext) =>
              !hasInstallationRateLimitSubject(context.switchToHttp().getRequest()),
            getTracker: (request: Record<string, unknown>) =>
              getInstallationRateLimitTracker(request, keySecret),
          },
        ];
        if (config.get<string>("RATE_LIMIT_STORAGE", "memory") === "redis") {
          const client = createClient({ url: config.getOrThrow<string>("REDIS_URL") });
          client.on("error", () => undefined);
          await client.connect();
          return {
            throttlers,
            storage: new RedisThrottlerStorage(client as unknown as RedisEvalClient, config.get<string>("NODE_ENV", "development"), keySecret),
          };
        }
        return { throttlers };
      },
    }),
    DatabaseModule,
    HealthModule,
    AuthModule,
    AppVersionModule,
    FriendsModule,
    AuthorizationModule,
    SubscriptionsModule,
    SupportModule,
    MapModule,
    AcquisitionWalletModule,
    MessagingModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
