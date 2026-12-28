import { Controller, Get, Query, Req, UseGuards, ValidationPipe } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { StoriesAccessTokenGuard, type StoriesAuthenticatedRequest } from "./stories-access-token.guard";
import { StoryFeedQueryDto } from "./dto/story-feed-query.dto";
import { StoriesService } from "./stories.service";

@ApiTags("Stories")
@ApiBearerAuth()
@UseGuards(StoriesAccessTokenGuard)
@Controller("stories")
export class StoriesController {
  constructor(private readonly stories: StoriesService) {}

  @Get("feed")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getFeed(
    @Req() request: StoriesAuthenticatedRequest,
    @Query(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) query: StoryFeedQueryDto,
  ) {
    return this.stories.getFeed(request.auth!.userId, query.cursor, query.limit);
  }
}
