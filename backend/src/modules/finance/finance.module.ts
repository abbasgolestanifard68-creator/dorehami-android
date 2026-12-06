import { Module } from "@nestjs/common";
import { CommissionCalculatorService } from "./commission-calculator.service";

@Module({
  providers: [CommissionCalculatorService],
  exports: [CommissionCalculatorService],
})
export class FinanceModule {}
