import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DatabaseService } from "../database/database.service";
import { AuthorizationService, type SupportQueueKey } from "../authorization/authorization.service";

type SupportTicketQueue = Exclude<SupportQueueKey, "technical">;

export type SupportCategory =
  | "account_login"
  | "profile"
  | "friends_messages"
  | "map_location"
  | "subscriptions_payments"
  | "safety_report"
  | "acquisition_performance"
  | "finance_settlement"
  | "suggestion"
  | "other";

type TicketRow = {
  id: string;
  ticket_number: string;
  queue_key: SupportTicketQueue;
  requester_user_id: string;
  requester_kind: "user" | "acquisition_manager";
  category: SupportCategory;
  subject: string;
  status: string;
  assigned_to_user_id: string | null;
  next_message_sequence: string;
};

type QueueAccess = {
  read: string;
  manage: string;
  assign: string;
  internalNote: string;
};

const QUEUE_ACCESS: Record<SupportTicketQueue, QueueAccess> = {
  user_support: {
    read: "support.user_queue.read",
    manage: "support.user_ticket.manage",
    assign: "support.ticket.assign",
    internalNote: "support.internal_note.create_user",
  },
  acquisition_support: {
    read: "support.acquisition_queue.read",
    manage: "support.acquisition_ticket.manage",
    assign: "support.ticket.assign",
    internalNote: "support.internal_note.create_acquisition",
  },
  finance: {
    read: "support.finance_queue.read",
    manage: "support.finance_ticket.manage",
    assign: "support.ticket.assign",
    internalNote: "support.internal_note.create_finance",
  },
};

const MESSAGE_ID_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
const TICKET_STATUSES = new Set(["open", "assigned", "waiting_for_user", "waiting_for_staff", "resolved", "closed"]);
const STAFF_UPDATE_STATUSES = new Set(["waiting_for_user", "waiting_for_staff", "resolved", "closed"]);

@Injectable()
export class SupportService {
  constructor(
    private readonly database: DatabaseService,
    private readonly authorization: AuthorizationService,
  ) {}

  private async requesterKind(userId: string): Promise<"user" | "acquisition_manager"> {
    // Role membership, not a capability, distinguishes acquisition managers.
    // Owner receives all capabilities and must not be misclassified as a manager.
    return (await this.authorization.hasRole(userId, "acquisition_manager"))
      ? "acquisition_manager"
      : "user";
  }

  private queueFor(kind: "user" | "acquisition_manager", category: SupportCategory): SupportTicketQueue {
    if (kind === "user") {
      if (category === "finance_settlement" || category === "acquisition_performance") {
        throw new ForbiddenException({ code: "SUPPORT_CATEGORY_NOT_AVAILABLE", message: "This support category is not available for this account." });
      }
      return "user_support";
    }
    return category === "finance_settlement" ? "finance" : "acquisition_support";
  }

  private async assertQueueAccess(userId: string, queue: SupportTicketQueue, capability: string): Promise<void> {
    const allowed = await this.authorization.canAccessQueue(userId, queue, capability);
    if (!allowed) {
      throw new ForbiddenException({ code: "SUPPORT_QUEUE_FORBIDDEN", message: "You are not assigned to this support queue." });
    }
  }

  private validateMessage(clientMessageId: string, body: string): void {
    if (!MESSAGE_ID_PATTERN.test(clientMessageId)) {
      throw new BadRequestException({ code: "INVALID_CLIENT_MESSAGE_ID", message: "A unique 16–128 character clientMessageId is required." });
    }
    if (typeof body !== "string" || body.trim().length < 1 || body.trim().length > 4000) {
      throw new BadRequestException({ code: "INVALID_SUPPORT_MESSAGE", message: "Support messages must contain 1–4000 characters." });
    }
  }

