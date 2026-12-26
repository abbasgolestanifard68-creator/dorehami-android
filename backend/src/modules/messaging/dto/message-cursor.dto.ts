import { Type } from "class-transformer";
import { IsInt, IsOptional, Max, Min } from "class-validator";

export class MessageCursorDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  after = 0;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 50;
}
