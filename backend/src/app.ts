import Fastify, { type FastifyInstance, type preHandlerAsyncHookHandler } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { ZodError } from 'zod';
import type { Pool } from 'pg';
import type { Config } from './config';
import { fail } from './http';
import { verifyAccess } from './security';
import { registerAuthRoutes } from './routes/auth';
import { registerChatRoutes } from './routes/chat';

declare module 'fastify' {
  interface FastifyRequest {
    userId?: string;
  }
}

export async function buildApp(cfg: Config, pool: Pool): Promise<FastifyInstance> {
  const app = Fastify({
    logger: cfg.nodeEnv === 'test' ? false : { redact: ['req.headers.authorization'] },
    trustProxy: cfg.trustProxy,
    bodyLimit: 64 * 1024,
  });

  // The per-route limits (login, register, ...) stay active in production; the test suite creates dozens of
  // accounts from one address, so rate limiting is skipped when NODE_ENV is 'test'.
  await app.register(rateLimit, {
    max: cfg.rateLimitMax,
    timeWindow: '1 minute',
    allowList: () => cfg.nodeEnv === 'test',
  });

  app.setErrorHandler((error, req, reply) => {
    if (error instanceof ZodError) {
      return fail(reply, 400, 'validation_error', 'اطلاعات واردشده را بررسی کنید.');
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 429) {
      return fail(reply, 429, 'rate_limited', 'تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید.');
    }
    if (status !== undefined && status >= 400 && status < 500) {
      return fail(reply, status, 'bad_request', 'درخواست نامعتبر است.');
    }
    req.log.error(error);
    return fail(reply, 500, 'server_error', 'خطای سرور؛ کمی بعد دوباره تلاش کنید.');
  });

  app.setNotFoundHandler((_req, reply) => fail(reply, 404, 'not_found', 'یافت نشد.'));

  const auth: preHandlerAsyncHookHandler = async (req, reply) => {
    const header = req.headers.authorization;
    const sub = header && header.startsWith('Bearer ') ? verifyAccess(header.slice(7), cfg) : null;
    if (!sub) {
      return fail(reply, 401, 'unauthorized', 'نشست معتبر نیست؛ دوباره وارد شوید.');
    }
    req.userId = sub;
  };

  app.get('/health', async () => ({ ok: true }));

  await app.register(
    async (v1) => {
      registerAuthRoutes(v1, { cfg, pool, auth });
      registerChatRoutes(v1, { cfg, pool, auth });
    },
    { prefix: '/v1' },
  );

  return app;
}
