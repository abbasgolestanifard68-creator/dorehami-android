import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { ArrayMaxSize, ArrayUnique, Equals, IsArray, IsBoolean, IsDateString, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from "class-validator";

export const REGISTRATION_INTEREST_CODES = [
  "sports", "music", "movies", "books", "travel", "technology", "cooking", "art",
  "gaming", "fitness", "nature", "photography", "business", "education", "cars",
  "pets", "fashion", "food", "entrepreneurship", "volunteering",
] as const;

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

  @ApiPropertyOptional({ maxLength: 30 })
  @IsOptional()
  @IsString()
  @Length(1, 30)
  @Matches(/^[A-Za-z0-9._]+$/)
  instagramId?: string;

  @ApiPropertyOptional({ maxLength: 300, description: "Optional profile biography." })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  bio?: string;

  @ApiPropertyOptional({ type: [String], enum: [...REGISTRATION_INTEREST_CODES], maxItems: 10 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ArrayUnique()
  @IsIn([...REGISTRATION_INTEREST_CODES], { each: true })
  interests?: (typeof REGISTRATION_INTEREST_CODES)[number][];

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

  @ApiPropertyOptional({ minLength: 6, maxLength: 32, description: "Optional one-time acquisition referral code captured during registration." })
  @IsOptional()
  @IsString()
  @Length(6, 32)
  @Matches(/^[A-Za-z0-9_-]{6,32}$/)
  referralCode?: string;

  @ApiProperty({ example: "2f0f8b25-2c7d-4c7f-9f2d-2f7e4c9f8c1a" })
  @IsString()
  @Matches(/^[a-zA-Z0-9_-]{8,64}$/)
  installationId!: string;
}
