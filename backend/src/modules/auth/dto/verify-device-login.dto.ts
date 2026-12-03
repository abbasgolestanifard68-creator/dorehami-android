import { ApiProperty } from "@nestjs/swagger";
import { IsString, Length, Matches } from "class-validator";

export class VerifyDeviceLoginDto {
  @ApiProperty()
  @IsString()
  @Length(36, 36)
  @Matches(/^[0-9a-f-]{36}$/i)
  challengeId!: string;

  @ApiProperty()
  @IsString()
  @Matches(/^[a-zA-Z0-9_-]{8,64}$/)
  installationId!: string;

  @ApiProperty({ description: "The exact base64url challenge returned by the server." })
  @IsString()
  @Length(32, 128)
  @Matches(/^[A-Za-z0-9_-]+$/)
  challenge!: string;

  @ApiProperty({ description: "ECDSA-SHA256 signature of the exact challenge bytes, standard Base64." })
  @IsString()
  @Length(40, 256)
  @Matches(/^[A-Za-z0-9+/]+={0,2}$/)
  signatureBase64!: string;
}
