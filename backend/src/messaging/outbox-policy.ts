export type MessagingOutboxEvent = {
  id: string;
  event_type: string;
  conversation_id: string;
  message_id: string;
  payload: Record<string, unknown>;
};

export function boundedInteger(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

export function assertRedisDeliveryAccepted(subscriberCount: number): void {
  if (!Number.isInteger(subscriberCount) || subscriberCount < 1) {
    throw new Error("OUTBOX_NO_REDIS_SUBSCRIBERS");
  }
}

export function retryDelaySeconds(nextAttempt: number): number {
  if (!Number.isInteger(nextAttempt) || nextAttempt < 1) throw new RangeError("nextAttempt must be a positive integer");
  return Math.min(300, 2 ** Math.min(nextAttempt, 8));
}

export function toRedisMessage(row: MessagingOutboxEvent): {
  eventId: string;
  eventType: "message.created";
  conversationId: string;
  messageId: string;
  createdAt: unknown;
} {
  if (row.event_type !== "message.created") throw new Error("OUTBOX_EVENT_TYPE_UNSUPPORTED");
  if (!row.payload || typeof row.payload !== "object" || Array.isArray(row.payload)) {
    throw new Error("OUTBOX_PAYLOAD_INVALID");
  }
  return {
    eventId: row.id,
    eventType: "message.created",
    conversationId: row.conversation_id,
    messageId: row.message_id,
    createdAt: row.payload.createdAt,
  };
}
