import { BadRequestException, Injectable } from "@nestjs/common";
import { DatabaseService } from "../database/database.service";
import type {
  AdminFinanceLedgerQueryDto,
  AdminFinanceReportFiltersDto,
  FinanceReportFiltersDto,
  ManagerFinanceLedgerQueryDto,
} from "./dto/finance-report-query.dto";

type FinanceFilters = FinanceReportFiltersDto & {
  managerId?: string;
};

type SqlWhere = {
  clause: string;
  values: unknown[];
};

const PRODUCT_TIME_ZONE = "Asia/Tehran";

function validateCalendarDate(value: string, field: string): void {
  const parsed = new Date(value + "T00:00:00.000Z");
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException({
      code: "INVALID_FINANCE_DATE",
      message: field + " must be a real calendar date in YYYY-MM-DD format.",
    });
  }
}

function validateFilters(filters: FinanceFilters): void {
  const hasRangeStart = Boolean(filters.startDate);
  const hasRangeEnd = Boolean(filters.endDate);

  if (filters.day && (hasRangeStart || hasRangeEnd)) {
    throw new BadRequestException({
      code: "AMBIGUOUS_FINANCE_DATE_FILTER",
      message: "Use either day or a complete startDate/endDate range.",
    });
  }
  if (hasRangeStart !== hasRangeEnd) {
    throw new BadRequestException({
      code: "INCOMPLETE_FINANCE_DATE_RANGE",
      message: "Both startDate and endDate are required for a date range.",
    });
  }

  if (filters.day) validateCalendarDate(filters.day, "day");
  if (filters.startDate) validateCalendarDate(filters.startDate, "startDate");
  if (filters.endDate) validateCalendarDate(filters.endDate, "endDate");
  if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
    throw new BadRequestException({
      code: "INVALID_FINANCE_DATE_RANGE",
      message: "startDate must not be later than endDate.",
    });
  }
}

function buildWhere(filters: FinanceFilters, forcedManagerId?: string): SqlWhere {
  validateFilters(filters);
  const clauses: string[] = [];
  const values: unknown[] = [];
  const add = (sql: (placeholder: string) => string, value: unknown) => {
    values.push(value);
    clauses.push(sql("$" + values.length));
  };

  const startDate = filters.day ?? filters.startDate;
  const endDate = filters.day ?? filters.endDate;
  if (startDate) {
    add((p) => "l.created_at >= (" + p + "::date::timestamp AT TIME ZONE '" + PRODUCT_TIME_ZONE + "')", startDate);
    add((p) => "l.created_at < ((" + p + "::date + 1)::timestamp AT TIME ZONE '" + PRODUCT_TIME_ZONE + "')", endDate);
  }

  const managerId = forcedManagerId ?? filters.managerId;
  if (managerId) add((p) => "l.manager_user_id = " + p + "::uuid", managerId);
  if (filters.acquisitionLinkId) {
    add((p) => "l.acquisition_link_id = " + p + "::uuid", filters.acquisitionLinkId);
  }
  if (filters.orderStatus) add((p) => "o.status = " + p, filters.orderStatus);
  if (filters.productCode) add((p) => "o.product_code = " + p, filters.productCode);

  return {
    clause: clauses.length ? "WHERE " + clauses.join(" AND ") : "",
    values,
  };
}

@Injectable()
export class FinanceReportingService {
  constructor(private readonly database: DatabaseService) {}

  async getSummary(filters: FinanceFilters, forcedManagerId?: string) {
    const where = buildWhere(filters, forcedManagerId);
    const result = await this.database.transaction((client) =>
      client.query(
        `SELECT
           l.currency_code AS "currencyCode",
           COALESCE(SUM(o.amount_minor) FILTER (WHERE l.event_type = 'sale'), 0)::text AS "grossSalesAmountMinor",
           COALESCE(SUM(o.vat_amount_minor) FILTER (WHERE l.event_type = 'sale'), 0)::text AS "vatAmountMinor",
           COALESCE(SUM(pr.amount_minor) FILTER (WHERE l.event_type = 'refund'), 0)::text AS "refundAmountMinor",
           (
             COALESCE(SUM(o.amount_minor) FILTER (WHERE l.event_type = 'sale'), 0)
             - COALESCE(SUM(pr.amount_minor) FILTER (WHERE l.event_type = 'refund'), 0)
           )::text AS "netSalesAmountMinor",
           COALESCE(SUM(l.eligible_base_amount_minor), 0)::text AS "netEligibleCommissionBaseAmountMinor",
           COALESCE(SUM(l.manager_gross_share_minor), 0)::text AS "managerGrossShareAmountMinor",
           COALESCE(SUM(l.dorehami_gross_share_minor), 0)::text AS "dorehamiGrossShareAmountMinor",
           COALESCE(SUM(l.manager_tax_amount_minor), 0)::text AS "managerDeductionAmountMinor",
           COALESCE(SUM(l.manager_net_amount_minor), 0)::text AS "managerNetAmountMinor",
           COUNT(DISTINCT l.order_id) FILTER (WHERE l.event_type = 'sale')::int AS "paidOrderCount",
           COUNT(*) FILTER (WHERE l.event_type = 'refund')::int AS "refundEventCount",
           COUNT(*)::int AS "ledgerEventCount",
           MAX(l.created_at) AS "lastUpdatedAt"
         FROM referral_commission_ledger l
         JOIN subscription_orders o ON o.id = l.order_id
         LEFT JOIN payment_refunds pr
           ON pr.id = l.refund_id AND pr.status = 'confirmed'
         ${where.clause}
         GROUP BY l.currency_code
         ORDER BY l.currency_code`,
        where.values,
      ),
    );

    return {
      timeZone: PRODUCT_TIME_ZONE,
      filters: {
        day: filters.day ?? null,
        startDate: filters.startDate ?? null,
        endDate: filters.endDate ?? null,
        managerId: forcedManagerId ?? filters.managerId ?? null,
        acquisitionLinkId: filters.acquisitionLinkId ?? null,
        orderStatus: filters.orderStatus ?? null,
        productCode: filters.productCode ?? null,
      },
      currencies: result.rows,
    };
  }

