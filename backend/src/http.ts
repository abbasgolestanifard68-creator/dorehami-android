import type { FastifyReply, preHandlerAsyncHookHandler } from 'fastify';
import type { Pool } from 'pg';
import type { Config } from './config';

export interface Deps {
  cfg: Config;
  pool: Pool;
  auth: preHandlerAsyncHookHandler;
}

export function fail(reply: FastifyReply, status: number, code: string, message: string): FastifyReply {
  return reply.code(status).send({ code, message });
}

export function isUuid(s: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}
