import { ConflictException, GoneException, Injectable } from '@nestjs/common';

// A non-secret Argon2id hash used to equalize unknown/unconfigured-account login work.
const DUMMY_PASSWORD_HASH = '$argon2id$v=19$m=19456,t=2,p=1$lVliWfNS+5yg5vhezyPPaw$CYD1DuKv8dCNrikgvXJldakwVwCCF/PlJjQs07GGfjg';
import { createHash } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import { RequestOtpDto } from './dto/request-otp.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { PasswordLoginDto } from './dto/password-login.dto';
import { UsernameRegistrationDto } from './dto/username-registration.dto';
import { UsernameLoginDto } from './dto/username-login.dto';
import { PasswordSetupDto } from './dto/password-setup.dto';
import { PasswordHasherService } from './password-hasher.service';
import { PasswordLockoutService } from './password-lockout.service';
import { SessionService } from './session.service';
import { DeviceCredentialService } from './device-credential.service';
import { RegisterDeviceCredentialDto } from './dto/register-device-credential.dto';
import { DeviceLoginChallengeDto } from './dto/device-login-challenge.dto';
import { VerifyDeviceLoginDto } from './dto/verify-device-login.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly passwordLockout: PasswordLockoutService,
    private readonly sessions: SessionService,
    private readonly passwordHasher: PasswordHasherService,
    private readonly deviceCredentials: DeviceCredentialService,
  ) {}

  async registerWithUsername(
    input: UsernameRegistrationDto,
    context: { ipAddress: string | null; userAgent: string | null },
  ) {
    const currentTermsVersion = "1.0";
    if (input.termsAccepted !== true || input.termsVersion !== currentTermsVersion) {
      return { status: "terms_not_accepted" as const };
    }
    const username = input.username.toLowerCase();
    const eligibility = await this.database.transaction(async (client) => {
      const result = await client.query<{ eligible: boolean }>(
        "SELECT $1::date <= ((now() AT TIME ZONE 'Asia/Tehran')::date - INTERVAL '18 years')::date AS eligible",
        [input.dateOfBirth],
      );
      return result.rows[0]?.eligible === true;
    });
    if (!eligibility) return { status: 'age_not_eligible' as const };

    // Expensive password hashing is performed before the insert transaction.
    const passwordHash = await this.passwordHasher.hash(input.password);
    try {
      return await this.database.transaction(async (client) => {
        const created = await client.query<{ id: string }>(
          "INSERT INTO users (username, first_name, last_name, gender, instagram_id, bio, date_of_birth, phone_e164, phone_verified_at, age_verified_at, age_policy_version, status, password_hash, password_changed_at) VALUES ($1, $2, $3, $4, $5, $6, $7::date, NULL, NULL, now(), '18-plus-v1', 'active', $8, now()) RETURNING id",
          [username, input.firstName.trim(), input.lastName.trim(), input.gender ?? null, input.instagramId?.trim().replace(/^@/, "").toLowerCase() || null, input.bio?.trim() || null, input.dateOfBirth, passwordHash],
        );
        const userId = created.rows[0].id;
        const referralCode = input.referralCode?.trim();
        if (referralCode) {
          const linkResult = await client.query(
            `SELECT id, manager_user_id
             FROM acquisition_links
             WHERE code = $1 AND status = 'active'
             FOR SHARE`,
            [referralCode],
          );
          const link = linkResult.rows[0] as { id: string; manager_user_id: string } | undefined;
          if (!link || link.manager_user_id === userId) {
            throw new ConflictException({ code: "REFERRAL_CODE_INVALID", message: "This acquisition referral code is invalid or unavailable." });
          }
          await client.query(
            `INSERT INTO referral_attributions
               (referred_user_id, acquisition_link_id, manager_user_id, attribution_source)
             VALUES ($1, $2, $3, 'signup')`,
            [userId, link.id, link.manager_user_id],
          );
          await client.query(
            `INSERT INTO audit_logs(actor_user_id, action, target_type, target_id, metadata)
             VALUES ($1, 'acquisition.referral.attributed', 'user', $1, $2::jsonb)`,
            [userId, JSON.stringify({ acquisitionLinkId: link.id, managerUserId: link.manager_user_id, attributionSource: "signup" })],
          );
        }
        const interestCodes = input.interests ?? [];
        if (interestCodes.length > 0) {
          const savedInterests = await client.query(
            "INSERT INTO user_interests (user_id, interest_code) SELECT $1::uuid, interest_code FROM interest_catalog WHERE is_active = TRUE AND interest_code = ANY($2::varchar[]) ON CONFLICT DO NOTHING",
            [userId, interestCodes],
          );
          if (savedInterests.rowCount !== interestCodes.length) {
            throw new ConflictException({ code: "INTEREST_UNAVAILABLE", message: "One or more selected interests are no longer available." });
          }
        }
        await client.query(
          "INSERT INTO user_terms_acceptances (user_id, terms_version, client_ip, user_agent) VALUES ($1::uuid, $2, $3, $4)",
          [userId, currentTermsVersion, context.ipAddress, context.userAgent?.slice(0, 512) ?? null],
        );
        await client.query(
          "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata) VALUES ($1::uuid, 'auth.account.created', 'user', $1::text, jsonb_build_object('auth_method', 'username_password', 'terms_version', $2))",
          [userId, currentTermsVersion],
        );
        return { status: 'registered' as const, userId };
      });
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
        const constraint = 'constraint' in error ? String(error.constraint) : "";
        if (constraint === "uq_users_instagram_id_lower") return { status: "instagram_taken" as const };
        if (constraint === "uq_users_username_lower") return { status: "username_taken" as const };
      }
      throw error;
    }
  }

  requestOtp(_input: RequestOtpDto): never {
    throw new GoneException({
      code: "LEGACY_PHONE_AUTH_DISABLED",
      message: "Phone OTP is not part of the current username/password account model.",
    });
  }

  verifyOtp(_input: VerifyOtpDto): never {
    throw new GoneException({
      code: "LEGACY_PHONE_AUTH_DISABLED",
      message: "Phone OTP is not part of the current username/password account model.",
    });
  }


  async setPassword(input: PasswordSetupDto) {
    const tokenHash = createHash('sha256').update(input.onboardingToken, 'utf8').digest('hex');
    const grant = await this.database.transaction(async (client) => {
      const result = await client.query<{ user_id: string }>(
        "SELECT g.user_id FROM auth_onboarding_grants g JOIN users u ON u.id = g.user_id WHERE g.token_hash = $1 AND g.installation_id = $2 AND g.consumed_at IS NULL AND g.expires_at > now() AND u.status = 'active' AND u.phone_verified_at IS NOT NULL AND u.age_verified_at IS NOT NULL AND u.password_hash IS NULL",
        [tokenHash, input.installationId],
      );
      return result.rows[0]?.user_id ?? null;
    });
    if (!grant) return { status: 'invalid_onboarding_grant' as const };

    // Argon2id is deliberately computed before taking database row locks.
    const passwordHash = await this.passwordHasher.hash(input.password);
    return this.database.transaction(async (client) => {
      // Preserve the auth lock order: user first, then the one-time grant.
      const user = await client.query<{ password_hash: string | null }>(
        "SELECT password_hash FROM users WHERE id = $1 AND status = 'active' AND phone_verified_at IS NOT NULL AND age_verified_at IS NOT NULL FOR UPDATE",
        [grant],
      );
      if (!user.rows[0]) return { status: 'invalid_onboarding_grant' as const };
      if (user.rows[0].password_hash) return { status: 'password_already_set' as const };

      const consumed = await client.query(
        "UPDATE auth_onboarding_grants SET consumed_at = now() WHERE token_hash = $1 AND user_id = $2 AND installation_id = $3 AND consumed_at IS NULL AND expires_at > now() RETURNING id",
        [tokenHash, grant, input.installationId],
      );
      if (!consumed.rowCount) return { status: 'invalid_onboarding_grant' as const };

      await client.query(
        "UPDATE users SET password_hash = $2, password_changed_at = now(), updated_at = now() WHERE id = $1 AND password_hash IS NULL",
        [grant, passwordHash],
      );
      await client.query(
        "INSERT INTO audit_logs (actor_user_id, action, target_type, target_id) VALUES ($1::uuid, 'auth.password.created', 'user', $1::text)",
        [grant],
      );
      return { status: 'password_set' as const };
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
    if (!userId) {
      await this.passwordHasher.verify(DUMMY_PASSWORD_HASH, input.password);
      return { status: 'invalid_credentials' as const };
    }

    const verification = await this.passwordLockout.verifyAttempt(userId, input.password);
    if (verification.status === 'locked') {
      return { status: 'locked' as const, lockedUntil: verification.lockedUntil };
    }
    if (verification.status !== 'password_verified') {
      // A known account without a configured password (or no longer eligible
      // for password authentication) must cost approximately the same as a
      // real Argon2id password check, without revealing account state by timing.
      if (verification.status === 'password_not_set' || verification.status === 'account_unavailable') {
        await this.passwordHasher.verify(DUMMY_PASSWORD_HASH, input.password);
      }
      return { status: 'invalid_credentials' as const };
    }

    const session = await this.sessions.create(
      userId,
      input.installationId,
      context.ipAddress,
      context.userAgent,
    );
    if (session.status === 'account_locked') {
      return { status: 'locked' as const, lockedUntil: session.lockedUntil };
    }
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

  async loginWithUsername(
    input: UsernameLoginDto,
    context: { ipAddress: string | null; userAgent: string | null },
  ) {
    const username = input.username.toLowerCase();
    const account = await this.database.transaction(async (client) => {
      const result = await client.query<{ id: string; first_name: string | null; last_name: string | null }>(
        "SELECT id, first_name, last_name FROM users WHERE lower(username) = $1 AND status = 'active' AND age_verified_at IS NOT NULL",
        [username],
      );
      return result.rows[0] ?? null;
    });
    const userId = account?.id ?? null;

    if (!userId) {
      await this.passwordHasher.verify(DUMMY_PASSWORD_HASH, input.password);
      return { status: 'invalid_credentials' as const };
    }

    const verification = await this.passwordLockout.verifyAttempt(userId, input.password);
    if (verification.status === 'locked') {
      return { status: 'locked' as const, lockedUntil: verification.lockedUntil };
    }
    if (verification.status !== 'password_verified') {
      if (verification.status === 'password_not_set' || verification.status === 'account_unavailable') {
        await this.passwordHasher.verify(DUMMY_PASSWORD_HASH, input.password);
      }
      return { status: 'invalid_credentials' as const };
    }

    const session = await this.sessions.create(
      userId,
      input.installationId,
      context.ipAddress,
      context.userAgent,
    );
    if (session.status === 'account_locked') {
      return { status: 'locked' as const, lockedUntil: session.lockedUntil };
    }
    if (session.status !== 'created') return { status: session.status };
    return {
      status: 'authenticated' as const,
      username,
      firstName: account?.first_name ?? "",
      lastName: account?.last_name ?? "",
      sessionId: session.sessionId,
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      tokenType: 'Bearer' as const,
      accessExpiresAt: session.accessExpiresAt,
      refreshExpiresAt: session.refreshExpiresAt,
    };
  }

  async createDeviceRegistrationChallenge(userId: string, sessionId: string, installationId: string) {
    return this.deviceCredentials.createRegistrationChallenge(userId, sessionId, installationId);
  }

  async registerDeviceCredential(userId: string, sessionId: string, input: RegisterDeviceCredentialDto) {
    return this.deviceCredentials.register(userId, sessionId, input);
  }

  async createDeviceLoginChallenge(input: DeviceLoginChallengeDto) {
    return this.deviceCredentials.createLoginChallenge(input.username, input.installationId);
  }

  async revokeDeviceCredential(userId: string, sessionId: string, installationId: string) {
    return this.deviceCredentials.revokeCredential(userId, sessionId, installationId);
  }

  async verifyDeviceLogin(
    input: VerifyDeviceLoginDto,
    context: { ipAddress: string | null; userAgent: string | null },
  ) {
    const proof = await this.deviceCredentials.verifyLoginProof(input);
    if (proof.status !== 'verified') return { status: 'invalid_device_proof' as const };

    const account = await this.database.transaction(async (client) => {
      const result = await client.query<{ username: string; first_name: string | null; last_name: string | null }>(
        "SELECT username, first_name, last_name FROM users WHERE id = $1::uuid AND status = 'active' AND age_verified_at IS NOT NULL",
        [proof.userId],
      );
      return result.rows[0] ?? null;
    });
    if (!account) return { status: 'invalid_device_proof' as const };

    const session = await this.sessions.create(
      proof.userId,
      input.installationId,
      context.ipAddress,
      context.userAgent,
      'device_signature',
      proof.credentialId,
    );
    if (session.status === 'account_locked') {
      return { status: 'account_locked' as const, lockedUntil: session.lockedUntil };
    }
    if (session.status !== 'created') return { status: session.status };
    return {
      status: 'authenticated' as const,
      username: account.username,
      firstName: account.first_name ?? "",
      lastName: account.last_name ?? "",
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
    idempotencyKey?: string,
  ) {
    const result = await this.sessions.refresh(refreshToken, context.ipAddress, context.userAgent, idempotencyKey);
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
