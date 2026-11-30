import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasswordLockoutService } from './password-lockout.service';
import { PasswordHasherService } from './password-hasher.service';

@Module({
  controllers: [AuthController],
  providers: [AuthService, PasswordLockoutService, PasswordHasherService],
})
export class AuthModule {}
