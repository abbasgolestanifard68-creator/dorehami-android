import { test } from "node:test";
import assert from "node:assert/strict";
import { BadRequestException } from "@nestjs/common";
import { FinanceReportingService } from "../src/modules/finance/finance-reporting.service";
import type { DatabaseService } from "../src/modules/database/database.service";

type QueryHandler = (sql: string, values?: unknown[]) => Promise<{ rows: any[]; rowCount: number }>;

function serviceWithQuery(handler: QueryHandler) {
  const seen: Array<{ sql: string; values?: unknown[] }> = [];
  const database = {
    transaction: async (work: (client: { query: QueryHandler }) => Promise<unknown>) =>
      work({
        query: async (sql: string, values?: unknown[]) => {
          seen.push({ sql, values });
          return handler(sql, values);
        },
      }),
  } as unknown as DatabaseService;
  return { service: new FinanceReportingService(database), seen };
}

test("manager summary forces scope from authenticated user and uses Tehran calendar-day bounds", async () => {
  const fixture = serviceWithQuery(async () => ({
    rows: [{ currencyCode: "IRR", grossSalesAmountMinor: "100000" }],
    rowCount: 1,
  }));

  const result = await fixture.service.getSummary(
    { day: "2026-12-06" },
    "manager-authenticated-user",
  );

  assert.equal(result.timeZone, "Asia/Tehran");
  assert.equal(fixture.seen.length, 1);
  assert.ok(fixture.seen[0].sql.includes("l.manager_user_id = $3::uuid"));
  assert.ok(fixture.seen[0].sql.includes("AT TIME ZONE 'Asia/Tehran'"));
  assert.deepEqual(fixture.seen[0].values, [
    "2026-12-06",
    "2026-12-06",
    "manager-authenticated-user",
  ]);
});

test("date filters reject day combined with a range", async () => {
  const fixture = serviceWithQuery(async () => ({ rows: [], rowCount: 0 }));

  await assert.rejects(
    () => fixture.service.getSummary({
      day: "2026-12-06",
      startDate: "2026-12-01",
      endDate: "2026-12-06",
    }),
    (error: unknown) => error instanceof BadRequestException,
  );
  assert.equal(fixture.seen.length, 0);
});

test("date filters reject an incomplete range", async () => {
  const fixture = serviceWithQuery(async () => ({ rows: [], rowCount: 0 }));

  await assert.rejects(
    () => fixture.service.getSummary({ startDate: "2026-12-01" }),
    (error: unknown) => error instanceof BadRequestException,
  );
  assert.equal(fixture.seen.length, 0);
});

test("date filters reject impossible calendar dates", async () => {
  const fixture = serviceWithQuery(async () => ({ rows: [], rowCount: 0 }));

  await assert.rejects(
    () => fixture.service.getSummary({ day: "2026-02-30" }),
    (error: unknown) => error instanceof BadRequestException,
  );
  assert.equal(fixture.seen.length, 0);
});

test("date ranges reject end dates earlier than start dates", async () => {
  const fixture = serviceWithQuery(async () => ({ rows: [], rowCount: 0 }));

  await assert.rejects(
    () => fixture.service.getSummary({
      startDate: "2026-12-07",
      endDate: "2026-12-06",
    }),
    (error: unknown) => error instanceof BadRequestException,
  );
  assert.equal(fixture.seen.length, 0);
});

test("admin filters are parameterized and include manager, link, status, and product filters", async () => {
  const fixture = serviceWithQuery(async () => ({ rows: [], rowCount: 0 }));

  await fixture.service.getSummary({
    startDate: "2026-12-01",
    endDate: "2026-12-06",
    managerId: "11111111-1111-4111-8111-111111111111",
    acquisitionLinkId: "22222222-2222-4222-8222-222222222222",
    orderStatus: "paid",
    productCode: "map_monthly",
  });

  assert.deepEqual(fixture.seen[0].values, [
    "2026-12-01",
    "2026-12-06",
    "11111111-1111-4111-8111-111111111111",
    "22222222-2222-4222-8222-222222222222",
    "paid",
    "map_monthly",
  ]);
  assert.ok(fixture.seen[0].sql.includes("l.manager_user_id = $3::uuid"));
  assert.ok(fixture.seen[0].sql.includes("l.acquisition_link_id = $4::uuid"));
  assert.ok(fixture.seen[0].sql.includes("o.status = $5"));
  assert.ok(fixture.seen[0].sql.includes("o.product_code = $6"));
});

