import { Module } from "@nestjs/common";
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

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [StoriesController],
  providers: [
    StoriesService,
    StoriesMediaService,
    StoriesExpiryWorker,
    StoriesAccessTokenGuard,
    { provide: STORY_STORAGE, useClass: UnconfiguredStoryStorage },
    { provide: STORY_SCANNER, useClass: UnconfiguredStoryScanner },
  ],
  exports: [StoriesService, StoriesMediaService, StoriesExpiryWorker],
})
export class StoriesModule {}
