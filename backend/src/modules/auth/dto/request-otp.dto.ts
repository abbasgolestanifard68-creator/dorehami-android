import { ApiProperty } from "@nestjs/swagger";
import { IsIn, IsString, Length, Matches } from "class-validator";

export class RequestOtpDto {
  @ApiProperty({ example: "+989121234567", description: "Canonical E.164 phone number." })
  @IsString()
  @Matches(/^\+989\d{9}$/)
  phone!: string;

  @ApiProperty({ example: "2f0f8b25-2c7d-4c7f-9f2d-2f7e4c9f8c1a" })
  @IsString()
  @Length(1, 64)
  installationId!: string;

  @ApiProperty({ enum: ["sign_in", "sign_up"] })
  @IsIn(["sign_in", "sign_up"])
  intent!: "sign_in" | "sign_up";
}
