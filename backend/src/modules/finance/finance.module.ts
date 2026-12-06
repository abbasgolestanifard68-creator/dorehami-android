import { Module } from "@nestjs/common";
import { CommissionCalculatorService } from "./commission-calculator.service";
import { ReferralCommissionLedgerService } from "./referral-commission-ledger.service";
import { FinanceReportingService } from "./finance-reporting.service";
import {
  AdminFinanceReportingController,
  ManagerFinanceReportingController,
} from "./finance-reporting.controller";

@Module({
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
