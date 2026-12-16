import { test } from "node:test";
import assert from "node:assert/strict";
import { BadRequestException } from "@nestjs/common";
import { PayoutDestinationService } from "../src/modules/acquisition-wallet/payout-destination.service";
import type { DatabaseService } from "../src/modules/database/database.service";
import type { ConfigService } from "@nestjs/config";

const manager = "00000000-0000-4000-8000-000000000001";
const validSheba = "IR22000000000000000000000001";

function config(): ConfigService {
  return {
    get: (key: string, fallback?: string) =>
      key === "PAYOUT_ENCRYPTION_KEY" ? "ab".repeat(32) : fallback,
  } as unknown as ConfigService;
}

test("invalid Iranian Sheba is rejected before any database write", async () => {
  let queried = false;
  const database = {
    transaction: async () => { queried = true; throw new Error("database should not be called"); },
  } as unknown as DatabaseService;
  const service = new PayoutDestinationService(database, config());
  await assert.rejects(
    () => service.create(manager, "IR00000000000000000000000000", "Test Holder"),
    (error: unknown) => error instanceof BadRequestException,
  );
  assert.equal(queried, false);
});

test("payout destination stores encrypted bytes and returns only a masked Sheba", async () => {
  let encryptedPayloadObserved = false;
  const database = {
    transaction: async <T>(work: (client: unknown) => Promise<T>) =>
      work({
        query: async (sql: string, values?: unknown[]) => {
          if (sql.includes("INSERT INTO acquisition_payout_destinations")) {
            const payload = values?.[1];
            encryptedPayloadObserved = Buffer.isBuffer(payload) && payload.toString("utf8") !== validSheba;
            return { rows: [{
              id: "00000000-0000-4000-8000-000000000002",
              masked_sheba: "IR••••••••••••••••••••0001",
              holder_name: "Test Holder",
              is_verified: false,
              is_default: true,
              created_at: new Date(),
            }] };
          }
          return { rows: [] };
        },
      }),
  } as unknown as DatabaseService;
  const service = new PayoutDestinationService(database, config());
  const result = await service.create(manager, validSheba, "Test Holder");
  assert.equal(encryptedPayloadObserved, true);
  assert.equal(JSON.stringify(result).includes(validSheba), false);
  assert.equal(result.is_verified, false);
});
