import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { AuthorizationModule } from "../../common/security/authorization.module";
import { CommissionCalculatorService } from "./commission-calculator.service";
import { ReferralCommissionLedgerService } from "./referral-commission-ledger.service";
import { FinanceReportingService } from "./finance-reporting.service";
import {
  AdminFinanceReportingController,
  ManagerFinanceReportingController,
} from "./finance-reporting.controller";
import {
  MapSubscriptionCheckoutController,
  SandboxPaymentWebhookController,
} from "./payment.controller";
import { MapSubscriptionPlanController } from "./map-subscription-plan.controller";
import { MapSubscriptionPaymentService } from "./map-subscription-payment.service";
import { MapSubscriptionPlanService } from "./map-subscription-plan.service";
import { AcquisitionLinkController } from "./acquisition-link.controller";
import { AcquisitionLinkService } from "./acquisition-link.service";
import {
  PAYMENT_GATEWAY,
  SandboxPaymentGateway,
} from "./payment-gateway";

@Module({
  imports: [ConfigModule, DatabaseModule, AuthModule, AuthorizationModule],
  controllers: [
    AdminFinanceReportingController,
    ManagerFinanceReportingController,
    MapSubscriptionCheckoutController,
    SandboxPaymentWebhookController,
    MapSubscriptionPlanController,
    AcquisitionLinkController,
  ],
  providers: [
    CommissionCalculatorService,
    ReferralCommissionLedgerService,
    FinanceReportingService,
    MapSubscriptionPaymentService,
    MapSubscriptionPlanService,
    AcquisitionLinkService,
    {
      provide: PAYMENT_GATEWAY,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new SandboxPaymentGateway(config.get<string>("PAYMENT_SANDBOX_WEBHOOK_SECRET")),
    },
  ],
  exports: [
    CommissionCalculatorService,
    ReferralCommissionLedgerService,
    FinanceReportingService,
    MapSubscriptionPaymentService,
    MapSubscriptionPlanService,
    AcquisitionLinkService,
  ],
})
export class FinanceModule {}
