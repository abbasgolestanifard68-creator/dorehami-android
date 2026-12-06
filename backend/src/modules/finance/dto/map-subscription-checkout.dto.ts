import { IsIn, IsOptional, IsString, Matches } from "class-validator";

export class MapSubscriptionCheckoutDto {
  @IsIn([1, 3, 6])
  durationMonths!: 1 | 3 | 6;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{6,64}$/)
  acquisitionLinkCode?: string;
}
