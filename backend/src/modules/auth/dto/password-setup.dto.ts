import { ApiProperty } from "@nestjs/swagger";
import { Equals, IsString, Length, Matches } from "class-validator";

export class PasswordSetupDto {
  @ApiProperty({ minLength: 32, maxLength: 128, description: "Single-use token returned only after successful phone verification." })
  @IsString()
  @Length(32, 128)
  @Matches(/^[A-Za-z0-9_-]+$/)
  onboardingToken!: string;

  @ApiProperty({ minLength: 12, maxLength: 128 })
  @IsString()
  @Length(12, 128)
  password!: string;

  @ApiProperty({ minLength: 12, maxLength: 128 })
  @IsString()
  @Length(12, 128)
  @Equals("password")
  passwordConfirmation!: string;

  @ApiProperty({ example: "2f0f8b25-2c7d-4c7f-9f2d-2f7e4c9f8c1a" })
  @IsString()
  @Matches(/^[a-zA-Z0-9_-]{8,64}$/)
  installationId!: string;
}