  async createTicket(
    userId: string,
    input: { category: SupportCategory; subject: string; message: string; clientMessageId: string },
  ) {
    this.validateMessage(input.clientMessageId, input.message);
    const kind = await this.requesterKind(userId);
    const queue = this.queueFor(kind, input.category);
    const subject = input.subject.trim();
    return this.database.transaction(async (client) => {
      const existing = await client.query<{
        id: string;
        ticket_number: string;
        status: string;
        created_at: Date;
        category: SupportCategory;
        subject: string;
        initial_message: string;
      }>(
        `SELECT ticket.id, ticket.ticket_number, ticket.status, ticket.created_at,
                ticket.category, ticket.subject, message.body AS initial_message
         FROM support_tickets ticket
         JOIN support_ticket_messages message
           ON message.ticket_id = ticket.id AND message.sequence = 1
         WHERE ticket.requester_user_id = $1 AND ticket.client_request_id = $2
         FOR UPDATE OF ticket`,
        [userId, input.clientMessageId],
      );
      if (existing.rows[0]) {
        const prior = existing.rows[0];
        if (prior.category !== input.category || prior.subject !== subject || prior.initial_message !== input.message.trim()) {
          throw new ConflictException({ code: "SUPPORT_TICKET_IDEMPOTENCY_CONFLICT", message: "The client request ID was already used with different ticket content." });
        }
        return {
          id: prior.id,
          ticketNumber: Number(prior.ticket_number),
          status: prior.status,
          createdAt: prior.created_at.toISOString(),
          duplicate: true,
        };
      }

      const inserted = await client.query<{ id: string; ticket_number: string; status: string; created_at: Date }>(
        `INSERT INTO support_tickets
           (queue_key, requester_user_id, requester_kind, client_request_id, category, subject, status,
            next_message_sequence, last_message_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'open', 2, now())
         ON CONFLICT (requester_user_id, client_request_id) DO NOTHING
         RETURNING id, ticket_number, status, created_at`,
        [queue, userId, kind, input.clientMessageId, input.category, subject],
      );
      if (!inserted.rows[0]) {
        const raced = await client.query<{
          id: string;
          ticket_number: string;
          status: string;
          created_at: Date;
          category: SupportCategory;
          subject: string;
          initial_message: string;
        }>(
          `SELECT ticket.id, ticket.ticket_number, ticket.status, ticket.created_at,
                  ticket.category, ticket.subject, message.body AS initial_message
           FROM support_tickets ticket
           JOIN support_ticket_messages message
             ON message.ticket_id = ticket.id AND message.sequence = 1
           WHERE ticket.requester_user_id = $1 AND ticket.client_request_id = $2
           FOR UPDATE OF ticket`,
          [userId, input.clientMessageId],
        );
        const prior = raced.rows[0];
        if (!prior || prior.category !== input.category || prior.subject !== subject || prior.initial_message !== input.message.trim()) {
          throw new ConflictException({ code: "SUPPORT_TICKET_IDEMPOTENCY_CONFLICT", message: "The client request ID was already used with different ticket content." });
        }
        return {
          id: prior.id,
          ticketNumber: Number(prior.ticket_number),
          status: prior.status,
          createdAt: prior.created_at.toISOString(),
          duplicate: true,
        };
      }

      const ticket = inserted.rows[0];
      await client.query(
        `INSERT INTO support_ticket_messages
           (ticket_id, sequence, sender_user_id, sender_kind, client_message_id, body)
         VALUES ($1, 1, $2, 'requester', $3, $4)`,
        [ticket.id, userId, input.clientMessageId, input.message.trim()],
      );
      await client.query(
        "INSERT INTO support_audit_events(actor_user_id, ticket_id, queue_key, action, metadata) VALUES ($1, $2, $3, 'ticket.created', $4::jsonb)",
        [userId, ticket.id, queue, JSON.stringify({ category: input.category, requesterKind: kind })],
      );
      return { id: ticket.id, ticketNumber: Number(ticket.ticket_number), status: ticket.status, createdAt: ticket.created_at.toISOString(), duplicate: false };
    });
  }

  async createChatSession(
    userId: string,
    input: { category: SupportCategory; subject: string; message: string; clientMessageId: string },
  ) {
    const ticket = await this.createTicket(userId, input);
    const result = await this.database.transaction(async (client) => {
      const existing = await client.query<{ id: string; status: string; created_at: Date }>(
        "SELECT id, status, created_at FROM support_chat_sessions WHERE ticket_id = $1 FOR UPDATE",
        [ticket.id],
      );
      if (existing.rows[0]) return { ...existing.rows[0], duplicate: true };
      const inserted = await client.query<{ id: string; status: string; created_at: Date }>(
        `INSERT INTO support_chat_sessions(ticket_id, requester_user_id, queue_key, status)
         SELECT id, requester_user_id, queue_key, 'waiting_for_staff'
         FROM support_tickets
         WHERE id = $1 AND requester_user_id = $2
         ON CONFLICT (ticket_id) DO NOTHING
         RETURNING id, status, created_at`,
        [ticket.id, userId],
      );
      if (inserted.rows[0]) {
        await client.query(
          "INSERT INTO support_audit_events(actor_user_id, ticket_id, action, metadata) VALUES ($1, $2, 'chat.session.created', $3::jsonb)",
          [userId, ticket.id, JSON.stringify({ sessionId: inserted.rows[0].id })],
        );
        return { ...inserted.rows[0], duplicate: false };
      }
      const raced = await client.query<{ id: string; status: string; created_at: Date }>(
        "SELECT id, status, created_at FROM support_chat_sessions WHERE ticket_id = $1",
        [ticket.id],
      );
      if (!raced.rows[0]) throw new ConflictException({ code: "SUPPORT_CHAT_CREATE_FAILED", message: "The support chat session could not be created." });
      return { ...raced.rows[0], duplicate: true };
    });
    return {
      ticket,
      session: { id: result.id, status: result.status, createdAt: result.created_at.toISOString(), duplicate: result.duplicate },
    };
  }

