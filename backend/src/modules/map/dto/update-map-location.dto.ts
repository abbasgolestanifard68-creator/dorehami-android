import { ApiProperty } from "@nestjs/swagger";
import { IsBoolean, IsDateString, IsNumber, Max, Min } from "class-validator";

export class UpdateMapLocationDto {
  @ApiProperty({ example: 35.6892, minimum: -90, maximum: 90 })
  @IsNumber({ maxDecimalPlaces: 7 })
  @Min(-90)
  @Max(90)
  latitude!: number;

  @ApiProperty({ example: 51.3890, minimum: -180, maximum: 180 })
  @IsNumber({ maxDecimalPlaces: 7 })
  @Min(-180)
  @Max(180)
  longitude!: number;

  @ApiProperty({ example: 18, minimum: 0, maximum: 1000 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1000)
  accuracyMeters!: number;

  @ApiProperty({ example: "2026-12-16T18:30:00.000Z" })
  @IsDateString({ strict: true })
  observedAt!: string;

  @ApiProperty({ example: true, description: "Client assertion; the app must send updates only while the map screen is foreground-visible." })
  @IsBoolean()
  foreground!: boolean;
}
