import { ApiProperty } from "@nestjs/swagger";
import { Equals, IsBoolean, IsDateString, IsString, Length, Matches } from "class-validator";

export class UsernameRegistrationDto {
  @ApiProperty({ minLength: 3, maxLength: 30, example: "dorehami_user" })
  @IsString()
  @Length(3, 30)
  @Matches(/^[A-Za-z0-9_]{3,30}$/)
  username!: string;

  @ApiProperty({ minLength: 12, maxLength: 128 })
  @IsString()
  @Length(12, 128)
  password!: string;

  @ApiProperty({ example: "1995-08-21", description: "ISO date; used only for server-side 18+ eligibility." })
  @Matches(/^\\d{4}-\\d{2}-\\d{2}$/)
  @IsDateString({ strict: true })
  dateOfBirth!: string;

  @ApiProperty({ example: true, description: "Must be explicitly accepted before registration." })
  @IsBoolean()
  @Equals(true)
  termsAccepted!: boolean;

  @ApiProperty({ example: "1.0", description: "Exact terms version displayed and accepted by the user." })
  @IsString()
  @Equals("1.0")
  termsVersion!: string;

  @ApiProperty({ example: "2f0f8b25-2c7d-4c7f-9f2d-2f7e4c9f8c1a" })
  @IsString()
  @Matches(/^[a-zA-Z0-9_-]{8,64}$/)
  installationId!: string;
}
