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
  assert.ok(fixture.seen[0].sql.includes("SUM(o.amount_minor)"));
  assert.ok(fixture.seen[0].sql.includes("SUM(pr.amount_minor)"));
  assert.ok(fixture.seen[0].sql.includes("commissionBaseAmountMinor"));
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


test("acquisition breakdown returns every link, including links with no sales, and counts attributed signups", async () => {
  const fixture = serviceWithQuery(async (sql) => {
    assert.ok(sql.includes("FROM acquisition_links al"));
    assert.ok(sql.includes("LEFT JOIN referral_commission_ledger"));
    assert.ok(sql.includes("LEFT JOIN LATERAL"));
    assert.ok(sql.includes("user_acquisition_attribution"));
    assert.ok(sql.includes("attributedSignupCount"));
    assert.ok(sql.includes("SUM(o.amount_minor)"));
    assert.ok(sql.includes("SUM(pr.amount_minor)"));
    assert.ok(sql.includes("commissionBaseAmountMinor"));
    return {
      rows: [{
        acquisitionLinkId: "link-1",
        linkCode: "LINK_001",
        attributedSignupCount: 12,
        grossSalesAmountMinor: "0",
        managerGrossShareAmountMinor: "0",
        managerDeductionAmountMinor: "0",
        managerNetAmountMinor: "0",
      }],
      rowCount: 1,
    };
  });

  const result = await fixture.service.getAcquisitionBreakdown({
    startDate: "2026-12-01",
    endDate: "2026-12-06",
    managerId: "11111111-1111-4111-8111-111111111111",
  });

  assert.equal(result.rows[0].attributedSignupCount, 12);
  assert.deepEqual(fixture.seen[0].values, [
    "2026-12-01",
    "2026-12-06",
    "11111111-1111-4111-8111-111111111111",
  ]);
});


test("sales reports distinguish gross customer payments, refunds, VAT, and commission base", async () => {
  const fixture = serviceWithQuery(async (sql) => {
    assert.ok(sql.includes("SUM(o.amount_minor) FILTER (WHERE l.event_type = 'sale')"));
    assert.ok(sql.includes("SUM(o.vat_amount_minor) FILTER (WHERE l.event_type = 'sale')"));
    assert.ok(sql.includes("SUM(pr.amount_minor) FILTER (WHERE l.event_type = 'refund')"));
    assert.ok(sql.includes("SUM(l.eligible_base_amount_minor)"));
    return {
      rows: [{
        grossSalesAmountMinor: "1250000",
        refundAmountMinor: "250000",
        netSalesAmountMinor: "1000000",
        vatAmountMinor: "100000",
        commissionBaseAmountMinor: "900000",
      }],
      rowCount: 1,
    };
  });

  const result = await fixture.service.getSummary({});
  assert.equal(result.currencies[0].grossSalesAmountMinor, "1250000");
  assert.equal(result.currencies[0].refundAmountMinor, "250000");
  assert.equal(result.currencies[0].netSalesAmountMinor, "1000000");
  assert.equal(result.currencies[0].vatAmountMinor, "100000");
  assert.equal(result.currencies[0].commissionBaseAmountMinor, "900000");
});