  async listMyTickets(userId: string) {
    const result = await this.database.transaction((client) =>
      client.query(
        `SELECT id, ticket_number, queue_key, category, subject, status, priority,
                created_at, updated_at, last_message_at
         FROM support_tickets
         WHERE requester_user_id = $1
         ORDER BY updated_at DESC
         LIMIT 100`,
        [userId],
      ),
    );
    return result.rows;
  }

  async getMyTicket(userId: string, ticketId: string) {
    const result = await this.database.transaction((client) =>
      client.query<TicketRow>(
        `SELECT id, ticket_number, queue_key, requester_user_id, requester_kind,
                category, subject, status, assigned_to_user_id, next_message_sequence
         FROM support_tickets
         WHERE id = $1 AND requester_user_id = $2`,
        [ticketId, userId],
      ),
    );
    const ticket = result.rows[0];
    if (!ticket) throw new NotFoundException({ code: "SUPPORT_TICKET_NOT_FOUND", message: "The support ticket was not found." });
    return this.ticketDetail(ticket, false);
  }

  async getStaffTicket(userId: string, ticketId: string) {
    const ticket = await this.loadTicket(ticketId);
    await this.assertQueueAccess(userId, ticket.queue_key, QUEUE_ACCESS[ticket.queue_key].read);
    return this.ticketDetail(ticket, true);
  }

  private async ticketDetail(ticket: TicketRow, includeInternalNotes: boolean) {
    const [messages, chat, notes] = await Promise.all([
      this.database.transaction((client) =>
        client.query(
          `SELECT id, sequence, sender_user_id, sender_kind, body, created_at
           FROM support_ticket_messages
           WHERE ticket_id = $1
           ORDER BY sequence ASC`,
          [ticket.id],
        ),
      ),
      this.database.transaction((client) =>
        client.query(
          `SELECT session.id AS session_id, session.status AS session_status,
                  message.sequence, message.sender_user_id, message.sender_kind,
                  message.body, message.created_at
           FROM support_chat_sessions session
           LEFT JOIN support_chat_messages message ON message.session_id = session.id
           WHERE session.ticket_id = $1
           ORDER BY message.sequence ASC`,
          [ticket.id],
        ),
      ),
      includeInternalNotes
        ? this.database.transaction((client) =>
            client.query(
              `SELECT id, author_user_id, body, created_at
               FROM support_internal_notes
               WHERE ticket_id = $1
               ORDER BY created_at ASC`,
              [ticket.id],
            ),
          )
        : Promise.resolve({ rows: [] }),
    ]);
    const firstChat = chat.rows[0] as Record<string, unknown> | undefined;
    return {
      ticket: {
        id: ticket.id,
        ticketNumber: Number(ticket.ticket_number),
        queue: ticket.queue_key,
        requesterKind: ticket.requester_kind,
        category: ticket.category,
        subject: ticket.subject,
        status: ticket.status,
        ...(includeInternalNotes ? { assignedToUserId: ticket.assigned_to_user_id } : {}),
      },
      messages: messages.rows.map((row) => ({ id: row.id, sequence: row.sequence, senderKind: row.sender_kind, body: row.body, createdAt: row.created_at })),
      chat: firstChat?.session_id
        ? {
            sessionId: firstChat.session_id,
            status: firstChat.session_status,
            messages: chat.rows
              .filter((row) => row.sequence !== null)
              .map((row) => ({
                sequence: row.sequence,
                senderKind: row.sender_kind,
                body: row.body,
                createdAt: row.created_at,
              })),
          }
        : null,
      ...(includeInternalNotes ? { internalNotes: notes.rows } : {}),
    };
  }

