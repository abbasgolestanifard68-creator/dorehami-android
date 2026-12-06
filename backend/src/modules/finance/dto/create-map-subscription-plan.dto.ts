import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsBoolean,
  Length,
  IsIn,
  IsOptional,
  IsString,
  Matches,
} from "class-validator";

export class CreateMapSubscriptionPlanDto {
  @ApiProperty({ enum: [3, 6], description: "Paid subscription duration in months." })
  @IsIn([3, 6])
  durationMonths!: 3 | 6;

  @ApiProperty({ description: "Positive integer in the selected currency unit. For IRR, enter Rial (not Toman)." })
  @IsString()
  @Matches(/^[1-9][0-9]{0,17}$/)
  amountMinor!: string;

  @ApiPropertyOptional({ description: "VAT integer in the selected currency unit. For IRR, enter Rial." })
  @IsOptional()
  @IsString()
  @Matches(/^(0|[1-9][0-9]{0,17})$/)
  vatAmountMinor?: string;

  @ApiProperty({ description: "Explicitly approved commission base integer. For IRR, enter Rial; do not infer it from VAT." })
  @IsString()
  @Matches(/^(0|[1-9][0-9]{0,17})$/)
  commissionBaseAmountMinor!: string;

  @ApiPropertyOptional({ enum: ["IRR"], description: "Currency code. IRR amounts are stored in Rial." })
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
