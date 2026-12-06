import { Injectable } from "@nestjs/common";
import {
  calculateReferralCommission,
  type ReferralCommissionInput,
  type ReferralCommissionResult,
} from "./commission-calculator";

@Injectable()
export class CommissionCalculatorService {
  calculate(input: ReferralCommissionInput): ReferralCommissionResult {
    return calculateReferralCommission(input);
  }
}
