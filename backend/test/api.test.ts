import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { Config } from '../src/config';
import { createPool, migrate } from '../src/db';

// Integration tests need a real PostgreSQL: set DATABASE_URL (CI does this with a service container).
const dbUrl = process.env.DATABASE_URL;

const cfg: Config = {
  databaseUrl: dbUrl ?? '',
  jwtSecret: 'test-secret-test-secret-test-secret-123',
  port: 0,
  minAge: 18,
  accessTtlSeconds: 900,
  refreshTtlDays: 60,
  rateLimitMax: 100000,
  trustProxy: false,
  nodeEnv: 'test',
};

interface Registered {
  id: string;
  access: string;
  refresh: string;
  username: string;
  phone: string;
}

describe.skipIf(!dbUrl)('API', () => {
  let app: FastifyInstance;
  let pool: Pool;
  let seq = 0;

  beforeAll(async () => {
    pool = createPool(cfg.databaseUrl);
    await migrate(pool);
    await pool.query('truncate users cascade');
    app = await buildApp(cfg, pool);
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  const bearer = (token: string) => ({ authorization: 'Bearer ' + token });

  function payload(over: Record<string, unknown> = {}) {
    seq += 1;
    const n = String(1000000 + seq).slice(-7);
    return {
      firstName: 'علی',
      lastName: 'رضایی',
      username: `user${seq}`,
      phone: `0912${n}`,
      password: 'Abcdef1!',
      gender: 'male',
      birthDate: '1995-05-05',
      acceptTerms: true,
      ...over,
    };
  }

  async function register(over: Record<string, unknown> = {}): Promise<Registered> {
    const p = payload(over);
    const res = await app.inject({ method: 'POST', url: '/v1/auth/register', payload: p });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    return { id: body.user.id, access: body.tokens.accessToken, refresh: body.tokens.refreshToken, username: p.username, phone: p.phone };
  }

  it('registers, rejects duplicates and invalid input', async () => {
    const u = await register();
    expect(u.id).toMatch(/^[0-9a-f-]{36}$/);

    const dup = await app.inject({ method: 'POST', url: '/v1/auth/register', payload: payload({ phone: u.phone }) });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().code).toBe('phone_taken');

    const dupName = await app.inject({ method: 'POST', url: '/v1/auth/register', payload: payload({ username: u.username }) });
    expect(dupName.statusCode).toBe(409);
    expect(dupName.json().code).toBe('username_taken');

    const weak = await app.inject({ method: 'POST', url: '/v1/auth/register', payload: payload({ password: 'abcdefgh' }) });
    expect(weak.statusCode).toBe(400);

    const year = new Date().getUTCFullYear();
    const minor = await app.inject({ method: 'POST', url: '/v1/auth/register', payload: payload({ birthDate: `${year - 10}-01-01` }) });
    expect(minor.statusCode).toBe(400);

    const noTerms = await app.inject({ method: 'POST', url: '/v1/auth/register', payload: payload({ acceptTerms: false }) });
    expect(noTerms.statusCode).toBe(400);

    const badPhone = await app.inject({ method: 'POST', url: '/v1/auth/register', payload: payload({ phone: '12345' }) });
    expect(badPhone.statusCode).toBe(400);
  });

  it('logs in with phone or username and does not reveal which part was wrong', async () => {
    const u = await register();
    const byPhone = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { phone: u.phone, password: 'Abcdef1!' } });
    expect(byPhone.statusCode).toBe(200);
    const byName = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { username: u.username.toUpperCase(), password: 'Abcdef1!' } });
    expect(byName.statusCode).toBe(200);

    const wrong = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { phone: u.phone, password: 'Wrong123!' } });
    const unknown = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { username: 'nobody_here', password: 'Wrong123!' } });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json().message).toBe(unknown.json().message);
  });

  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const u = await register();
    const first = await app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refreshToken: u.refresh } });
    expect(first.statusCode, first.body).toBe(200);
    const next = first.json().tokens.refreshToken as string;
    expect(next).not.toBe(u.refresh);

    const reuse = await app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refreshToken: u.refresh } });
    expect(reuse.statusCode).toBe(401);

    const afterReuse = await app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refreshToken: next } });
    expect(afterReuse.statusCode).toBe(401);
  });

  it('protects /me and never returns the password hash', async () => {
    const u = await register();
    expect((await app.inject({ method: 'GET', url: '/v1/me' })).statusCode).toBe(401);
    const me = await app.inject({ method: 'GET', url: '/v1/me', headers: bearer(u.access) });
    expect(me.statusCode).toBe(200);
    expect(me.json().username).toBe(u.username.toLowerCase());
    expect(me.body).not.toContain('password');
  });

  it('logs out everywhere and revokes refresh tokens', async () => {
    const u = await register();
    const out = await app.inject({ method: 'POST', url: '/v1/auth/logout', headers: bearer(u.access), payload: {} });
    expect(out.statusCode).toBe(204);
    const refresh = await app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refreshToken: u.refresh } });
    expect(refresh.statusCode).toBe(401);
  });

  it('finds users by username prefix only', async () => {
    const a = await register({ username: 'findme_alpha' });
    const b = await register({ username: 'findme_beta' });
    const res = await app.inject({ method: 'GET', url: '/v1/users/search?q=findme', headers: bearer(a.access) });
    expect(res.statusCode).toBe(200);
    const ids = (res.json().users as { id: string }[]).map((x) => x.id);
    expect(ids).toContain(b.id);
    expect(ids).not.toContain(a.id);
    const byPhone = await app.inject({ method: 'GET', url: `/v1/users/search?q=${b.phone}`, headers: bearer(a.access) });
    expect(byPhone.json().users).toHaveLength(0);
  });

  it('supports one-to-one chat with unread counts and read receipts', async () => {
    const a = await register();
    const b = await register();

    const start = await app.inject({ method: 'POST', url: '/v1/conversations', headers: bearer(a.access), payload: { userId: b.id } });
    expect(start.statusCode, start.body).toBe(200);
    const convId = start.json().conversation.id as string;
    const again = await app.inject({ method: 'POST', url: '/v1/conversations', headers: bearer(b.access), payload: { userId: a.id } });
    expect(again.json().conversation.id).toBe(convId);

    const send = await app.inject({ method: 'POST', url: `/v1/conversations/${convId}/messages`, headers: bearer(a.access), payload: { text: 'سلام' } });
    expect(send.statusCode, send.body).toBe(200);
    expect(send.json().message.mine).toBe(true);

    const listB = await app.inject({ method: 'GET', url: '/v1/conversations', headers: bearer(b.access) });
    const convB = (listB.json().conversations as { id: string; unread: number; lastMessage: string; title: string }[]).find((c) => c.id === convId);
    expect(convB?.unread).toBe(1);
    expect(convB?.lastMessage).toBe('سلام');
    expect(convB?.title).toBe('علی رضایی');

    const msgsB = await app.inject({ method: 'GET', url: `/v1/conversations/${convId}/messages`, headers: bearer(b.access) });
    expect(msgsB.json().messages).toHaveLength(1);
    expect(msgsB.json().messages[0].mine).toBe(false);

    const read = await app.inject({ method: 'POST', url: `/v1/conversations/${convId}/read`, headers: bearer(b.access) });
    expect(read.statusCode).toBe(204);
    const listB2 = await app.inject({ method: 'GET', url: '/v1/conversations', headers: bearer(b.access) });
    expect((listB2.json().conversations as { id: string; unread: number }[]).find((c) => c.id === convId)?.unread).toBe(0);

    const msgsA = await app.inject({ method: 'GET', url: `/v1/conversations/${convId}/messages`, headers: bearer(a.access) });
    expect(msgsA.json().messages[0].status).toBe('read');
  });

  it('pages through messages', async () => {
    const a = await register();
    const b = await register();
    const conv = (await app.inject({ method: 'POST', url: '/v1/conversations', headers: bearer(a.access), payload: { userId: b.id } })).json().conversation.id as string;
    for (let i = 1; i <= 5; i++) {
      await app.inject({ method: 'POST', url: `/v1/conversations/${conv}/messages`, headers: bearer(a.access), payload: { text: `m${i}` } });
    }
    const page1 = (await app.inject({ method: 'GET', url: `/v1/conversations/${conv}/messages?limit=2`, headers: bearer(a.access) })).json();
    expect(page1.messages.map((m: { text: string }) => m.text)).toEqual(['m4', 'm5']);
    expect(page1.nextBefore).toBeTruthy();
    const page2 = (await app.inject({ method: 'GET', url: `/v1/conversations/${conv}/messages?limit=2&before=${page1.nextBefore}`, headers: bearer(a.access) })).json();
    expect(page2.messages.map((m: { text: string }) => m.text)).toEqual(['m2', 'm3']);
  });

  it('hides conversations from non-members', async () => {
    const a = await register();
    const b = await register();
    const c = await register();
    const conv = (await app.inject({ method: 'POST', url: '/v1/conversations', headers: bearer(a.access), payload: { userId: b.id } })).json().conversation.id as string;
    const res = await app.inject({ method: 'GET', url: `/v1/conversations/${conv}/messages`, headers: bearer(c.access) });
    expect(res.statusCode).toBe(404);
    const send = await app.inject({ method: 'POST', url: `/v1/conversations/${conv}/messages`, headers: bearer(c.access), payload: { text: 'hi' } });
    expect(send.statusCode).toBe(404);
  });

  it('blocks prevent messaging', async () => {
    const a = await register();
    const b = await register();
    const conv = (await app.inject({ method: 'POST', url: '/v1/conversations', headers: bearer(a.access), payload: { userId: b.id } })).json().conversation.id as string;
    const block = await app.inject({ method: 'POST', url: '/v1/blocks', headers: bearer(b.access), payload: { userId: a.id } });
    expect(block.statusCode).toBe(204);
    const send = await app.inject({ method: 'POST', url: `/v1/conversations/${conv}/messages`, headers: bearer(a.access), payload: { text: 'hello' } });
    expect(send.statusCode).toBe(403);
    const unblock = await app.inject({ method: 'DELETE', url: `/v1/blocks/${a.id}`, headers: bearer(b.access) });
    expect(unblock.statusCode).toBe(204);
    const send2 = await app.inject({ method: 'POST', url: `/v1/conversations/${conv}/messages`, headers: bearer(a.access), payload: { text: 'hello' } });
    expect(send2.statusCode).toBe(200);
  });

  it('stores device tokens', async () => {
    const a = await register();
    const res = await app.inject({ method: 'POST', url: '/v1/devices', headers: bearer(a.access), payload: { platform: 'android', token: 'fcm-token-1' } });
    expect(res.statusCode).toBe(204);
  });

  it('deletes the account and its data', async () => {
    const a = await register();
    const wrong = await app.inject({ method: 'DELETE', url: '/v1/me', headers: bearer(a.access), payload: { password: 'Wrong123!' } });
    expect(wrong.statusCode).toBe(401);
    const ok = await app.inject({ method: 'DELETE', url: '/v1/me', headers: bearer(a.access), payload: { password: 'Abcdef1!' } });
    expect(ok.statusCode).toBe(204);
    const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { phone: a.phone, password: 'Abcdef1!' } });
    expect(login.statusCode).toBe(401);
  });
});
