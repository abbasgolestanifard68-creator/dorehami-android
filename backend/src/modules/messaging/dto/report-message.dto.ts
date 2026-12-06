import { IsIn, IsOptional, IsString, Length } from "class-validator";

export class ReportMessageDto {
  @IsIn(["insult", "harassment", "spam", "threat", "hate_speech", "other"])
  reasonKey!: string;

  @IsOptional()
  @IsString()
  @Length(1, 1000)
  details?: string;
}
