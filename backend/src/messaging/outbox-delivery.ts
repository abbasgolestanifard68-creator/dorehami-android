import { assertRedisDeliveryAccepted, toRedisMessage, type MessagingOutboxEvent } from "./outbox-policy";

export type DeliverableOutboxRow = MessagingOutboxEvent & {
  attempts: number;
  lock_token: string;
};

export type OutboxDeliveryDependencies = {
  publish: (channel: string, message: string) => Promise<number>;
  markPublished: (row: DeliverableOutboxRow) => Promise<void>;
  markFailed: (row: DeliverableOutboxRow) => Promise<void>;
};

export type OutboxDeliveryResult = "published" | "retry_scheduled";

/**
 * At-least-once delivery boundary. If publish succeeds but the database
 * acknowledgement fails, the row is retried and consumers may see a duplicate.
 */
export async function deliverOutboxRow(
  row: DeliverableOutboxRow,
  channel: string,
  dependencies: OutboxDeliveryDependencies,
): Promise<OutboxDeliveryResult> {
  try {
    const event = toRedisMessage(row);
    const subscriberCount = await dependencies.publish(channel, JSON.stringify(event));
    assertRedisDeliveryAccepted(subscriberCount);
    await dependencies.markPublished(row);
    return "published";
  } catch {
    await dependencies.markFailed(row);
    return "retry_scheduled";
  }
}

export async function processOutboxBatch<T>(
  rows: T[],
  isStopping: () => boolean,
  deliver: (row: T) => Promise<void>,
  release: (row: T) => Promise<void>,
): Promise<void> {
  for (const row of rows) {
    if (isStopping()) {
      await release(row);
      continue;
    }
    await deliver(row);
  }
}