test("manager ID filters are ignored when an authenticated manager scope is provided", async () => {
  const fixture = serviceWithQuery(async () => ({ rows: [], rowCount: 0 }));

  await fixture.service.getSummary(
    { managerId: "11111111-1111-4111-8111-111111111111" },
    "authenticated-manager-id",
  );

  assert.deepEqual(fixture.seen[0].values, ["authenticated-manager-id"]);
});

test("ledger pagination is parameterized and bounded by the DTO", async () => {
  const fixture = serviceWithQuery(async () => ({ rows: [], rowCount: 0 }));

  await fixture.service.getLedger({ day: "2026-12-06" }, 2, 25, "manager-1");

  assert.deepEqual(fixture.seen[0].values, [
    "2026-12-06",
    "2026-12-06",
    "manager-1",
    25,
    25,
  ]);
  assert.ok(fixture.seen[0].sql.includes("LIMIT $4"));
  assert.ok(fixture.seen[0].sql.includes("OFFSET $5"));
});


test("summary separates actual paid sales and confirmed refunds from the commission base", async () => {
  const fixture = serviceWithQuery(async () => ({
    rows: [{
      currencyCode: "IRR",
      grossSalesAmountMinor: "120000",
      vatAmountMinor: "10000",
      refundAmountMinor: "20000",
      netSalesAmountMinor: "100000",
      netEligibleCommissionBaseAmountMinor: "90000",
    }],
    rowCount: 1,
  }));

  const result = await fixture.service.getSummary({ day: "2026-12-06" });

  assert.equal(result.currencies[0].grossSalesAmountMinor, "120000");
  assert.equal(result.currencies[0].vatAmountMinor, "10000");
  assert.equal(result.currencies[0].refundAmountMinor, "20000");
  assert.equal(result.currencies[0].netSalesAmountMinor, "100000");
  assert.equal(result.currencies[0].netEligibleCommissionBaseAmountMinor, "90000");
  assert.ok(fixture.seen[0].sql.includes('SUM(o.amount_minor) FILTER (WHERE l.event_type = \'sale\')'));
  assert.ok(fixture.seen[0].sql.includes('SUM(o.vat_amount_minor) FILTER (WHERE l.event_type = \'sale\')'));
  assert.ok(fixture.seen[0].sql.includes('SUM(pr.amount_minor) FILTER (WHERE l.event_type = \'refund\')'));
  assert.ok(fixture.seen[0].sql.includes("LEFT JOIN payment_refunds pr"));
  assert.ok(fixture.seen[0].sql.includes("pr.status = 'confirmed'"));
});

test("acquisition breakdown uses paid order totals and confirmed refund amounts per link", async () => {
  const fixture = serviceWithQuery(async () => ({
    rows: [{
      currencyCode: "IRR",
      managerId: "manager-1",
      acquisitionLinkId: "link-1",
      grossSalesAmountMinor: "120000",
      vatAmountMinor: "10000",
      refundAmountMinor: "20000",
      netSalesAmountMinor: "100000",
      netEligibleCommissionBaseAmountMinor: "90000",
    }],
    rowCount: 1,
  }));

  const result = await fixture.service.getAcquisitionBreakdown({
    acquisitionLinkId: "22222222-2222-4222-8222-222222222222",
  });

  assert.equal(result.rows[0].grossSalesAmountMinor, "120000");
  assert.equal(result.rows[0].vatAmountMinor, "10000");
  assert.equal(result.rows[0].refundAmountMinor, "20000");
  assert.equal(result.rows[0].netSalesAmountMinor, "100000");
  assert.ok(fixture.seen[0].sql.includes("LEFT JOIN payment_refunds pr"));
  assert.ok(fixture.seen[0].sql.includes('AS "netEligibleCommissionBaseAmountMinor"'));
});
