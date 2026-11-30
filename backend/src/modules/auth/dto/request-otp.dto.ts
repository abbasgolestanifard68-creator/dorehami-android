import { IsString, Length, Matches } from 'class-validator';

export class RequestOtpDto {
  @IsString()
  @Matches(/^\\+989\\d{9}$/)
  phone!: string;

  @IsString()
  @Length(1, 64)
  installationId!: string;
}
