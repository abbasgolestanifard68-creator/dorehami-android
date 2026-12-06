import { Module } from "@nestjs/common";
import { CommissionCalculatorService } from "./commission-calculator.service";
import { ReferralCommissionLedgerService } from "./referral-commission-ledger.service";

@Module({
  providers: [CommissionCalculatorService, ReferralCommissionLedgerService],
  exports: [CommissionCalculatorService, ReferralCommissionLedgerService],
})
export class FinanceModule {}
