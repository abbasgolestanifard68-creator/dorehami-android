import {
  Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards, ValidationPipe,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { CreateDirectConversationDto } from "./dto/create-direct-conversation.dto";
import { MarkReadDto } from "./dto/mark-read.dto";
import { MessageCursorDto } from "./dto/message-cursor.dto";
import { SendMessageDto } from "./dto/send-message.dto";
import { UpdateMessagePrivacyDto } from "./dto/update-message-privacy.dto";
import { MessagingService } from "./messaging.service";

@ApiTags("Messaging")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller("messaging")
export class MessagingController {
  constructor(private readonly messaging: MessagingService) {}

  @Get("privacy")
  getPrivacy(@Req() request: AuthenticatedRequest) {
    return this.messaging.getPrivateMessageVisibility(request.auth!.userId);
  }

  @Patch("privacy")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  updatePrivacy(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) body: UpdateMessagePrivacyDto,
  ) {
    return this.messaging.setPrivateMessageVisibility(request.auth!.userId, body.privateMessageVisibility);
  }

  @Post("direct")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  createDirect(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) body: CreateDirectConversationDto,
  ) {
    return this.messaging.createDirectConversation(request.auth!.userId, body.recipientUserId);
  }

  @Get("conversations")
  list(@Req() request: AuthenticatedRequest) {
    return this.messaging.listConversations(request.auth!.userId);
  }

  @Get("conversations/:conversationId/messages")
  getMessages(
    @Req() request: AuthenticatedRequest,
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
    @Query(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) query: MessageCursorDto,
  ) {
    return this.messaging.getMessages(request.auth!.userId, conversationId, query.after, query.limit);
  }

  @Post("conversations/:conversationId/messages")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  sendMessage(
    @Req() request: AuthenticatedRequest,
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) body: SendMessageDto,
  ) {
    return this.messaging.sendMessage(request.auth!.userId, conversationId, body.clientMessageId, body.body);
  }

  @Post("conversations/:conversationId/read")
  markRead(
    @Req() request: AuthenticatedRequest,
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })) body: MarkReadDto,
  ) {
    return this.messaging.markRead(request.auth!.userId, conversationId, body.sequence);
  }
}
