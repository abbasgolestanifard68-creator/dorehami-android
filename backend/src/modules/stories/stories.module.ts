import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { StoriesAccessTokenGuard } from "./stories-access-token.guard";
import { StoriesController } from "./stories.controller";
import { StoriesService } from "./stories.service";

@Module({
  imports: [AuthModule],
  controllers: [StoriesController],
  providers: [StoriesService, StoriesAccessTokenGuard],
  exports: [StoriesService],
})
export class StoriesModule {}
