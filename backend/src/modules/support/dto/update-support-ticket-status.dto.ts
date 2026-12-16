import { IsIn, IsString, MaxLength, MinLength } from "class-validator";

export class UpdateSupportTicketStatusDto {
  @IsIn(["assigned", "waiting_for_user", "waiting_for_staff", "resolved", "closed"])
  status!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}
