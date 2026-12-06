import {
  IsBoolean,
  Length,
  IsIn,
  IsOptional,
  IsString,
  Matches,
} from "class-validator";

export class CreateMapSubscriptionPlanDto {
  @IsIn([3, 6])
  durationMonths!: 3 | 6;

  @IsString()
  @Matches(/^[1-9][0-9]{0,17}$/)
  amountMinor!: string;

  @IsOptional()
  @IsString()
  @Matches(/^(0|[1-9][0-9]{0,17})$/)
  vatAmountMinor?: string;

  @IsString()
  @Matches(/^(0|[1-9][0-9]{0,17})$/)
  commissionBaseAmountMinor!: string;

  @IsOptional()
  @IsIn(["IRR"])
  currencyCode?: "IRR";

  @IsBoolean()
  enabled!: boolean;

  @IsString()
  @Length(5, 240)
  reason!: string;
}

export class DisableMapSubscriptionPlanDto {
  @IsString()
  @Length(5, 240)
  reason!: string;
}
