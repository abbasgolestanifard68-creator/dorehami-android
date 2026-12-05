import { ApiProperty } from "@nestjs/swagger";
import { IsString, Length, Matches } from "class-validator";

export class PasswordLoginDto {
  @ApiProperty({ example: "+989121234567", description: "Canonical E.164 phone number." })
  @IsString()
  @Matches(/^\+[1-9]\d{7,14}$/)
  phone!: string;

  @ApiProperty({ minLength: 12, maxLength: 128 })
  @IsString()
  @Length(12, 128)
  password!: string;

  @ApiProperty({ example: "2f0f8b25-2c7d-4c7f-9f2d-2f7e4c9f8c1a" })
  @IsString()
  @Matches(/^[a-zA-Z0-9_-]{8,64}$/)
  installationId!: string;
}
