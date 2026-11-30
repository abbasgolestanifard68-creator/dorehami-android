import { ApiProperty } from "@nestjs/swagger";
import { IsIn, IsString, Matches } from "class-validator";

export class RequestOtpDto {
  @ApiProperty({ example: "+989121234567", description: "Canonical E.164 phone number." })
  @IsString()
  @Matches(/^\+[1-9]\d{7,14}$/)
  phone!: string;

  @ApiProperty({ example: "2f0f8b25-2c7d-4c7f-9f2d-2f7e4c9f8c1a" })
  @IsString()
  @Matches(/^[a-zA-Z0-9_-]{8,64}$/)
  installationId!: string;

  @ApiProperty({ enum: ["sign_in", "sign_up"] })
  @IsIn(["sign_in", "sign_up"])
  intent!: "sign_in" | "sign_up";
}
