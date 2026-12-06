import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AuthorizationModule } from "../../common/security/authorization.module";
import { CommissionCalculatorService } from "./commission-calculator.service";
import { ReferralCommissionLedgerService } from "./referral-commission-ledger.service";
import { FinanceReportingService } from "./finance-reporting.service";
import {
  AdminFinanceReportingController,
  ManagerFinanceReportingController,
} from "./finance-reporting.controller";

@Module({
  imports: [AuthModule, AuthorizationModule],
  controllers: [AdminFinanceReportingController, ManagerFinanceReportingController],
  providers: [
    CommissionCalculatorService,
    ReferralCommissionLedgerService,
    FinanceReportingService,
  ],
  exports: [
    CommissionCalculatorService,
    ReferralCommissionLedgerService,
    FinanceReportingService,
  ],
})
export class FinanceModule {}
