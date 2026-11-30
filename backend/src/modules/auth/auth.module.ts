import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasswordLockoutService } from './password-lockout.service';
import { PasswordHasherService } from './password-hasher.service';
import { SessionService } from './session.service';

@Module({
  controllers: [AuthController],
  providers: [AuthService, PasswordLockoutService, PasswordHasherService, SessionService],
})
export class AuthModule {}
