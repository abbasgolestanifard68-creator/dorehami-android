import { IsIn, IsOptional } from "class-validator";

export class ListReportsQueryDto {
  @IsOptional()
  @IsIn(["pending", "confirmed", "rejected"])
  status?: "pending" | "confirmed" | "rejected";
}
