import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AuthModule } from "../auth/auth.module";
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
import { MapSubscriptionPaymentService } from "./map-subscription-payment.service";
import {
  PAYMENT_GATEWAY,
  SandboxPaymentGateway,
} from "./payment-gateway";

@Module({
  imports: [AuthModule, AuthorizationModule],
  controllers: [
    AdminFinanceReportingController,
    ManagerFinanceReportingController,
    MapSubscriptionCheckoutController,
    SandboxPaymentWebhookController,
  ],
  providers: [
    CommissionCalculatorService,
    ReferralCommissionLedgerService,
    FinanceReportingService,
    MapSubscriptionPaymentService,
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
  ],
})
export class FinanceModule {}
