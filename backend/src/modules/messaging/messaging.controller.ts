import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { CreateDirectConversationDto } from "./dto/create-direct-conversation.dto";
import { CreateGroupConversationDto } from "./dto/create-group-conversation.dto";
import { SendMessageDto } from "./dto/send-message.dto";
import { ReportMessageDto } from "./dto/report-message.dto";
import { MessagingService } from "./messaging.service";

@ApiTags("Messaging")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller()
export class MessagingController {
  constructor(private readonly messaging: MessagingService) {}

  @Get("conversations")
  listConversations(@Req() request: AuthenticatedRequest) {
    return this.messaging.listConversations(request.auth!.userId);
  }

  @Post("conversations/direct")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  createDirect(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: CreateDirectConversationDto,
  ) {
    return this.messaging.createDirectConversation(request.auth!.userId, body.username);
  }

  @Post("conversations/groups")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  createGroup(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: CreateGroupConversationDto,
  ) {
    return this.messaging.createGroupConversation(
      request.auth!.userId,
      body.title,
      body.memberUsernames,
    );
  }

  @Get("conversations/:conversationId/messages")
  listMessages(
    @Req() request: AuthenticatedRequest,
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
  ) {
    return this.messaging.listMessages(request.auth!.userId, conversationId);
  }

  @Post("conversations/:conversationId/messages/:messageId/report")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  reportMessage(
    @Req() request: AuthenticatedRequest,
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
    @Param("messageId", new ParseUUIDPipe()) messageId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: ReportMessageDto,
  ) {
    return this.messaging.reportMessage(
      request.auth!.userId,
      conversationId,
      messageId,
      body.reasonKey,
      body.details,
    );
  }

  @Post("conversations/:conversationId/messages")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  sendMessage(
    @Req() request: AuthenticatedRequest,
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: SendMessageDto,
  ) {
    return this.messaging.sendMessage(request.auth!.userId, conversationId, body.text);
  }
}
