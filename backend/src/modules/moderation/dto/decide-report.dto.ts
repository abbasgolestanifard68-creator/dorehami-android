import { IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from "class-validator";

export class DecideReportDto {
  @IsIn(["confirmed", "rejected"])
  status!: "confirmed" | "rejected";

  @IsString()
  @Length(5, 240)
  reason!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(43200)
  restrictionDurationMinutes?: number;
}
