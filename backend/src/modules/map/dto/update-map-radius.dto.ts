import { Type } from "class-transformer";
import { IsInt, Max, Min } from "class-validator";

export class UpdateMapRadiusDto {
  @Type(() => Number)
  @IsInt()
  @Min(50_000)
  @Max(2_000_000)
  radiusMeters!: number;
}
