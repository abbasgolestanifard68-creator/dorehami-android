import { describe, expect, it } from 'vitest';
import type { Config } from '../src/config';
import { hashPassword, hashToken, newRefreshToken, signAccess, verifyAccess, verifyPassword } from '../src/security';

const cfg: Config = {
  databaseUrl: 'postgres://unused',
  jwtSecret: 'test-secret-test-secret-test-secret-123',
  port: 0,
  minAge: 18,
  accessTtlSeconds: 900,
  refreshTtlDays: 60,
  rateLimitMax: 100,
  trustProxy: false,
  nodeEnv: 'test',
};

describe('security', () => {
  it('hashes and verifies passwords', async () => {
    const h = await hashPassword('Abcdef1!');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('Abcdef1!', h)).toBe(true);
    expect(await verifyPassword('Abcdef1?', h)).toBe(false);
  });

  it('uses a fresh salt every time', async () => {
    expect(await hashPassword('Abcdef1!')).not.toBe(await hashPassword('Abcdef1!'));
  });

  it('rejects malformed stored hashes', async () => {
    expect(await verifyPassword('x', 'plain')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$1$1$1$AAAA$AAAA')).toBe(false);
  });

  it('hashes refresh tokens deterministically and generates unique tokens', () => {
    expect(hashToken('abc')).toBe(hashToken('abc'));
    expect(hashToken('abc')).not.toBe(hashToken('abd'));
    expect(newRefreshToken()).not.toBe(newRefreshToken());
    expect(newRefreshToken().length).toBeGreaterThanOrEqual(40);
  });

  it('signs and verifies access tokens', () => {
    const t = signAccess('11111111-1111-1111-1111-111111111111', cfg);
    expect(verifyAccess(t, cfg)).toBe('11111111-1111-1111-1111-111111111111');
    expect(verifyAccess(t + 'x', cfg)).toBeNull();
    expect(verifyAccess(t, { ...cfg, jwtSecret: 'another-secret-another-secret-12345' })).toBeNull();
    expect(verifyAccess('garbage', cfg)).toBeNull();
  });
});
