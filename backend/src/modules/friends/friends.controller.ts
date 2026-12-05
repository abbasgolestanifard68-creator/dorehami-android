import {
  Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards, ValidationPipe,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { SendFriendRequestDto } from "./dto/send-friend-request.dto";
import { UpdateFriendPrivacyDto } from "./dto/update-friend-privacy.dto";
import { UpdateMessagingPrivacyDto } from "./dto/update-messaging-privacy.dto";
import { UpdateProfilePrivacyDto } from "./dto/update-profile-privacy.dto";
import { FriendsService } from "./friends.service";

@ApiTags("Friends")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller()
export class FriendsController {
  constructor(private readonly friends: FriendsService) {}

  private user(request: AuthenticatedRequest) {
    return request.auth!.userId;
  }

  @Get("friends/privacy")
  getPrivacy(@Req() request: AuthenticatedRequest) {
    return this.friends.getFriendRequestVisibility(this.user(request));
  }

  @Get("users/privacy/profile")
  getProfilePrivacy(@Req() request: AuthenticatedRequest) {
    return this.friends.getProfileVisibility(this.user(request));
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Patch("users/privacy/profile")
  updateProfilePrivacy(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) body: UpdateProfilePrivacyDto,
  ) {
    return this.friends.setProfileVisibility(
      this.user(request),
      body.onlineStatusVisibility,
      body.instagramVisibility,
      body.storyViewerListVisibility,
    );
  }

  @Get("users/privacy/messaging")
  getMessagingPrivacy(@Req() request: AuthenticatedRequest) {
    return this.friends.getMessagingVisibility(this.user(request));
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Patch("users/privacy/messaging")
  updateMessagingPrivacy(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) body: UpdateMessagingPrivacyDto,
  ) {
    return this.friends.setMessagingVisibility(
      this.user(request),
      body.directMessageVisibility,
      body.callVisibility,
    );
  }

  @Get("users/blocked")
  listBlocked(@Req() request: AuthenticatedRequest) {
    return this.friends.listBlockedUsers(this.user(request));
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Patch("friends/privacy")
  updatePrivacy(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) body: UpdateFriendPrivacyDto,
  ) {
    return this.friends.setFriendRequestVisibility(this.user(request), body.friendRequestVisibility);
  }

  @Get("friends")
  listFriends(@Req() request: AuthenticatedRequest) {
    return this.friends.listFriends(this.user(request));
  }

  @Get("friends/requests/incoming")
  listIncoming(@Req() request: AuthenticatedRequest) {
    return this.friends.listIncomingRequests(this.user(request));
  }

  @Get("friends/requests/outgoing")
  listOutgoing(@Req() request: AuthenticatedRequest) {
    return this.friends.listOutgoingRequests(this.user(request));
  }

  @Post("friends/requests")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  sendRequest(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) body: SendFriendRequestDto,
  ) {
    return this.friends.sendRequest(this.user(request), body.username);
  }

  @Post("friends/requests/:id/accept")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  accept(@Req() request: AuthenticatedRequest, @Param("id", new ParseUUIDPipe()) id: string) {
    return this.friends.acceptRequest(this.user(request), id);
  }

  @Post("friends/requests/:id/reject")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  reject(@Req() request: AuthenticatedRequest, @Param("id", new ParseUUIDPipe()) id: string) {
    return this.friends.rejectRequest(this.user(request), id);
  }

  @Post("friends/requests/:id/cancel")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  cancel(@Req() request: AuthenticatedRequest, @Param("id", new ParseUUIDPipe()) id: string) {
    return this.friends.cancelRequest(this.user(request), id);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Delete("friends/:userId")
  remove(@Req() request: AuthenticatedRequest, @Param("userId", new ParseUUIDPipe()) userId: string) {
    return this.friends.removeFriend(this.user(request), userId);
  }

  @Post("users/:userId/block")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  block(@Req() request: AuthenticatedRequest, @Param("userId", new ParseUUIDPipe()) userId: string) {
    return this.friends.blockUser(this.user(request), userId);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Delete("users/:userId/block")
  unblock(@Req() request: AuthenticatedRequest, @Param("userId", new ParseUUIDPipe()) userId: string) {
    return this.friends.unblockUser(this.user(request), userId);
  }
}
