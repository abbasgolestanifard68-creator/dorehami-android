import { Body, Controller, Inject, Post } from '@nestjs/common';
import { AuthService } from './auth.service';
import { RequestOtpDto } from './dto/request-otp.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';

@Controller('auth/otp')
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Post('request')
  request(@Body() body: RequestOtpDto) {
    return this.authService.requestOtp(body);
  }

  @Post('verify')
  verify(@Body() body: VerifyOtpDto) {
    return this.authService.verifyOtp(body);
  }
}
