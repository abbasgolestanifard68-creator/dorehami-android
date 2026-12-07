import {
  Body,
  Delete,
  Controller,
  Get,
  Param,
  Patch,
  ParseUUIDPipe,
  Post,
  Query,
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
import { GroupManagementService } from "./group-management.service";
import { GroupMemberDto } from "./dto/group-member.dto";
import { RenameGroupDto } from "./dto/rename-group.dto";
import { MessagePageQueryDto } from "./dto/message-page-query.dto";
import { MarkConversationReadDto } from "./dto/mark-conversation-read.dto";

@ApiTags("Messaging")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller()
export class MessagingController {
  constructor(
    private readonly messaging: MessagingService,
    private readonly groups: GroupManagementService,
  ) {}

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

  @Get("conversations/:conversationId/members")
  listGroupMembers(
    @Req() request: AuthenticatedRequest,
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
  ) {
    return this.groups.listMembers(request.auth!.userId, conversationId);
  }

  @Post("conversations/:conversationId/members")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  addGroupMember(
    @Req() request: AuthenticatedRequest,
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: GroupMemberDto,
  ) {
    return this.groups.addMember(request.auth!.userId, conversationId, body.username);
  }

  @Post("conversations/:conversationId/leave")
  leaveGroup(
    @Req() request: AuthenticatedRequest,
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
  ) {
    return this.groups.leaveGroup(request.auth!.userId, conversationId);
  }

  @Delete("conversations/:conversationId/members/:username")
  removeGroupMember(
    @Req() request: AuthenticatedRequest,
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
    @Param("username") username: string,
  ) {
    return this.groups.removeMember(request.auth!.userId, conversationId, username);
  }

  @Patch("conversations/:conversationId/title")
  renameGroup(
    @Req() request: AuthenticatedRequest,
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: RenameGroupDto,
  ) {
    return this.groups.renameGroup(request.auth!.userId, conversationId, body.title);
  }

  @Post("conversations/:conversationId/transfer-owner")
  transferGroupOwnership(
    @Req() request: AuthenticatedRequest,
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: GroupMemberDto,
  ) {
    return this.groups.transferOwnership(request.auth!.userId, conversationId, body.username);
  }

  @Get("conversations/:conversationId/messages")
  listMessages(
    @Req() request: AuthenticatedRequest,
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
    @Query(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    query: MessagePageQueryDto,
  ) {
    return this.messaging.listMessages(request.auth!.userId, conversationId, query.before, query.limit);
  }

  @Post("conversations/:conversationId/read")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  markConversationRead(
    @Req() request: AuthenticatedRequest,
    @Param("conversationId", new ParseUUIDPipe()) conversationId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: MarkConversationReadDto,
  ) {
    return this.messaging.markConversationRead(request.auth!.userId, conversationId, body.messageId);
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
