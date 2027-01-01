import type { StoriesExpiryWorker } from "../modules/stories/stories-expiry.worker";

export type StoriesExpiryBatchResult = Awaited<ReturnType<StoriesExpiryWorker["runBatch"]>>;

export type StoriesExpiryDrainResult = {
  expired: number;
  staleIntents: number;
  attempted: number;
  deleted: number;
  failed: number;
  batches: number;
  moreMayRemain: boolean;
};

export async function drainStoriesExpiry(
  worker: Pick<StoriesExpiryWorker, "runBatch">,
  batchSize: number,
  maxBatches: number,
): Promise<StoriesExpiryDrainResult> {
  const total: StoriesExpiryDrainResult = {
    expired: 0,
    staleIntents: 0,
    attempted: 0,
    deleted: 0,
    failed: 0,
    batches: 0,
    moreMayRemain: false,
  };

  for (let index = 0; index < maxBatches; index += 1) {
    const batch: StoriesExpiryBatchResult = await worker.runBatch(batchSize);
    total.expired += batch.expired;
    total.staleIntents += batch.staleIntents;
    total.attempted += batch.attempted;
    total.deleted += batch.deleted;
    total.failed += batch.failed;
    total.batches += 1;

    if (!batch.moreMayRemain) return total;
  }

  total.moreMayRemain = true;
  return total;
}
