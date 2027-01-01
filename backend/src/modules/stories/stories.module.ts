import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { StoriesAccessTokenGuard } from "./stories-access-token.guard";
import { StoriesController } from "./stories.controller";
import { StoriesService } from "./stories.service";
import { StoriesMediaService } from "./stories-media.service";
import { StoriesExpiryWorker } from "./stories-expiry.worker";
import {
  STORY_SCANNER,
  STORY_STORAGE,
  UnconfiguredStoryScanner,
  UnconfiguredStoryStorage,
} from "./stories-media.ports";
import { ClamAvStoryScanner, S3StoryStorage } from "./stories-media.adapters";

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [StoriesController],
  providers: [
    StoriesService,
    StoriesMediaService,
    StoriesExpiryWorker,
    StoriesAccessTokenGuard,
    {
      provide: STORY_STORAGE,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        if (config.get<string>("STORIES_ENABLED", "false") !== "true") return new UnconfiguredStoryStorage();
        const required = [
          "STORIES_STORAGE_BUCKET",
          "STORIES_STORAGE_REGION",
          "STORIES_STORAGE_ACCESS_KEY_ID",
          "STORIES_STORAGE_SECRET_ACCESS_KEY",
        ];
        const missing = required.filter((key) => !config.get<string>(key));
        if (missing.length) throw new Error(`STORIES_ENABLED requires storage configuration: ${missing.join(", ")}`);
        return new S3StoryStorage(config);
      },
    },
    {
      provide: STORY_SCANNER,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        if (config.get<string>("STORIES_ENABLED", "false") !== "true") return new UnconfiguredStoryScanner();
        if (!config.get<string>("STORIES_SCANNER_HOST")) {
          throw new Error("STORIES_ENABLED requires STORIES_SCANNER_HOST.");
        }
        return new ClamAvStoryScanner(config);
      },
    },
  ],
  exports: [StoriesService, StoriesMediaService, StoriesExpiryWorker],
})
export class StoriesModule {}
