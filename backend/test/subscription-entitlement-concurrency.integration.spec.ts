import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Pool, type PoolClient } from "pg";
import type { DatabaseService } from "../src/modules/database/database.service";
import type { PaymentProviderRegistry } from "../src/modules/payments/payment-provider.registry";
import type { VerifiedPaymentCallback } from "../src/modules/payments/payment-provider.types";
import { SubscriptionService } from "../src/modules/subscriptions/subscription.service";

const databaseUrl = process.env.DATABASE_URL;

test("concurrent payments for separate orders extend one user's map entitlement sequentially", {
  skip: !databaseUrl,
  timeout: 30_000,
}, async () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, max: 4 });
  try {
    const suffix = randomUUID().replace(/-/g, "");
    const userResult = await pool.query<{ id: string }>(
      \`INSERT INTO users
         (username, date_of_birth, age_verified_at, age_policy_version, status)
       VALUES ($1, DATE '1990-01-01', now(), '18-plus-v1', 'active')
       RETURNING id\`,
      ["entitlement_race_" + suffix.slice(0, 20)],
    );
    const userId = userResult.rows[0].id;

    const planResult = await pool.query<{ id: string; plan_key: string; duration_months: number }>(
      "SELECT id, plan_key, duration_months FROM subscription_plans WHERE duration_months = 3 LIMIT 1",
    );
    assert.equal(planResult.rowCount, 1, "the three-month plan seed must exist");
    const plan = planResult.rows[0];

    const providerKey = "entitlement-race-test";
    const orders: Array<{ id: string; providerOrderId: string; transactionId: string }> = [];
    for (let index = 0; index < 2; index += 1) {
      const providerOrderId = "order_" + suffix + "_" + index;
      const idempotencyKey = "test_subscription_idempotency_" + suffix + "_" + index;
      const inserted = await pool.query<{ id: string }>(
        \`INSERT INTO subscription_orders
           (user_id, plan_id, plan_key_snapshot, duration_months_snapshot,
            amount_irr_snapshot, currency_snapshot, idempotency_key,
            payment_provider, provider_order_id)
         VALUES ($1, $2, $3, $4, 1500000, 'IRR', $5, $6, $7)
         RETURNING id\`,
        [userId, plan.id, plan.plan_key, plan.duration_months, idempotencyKey, providerKey, providerOrderId],
      );
      orders.push({ id: inserted.rows[0].id, providerOrderId, transactionId: "txn_" + suffix + "_" + index });
    }

    const database = {
      transaction: async <T>(work: (client: PoolClient) => Promise<T>): Promise<T> => {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const result = await work(client);
          await client.query("COMMIT");
          return result;
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          throw error;
        } finally {
          client.release();
        }
      },
    } as unknown as DatabaseService;

    // This fake verifier is confined to this integration test and never
    // represents a configured payment provider or a real payment.
    const providers = {
      get: () => ({
        verifyCallback: async (payload: Record<string, unknown>) =>
          payload as unknown as VerifiedPaymentCallback,
      }),
    } as unknown as PaymentProviderRegistry;

    const service = new SubscriptionService(database, providers);
    const results = await Promise.all(
      orders.map((order) =>
        service.handlePaymentCallback(
          providerKey,
          {
            providerOrderId: order.providerOrderId,
            transactionId: order.transactionId,
            amountIrr: 1500000,
            currency: "IRR",
            status: "paid",
          },
          "synthetic-test-signature",
        ),
      ),
    );
    assert.deepEqual(results.map((item) => item.status), ["paid", "paid"]);

    const entitlements = await pool.query<{
      source_order_id: string;
      starts_at: Date;
      expires_at: Date;
      duration_is_three_months: boolean;
    }>(
      \`SELECT source_order_id, starts_at, expires_at,
              expires_at = starts_at + interval '3 months' AS duration_is_three_months
       FROM user_entitlements
       WHERE user_id = $1 AND source_order_id = ANY($2::uuid[])
       ORDER BY starts_at ASC\`,
      [userId, orders.map((order) => order.id)],
    );

    assert.equal(entitlements.rowCount, 2, "both verified orders must create exactly one entitlement");
    assert.equal(entitlements.rows[0].duration_is_three_months, true);
    assert.equal(entitlements.rows[1].duration_is_three_months, true);
    assert.equal(
      entitlements.rows[1].starts_at.getTime(),
      entitlements.rows[0].expires_at.getTime(),
      "the second entitlement must start when the first ends, not overlap it",
    );

    const transactions = await pool.query<{ count: string }>(
      \`SELECT COUNT(*)::text AS count
       FROM payment_transactions
       WHERE provider = $1 AND order_id = ANY($2::uuid[]) AND status = 'verified'\`,
      [providerKey, orders.map((order) => order.id)],
    );
    assert.equal(transactions.rows[0].count, "2");
  } finally {
    await pool.end();
  }
});
