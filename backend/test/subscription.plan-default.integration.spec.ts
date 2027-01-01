import { test } from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;

test("map subscription plans stay hidden until an administrator activates a priced plan", {
  skip: !databaseUrl,
}, async () => {
  if (!databaseUrl) return;
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    const seeded = await pool.query<{
      is_active: boolean;
      price_irr: string | null;
    }>(
      "SELECT is_active, price_irr FROM subscription_plans WHERE plan_key = 'map_3_months'",
    );
    assert.equal(seeded.rowCount, 1);
    assert.equal(seeded.rows[0].is_active, false);
    assert.equal(seeded.rows[0].price_irr, "1500000");

    const approved = await pool.query<{ plan_key: string; duration_months: number; price_irr: string; is_active: boolean }>(
      "SELECT plan_key, duration_months, price_irr, is_active FROM subscription_plans WHERE plan_key = ANY($1::text[]) ORDER BY duration_months",
      [["map_1_month", "map_3_months", "map_12_months"]],
    );
    assert.deepEqual(
      approved.rows.map((row) => [row.plan_key, row.duration_months, row.price_irr, row.is_active]),
      [
        ["map_1_month", 1, "500000", false],
        ["map_3_months", 3, "1500000", false],
        ["map_12_months", 12, "10000000", false],
      ],
    );

    const purchasable = await pool.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM subscription_plans WHERE is_active = true AND price_irr IS NOT NULL",
    );
    assert.equal(purchasable.rows[0].count, "0");
  } finally {
    await pool.end();
  }
});
