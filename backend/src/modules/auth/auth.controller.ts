import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, HttpException, HttpStatus, Inject,
  Post, Req, ServiceUnavailableException, UnauthorizedException, UseGuards, ValidationPipe,
} from "@nestjs/common";
import type { Request } from "express";
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { AuthService } from "./auth.service";
import { RequestOtpDto } from "./dto/request-otp.dto";
import { VerifyOtpDto } from "./dto/verify-otp.dto";
import { PasswordLoginDto } from "./dto/password-login.dto";
import { UsernameRegistrationDto } from "./dto/username-registration.dto";
import { UsernameLoginDto } from "./dto/username-login.dto";
import { PasswordSetupDto } from "./dto/password-setup.dto";
import { RefreshSessionDto } from "./dto/refresh-session.dto";
import { AccessTokenGuard, AuthenticatedRequest } from "./access-token.guard";
import { DeviceChallengeDto } from "./dto/device-challenge.dto";
import { RegisterDeviceCredentialDto } from "./dto/register-device-credential.dto";
import { DeviceLoginChallengeDto } from "./dto/device-login-challenge.dto";
import { VerifyDeviceLoginDto } from "./dto/verify-device-login.dto";
import { AccountRateLimitGuard, AccountThrottle } from "../../common/security/account-rate-limit.guard";
import { isValidRefreshIdempotencyKey } from "./refresh-replay-crypto";

