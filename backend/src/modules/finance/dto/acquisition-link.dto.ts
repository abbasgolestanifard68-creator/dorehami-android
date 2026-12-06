import { ApiProperty } from "@nestjs/swagger";
import { IsOptional, IsString, IsUUID, Length, Matches } from "class-validator";

export class CreateAcquisitionLinkDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  managerUserId!: string;

  @ApiProperty({ minLength: 6, maxLength: 64 })
  @IsString()
  @Length(6, 64)
  @Matches(/^[A-Za-z0-9_-]{6,64}$/)
  code!: string;

  @ApiProperty({ maxLength: 120, required: false })
  @IsOptional()
  @IsString()
  @Length(1, 120)
  title?: string;
}

export class DisableAcquisitionLinkDto {
  @ApiProperty({ minLength: 8, maxLength: 240 })
  @IsString()
  @Length(8, 240)
  reason!: string;
}
