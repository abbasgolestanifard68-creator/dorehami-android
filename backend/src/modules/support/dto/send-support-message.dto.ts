import { IsString, Matches, MaxLength, MinLength } from "class-validator";

export class SendSupportMessageDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{16,128}$/)
  clientMessageId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  body!: string;
}
