import { ApiProperty } from "@nestjs/swagger";
import { IsIn, IsString, Matches } from "class-validator";

export class VersionPolicyQueryDto {
  @ApiProperty({ enum: ["android", "ios"], example: "android" })
  @IsIn(["android", "ios"])
  platform!: "android" | "ios";

  @ApiProperty({ example: "0.7.0" })
  @IsString()
  @Matches(/^\d+\.\d+\.\d+$/)
  version!: string;
}
