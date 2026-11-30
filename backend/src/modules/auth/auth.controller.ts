import { Body, Controller, Inject, Post, ValidationPipe } from '@nestjs/common';
import { AuthService } from './auth.service';
import { RequestOtpDto } from './dto/request-otp.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';

@Controller('auth/otp')
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Post('request')
  request(@Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: RequestOtpDto })) body: RequestOtpDto) {
    return this.authService.requestOtp(body);
  }

  @Post('verify')
  verify(@Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: VerifyOtpDto })) body: VerifyOtpDto) {
    return this.authService.verifyOtp(body);
  }
}
