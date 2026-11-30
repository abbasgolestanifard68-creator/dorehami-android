import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { Config } from '../config';
import { fail, type Deps } from '../http';
import { hashPassword, hashToken, newRefreshToken, signAccess, verifyDummy, verifyPassword } from '../security';
import { checkPassword, isValidUsername, normalizeInstagram, normalizePhone, parseBirthDate } from '../validators';

interface Tokens {
  accessToken: string;
  refreshToken: string;
}

async function issueTokens(pool: Pool, cfg: Config, userId: string, familyId: string = randomUUID()): Promise<Tokens> {
  const refreshToken = newRefreshToken();
  await pool.query(
    'insert into refresh_tokens (user_id, token_hash, family_id, expires_at) values ($1, $2, $3, now() + make_interval(days => $4::int))',
    [userId, hashToken(refreshToken), familyId, cfg.refreshTtlDays],
  );
  return { accessToken: signAccess(userId, cfg), refreshToken };
}

const registerSchema = z.object({
  firstName: z.string().trim().min(1).max(50),
  lastName: z.string().trim().min(1).max(50),
  username: z.string().trim(),
  phone: z.string(),
  password: z.string().max(128),
  gender: z.enum(['male', 'female']),
  birthDate: z.string(),
  acceptTerms: z.literal(true),
  instagramId: z.string().trim().max(40).optional(),
});

const loginSchema = z.object({
  phone: z.string().optional(),
  username: z.string().optional(),
  password: z.string().min(1).max(128),
});

const refreshSchema = z.object({ refreshToken: z.string().min(10).max(200) });
const logoutSchema = z.object({ refreshToken: z.string().max(200).optional() });
const deleteSchema = z.object({ password: z.string().min(1).max(128) });

const BAD_LOGIN = 'شماره/نام کاربری یا رمز عبور اشتباه است.';

