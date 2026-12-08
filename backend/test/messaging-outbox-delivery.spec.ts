import { test } from "node:test";
import assert from "node:assert/strict";
import { deliverOutboxRow, processOutboxBatch, type DeliverableOutboxRow } from "../src/messaging/outbox-delivery";

const row: DeliverableOutboxRow = {
  id: "event-123",
  event_type: "message.created",
  conversation_id: "conversation-456",
  message_id: "message-789",
  payload: { createdAt: "2026-12-08T10:00:00.000Z", body: "must never be published" },
  attempts: 0,
  lock_token: "lock-token",
};

test("Redis outage schedules retry and never acknowledges the row", async () => {
  let acknowledgements = 0;
  let retries = 0;
  const result = await deliverOutboxRow(row, "dorehami:test:outbox", {
    publish: async () => { throw new Error("simulated Redis outage"); },
    markPublished: async () => { acknowledgements += 1; },
    markFailed: async () => { retries += 1; },
  });
  assert.equal(result, "retry_scheduled");
  assert.equal(acknowledgements, 0);
  assert.equal(retries, 1);
});

test("zero Redis subscribers schedules retry without marking the event published", async () => {
  let acknowledgements = 0;
  let retries = 0;
  const result = await deliverOutboxRow(row, "dorehami:test:outbox", {
    publish: async () => 0,
    markPublished: async () => { acknowledgements += 1; },
    markFailed: async () => { retries += 1; },
  });
  assert.equal(result, "retry_scheduled");
  assert.equal(acknowledgements, 0);
  assert.equal(retries, 1);
});

test("publish followed by acknowledgement failure retries with the same event id (at-least-once)", async () => {
  const deliveries: Array<{ channel: string; eventId: string; bodyIncluded: boolean }> = [];
  let acknowledgementAttempts = 0;
  let retryUpdates = 0;
  const dependencies = {
    publish: async (channel: string, message: string) => {
      const parsed = JSON.parse(message) as Record<string, unknown>;
      deliveries.push({
        channel,
        eventId: String(parsed.eventId),
        bodyIncluded: "body" in parsed,
      });
      return 1;
    },
    markPublished: async () => {
      acknowledgementAttempts += 1;
      if (acknowledgementAttempts === 1) throw new Error("simulated database acknowledgement failure");
    },
    markFailed: async () => { retryUpdates += 1; },
  };

  const first = await deliverOutboxRow(row, "dorehami:test:outbox", dependencies);
  const second = await deliverOutboxRow(row, "dorehami:test:outbox", dependencies);

  assert.equal(first, "retry_scheduled");
  assert.equal(second, "published");
  assert.equal(retryUpdates, 1);
  assert.equal(acknowledgementAttempts, 2);
  assert.equal(deliveries.length, 2);
  assert.equal(deliveries[0].eventId, deliveries[1].eventId);
  assert.ok(deliveries.every((delivery) => delivery.channel === "dorehami:test:outbox"));
  assert.ok(deliveries.every((delivery) => !delivery.bodyIncluded));
});

test("failure to persist retry state propagates so the lease can recover the row", async () => {
  await assert.rejects(
    () => deliverOutboxRow(row, "dorehami:test:outbox", {
      publish: async () => { throw new Error("simulated Redis outage"); },
      markPublished: async () => undefined,
      markFailed: async () => { throw new Error("simulated database outage"); },
    }),
    /simulated database outage/,
  );
});

test("graceful shutdown finishes the in-flight row and releases unprocessed leases", async () => {
  let stopping = false;
  let signalStarted!: () => void;
  let unblockDelivery!: () => void;
  const started = new Promise<void>((resolve) => { signalStarted = resolve; });
  const blocked = new Promise<void>((resolve) => { unblockDelivery = resolve; });
  const delivered: string[] = [];
  const released: string[] = [];

  const processing = processOutboxBatch(
    [{ id: "one" }, { id: "two" }, { id: "three" }],
    () => stopping,
    async (item) => {
      delivered.push(item.id);
      if (item.id === "one") {
        signalStarted();
        await blocked;
      }
    },
    async (item) => { released.push(item.id); },
  );

  await started;
  stopping = true;
  unblockDelivery();
  await processing;

  assert.deepEqual(delivered, ["one"]);
  assert.deepEqual(released, ["two", "three"]);
});
