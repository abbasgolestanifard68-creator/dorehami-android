import { test } from "node:test";
import assert from "node:assert/strict";
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { SupportService } from "../src/modules/support/support.service";
import type { AuthorizationService } from "../src/modules/authorization/authorization.service";
import type { DatabaseService } from "../src/modules/database/database.service";

function fakeDatabase(
  handler: (sql: string, values?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>,
): DatabaseService {
  return {
    transaction: async <T>(work: (client: unknown) => Promise<T>) =>
      work({ query: handler }),
  } as unknown as DatabaseService;
}

function fakeAuthorization(options?: {
  manager?: boolean;
  queueAllowed?: boolean;
}): AuthorizationService {
  return {
    hasRole: async (_userId: string, roleKey: string) =>
      roleKey === "acquisition_manager" && options?.manager === true,
    hasAllCapabilities: async () => false,
    canAccessQueue: async () => options?.queueAllowed === true,
  } as unknown as AuthorizationService;
}

const userId = "00000000-0000-4000-8000-000000000001";
const ticketId = "00000000-0000-4000-8000-000000000002";
const clientMessageId = "client-message-id-123456";

test("regular user tickets are routed only to the user support queue", async () => {
  let insertValues: unknown[] | undefined;
  const database = fakeDatabase(async (sql, values) => {
    if (sql.includes("SELECT ticket.id")) return { rows: [] };
    if (sql.includes("INSERT INTO support_tickets")) {
      insertValues = values;
      return { rows: [{ id: ticketId, ticket_number: "1001", status: "open", created_at: new Date("2026-12-16T00:00:00Z") }] };
    }
    return { rows: [] };
  });
  const service = new SupportService(database, fakeAuthorization({ manager: false }));
  const result = await service.createTicket(userId, {
    category: "profile",
    subject: "مشکل پروفایل",
    message: "در ویرایش پروفایل مشکل دارم",
    clientMessageId,
  });
  assert.equal(insertValues?.[0], "user_support");
  assert.equal(insertValues?.[2], "user");
  assert.equal(result.ticketNumber, 1001);
  assert.equal(result.duplicate, false);
});

test("acquisition-manager settlement tickets are routed to finance queue", async () => {
  let insertValues: unknown[] | undefined;
  const database = fakeDatabase(async (sql, values) => {
    if (sql.includes("SELECT ticket.id")) return { rows: [] };
    if (sql.includes("INSERT INTO support_tickets")) {
      insertValues = values;
      return { rows: [{ id: ticketId, ticket_number: "1002", status: "open", created_at: new Date("2026-12-16T00:00:00Z") }] };
    }
    return { rows: [] };
  });
  const service = new SupportService(database, fakeAuthorization({ manager: true }));
  await service.createTicket(userId, {
    category: "finance_settlement",
    subject: "پیگیری تسویه",
    message: "وضعیت تسویه را بررسی کنید",
    clientMessageId,
  });
  assert.equal(insertValues?.[0], "finance");
  assert.equal(insertValues?.[2], "acquisition_manager");
});

test("regular users cannot choose acquisition or finance support queues", async () => {
  let queried = false;
  const database = fakeDatabase(async () => {
    queried = true;
    return { rows: [] };
  });
  const service = new SupportService(database, fakeAuthorization({ manager: false }));
  await assert.rejects(
    () => service.createTicket(userId, {
      category: "finance_settlement",
      subject: "پیگیری مالی",
      message: "درخواست مالی",
      clientMessageId,
    }),
    (error: unknown) => error instanceof ForbiddenException,
  );
  assert.equal(queried, false);
});

test("ticket creation is idempotent for the same requester and request ID", async () => {
  let inserts = 0;
  const database = fakeDatabase(async (sql) => {
    if (sql.includes("SELECT ticket.id")) {
      return { rows: [{
        id: ticketId,
        ticket_number: "1003",
        status: "open",
        created_at: new Date("2026-12-16T00:00:00Z"),
        category: "profile",
        subject: "مشکل پروفایل",
        initial_message: "در ویرایش پروفایل مشکل دارم",
      }] };
    }
    if (sql.includes("INSERT INTO support_tickets")) inserts += 1;
    return { rows: [] };
  });
  const service = new SupportService(database, fakeAuthorization({ manager: false }));
  const result = await service.createTicket(userId, {
    category: "profile",
    subject: "مشکل پروفایل",
    message: "در ویرایش پروفایل مشکل دارم",
    clientMessageId,
  });
  assert.equal(result.duplicate, true);
  assert.equal(inserts, 0);
});

test("reusing a ticket request ID with different content is rejected", async () => {
  const database = fakeDatabase(async (sql) => {
    if (sql.includes("SELECT ticket.id")) {
      return { rows: [{
        id: ticketId,
        ticket_number: "1004",
        status: "open",
        created_at: new Date("2026-12-16T00:00:00Z"),
        category: "profile",
        subject: "موضوع قبلی",
        initial_message: "متن قبلی",
      }] };
    }
    return { rows: [] };
  });
  const service = new SupportService(database, fakeAuthorization({ manager: false }));
  await assert.rejects(
    () => service.createTicket(userId, {
      category: "profile",
      subject: "موضوع جدید",
      message: "متن جدید",
      clientMessageId,
    }),
    (error: unknown) => error instanceof ConflictException,
  );
});

test("staff cannot read a queue without both capability and queue assignment", async () => {
  let queried = false;
  const database = fakeDatabase(async () => {
    queried = true;
    return { rows: [] };
  });
  const service = new SupportService(database, fakeAuthorization({ queueAllowed: false }));
  await assert.rejects(
    () => service.listQueueTickets(userId, "acquisition_support"),
    (error: unknown) => error instanceof ForbiddenException,
  );
  assert.equal(queried, false);
});

test("customer ticket detail never queries or returns internal notes", async () => {
  let ticketQuery = 0;
  const database = fakeDatabase(async (sql) => {
    if (sql.includes("FROM support_tickets") && sql.includes("requester_user_id = $2")) {
      ticketQuery += 1;
      return { rows: [{
        id: ticketId,
        ticket_number: "1005",
        queue_key: "user_support",
        requester_user_id: userId,
        requester_kind: "user",
        category: "profile",
        subject: "مشکل پروفایل",
        status: "open",
        assigned_to_user_id: null,
        next_message_sequence: "2",
      }] };
    }
    if (sql.includes("support_internal_notes")) {
      throw new Error("customer serializer must not query internal notes");
    }
    return { rows: [] };
  });
  const service = new SupportService(database, fakeAuthorization({ manager: false }));
  const result = await service.getMyTicket(userId, ticketId);
  assert.equal(ticketQuery, 1);
  assert.equal("internalNotes" in result, false);
});

test("requesters cannot read another user's ticket", async () => {
  let ownershipFilterUsed = false;
  const database = fakeDatabase(async (sql) => {
    if (sql.includes("FROM support_tickets") && sql.includes("requester_user_id = $2")) {
      ownershipFilterUsed = true;
      return { rows: [] };
    }
    return { rows: [] };
  });
  const service = new SupportService(database, fakeAuthorization({ manager: false }));
  await assert.rejects(
    () => service.getMyTicket(userId, ticketId),
    (error: unknown) => error instanceof NotFoundException,
  );
  assert.equal(ownershipFilterUsed, true);
});

test("ticket message retry returns the existing message without incrementing sequence", async () => {
  let sequenceUpdates = 0;
  const database = fakeDatabase(async (sql) => {
    if (sql.includes("FROM support_tickets") && sql.includes("WHERE id = $1")) {
      return { rows: [{
        id: ticketId,
        ticket_number: "1006",
        queue_key: "user_support",
        requester_user_id: userId,
        requester_kind: "user",
        category: "profile",
        subject: "مشکل پروفایل",
        status: "waiting_for_staff",
        assigned_to_user_id: null,
        next_message_sequence: "3",
      }] };
    }
    if (sql.includes("SELECT status, next_message_sequence")) {
      return { rows: [{ status: "waiting_for_staff", next_message_sequence: "3", assigned_to_user_id: null, requester_user_id: userId }] };
    }
    if (sql.includes("SELECT id, sequence FROM support_ticket_messages")) {
      return { rows: [{ id: "00000000-0000-4000-8000-000000000003", sequence: "2" }] };
    }
    if (sql.includes("UPDATE support_tickets")) sequenceUpdates += 1;
    return { rows: [] };
  });
  const service = new SupportService(database, fakeAuthorization({ manager: false }));
  const result = await service.sendTicketMessage(
    userId,
    ticketId,
    { clientMessageId: "message-retry-id-12345", body: "پیگیری درخواست" },
    false,
  );
  assert.equal(result.duplicate, true);
  assert.equal(result.sequence, 2);
  assert.equal(sequenceUpdates, 0);
});

test("staff cannot reply after a ticket has been reassigned to another operator", async () => {
  const otherStaff = "00000000-0000-4000-8000-000000000009";
  const database = fakeDatabase(async (sql) => {
    if (sql.includes("FROM support_tickets") && sql.includes("WHERE id = $1")) {
      return { rows: [{
        id: ticketId,
        ticket_number: "1007",
        queue_key: "user_support",
        requester_user_id: userId,
        requester_kind: "user",
        category: "profile",
        subject: "مشکل پروفایل",
        status: "assigned",
        assigned_to_user_id: otherStaff,
        next_message_sequence: "2",
      }] };
    }
    return { rows: [] };
  });
  const authorization = {
    hasAllCapabilities: async () => false,
    canAccessQueue: async () => true,
  } as unknown as AuthorizationService;
  const service = new SupportService(database, authorization);
  await assert.rejects(
    () => service.sendTicketMessage(
      "00000000-0000-4000-8000-000000000008",
      ticketId,
      { clientMessageId: "message-staff-id-123456", body: "پاسخ اپراتور" },
      true,
    ),
    (error: unknown) => error instanceof ForbiddenException,
  );
});

test("assigned status can only be reached through the assignment workflow", async () => {
  let queried = false;
  const database = fakeDatabase(async () => {
    queried = true;
    return { rows: [] };
  });
  const service = new SupportService(database, fakeAuthorization({ queueAllowed: true }));
  await assert.rejects(
    () => service.updateTicketStatus(userId, ticketId, "assigned", "assignment"),
    (error: unknown) => error instanceof BadRequestException,
  );
  assert.equal(queried, false);
});

test("staff queue overview returns only queues the operator is assigned to", async () => {
  const database = fakeDatabase(async (sql) => {
    assert.match(sql, /FROM support_queues/);
    return { rows: [
      { queue_key: "user_support", display_name: "پشتیبانی کاربران" },
      { queue_key: "acquisition_support", display_name: "پشتیبانی جذب" },
      { queue_key: "finance", display_name: "پشتیبانی مالی" },
    ] };
  });
  const authorization = {
    hasAllCapabilities: async () => false,
    canAccessQueue: async (_userId: string, queue: string) => queue !== "acquisition_support",
  } as unknown as AuthorizationService;
  const service = new SupportService(database, authorization);
  const queues = await service.listStaffQueues(userId);
  assert.deepEqual(queues.map((queue) => queue.queueKey), ["user_support", "finance"]);
});

test("owner is not misclassified as an acquisition manager by broad owner capabilities", async () => {
  let insertValues: unknown[] | undefined;
  const database = fakeDatabase(async (sql, values) => {
    if (sql.includes("SELECT ticket.id")) return { rows: [] };
    if (sql.includes("INSERT INTO support_tickets")) {
      insertValues = values;
      return { rows: [{ id: ticketId, ticket_number: "1008", status: "open", created_at: new Date("2026-12-16T00:00:00Z") }] };
    }
    return { rows: [] };
  });
  const ownerAuthorization = {
    hasRole: async (_userId: string, roleKey: string) => roleKey === "acquisition_manager" ? false : true,
    hasAllCapabilities: async () => true,
    canAccessQueue: async () => true,
  } as unknown as AuthorizationService;
  const service = new SupportService(database, ownerAuthorization);
  await service.createTicket(userId, {
    category: "profile",
    subject: "مشکل پروفایل",
    message: "در ویرایش پروفایل مشکل دارم",
    clientMessageId: "owner-ticket-request-12345",
  });
  assert.equal(insertValues?.[0], "user_support");
  assert.equal(insertValues?.[2], "user");
});
