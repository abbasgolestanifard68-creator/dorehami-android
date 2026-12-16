import { IsIn, IsString, Matches, MaxLength, MinLength } from "class-validator";
import type { SupportCategory } from "../support.service";

export class CreateSupportTicketDto {
  @IsIn([
    "account_login", "profile", "friends_messages", "map_location",
    "subscriptions_payments", "safety_report", "acquisition_performance",
    "finance_settlement", "suggestion", "other",
  ])
  category!: SupportCategory;

  @IsString()
  @MinLength(3)
  @MaxLength(160)
  subject!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  message!: string;

  @IsString()
  @Matches(/^[A-Za-z0-9_-]{16,128}$/)
  clientMessageId!: string;
}
