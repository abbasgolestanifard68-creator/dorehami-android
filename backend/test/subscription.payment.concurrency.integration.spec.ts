import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { ConfigService } from "@nestjs/config";
import { DatabaseService } from "../src/modules/database/database.service";
import { SubscriptionService } from "../src/modules/subscriptions/subscription.service";
import type { PaymentProviderRegistry } from "../src/modules/payments/payment-provider.registry";

const databaseUrl = process.env.DATABASE_URL;

test("concurrent verified callbacks for distinct orders extend one user's entitlement serially", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;
  const pool = new Pool({ connectionString: databaseUrl, max: 8 });
  let database: DatabaseService | undefined;
  let userId: string | null = null;
  let orderIds: string[] = [];
  try {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 12);
    const insertedUser = await pool.query(
      \`INSERT INTO users (username, age_verified_at, age_policy_version)
       VALUES ($1, now(), 'test') RETURNING id\`,
      [\`sub_\${suffix}\`],
    );
    const testUserId = insertedUser.rows[0].id as string;
    userId = testUserId;

    const plan = await pool.query(
      "SELECT id FROM subscription_plans WHERE plan_key = 'map_3_months' LIMIT 1",
    );
    assert.ok(plan.rows[0]?.id, "the baseline 3-month map plan must exist");

    const orders = await pool.query(
      \`INSERT INTO subscription_orders
         (user_id, plan_id, plan_key_snapshot, duration_months_snapshot,
          amount_irr_snapshot, currency_snapshot, idempotency_key,
          payment_provider, provider_order_id)
       VALUES
         ($1, $2, 'map_3_months', 3, 1500000, 'IRR', $3, 'test-provider', $4),
         ($1, $2, 'map_3_months', 3, 1500000, 'IRR', $5, 'test-provider', $6)
       RETURNING id, provider_order_id\`,
      [
        testUserId,
        plan.rows[0].id,
        \`idempotency-a-\${suffix}\`,
        \`provider-order-a-\${suffix}\`,
        \`idempotency-b-\${suffix}\`,
        \`provider-order-b-\${suffix}\`,
      ],
    );
    orderIds = orders.rows.map((row) => row.id as string);
    assert.equal(orderIds.length, 2);

    const config = { get: (key: string) => key === "DATABASE_URL" ? databaseUrl : undefined } as unknown as ConfigService;
    database = new DatabaseService(config);
    const subscriptions = new SubscriptionService(database, {} as PaymentProviderRegistry);

    const results = await Promise.all(orders.rows.map((order, index) =>
      (subscriptions as any).applyVerifiedPayment("test-provider", {
        providerOrderId: order.provider_order_id,
        transactionId: \`provider-transaction-\${index}-\${suffix}\`,
        amountIrr: 1500000,
        currency: "IRR",
        status: "paid",
      }),
    ));
    assert.equal(results.every((result: { status: string }) => result.status === "paid"), true);

    const entitlements = await pool.query(
      \`SELECT source_order_id, starts_at, expires_at
       FROM user_entitlements
       WHERE user_id = $1 AND entitlement_key = 'map' AND revoked_at IS NULL
       ORDER BY starts_at ASC\`,
      [testUserId],
    );
    assert.equal(entitlements.rowCount, 2);
    const first = entitlements.rows[0];
    const second = entitlements.rows[1];
    assert.ok(new Date(first.expires_at).getTime() <= new Date(second.starts_at).getTime(),
      "the second entitlement must start no earlier than the first entitlement expires");
  } finally {
    if (orderIds.length) {
      await pool.query("DELETE FROM user_entitlements WHERE source_order_id = ANY($1::uuid[])", [orderIds]);
      await pool.query("DELETE FROM payment_transactions WHERE order_id = ANY($1::uuid[])", [orderIds]);
      await pool.query("DELETE FROM subscription_events WHERE order_id = ANY($1::uuid[])", [orderIds]);
      await pool.query("DELETE FROM audit_logs WHERE target_type = 'subscription_order' AND target_id = ANY($1::text[])", [orderIds]);
      await pool.query("DELETE FROM subscription_orders WHERE id = ANY($1::uuid[])", [orderIds]);
    }
    if (userId) await pool.query("DELETE FROM users WHERE id = $1", [userId]);
    await database?.onModuleDestroy();
    await pool.end();
  }
});
