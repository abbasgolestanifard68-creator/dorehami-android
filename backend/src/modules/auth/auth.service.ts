import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { RequestOtpDto } from './dto/request-otp.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';

@Injectable()
export class AuthService {
  requestOtp(_input: RequestOtpDto): never {
    throw new ServiceUnavailableException({
      code: 'OTP_PROVIDER_NOT_CONFIGURED',
      message: 'OTP delivery is not configured for this environment.',
    });
  }

  verifyOtp(_input: VerifyOtpDto): never {
    throw new ServiceUnavailableException({
      code: 'OTP_VERIFICATION_NOT_CONFIGURED',
      message: 'OTP verification is not configured for this environment.',
    });
  }
}
