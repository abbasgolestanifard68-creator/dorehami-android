import { Type } from "class-transformer";
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, Min } from "class-validator";

export class UpsertSubscriptionPlanDto {
  @IsString()
  @Matches(/^[a-z][a-z0-9_]{2,47}$/)
  planKey!: string;

  @Type(() => Number)
  @IsInt()
  @IsIn([1, 3, 12])
  durationMonths!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000_000_000)
  priceIrr?: number | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateSubscriptionPlanDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000_000_000)
  priceIrr?: number | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
