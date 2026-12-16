import { ApiProperty } from "@nestjs/swagger";
import { IsBoolean, IsIn, IsOptional, IsString } from "class-validator";

export class UpdateMapConsentDto {
  @ApiProperty({ example: true })
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({ example: "1.0", required: false })
  @IsOptional()
  @IsString()
  @IsIn(["1.0"])
  consentVersion?: string;
}
