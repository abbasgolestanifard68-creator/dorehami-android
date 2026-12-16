import { Type } from "class-transformer";
import { IsInt, IsOptional, Min } from "class-validator";

export class SupportMessageCursorDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  after = 0;
}
