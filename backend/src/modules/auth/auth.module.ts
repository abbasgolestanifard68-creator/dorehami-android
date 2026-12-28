import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasswordLockoutService } from './password-lockout.service';
import { PasswordHasherService } from './password-hasher.service';
import { SessionService } from './session.service';
import { AccessTokenGuard } from './access-token.guard';
import { DeviceCredentialService } from './device-credential.service';
import { AccountRateLimitGuard } from '../../common/security/account-rate-limit.guard';

@Module({
  controllers: [AuthController],
  providers: [AuthService, PasswordLockoutService, PasswordHasherService, SessionService, AccessTokenGuard, DeviceCredentialService, AccountRateLimitGuard],
  // Export SessionService alongside the guard so feature modules that consume
  // AccessTokenGuard can resolve its constructor dependency in Nest's module graph.
  exports: [SessionService, AccessTokenGuard, AccountRateLimitGuard],
})
export class AuthModule {}