  async sendTicketMessage(
    userId: string,
    ticketId: string,
    input: { clientMessageId: string; body: string },
    staff: boolean,
  ) {
    this.validateMessage(input.clientMessageId, input.body);
    const ticket = await this.loadTicket(ticketId);
    let isOwner = false;
    if (staff) {
      await this.assertQueueAccess(userId, ticket.queue_key, QUEUE_ACCESS[ticket.queue_key].manage);
      isOwner = await this.authorization.hasAllCapabilities(userId, ["access.roles.manage"]);
      if (!isOwner && ticket.assigned_to_user_id !== userId) {
        throw new ForbiddenException({ code: "SUPPORT_TICKET_NOT_ASSIGNED", message: "Assign this ticket to yourself before replying." });
      }
    } else if (ticket.requester_user_id !== userId) {
      throw new NotFoundException({ code: "SUPPORT_TICKET_NOT_FOUND", message: "The support ticket was not found." });
    }

    return this.database.transaction(async (client) => {
      const locked = await client.query<{ status: string; next_message_sequence: string; assigned_to_user_id: string | null; requester_user_id: string }>(
        "SELECT status, next_message_sequence, assigned_to_user_id, requester_user_id FROM support_tickets WHERE id = $1 FOR UPDATE",
        [ticketId],
      );
      const current = locked.rows[0];
      if (!current) throw new NotFoundException({ code: "SUPPORT_TICKET_NOT_FOUND", message: "The support ticket was not found." });
      if (current.status === "closed") throw new ConflictException({ code: "SUPPORT_TICKET_CLOSED", message: "This support ticket is closed." });
      if (staff && !isOwner && current.assigned_to_user_id !== userId) {
        throw new ForbiddenException({ code: "SUPPORT_TICKET_NOT_ASSIGNED", message: "The ticket assignment changed before the reply was saved." });
      }
      if (!staff && current.requester_user_id !== userId) {
        throw new NotFoundException({ code: "SUPPORT_TICKET_NOT_FOUND", message: "The support ticket was not found." });
      }
      const duplicate = await client.query<{ id: string; sequence: string }>(
        "SELECT id, sequence FROM support_ticket_messages WHERE ticket_id = $1 AND sender_user_id = $2 AND client_message_id = $3",
        [ticketId, userId, input.clientMessageId],
      );
      if (duplicate.rows[0]) return { id: duplicate.rows[0].id, sequence: Number(duplicate.rows[0].sequence), duplicate: true };

      const next = await client.query<{ sequence: string }>(
        `UPDATE support_tickets
         SET next_message_sequence = next_message_sequence + 1,
             status = $2,
             last_message_at = now(),
             first_response_at = CASE WHEN $3 = 'staff' THEN COALESCE(first_response_at, now()) ELSE first_response_at END,
             resolved_at = NULL,
             updated_at = now()
         WHERE id = $1
         RETURNING next_message_sequence - 1 AS sequence`,
        [ticketId, staff ? "waiting_for_user" : "waiting_for_staff", staff ? "staff" : "requester"],
      );
      const sequence = Number(next.rows[0]?.sequence);
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO support_ticket_messages
           (ticket_id, sequence, sender_user_id, sender_kind, client_message_id, body)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [ticketId, sequence, userId, staff ? "staff" : "requester", input.clientMessageId, input.body.trim()],
      );
      await client.query(
        "INSERT INTO support_audit_events(actor_user_id, ticket_id, queue_key, action, metadata) VALUES ($1, $2, $3, $4, $5::jsonb)",
        [userId, ticketId, ticket.queue_key, staff ? "ticket.message.staff" : "ticket.message.requester", JSON.stringify({ sequence })],
      );
      return { id: inserted.rows[0]?.id, sequence, duplicate: false };
    });
  }

  async listStaffQueues(userId: string) {
    const result = await this.database.transaction((client) =>
      client.query<{ queue_key: SupportTicketQueue; display_name: string }>(
        "SELECT queue_key, display_name FROM support_queues WHERE is_active = true ORDER BY queue_key",
      ),
    );
    const accessible = await Promise.all(
      result.rows.map(async (queue) => ({
        ...queue,
        allowed: await this.authorization.canAccessQueue(userId, queue.queue_key, QUEUE_ACCESS[queue.queue_key].read),
      })),
    );
    return accessible.filter((queue) => queue.allowed).map(({ queue_key, display_name }) => ({
      queueKey: queue_key,
      displayName: display_name,
    }));
  }

  async listQueueTickets(userId: string, queue: SupportTicketQueue, status?: string) {
    if (!Object.prototype.hasOwnProperty.call(QUEUE_ACCESS, queue)) {
      throw new BadRequestException({ code: "INVALID_SUPPORT_QUEUE", message: "The support queue is invalid." });
    }
    await this.assertQueueAccess(userId, queue, QUEUE_ACCESS[queue].read);
    if (status && !TICKET_STATUSES.has(status)) {
      throw new BadRequestException({ code: "INVALID_SUPPORT_STATUS", message: "The support status is invalid." });
    }
    const result = await this.database.transaction((client) =>
      client.query(
        `SELECT id, ticket_number, requester_user_id, requester_kind, category,
                subject, status, priority, assigned_to_user_id, created_at, updated_at, last_message_at
         FROM support_tickets
         WHERE queue_key = $1 AND ($2::varchar IS NULL OR status = $2)
         ORDER BY CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
                  updated_at DESC
         LIMIT 200`,
        [queue, status ?? null],
      ),
    );
    return result.rows;
  }

  async assignTicket(
    actorUserId: string,
    ticketId: string,
    input: { assignedToUserId: string; reason: string },
  ) {
    if (!input.reason.trim() || input.reason.length > 500) {
      throw new BadRequestException({ code: "INVALID_ASSIGNMENT_REASON", message: "A reason of 1–500 characters is required." });
    }
    const ticket = await this.loadTicket(ticketId);
    await this.assertQueueAccess(actorUserId, ticket.queue_key, QUEUE_ACCESS[ticket.queue_key].assign);
    const targetCanServe = await this.authorization.canAccessQueue(
      input.assignedToUserId,
      ticket.queue_key,
      QUEUE_ACCESS[ticket.queue_key].read,
    );
    if (!targetCanServe) {
      throw new BadRequestException({ code: "TARGET_NOT_ASSIGNED_TO_QUEUE", message: "The selected staff member is not assigned to this queue." });
    }
    return this.database.transaction(async (client) => {
      const lockedTicket = await client.query<{ queue_key: SupportTicketQueue; status: string }>(
        "SELECT queue_key, status FROM support_tickets WHERE id = $1 FOR UPDATE",
        [ticketId],
      );
      if (!lockedTicket.rows[0] || lockedTicket.rows[0].queue_key !== ticket.queue_key) {
        throw new NotFoundException({ code: "SUPPORT_TICKET_NOT_FOUND", message: "The support ticket was not found." });
      }
      if (lockedTicket.rows[0].status === "closed" || lockedTicket.rows[0].status === "resolved") {
        throw new ConflictException({ code: "SUPPORT_TICKET_NOT_ASSIGNABLE", message: "Resolved or closed tickets cannot be assigned." });
      }
      const target = await client.query<{ status: string }>(
        "SELECT status FROM users WHERE id = $1",
        [input.assignedToUserId],
      );
      if (target.rows[0]?.status !== "active") {
        throw new BadRequestException({ code: "TARGET_STAFF_NOT_ACTIVE", message: "The selected staff account is not active." });
      }
      await client.query(
        "UPDATE support_assignments SET unassigned_at = now() WHERE ticket_id = $1 AND unassigned_at IS NULL",
        [ticketId],
      );
      await client.query(
        "INSERT INTO support_assignments(ticket_id, queue_key, assigned_to_user_id, assigned_by_user_id, reason) VALUES ($1, $2, $3, $4, $5)",
        [ticketId, ticket.queue_key, input.assignedToUserId, actorUserId, input.reason.trim()],
      );
      await client.query(
        "UPDATE support_tickets SET assigned_to_user_id = $2, status = 'assigned', updated_at = now() WHERE id = $1",
        [ticketId, input.assignedToUserId],
      );
      await client.query(
        "UPDATE support_chat_sessions SET status = 'active', updated_at = now() WHERE ticket_id = $1 AND status = 'waiting_for_staff'",
        [ticketId],
      );
      await client.query(
        "INSERT INTO support_audit_events(actor_user_id, ticket_id, queue_key, action, metadata) VALUES ($1, $2, $3, 'ticket.assigned', $4::jsonb)",
        [actorUserId, ticketId, ticket.queue_key, JSON.stringify({ assignedToUserId: input.assignedToUserId, reason: input.reason.trim() })],
      );
      return { ticketId, assignedToUserId: input.assignedToUserId, status: "assigned" };
    });
  }

  async updateTicketStatus(actorUserId: string, ticketId: string, status: string, reason: string) {
    if (!STAFF_UPDATE_STATUSES.has(status) || !reason.trim() || reason.length > 500) {
      throw new BadRequestException({ code: "INVALID_SUPPORT_STATUS", message: "A valid status and reason are required." });
    }
    const ticket = await this.loadTicket(ticketId);
    await this.assertQueueAccess(actorUserId, ticket.queue_key, QUEUE_ACCESS[ticket.queue_key].manage);
    const transitions: Record<string, string[]> = {
      open: ["waiting_for_user", "waiting_for_staff", "resolved"],
      assigned: ["waiting_for_user", "waiting_for_staff", "resolved"],
      waiting_for_user: ["waiting_for_staff", "resolved"],
      waiting_for_staff: ["waiting_for_user", "resolved"],
      resolved: ["waiting_for_staff", "closed"],
      closed: [],
    };
    return this.database.transaction(async (client) => {
      const locked = await client.query<{ status: string; queue_key: SupportTicketQueue }>(
        "SELECT status, queue_key FROM support_tickets WHERE id = $1 FOR UPDATE",
        [ticketId],
      );
      const current = locked.rows[0];
      if (!current || current.queue_key !== ticket.queue_key) {
        throw new NotFoundException({ code: "SUPPORT_TICKET_NOT_FOUND", message: "The support ticket was not found." });
      }
      if (!transitions[current.status]?.includes(status)) {
        throw new ConflictException({ code: "INVALID_SUPPORT_TRANSITION", message: "The requested support status transition is not allowed." });
      }
      await client.query(
        `UPDATE support_tickets
         SET status = $2,
             resolved_at = CASE WHEN $2 = 'resolved' THEN now() WHEN $2 = 'waiting_for_staff' THEN NULL ELSE resolved_at END,
             closed_at = CASE WHEN $2 = 'closed' THEN now() ELSE closed_at END,
             updated_at = now()
         WHERE id = $1`,
        [ticketId, status],
      );
      if (status === "closed") {
        await client.query(
          "UPDATE support_chat_sessions SET status = 'ended', ended_at = now(), updated_at = now() WHERE ticket_id = $1 AND status <> 'converted'",
          [ticketId],
        );
      }
      await client.query(
        "INSERT INTO support_audit_events(actor_user_id, ticket_id, queue_key, action, metadata) VALUES ($1, $2, $3, 'ticket.status.changed', $4::jsonb)",
        [actorUserId, ticketId, ticket.queue_key, JSON.stringify({ from: current.status, to: status, reason: reason.trim() })],
      );
      return { ticketId, status };
    });
  }

  async addInternalNote(actorUserId: string, ticketId: string, body: string) {
    if (!body.trim() || body.length > 4000) {
      throw new BadRequestException({ code: "INVALID_INTERNAL_NOTE", message: "Internal notes must contain 1–4000 characters." });
    }
    const ticket = await this.loadTicket(ticketId);
    await this.assertQueueAccess(actorUserId, ticket.queue_key, QUEUE_ACCESS[ticket.queue_key].internalNote);
    const result = await this.database.transaction(async (client) => {
      const inserted = await client.query<{ id: string; created_at: Date }>(
        "INSERT INTO support_internal_notes(ticket_id, author_user_id, body) VALUES ($1, $2, $3) RETURNING id, created_at",
        [ticketId, actorUserId, body.trim()],
      );
      await client.query(
        "INSERT INTO support_audit_events(actor_user_id, ticket_id, queue_key, action) VALUES ($1, $2, $3, 'ticket.internal_note.created')",
        [actorUserId, ticketId, ticket.queue_key],
      );
      return inserted.rows[0];
    });
    return result;
  }

  async sendChatMessage(
    actorUserId: string,
    sessionId: string,
    input: { clientMessageId: string; body: string },
  ) {
    this.validateMessage(input.clientMessageId, input.body);
    const sessionResult = await this.database.transaction((client) =>
      client.query<{
        id: string;
        ticket_id: string;
        requester_user_id: string;
        queue_key: SupportTicketQueue;
        status: string;
        assigned_to_user_id: string | null;
      }>(
        `SELECT session.id, session.ticket_id, session.requester_user_id, session.queue_key,
                session.status, ticket.assigned_to_user_id
         FROM support_chat_sessions session
         JOIN support_tickets ticket ON ticket.id = session.ticket_id
         WHERE session.id = $1`,
        [sessionId],
      ),
    );
    const session = sessionResult.rows[0];
    if (!session) throw new NotFoundException({ code: "SUPPORT_CHAT_NOT_FOUND", message: "The support chat session was not found." });
    const requester = session.requester_user_id === actorUserId;
    let isOwner = false;
    if (!requester) {
      await this.assertQueueAccess(actorUserId, session.queue_key, QUEUE_ACCESS[session.queue_key].manage);
      isOwner = await this.authorization.hasAllCapabilities(actorUserId, ["access.roles.manage"]);
      if (!isOwner && session.assigned_to_user_id !== actorUserId) {
        throw new ForbiddenException({ code: "SUPPORT_CHAT_NOT_ASSIGNED", message: "Assign the ticket to yourself before replying." });
      }
    }

    return this.database.transaction(async (client) => {
      const lockedResult = await client.query<{
        ticket_id: string;
        requester_user_id: string;
        queue_key: SupportTicketQueue;
        session_status: string;
        ticket_status: string;
        assigned_to_user_id: string | null;
      }>(
        `SELECT session.ticket_id, session.requester_user_id, session.queue_key,
                session.status AS session_status, ticket.status AS ticket_status,
                ticket.assigned_to_user_id
         FROM support_chat_sessions session
         JOIN support_tickets ticket ON ticket.id = session.ticket_id
         WHERE session.id = $1
         FOR UPDATE OF session, ticket`,
        [sessionId],
      );
      const locked = lockedResult.rows[0];
      if (!locked) throw new NotFoundException({ code: "SUPPORT_CHAT_NOT_FOUND", message: "The support chat session was not found." });
      const isRequester = locked.requester_user_id === actorUserId;
      if (!isRequester && !isOwner && locked.assigned_to_user_id !== actorUserId) {
        throw new ForbiddenException({ code: "SUPPORT_CHAT_NOT_ASSIGNED", message: "The ticket assignment changed before the reply was saved." });
      }
      if (locked.session_status === "ended" || locked.session_status === "converted" || locked.ticket_status === "closed") {
        throw new ConflictException({ code: "SUPPORT_CHAT_NOT_ACTIVE", message: "This support chat is no longer active." });
      }
      if (isRequester && !requester) {
        throw new NotFoundException({ code: "SUPPORT_CHAT_NOT_FOUND", message: "The support chat session was not found." });
      }

      const duplicate = await client.query<{ id: string; sequence: string }>(
        "SELECT id, sequence FROM support_chat_messages WHERE session_id = $1 AND sender_user_id = $2 AND client_message_id = $3",
        [sessionId, actorUserId, input.clientMessageId],
      );
      if (duplicate.rows[0]) return { id: duplicate.rows[0].id, sequence: Number(duplicate.rows[0].sequence), duplicate: true };
      const senderKind = isRequester ? "requester" : "staff";
      const next = await client.query<{ sequence: string }>(
        `UPDATE support_chat_sessions
         SET next_message_sequence = next_message_sequence + 1,
             status = CASE WHEN $2 = 'staff' THEN 'active' ELSE status END,
             updated_at = now()
         WHERE id = $1
         RETURNING next_message_sequence - 1 AS sequence`,
        [sessionId, senderKind],
      );
      const sequence = Number(next.rows[0]?.sequence);
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO support_chat_messages
           (session_id, sequence, sender_user_id, sender_kind, client_message_id, body)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [sessionId, sequence, actorUserId, senderKind, input.clientMessageId, input.body.trim()],
      );
      await client.query(
        `UPDATE support_tickets
         SET status = $2,
             last_message_at = now(),
             first_response_at = CASE WHEN $3 = 'staff' THEN COALESCE(first_response_at, now()) ELSE first_response_at END,
             updated_at = now()
         WHERE id = $1`,
        [locked.ticket_id, isRequester ? "waiting_for_staff" : "waiting_for_user", senderKind],
      );
      await client.query(
        "INSERT INTO support_audit_events(actor_user_id, ticket_id, queue_key, action, metadata) VALUES ($1, $2, $3, $4, $5::jsonb)",
        [actorUserId, locked.ticket_id, locked.queue_key, isRequester ? "chat.message.requester" : "chat.message.staff", JSON.stringify({ sequence })],
      );
      return { id: inserted.rows[0]?.id, sequence, duplicate: false };
    });
  }

  async getChatMessages(actorUserId: string, sessionId: string, after = 0) {
    if (!Number.isSafeInteger(after) || after < 0) {
      throw new BadRequestException({ code: "INVALID_MESSAGE_CURSOR", message: "The message cursor must be a non-negative integer." });
    }
    const result = await this.database.transaction((client) =>
      client.query<{
        session_id: string;
        ticket_id: string;
        requester_user_id: string;
        queue_key: SupportTicketQueue;
        assigned_to_user_id: string | null;
      }>(
        `SELECT session.id AS session_id, session.ticket_id, session.requester_user_id,
                session.queue_key, ticket.assigned_to_user_id
         FROM support_chat_sessions session
         JOIN support_tickets ticket ON ticket.id = session.ticket_id
         WHERE session.id = $1`,
        [sessionId],
      ),
    );
    const session = result.rows[0];
    if (!session) throw new NotFoundException({ code: "SUPPORT_CHAT_NOT_FOUND", message: "The support chat session was not found." });
    if (session.requester_user_id !== actorUserId) {
      await this.assertQueueAccess(actorUserId, session.queue_key, QUEUE_ACCESS[session.queue_key].read);
    }
    const messages = await this.database.transaction((client) =>
      client.query(
        `SELECT sequence, sender_user_id, sender_kind, body, created_at
         FROM support_chat_messages
         WHERE session_id = $1 AND sequence > $2
         ORDER BY sequence ASC
         LIMIT 100`,
        [sessionId, after],
      ),
    );
    return messages.rows.map((row) => ({
      sequence: row.sequence,
      senderKind: row.sender_kind,
      body: row.body,
      createdAt: row.created_at,
    }));
  }

  async convertChatToTicket(actorUserId: string, sessionId: string) {
    const initial = await this.database.transaction((client) =>
      client.query<{ id: string; ticket_id: string; requester_user_id: string; queue_key: SupportTicketQueue }>(
        "SELECT id, ticket_id, requester_user_id, queue_key FROM support_chat_sessions WHERE id = $1",
        [sessionId],
      ),
    );
    const session = initial.rows[0];
    if (!session) throw new NotFoundException({ code: "SUPPORT_CHAT_NOT_FOUND", message: "The support chat session was not found." });
    if (session.requester_user_id !== actorUserId) {
      await this.assertQueueAccess(actorUserId, session.queue_key, QUEUE_ACCESS[session.queue_key].manage);
    }

    return this.database.transaction(async (client) => {
      const locked = await client.query<{ ticket_id: string; status: string; ticket_status: string }>(
        `SELECT session.ticket_id, session.status, ticket.status AS ticket_status
         FROM support_chat_sessions session
         JOIN support_tickets ticket ON ticket.id = session.ticket_id
         WHERE session.id = $1
         FOR UPDATE OF session, ticket`,
        [sessionId],
      );
      const current = locked.rows[0];
      if (!current) throw new NotFoundException({ code: "SUPPORT_CHAT_NOT_FOUND", message: "The support chat session was not found." });
      if (current.status === "ended" || current.ticket_status === "closed") {
        throw new ConflictException({ code: "SUPPORT_CHAT_ENDED", message: "The support chat has ended." });
      }
      if (current.status === "converted") {
        return { ticketId: current.ticket_id, status: "converted", duplicate: true };
      }
      await client.query(
        "UPDATE support_chat_sessions SET status = 'converted', updated_at = now() WHERE id = $1",
        [sessionId],
      );
      await client.query(
        "UPDATE support_tickets SET status = 'waiting_for_staff', updated_at = now() WHERE id = $1",
        [current.ticket_id],
      );
      await client.query(
        "INSERT INTO support_audit_events(actor_user_id, ticket_id, queue_key, action) VALUES ($1, $2, $3, 'chat.converted_to_ticket')",
        [actorUserId, current.ticket_id, session.queue_key],
      );
      return { ticketId: current.ticket_id, status: "converted", duplicate: false };
    });
  }

  private async loadTicket(ticketId: string): Promise<TicketRow> {
    const result = await this.database.transaction((client) =>
      client.query<TicketRow>(
        `SELECT id, ticket_number, queue_key, requester_user_id, requester_kind,
                category, subject, status, assigned_to_user_id, next_message_sequence
         FROM support_tickets
         WHERE id = $1`,
        [ticketId],
      ),
    );
    const ticket = result.rows[0];
    if (!ticket) throw new NotFoundException({ code: "SUPPORT_TICKET_NOT_FOUND", message: "The support ticket was not found." });
    return ticket;
  }
}
