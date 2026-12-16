import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { Throttle } from "@nestjs/throttler";
import { AssignSupportTicketDto } from "./dto/assign-support-ticket.dto";
import { CreateSupportInternalNoteDto } from "./dto/create-support-internal-note.dto";
import { SendSupportMessageDto } from "./dto/send-support-message.dto";
import { SupportMessageCursorDto } from "./dto/support-message-cursor.dto";
import { UpdateSupportTicketStatusDto } from "./dto/update-support-ticket-status.dto";
import { SupportService } from "./support.service";

type TicketQueue = "user_support" | "acquisition_support" | "finance";

@Controller("staff/support")
@UseGuards(AccessTokenGuard)
export class StaffSupportController {
  constructor(private readonly support: SupportService) {}

  @Get("queues")
  queues(@Req() request: AuthenticatedRequest) {
    return this.support.listStaffQueues(request.auth!.userId);
  }

  @Get("queues/:queueKey/tickets")
  queue(
    @Req() request: AuthenticatedRequest,
    @Param("queueKey") queueKey: string,
    @Query("status") status?: string,
  ) {
    return this.support.listQueueTickets(
      request.auth!.userId,
      queueKey as TicketQueue,
      status,
    );
  }

  @Get("tickets/:ticketId")
  ticket(
    @Req() request: AuthenticatedRequest,
    @Param("ticketId", new ParseUUIDPipe()) ticketId: string,
  ) {
    return this.support.getStaffTicket(request.auth!.userId, ticketId);
  }

  @Post("tickets/:ticketId/assign")
  assign(
    @Req() request: AuthenticatedRequest,
    @Param("ticketId", new ParseUUIDPipe()) ticketId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: AssignSupportTicketDto,
  ) {
    return this.support.assignTicket(request.auth!.userId, ticketId, body);
  }

  @Patch("tickets/:ticketId/status")
  status(
    @Req() request: AuthenticatedRequest,
    @Param("ticketId", new ParseUUIDPipe()) ticketId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: UpdateSupportTicketStatusDto,
  ) {
    return this.support.updateTicketStatus(request.auth!.userId, ticketId, body.status, body.reason);
  }

  @Post("tickets/:ticketId/internal-notes")
  internalNote(
    @Req() request: AuthenticatedRequest,
    @Param("ticketId", new ParseUUIDPipe()) ticketId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: CreateSupportInternalNoteDto,
  ) {
    return this.support.addInternalNote(request.auth!.userId, ticketId, body.body);
  }

  @Post("tickets/:ticketId/messages")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  sendTicketMessage(
    @Req() request: AuthenticatedRequest,
    @Param("ticketId", new ParseUUIDPipe()) ticketId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: SendSupportMessageDto,
  ) {
    return this.support.sendTicketMessage(request.auth!.userId, ticketId, body, true);
  }

  @Get("chat/sessions/:sessionId/messages")
  chatMessages(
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