export function registerAuthRoutes(app: FastifyInstance, { cfg, pool, auth }: Deps): void {
  // Keep production limits strict; integration tests use an isolated high limit to avoid cross-test IP throttling.
  const authRateLimit = cfg.nodeEnv === 'test' ? cfg.rateLimitMax : 10;
  app.post('/auth/register', { config: { rateLimit: { max: authRateLimit, timeWindow: '1 minute' } } }, async (req, reply) => {
    const b = registerSchema.parse(req.body);
    const phone = normalizePhone(b.phone);
    if (!phone) return fail(reply, 400, 'validation_error', 'شماره موبایل معتبر نیست.');
    if (!isValidUsername(b.username)) {
      return fail(reply, 400, 'validation_error', 'نام کاربری باید ۳ تا ۲۰ نویسه انگلیسی (حرف، عدد یا _) و با حرف شروع شود.');
    }
    if (!checkPassword(b.password).ok) {
      return fail(reply, 400, 'validation_error', 'رمز عبور همه قوانین لازم را ندارد.');
    }
    const birth = parseBirthDate(b.birthDate, new Date(), cfg.minAge);
    if (!birth) return fail(reply, 400, 'validation_error', 'تاریخ تولد معتبر نیست یا سن مجاز را ندارید.');
    let insta: string | null = null;
    if (b.instagramId) {
      insta = normalizeInstagram(b.instagramId);
      if (!insta) return fail(reply, 400, 'validation_error', 'آیدی اینستاگرام معتبر نیست.');
    }

    const hash = await hashPassword(b.password);
    let userId: string;
    try {
      const r = await pool.query(
        'insert into users (phone, username, first_name, last_name, password_hash, gender, birth_date, instagram_id) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id',
        [phone, b.username.toLowerCase(), b.firstName, b.lastName, hash, b.gender, birth, insta],
      );
      userId = r.rows[0].id as string;
    } catch (e) {
      const err = e as { code?: string; constraint?: string };
      if (err.code === '23505') {
        if (err.constraint === 'users_username_key') return fail(reply, 409, 'username_taken', 'این نام کاربری قبلاً گرفته شده است.');
        return fail(reply, 409, 'phone_taken', 'این شماره قبلاً ثبت‌نام کرده است.');
      }
      throw e;
    }
    const tokens = await issueTokens(pool, cfg, userId);
    return { user: { id: userId, firstName: b.firstName, lastName: b.lastName }, tokens };
  });

  app.post('/auth/login', { config: { rateLimit: { max: authRateLimit, timeWindow: '1 minute' } } }, async (req, reply) => {
    const b = loginSchema.parse(req.body);
    let row: { id: string; first_name: string; last_name: string; password_hash: string } | undefined;
    if (b.phone) {
      const phone = normalizePhone(b.phone);
      if (phone) {
        row = (await pool.query('select id, first_name, last_name, password_hash from users where phone = $1', [phone])).rows[0];
      }
    } else if (b.username) {
      row = (await pool.query('select id, first_name, last_name, password_hash from users where username = $1', [b.username.trim().toLowerCase()])).rows[0];
    } else {
      return fail(reply, 400, 'validation_error', 'شماره یا نام کاربری لازم است.');
    }
    if (!row) {
      await verifyDummy(b.password);
      return fail(reply, 401, 'invalid_credentials', BAD_LOGIN);
    }
    if (!(await verifyPassword(b.password, row.password_hash))) {
      return fail(reply, 401, 'invalid_credentials', BAD_LOGIN);
    }
    const tokens = await issueTokens(pool, cfg, row.id);
    return { user: { id: row.id, firstName: row.first_name, lastName: row.last_name }, tokens };
  });

  // Rotating refresh tokens. Presenting an already-used token revokes the whole family (theft detection).
  app.post('/auth/refresh', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { refreshToken } = refreshSchema.parse(req.body);
    const invalid = (): FastifyReplyLike => fail(reply, 401, 'invalid_refresh', 'نشست منقضی شده؛ دوباره وارد شوید.');
    const client = await pool.connect();
    try {
      await client.query('begin');
      const r = await client.query(
        'select id, user_id, family_id, expires_at, revoked_at from refresh_tokens where token_hash = $1 for update',
        [hashToken(refreshToken)],
      );
      const t = r.rows[0] as { id: string; user_id: string; family_id: string; expires_at: Date; revoked_at: Date | null } | undefined;
      if (!t) {
        await client.query('rollback');
        return invalid();
      }
      if (t.revoked_at) {
        await client.query('update refresh_tokens set revoked_at = now() where family_id = $1 and revoked_at is null', [t.family_id]);
        await client.query('commit');
        return invalid();
      }
      if (t.expires_at.getTime() <= Date.now()) {
        await client.query('rollback');
        return invalid();
      }
      const next = newRefreshToken();
      const ins = await client.query(
        'insert into refresh_tokens (user_id, token_hash, family_id, expires_at) values ($1, $2, $3, now() + make_interval(days => $4::int)) returning id',
        [t.user_id, hashToken(next), t.family_id, cfg.refreshTtlDays],
      );
      await client.query('update refresh_tokens set revoked_at = now(), replaced_by = $2 where id = $1', [t.id, ins.rows[0].id]);
      await client.query('commit');
      return { tokens: { accessToken: signAccess(t.user_id, cfg), refreshToken: next } };
    } catch (e) {
      await client.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  });

  // With a refreshToken: sign out this device. Without: sign out everywhere.
  app.post('/auth/logout', { preHandler: auth }, async (req, reply) => {
    const body = logoutSchema.parse(req.body ?? {});
    const uid = req.userId as string;
    if (body.refreshToken) {
      await pool.query('update refresh_tokens set revoked_at = now() where user_id = $1 and token_hash = $2 and revoked_at is null', [uid, hashToken(body.refreshToken)]);
    } else {
      await pool.query('update refresh_tokens set revoked_at = now() where user_id = $1 and revoked_at is null', [uid]);
    }
    return reply.code(204).send();
  });

  app.get('/me', { preHandler: auth }, async (req, reply) => {
    const r = await pool.query(
      'select id, username, first_name, last_name, phone, gender, birth_date::text as birth_date, instagram_id from users where id = $1',
      [req.userId],
    );
    const u = r.rows[0] as Record<string, string | null> | undefined;
    if (!u) return fail(reply, 404, 'not_found', 'کاربر یافت نشد.');
    return {
      id: u.id,
      username: u.username,
      firstName: u.first_name,
      lastName: u.last_name,
      phone: u.phone,
      gender: u.gender,
      birthDate: u.birth_date,
      instagramId: u.instagram_id,
    };
  });

  // Account and data deletion (privacy requirement). Cascades to sessions, chats and messages.
  app.delete('/me', { preHandler: auth, config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { password } = deleteSchema.parse(req.body);
    const r = await pool.query('select password_hash from users where id = $1', [req.userId]);
    const row = r.rows[0] as { password_hash: string } | undefined;
    if (!row || !(await verifyPassword(password, row.password_hash))) {
      return fail(reply, 401, 'invalid_credentials', 'رمز عبور اشتباه است.');
    }
    await pool.query('delete from users where id = $1', [req.userId]);
    return reply.code(204).send();
  });
}

type FastifyReplyLike = ReturnType<typeof fail>;
