import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards, ValidationPipe } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { StoriesAccessTokenGuard, type StoriesAuthenticatedRequest } from "./stories-access-token.guard";
import { StoryFeedQueryDto } from "./dto/story-feed-query.dto";
import { StoriesService } from "./stories.service";
import { StoriesMediaService } from "./stories-media.service";
import { CreateStoryUploadDto } from "./dto/create-story-upload.dto";

@ApiTags("Stories")
@ApiBearerAuth()
@UseGuards(StoriesAccessTokenGuard)
@Controller("stories")
export class StoriesController {
  constructor(private readonly stories: StoriesService, private readonly media: StoriesMediaService) {}

  @Post("uploads")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  createUpload(
    @Req() request: StoriesAuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) body: CreateStoryUploadDto,
  ) {
    return this.media.createUploadIntent(request.auth!.userId, body);
  }

  @Post("uploads/:intentId/complete")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  completeUpload(@Req() request: StoriesAuthenticatedRequest, @Param("intentId", new ParseUUIDPipe()) intentId: string) {
    return this.media.completeUpload(request.auth!.userId, intentId);
  }

  @Get(":storyId/media")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getMedia(@Req() request: StoriesAuthenticatedRequest, @Param("storyId", new ParseUUIDPipe()) storyId: string) {
    return this.media.getMedia(request.auth!.userId, storyId);
  }

  @Delete(":storyId")
  deleteStory(@Req() request: StoriesAuthenticatedRequest, @Param("storyId", new ParseUUIDPipe()) storyId: string) {
    return this.media.deleteStory(request.auth!.userId, storyId);
  }

  @Get(":storyId/viewers")
  getViewers(@Req() request: StoriesAuthenticatedRequest, @Param("storyId", new ParseUUIDPipe()) storyId: string) {
    return this.media.listViewers(request.auth!.userId, storyId);
  }

  @Get("feed")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getFeed(
    @Req() request: StoriesAuthenticatedRequest,
    @Query(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) query: StoryFeedQueryDto,
  ) {
    return this.stories.getFeed(request.auth!.userId, query.cursor, query.limit);
  }
}
