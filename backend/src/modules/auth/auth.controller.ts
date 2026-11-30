import { Body, Controller, Inject, Post, ValidationPipe } from "@nestjs/common";
import { ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { AuthService } from "./auth.service";
import { RequestOtpDto } from "./dto/request-otp.dto";
import { VerifyOtpDto } from "./dto/verify-otp.dto";

@ApiTags("Authentication")
@Controller("auth/otp")
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Post("request")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Request a one-time phone verification code" })
  @ApiResponse({ status: 503, description: "OTP provider is not configured; no code is sent." })
  request(@Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: RequestOtpDto })) body: RequestOtpDto) {
    return this.authService.requestOtp(body);
  }

  @Post("verify")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Verify a one-time phone code" })
  @ApiResponse({ status: 503, description: "OTP verification is not configured; no session is created." })
  verify(@Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: VerifyOtpDto })) body: VerifyOtpDto) {
    return this.authService.verifyOtp(body);
  }
}
