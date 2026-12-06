import { ApiProperty } from "@nestjs/swagger";
import { Equals, IsBoolean, IsDateString, IsIn, IsOptional, IsString, Length, Matches } from "class-validator";

export class UsernameRegistrationDto {
  @ApiProperty({ minLength: 1, maxLength: 80 })
  @IsString()
  @Length(1, 80)
  firstName!: string;

  @ApiProperty({ minLength: 1, maxLength: 80 })
  @IsString()
  @Length(1, 80)
  lastName!: string;

  @ApiProperty({ enum: ["male", "female"], required: false })
  @IsOptional()
  @IsIn(["male", "female"])
  gender?: "male" | "female";

  @ApiProperty({ minLength: 1, maxLength: 30, required: false })
  @IsOptional()
  @IsString()
  @Length(1, 30)
  @Matches(/^[A-Za-z0-9._]+$/)
  instagramId?: string;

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
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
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
  @ApiProperty({ minLength: 6, maxLength: 64, required: false, description: "Optional acquisition link code captured from the signup deep link." })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{6,64}$/)
  acquisitionLinkCode?: string;
}