  async getAcquisitionBreakdown(filters: AdminFinanceReportFiltersDto) {
    const where = buildWhere(filters);
    const result = await this.database.transaction((client) =>
      client.query(
        `SELECT
           l.currency_code AS "currencyCode",
           l.manager_user_id AS "managerId",
           COALESCE(NULLIF(BTRIM(u.first_name || ' ' || u.last_name), ''), u.username, 'بدون مدیر') AS "managerLabel",
           l.acquisition_link_id AS "acquisitionLinkId",
           al.code AS "linkCode",
           COALESCE(SUM(o.amount_minor) FILTER (WHERE l.event_type = 'sale'), 0)::text AS "grossSalesAmountMinor",
           COALESCE(SUM(o.vat_amount_minor) FILTER (WHERE l.event_type = 'sale'), 0)::text AS "vatAmountMinor",
           COALESCE(SUM(pr.amount_minor) FILTER (WHERE l.event_type = 'refund'), 0)::text AS "refundAmountMinor",
           (
             COALESCE(SUM(o.amount_minor) FILTER (WHERE l.event_type = 'sale'), 0)
             - COALESCE(SUM(pr.amount_minor) FILTER (WHERE l.event_type = 'refund'), 0)
           )::text AS "netSalesAmountMinor",
           COALESCE(SUM(l.eligible_base_amount_minor), 0)::text AS "netEligibleCommissionBaseAmountMinor",
           COALESCE(SUM(l.manager_gross_share_minor), 0)::text AS "managerGrossShareAmountMinor",
           COALESCE(SUM(l.manager_tax_amount_minor), 0)::text AS "managerDeductionAmountMinor",
           COALESCE(SUM(l.manager_net_amount_minor), 0)::text AS "managerNetAmountMinor",
           COUNT(DISTINCT l.order_id) FILTER (WHERE l.event_type = 'sale')::int AS "paidOrderCount"
         FROM referral_commission_ledger l
         JOIN subscription_orders o ON o.id = l.order_id
         LEFT JOIN payment_refunds pr
           ON pr.id = l.refund_id AND pr.status = 'confirmed'
         LEFT JOIN users u ON u.id = l.manager_user_id
         LEFT JOIN acquisition_links al ON al.id = l.acquisition_link_id
         ${where.clause}
         GROUP BY l.currency_code, l.manager_user_id, u.first_name, u.last_name, u.username, l.acquisition_link_id, al.code
         ORDER BY l.currency_code, "managerLabel", al.code NULLS LAST`,
        where.values,
      ),
    );
    return { timeZone: PRODUCT_TIME_ZONE, rows: result.rows };
  }

  async getLedger(
    filters: FinanceFilters,
    page = 1,
    pageSize = 50,
    forcedManagerId?: string,
  ) {
    const where = buildWhere(filters, forcedManagerId);
    const paginationValues = [...where.values, pageSize, (page - 1) * pageSize];
    const result = await this.database.transaction((client) =>
      client.query(
        `SELECT
           l.id AS "ledgerEntryId",
           l.order_id AS "orderId",
           o.order_number AS "orderNumber",
           l.refund_id AS "refundId",
           l.event_type AS "eventType",
           l.manager_user_id AS "managerId",
           l.acquisition_link_id AS "acquisitionLinkId",
           al.code AS "linkCode",
           l.eligible_base_amount_minor::text AS "eligibleBaseAmountMinor",
           l.currency_code AS "currencyCode",
           l.manager_share_rate_bps AS "managerShareRateBps",
           l.manager_gross_share_minor::text AS "managerGrossShareAmountMinor",
           l.dorehami_gross_share_minor::text AS "dorehamiGrossShareAmountMinor",
           l.manager_tax_rate_bps AS "managerDeductionRateBps",
           l.manager_tax_amount_minor::text AS "managerDeductionAmountMinor",
           l.manager_net_amount_minor::text AS "managerNetAmountMinor",
           o.status AS "orderStatus",
           o.product_code AS "productCode",
           o.duration_months AS "durationMonths",
           l.created_at AS "createdAt"
         FROM referral_commission_ledger l
         JOIN subscription_orders o ON o.id = l.order_id
         LEFT JOIN acquisition_links al ON al.id = l.acquisition_link_id
         ${where.clause}
         ORDER BY l.created_at DESC, l.id DESC
         LIMIT $${where.values.length + 1}
         OFFSET $${where.values.length + 2}`,
        paginationValues,
      ),
    );

    return {
      page,
      pageSize,
      timeZone: PRODUCT_TIME_ZONE,
      rows: result.rows,
    };
  }
}
