import { IsMobilePhone, IsString, Length } from 'class-validator';

export class RequestOtpDto {
  @IsString()
  @IsMobilePhone('fa-IR', { strictMode: true })
  phone!: string;

  @IsString()
  @Length(1, 64)
  installationId!: string;
}
