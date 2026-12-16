import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AuthorizationModule } from "../authorization/authorization.module";
import { DatabaseModule } from "../database/database.module";
import { PaymentsController } from "../payments/payments.controller";
import { PAYMENT_PROVIDERS } from "../payments/payment-provider.types";
import { PaymentProviderRegistry } from "../payments/payment-provider.registry";
import { AdminSubscriptionFinanceController } from "./admin-subscription-finance.controller";
import { AdminSubscriptionPlansController } from "./admin-subscription-plans.controller";
import { SubscriptionsController } from "./subscriptions.controller";
import { SubscriptionService } from "./subscription.service";

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule],
  controllers: [
    SubscriptionsController,
    AdminSubscriptionPlansController,
    AdminSubscriptionFinanceController,
    PaymentsController,
  ],
  providers: [
    SubscriptionService,
    PaymentProviderRegistry,
    { provide: PAYMENT_PROVIDERS, useValue: [] },
  ],
  exports: [SubscriptionService],
})
export class SubscriptionsModule {}
