import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { Throttle } from "@nestjs/throttler";
import { CreateSupportTicketDto } from "./dto/create-support-ticket.dto";
import { SendSupportMessageDto } from "./dto/send-support-message.dto";
import { SupportMessageCursorDto } from "./dto/support-message-cursor.dto";
import { SupportService } from "./support.service";

@Controller("support")
@UseGuards(AccessTokenGuard)
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Post("tickets")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  createTicket(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: CreateSupportTicketDto,
  ) {
    return this.support.createTicket(request.auth!.userId, body);
  }

  @Get("tickets")
  listTickets(@Req() request: AuthenticatedRequest) {
    return this.support.listMyTickets(request.auth!.userId);
  }

  @Get("tickets/:ticketId")
  getTicket(
    @Req() request: AuthenticatedRequest,
    @Param("ticketId", new ParseUUIDPipe()) ticketId: string,
  ) {
    return this.support.getMyTicket(request.auth!.userId, ticketId);
  }

  @Post("tickets/:ticketId/messages")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  sendTicketMessage(
    @Req() request: AuthenticatedRequest,
    @Param("ticketId", new ParseUUIDPipe()) ticketId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: SendSupportMessageDto,
  ) {
    return this.support.sendTicketMessage(request.auth!.userId, ticketId, body, false);
  }

  @Post("chat/sessions")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  createChatSession(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: CreateSupportTicketDto,
  ) {
    return this.support.createChatSession(request.auth!.userId, body);
  }

  @Get("chat/sessions/:sessionId/messages")
  getChatMessages(
    @Req() request: AuthenticatedRequest,
    @Param("sessionId", new ParseUUIDPipe()) sessionId: string,
    @Query(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    query: SupportMessageCursorDto,
  ) {
    return this.support.getChatMessages(request.auth!.userId, sessionId, query.after);
  }

  @Post("chat/sessions/:sessionId/messages")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  sendChatMessage(
    @Req() request: AuthenticatedRequest,
    @Param("sessionId", new ParseUUIDPipe()) sessionId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: SendSupportMessageDto,
  ) {
    return this.support.sendChatMessage(request.auth!.userId, sessionId, body);
  }

  @Post("chat/sessions/:sessionId/convert-to-ticket")
  convertChatToTicket(
    @Req() request: AuthenticatedRequest,
    @Param("sessionId", new ParseUUIDPipe()) sessionId: string,
  ) {
    return this.support.convertChatToTicket(request.auth!.userId, sessionId);
  }
}
