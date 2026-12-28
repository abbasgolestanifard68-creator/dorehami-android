import { Type } from "class-transformer";
import { IsIn, IsInt, Max, Min } from "class-validator";

export class CreateStoryUploadDto {
  @IsIn(["image/jpeg", "image/png", "image/webp"])
  mediaType!: "image/jpeg" | "image/png" | "image/webp";

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10 * 1024 * 1024)
  sizeBytes!: number;
}
