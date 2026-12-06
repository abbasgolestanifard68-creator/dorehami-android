import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DatabaseService } from "../database/database.service";
import type { CreateMapSubscriptionPlanDto } from "./dto/create-map-subscription-plan.dto";

type MapSubscriptionPlanRow = {
  id: string;
  product_code: string;
  duration_months: number;
  version: number;
  amount_minor: string;
  vat_amount_minor: string;
  commission_base_amount_minor: string;
  currency_code: string;
  is_enabled: boolean;
  valid_from: Date | string;
  valid_until: Date | string | null;
};

@Injectable()
export class MapSubscriptionPlanService {
  constructor(private readonly database: DatabaseService) {}

  async list() {
    return this.database.transaction(async (client) => {
      const result = await client.query<MapSubscriptionPlanRow>(
        `SELECT
           id,
           product_code,
           duration_months,
           version,
           amount_minor::text AS amount_minor,
           vat_amount_minor::text AS vat_amount_minor,
           commission_base_amount_minor::text AS commission_base_amount_minor,
           currency_code,
           is_enabled,
           valid_from,
           valid_until
         FROM map_subscription_plans
         WHERE product_code = 'map_subscription'
         ORDER BY duration_months, version DESC`,
      );
      return { plans: result.rows };
    });
  }

  async createVersion(
    ownerUserId: string,
    input: CreateMapSubscriptionPlanDto,
  ) {
    const amount = BigInt(input.amountMinor);
    const vat = BigInt(input.vatAmountMinor ?? "0");
    const commissionBase = BigInt(input.commissionBaseAmountMinor);
    const currencyCode = input.currencyCode ?? "IRR";

    if (
      amount <= 0n ||
      vat < 0n ||
      vat > amount ||
      commissionBase < 0n ||
      commissionBase > amount
    ) {
      throw new ConflictException({
        code: "INVALID_MAP_SUBSCRIPTION_PLAN_AMOUNTS",
        message: "Price, VAT and commission base must be non-negative and within the total price.",
      });
    }

    return this.database.transaction(async (client) => {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext('dorehami:map-subscription-plan:' || $1::text)::bigint)",
        [input.durationMonths],
      );

      const versionResult = await client.query<{ next_version: number }>(
        `SELECT COALESCE(MAX(version), 0) + 1 AS next_version
         FROM map_subscription_plans
         WHERE product_code = 'map_subscription'
           AND duration_months = $1`,
        [input.durationMonths],
      );
      const version = versionResult.rows[0].next_version;

      const retiredPlanIds: string[] = [];
      if (input.enabled) {
        const retired = await client.query<{ id: string }>(
          `UPDATE map_subscription_plans
           SET is_enabled = false, valid_until = now()
           WHERE product_code = 'map_subscription'
             AND duration_months = $1
             AND is_enabled = true
           RETURNING id`,
          [input.durationMonths],
        );
        retiredPlanIds.push(...retired.rows.map((row) => row.id));
      }

      const inserted = await client.query<MapSubscriptionPlanRow>(
        `INSERT INTO map_subscription_plans (
           product_code,
           duration_months,
           amount_minor,
           vat_amount_minor,
           commission_base_amount_minor,
           currency_code,
           is_enabled,
           version,
           created_by_user_id
         )
         VALUES (
           'map_subscription', $1, $2, $3, $4, $5, $6, $7, $8::uuid
         )
         RETURNING
           id,
           product_code,
           duration_months,
           version,
           amount_minor::text AS amount_minor,
           vat_amount_minor::text AS vat_amount_minor,
           commission_base_amount_minor::text AS commission_base_amount_minor,
           currency_code,
           is_enabled,
           valid_from,
           valid_until`,
        [
          input.durationMonths,
          amount.toString(),
          vat.toString(),
          commissionBase.toString(),
          currencyCode,
          input.enabled,
          version,
          ownerUserId,
        ],
      );
      const plan = inserted.rows[0];

      await client.query(
        `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata)
         VALUES ($1::uuid, 'finance.map_subscription_plan.created', 'map_subscription_plan', $2, $3::jsonb)`,
        [
          ownerUserId,
          plan.id,
          JSON.stringify({
            durationMonths: plan.duration_months,
            version: plan.version,
            amountMinor: amount.toString(),
            vatAmountMinor: vat.toString(),
            commissionBaseAmountMinor: commissionBase.toString(),
            currencyCode,
            enabled: input.enabled,
            retiredPlanIds,
            reason: input.reason.trim(),
          }),
        ],
      );

      return { status: "created" as const, plan };
    });
  }

  async disable(ownerUserId: string, planId: string, reason: string) {
    return this.database.transaction(async (client) => {
      const existing = await client.query<MapSubscriptionPlanRow>(
        `SELECT
           id,
           product_code,
           duration_months,
           version,
           amount_minor::text AS amount_minor,
           vat_amount_minor::text AS vat_amount_minor,
           commission_base_amount_minor::text AS commission_base_amount_minor,
           currency_code,
           is_enabled,
           valid_from,
           valid_until
         FROM map_subscription_plans
         WHERE id = $1::uuid
         FOR UPDATE`,
        [planId],
      );
      const plan = existing.rows[0];
      if (!plan) {
        throw new NotFoundException({
          code: "MAP_SUBSCRIPTION_PLAN_NOT_FOUND",
          message: "The map subscription plan was not found.",
        });
      }
      if (!plan.is_enabled) {
        return { status: "already_disabled" as const, plan };
      }

      const result = await client.query<MapSubscriptionPlanRow>(
        `UPDATE map_subscription_plans
         SET is_enabled = false, valid_until = now()
         WHERE id = $1::uuid AND is_enabled = true
         RETURNING
           id,
           product_code,
           duration_months,
           version,
           amount_minor::text AS amount_minor,
           vat_amount_minor::text AS vat_amount_minor,
           commission_base_amount_minor::text AS commission_base_amount_minor,
           currency_code,
           is_enabled,
           valid_from,
           valid_until`,
        [planId],
      );
      if (!result.rows[0]) {
        throw new ConflictException({ code: "MAP_SUBSCRIPTION_PLAN_STATE_CHANGED" });
      }

      await client.query(
        `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata)
         VALUES ($1::uuid, 'finance.map_subscription_plan.disabled', 'map_subscription_plan', $2, $3::jsonb)`,
        [
          ownerUserId,
          planId,
          JSON.stringify({
            durationMonths: plan.duration_months,
            version: plan.version,
            reason: reason.trim(),
          }),
        ],
      );
      return { status: "disabled" as const, plan: result.rows[0] };
    });
  }
  async listAvailable() {
    return this.database.transaction(async (client) => {
      const result = await client.query<{
        duration_months: number;
        version: number;
        amount_minor: string;
        vat_amount_minor: string;
        currency_code: string;
      }>(
        `SELECT
           duration_months,
           version,
           amount_minor::text AS amount_minor,
           vat_amount_minor::text AS vat_amount_minor,
           currency_code
         FROM map_subscription_plans
         WHERE product_code = 'map_subscription'
           AND is_enabled = true
           AND valid_from <= now()
           AND (valid_until IS NULL OR valid_until > now())
         ORDER BY duration_months`,
      );
      return {
        currencyUnit: "IRR",
        currencyDisplay: "Rial",
        plans: result.rows.map((row) => ({
          durationMonths: row.duration_months,
          version: row.version,
          amountMinor: row.amount_minor,
          vatAmountMinor: row.vat_amount_minor,
          currencyCode: row.currency_code,
        })),
      };
    });
  }

}
