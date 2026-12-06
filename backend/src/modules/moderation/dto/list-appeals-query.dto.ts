import { IsIn, IsOptional } from "class-validator";

export class ListAppealsQueryDto {
  @IsOptional()
  @IsIn(["pending", "upheld", "overturned"])
  status?: "pending" | "upheld" | "overturned";
}
