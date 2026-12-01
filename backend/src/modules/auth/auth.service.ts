import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { RequestOtpDto } from './dto/request-otp.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { PasswordLoginDto } from './dto/password-login.dto';
import { PasswordLockoutService } from './password-lockout.service';
import { SessionService } from './session.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly passwordLockout: PasswordLockoutService,
    private readonly sessions: SessionService,
  ) {}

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

  async loginWithPassword(
    input: PasswordLoginDto,
    context: { ipAddress: string | null; userAgent: string | null },
  ) {
    const userId = await this.database.transaction(async (client) => {
      const result = await client.query<{ id: string }>(
        "SELECT id FROM users WHERE phone_e164 = $1 AND status = 'active'",
        [input.phone],
      );
      return result.rows[0]?.id ?? null;
    });

    // Unknown phones and accounts without a configured password intentionally
    // share the same public response to reduce account enumeration.
    if (!userId) return { status: 'invalid_credentials' as const };

    const verification = await this.passwordLockout.verifyAttempt(userId, input.password);
    if (verification.status === 'locked') {
      return { status: 'locked' as const, lockedUntil: verification.lockedUntil };
    }
    if (verification.status !== 'password_verified') {
      return { status: 'invalid_credentials' as const };
    }

    const session = await this.sessions.create(
      userId,
      input.installationId,
      context.ipAddress,
      context.userAgent,
    );
    if (session.status !== 'created') return { status: session.status };
    return {
      status: 'authenticated' as const,
      sessionId: session.sessionId,
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      tokenType: 'Bearer' as const,
      accessExpiresAt: session.accessExpiresAt,
      refreshExpiresAt: session.refreshExpiresAt,
    };
  }

  async refreshSession(
    refreshToken: string,
    context: { ipAddress: string | null; userAgent: string | null },
  ) {
    const result = await this.sessions.refresh(refreshToken, context.ipAddress, context.userAgent);
    if (result.status !== 'rotated') return result;
    return {
      status: 'authenticated' as const,
      sessionId: result.sessionId,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      tokenType: 'Bearer' as const,
      accessExpiresAt: result.accessExpiresAt,
      refreshExpiresAt: result.refreshExpiresAt,
    };
  }

  async logout(userId: string, sessionId: string) {
    return this.sessions.logout(userId, sessionId);
  }
}