@ApiTags("Authentication")
@Controller("auth")
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Post("register")
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @ApiOperation({ summary: "Register an 18+ account with a unique username and password; no phone verification" })
  async registerWithUsername(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: UsernameRegistrationDto })) body: UsernameRegistrationDto,
    @Req() request: Request,
  ) {
    const result = await this.authService.registerWithUsername(body, {
      ipAddress: request.ip ?? null,
      userAgent: request.get("user-agent") ?? null,
    });
    if (result.status === "registered") return result;
    if (result.status === "terms_not_accepted") {
      throw new ForbiddenException({ code: "TERMS_ACCEPTANCE_REQUIRED", message: "You must accept the current terms before creating an account." });
    }
    if (result.status === "username_taken") {
      throw new ConflictException({ code: "USERNAME_UNAVAILABLE", message: "This username is unavailable." });
    }
    if (result.status === "instagram_taken") {
      throw new ConflictException({ code: "INSTAGRAM_ID_UNAVAILABLE", message: "This Instagram ID is unavailable." });
    }
    throw new ForbiddenException({ code: "AGE_REQUIREMENT_NOT_MET", message: "You must be at least 18 years old to create an account." });
  }

  @Post("otp/request")
  @Throttle({ default: { limit: 5, ttl: 60_000 }, identity: { limit: 3, ttl: 15 * 60_000 }, installation: { limit: 3, ttl: 15 * 60_000 } })
  @ApiOperation({ summary: "Request a one-time phone verification code" })
  @ApiResponse({ status: 503, description: "OTP provider is not configured; no code is sent." })
  requestOtp(@Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: RequestOtpDto })) body: RequestOtpDto) {
    return this.authService.requestOtp(body);
  }

  @Post("otp/verify")
  @Throttle({ default: { limit: 5, ttl: 60_000 }, identity: { limit: 5, ttl: 10 * 60_000 }, installation: { limit: 5, ttl: 10 * 60_000 } })
  @ApiOperation({ summary: "Verify a one-time phone code" })
  @ApiResponse({ status: 503, description: "OTP verification is not configured; no session is created." })
  verifyOtp(@Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: VerifyOtpDto })) body: VerifyOtpDto) {
    return this.authService.verifyOtp(body);
  }


  @Post("password/setup")
  @Throttle({ default: { limit: 3, ttl: 60_000 }, identity: { limit: 3, ttl: 15 * 60_000 }, installation: { limit: 3, ttl: 15 * 60_000 } })
  @ApiOperation({ summary: "Set a password using a single-use phone-verification onboarding grant" })
  async passwordSetup(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: PasswordSetupDto })) body: PasswordSetupDto,
  ) {
    const result = await this.authService.setPassword(body);
    if (result.status === "password_set") return result;
    if (result.status === "password_already_set") {
      throw new ConflictException({ code: "PASSWORD_ALREADY_SET", message: "A password is already configured for this account." });
    }
    throw new UnauthorizedException({ code: "INVALID_ONBOARDING_GRANT", message: "The phone-verification grant is invalid, expired, used, or belongs to another installation." });
  }

  @Post("username/login")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: "Sign in with username and password without phone verification" })
  async usernameLogin(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: UsernameLoginDto })) body: UsernameLoginDto,
    @Req() request: Request,
  ) {
    const result = await this.authService.loginWithUsername(body, {
      ipAddress: request.ip ?? null,
      userAgent: request.get("user-agent") ?? null,
    });
    if (result.status === "authenticated") return result;
    if (result.status === "locked") {
      throw new HttpException({
        code: "ACCOUNT_TEMPORARILY_LOCKED",
        message: "Too many incorrect password attempts. Try again after the lock expires.",
        lockedUntil: result.lockedUntil,
      }, HttpStatus.LOCKED);
    }
    if (result.status === "session_active") {
      throw new ConflictException({ code: "SESSION_ALREADY_ACTIVE", message: "This account already has an active session. Sign out from that session first." });
    }
    if (result.status === "phone_or_age_unverified") {
      throw new UnauthorizedException({ code: "ACCOUNT_VERIFICATION_REQUIRED", message: "Account eligibility could not be verified." });
    }
    throw new UnauthorizedException({ code: "INVALID_CREDENTIALS", message: "Username or password is incorrect." });
  }

  @Post("password/login")
  @Throttle({ default: { limit: 5, ttl: 60_000 }, identity: { limit: 5, ttl: 15 * 60_000 }, installation: { limit: 5, ttl: 15 * 60_000 } })
  @ApiOperation({ summary: "Sign in with a previously configured password" })
  async passwordLogin(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: PasswordLoginDto })) body: PasswordLoginDto,
    @Req() request: Request,
  ) {
    const result = await this.authService.loginWithPassword(body, {
      ipAddress: request.ip ?? null,
      userAgent: request.get("user-agent") ?? null,
    });
    if (result.status === "authenticated") return result;
    if (result.status === "locked") {
      throw new HttpException({
        code: "ACCOUNT_TEMPORARILY_LOCKED",
        message: "Too many incorrect password attempts. Try again after the lock expires.",
        lockedUntil: result.lockedUntil,
      }, HttpStatus.LOCKED);
    }
    if (result.status === "session_active") {
      throw new ConflictException({ code: "SESSION_ALREADY_ACTIVE", message: "This account already has an active session. Sign out from that session first." });
    }
    if (result.status === "phone_or_age_unverified") {
      throw new UnauthorizedException({ code: "ACCOUNT_VERIFICATION_REQUIRED", message: "Account verification is required." });
    }
    throw new UnauthorizedException({ code: "INVALID_CREDENTIALS", message: "Phone number or password is incorrect." });
  }

  @Post("device-credentials/challenge")
  @UseGuards(AccessTokenGuard, AccountRateLimitGuard)
  @AccountThrottle({ limit: 10, ttl: 10 * 60_000 })
  @ApiBearerAuth()
  @Throttle({ default: { limit: 5, ttl: 60_000 }, identity: { limit: 10, ttl: 10 * 60_000 }, installation: { limit: 10, ttl: 10 * 60_000 } })
  @ApiOperation({ summary: "Issue a short-lived challenge to register this installation's public key" })
  async deviceCredentialChallenge(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: DeviceChallengeDto })) body: DeviceChallengeDto,
  ) {
    const identity = request.auth!;
    const result = await this.authService.createDeviceRegistrationChallenge(identity.userId, identity.sessionId, body.installationId);
    if (!result) throw new UnauthorizedException({ code: "DEVICE_SESSION_MISMATCH", message: "The active session does not match this installation." });
    return result;
  }

  @Post("device-credentials/register")
  @UseGuards(AccessTokenGuard, AccountRateLimitGuard)
  @AccountThrottle({ limit: 3, ttl: 15 * 60_000 })
  @ApiBearerAuth()
  @Throttle({ default: { limit: 3, ttl: 60_000 }, identity: { limit: 3, ttl: 15 * 60_000 }, installation: { limit: 3, ttl: 15 * 60_000 } })
  @ApiOperation({ summary: "Register a device public key after proof of private-key possession" })
  async registerDeviceCredential(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: RegisterDeviceCredentialDto })) body: RegisterDeviceCredentialDto,
  ) {
    const identity = request.auth!;
    const result = await this.authService.registerDeviceCredential(identity.userId, identity.sessionId, body);
    if (result.status === "registered") return result;
    throw new UnauthorizedException({ code: "INVALID_DEVICE_PROOF", message: "The device proof is invalid, expired, already used, or belongs to another session." });
  }

  @Post("device-credentials/revoke")
  @UseGuards(AccessTokenGuard, AccountRateLimitGuard)
  @AccountThrottle({ limit: 3, ttl: 15 * 60_000 })
  @ApiBearerAuth()
  @Throttle({ default: { limit: 3, ttl: 60_000 }, identity: { limit: 3, ttl: 15 * 60_000 }, installation: { limit: 3, ttl: 15 * 60_000 } })
  @ApiOperation({ summary: "Revoke the current installation's registered biometric credential" })
  async revokeDeviceCredential(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: DeviceChallengeDto })) body: DeviceChallengeDto,
  ) {
    const identity = request.auth!;
    const result = await this.authService.revokeDeviceCredential(identity.userId, identity.sessionId, body.installationId);
    if (result.status === "revoked") return { status: "credential_revoked" as const };
    throw new UnauthorizedException({ code: "DEVICE_CREDENTIAL_NOT_FOUND", message: "No active device credential is available for this installation." });
  }

  @Post("device-login/challenge")
  @Throttle({ default: { limit: 5, ttl: 60_000 }, identity: { limit: 10, ttl: 10 * 60_000 }, installation: { limit: 10, ttl: 10 * 60_000 } })
  @ApiOperation({ summary: "Issue an opaque, short-lived device-signature login challenge" })
  deviceLoginChallenge(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: DeviceLoginChallengeDto })) body: DeviceLoginChallengeDto,
  ) {
    return this.authService.createDeviceLoginChallenge(body);
  }

  @Post("device-login/verify")
  @Throttle({ default: { limit: 5, ttl: 60_000 }, identity: { limit: 5, ttl: 10 * 60_000 }, installation: { limit: 5, ttl: 10 * 60_000 } })
  @ApiOperation({ summary: "Verify a one-time device signature and create a session" })
  async verifyDeviceLogin(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: VerifyDeviceLoginDto })) body: VerifyDeviceLoginDto,
    @Req() request: Request,
  ) {
    const result = await this.authService.verifyDeviceLogin(body, {
      ipAddress: request.ip ?? null,
      userAgent: request.get("user-agent") ?? null,
    });
    if (result.status === "authenticated") return result;
    if (result.status === "session_active") {
      throw new ConflictException({ code: "SESSION_ALREADY_ACTIVE", message: "This account already has an active session. Sign out from that session first." });
    }
    if (result.status === "account_locked") {
      throw new HttpException({
        code: "ACCOUNT_TEMPORARILY_LOCKED",
        message: "Too many incorrect password attempts. Try again after the lock expires.",
        lockedUntil: result.lockedUntil,
      }, HttpStatus.LOCKED);
    }
    throw new UnauthorizedException({ code: "INVALID_DEVICE_PROOF", message: "The device proof is invalid, expired, already used, or unavailable." });
  }

  @Post("session/refresh")
  @Throttle({ default: { limit: 10, ttl: 60_000 }, identity: { limit: 30, ttl: 10 * 60_000 } })
  @ApiOperation({ summary: "Rotate a refresh token and issue a new access token" })
  @ApiHeader({ name: "Idempotency-Key", required: false, description: "43–128 character high-entropy base64url key, reused only for retries of this exact refresh request." })
  async refresh(
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, expectedType: RefreshSessionDto })) body: RefreshSessionDto,
    @Req() request: Request,
  ) {
    const rawIdempotencyKey = request.get("idempotency-key");
    if (rawIdempotencyKey && !isValidRefreshIdempotencyKey(rawIdempotencyKey)) {
      throw new BadRequestException({
        code: "INVALID_IDEMPOTENCY_KEY",
        message: "Idempotency-Key must be a high-entropy base64url value.",
      });
    }
    const result = await this.authService.refreshSession(body.refreshToken, {
      ipAddress: request.ip ?? null,
      userAgent: request.get("user-agent") ?? null,
    }, rawIdempotencyKey || undefined);
    if (result.status === "authenticated") return result;
    if (result.status === "refresh_replay_unavailable") {
      throw new ServiceUnavailableException({
        code: "REFRESH_REPLAY_UNAVAILABLE",
        message: "The previous refresh response cannot be recovered safely. Keep the current session and retry later.",
      });
    }
    throw new UnauthorizedException({
      code: result.status === "refresh_reuse_detected" ? "REFRESH_TOKEN_REUSE_DETECTED" : "INVALID_REFRESH_TOKEN",
      message: "Refresh token is invalid, expired, or has already been used.",
    });
  }

  @Post("session/logout")
  @UseGuards(AccessTokenGuard, AccountRateLimitGuard)
  @AccountThrottle({ limit: 10, ttl: 10 * 60_000 })
  @ApiBearerAuth()
  @ApiOperation({ summary: "Revoke the current authenticated session" })
  async logout(@Req() request: AuthenticatedRequest) {
    const identity = request.auth!;
    const result = await this.authService.logout(identity.userId, identity.sessionId);
    if (!result.revoked) throw new UnauthorizedException({ code: "UNAUTHENTICATED", message: "The session is no longer active." });
    return { status: "logged_out" as const };
  }
}
