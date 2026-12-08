import { test } from "node:test";
import assert from "node:assert/strict";
import { assertRedisDeliveryAccepted, boundedInteger, retryDelaySeconds, toRedisMessage } from "../src/messaging/outbox-policy";

test("worker numeric settings are bounded and fall back safely", () => {
  assert.equal(boundedInteger("25", 10, 1, 100), 25);
  assert.equal(boundedInteger("0", 10, 1, 100), 10);
  assert.equal(boundedInteger("101", 10, 1, 100), 10);
  assert.equal(boundedInteger("2.5", 10, 1, 100), 10);
  assert.equal(boundedInteger(undefined, 10, 1, 100), 10);
});

test("outbox acknowledgement requires at least one active Redis subscriber", () => {
  assert.doesNotThrow(() => assertRedisDeliveryAccepted(1));
  assert.doesNotThrow(() => assertRedisDeliveryAccepted(3));
  assert.throws(() => assertRedisDeliveryAccepted(0), /NO_REDIS_SUBSCRIBERS/);
  assert.throws(() => assertRedisDeliveryAccepted(-1), /NO_REDIS_SUBSCRIBERS/);
  assert.throws(() => assertRedisDeliveryAccepted(Number.NaN), /NO_REDIS_SUBSCRIBERS/);
});

test("retry delay grows exponentially and is capped at five minutes", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 12].map(retryDelaySeconds), [2, 4, 8, 16, 32, 64, 128, 256, 256]);
  assert.throws(() => retryDelaySeconds(0), /positive integer/);
});

test("Redis event contains identifiers and timestamp only", () => {
  const event = toRedisMessage({
    id: "event-1",
    event_type: "message.created",
    conversation_id: "conversation-1",
    message_id: "message-1",
    payload: {
      conversationId: "conversation-1",
      messageId: "message-1",
      createdAt: "2026-12-07T10:00:00.000Z",
      body: "private message text",
      senderId: "private-user-id",
    },
  });
  assert.deepEqual(event, {
    eventId: "event-1",
    eventType: "message.created",
    conversationId: "conversation-1",
    messageId: "message-1",
    createdAt: "2026-12-07T10:00:00.000Z",
  });
  assert.equal("body" in event, false);
  assert.equal("senderId" in event, false);
});

test("unknown event types and malformed payloads are rejected", () => {
  assert.throws(() => toRedisMessage({
    id: "event-2",
    event_type: "user.deleted",
    conversation_id: "conversation-1",
    message_id: "message-1",
    payload: {},
  }), /UNSUPPORTED/);
  assert.throws(() => toRedisMessage({
    id: "event-3",
    event_type: "message.created",
    conversation_id: "conversation-1",
    message_id: "message-1",
    payload: [] as unknown as Record<string, unknown>,
  }), /PAYLOAD_INVALID/);
});
