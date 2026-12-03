import { createHmac } from "node:crypto";
import { ServiceUnavailableException } from "@nestjs/common";
import type { OnApplicationShutdown } from "@nestjs/common";
import type { ThrottlerStorage } from "@nestjs/throttler";

export interface RedisEvalClient {
  eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown>;
  isOpen: boolean;
  quit(): Promise<unknown>;
}

interface ThrottlerRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

const SCRIPT = `
local blockTtl = redis.call('PTTL', KEYS[2])
if blockTtl > 0 then
  return { tonumber(redis.call('GET', KEYS[1]) or '0'), redis.call('PTTL', KEYS[1]), 1, blockTtl }
end
local count = tonumber(redis.call('GET', KEYS[1]) or '0')
local ttl = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local blockDuration = tonumber(ARGV[3])
if count >= limit then
  local windowTtl = redis.call('PTTL', KEYS[1])
  if blockDuration > 0 then
    redis.call('PSETEX', KEYS[2], blockDuration, '1')
    return { count, windowTtl, 1, blockDuration }
  end
  return { count, windowTtl, 1, windowTtl }
end
count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ttl) end
return { count, redis.call('PTTL', KEYS[1]), 0, 0 }
`;

export class RedisThrottlerStorage implements ThrottlerStorage, OnApplicationShutdown {
  constructor(private readonly client: RedisEvalClient, private readonly namespace: string, private readonly keySecret: string) {}
  async increment(key: string, ttl: number, limit: number, blockDuration: number, throttlerName: string): Promise<ThrottlerRecord> {
    const digest = createHmac("sha256", this.keySecret).update(this.namespace + ":" + throttlerName + ":" + key).digest("hex");
    try {
      const result = await this.client.eval(SCRIPT, {
        keys: [`dorehami:rate:${digest}:window`, `dorehami:rate:${digest}:block`],
        arguments: [String(ttl), String(limit), String(blockDuration)],
      }) as number[];
      if (!Array.isArray(result) || result.length !== 4) throw new Error("Invalid Redis limiter response");
      const [totalHits, windowTtl, blocked, blockTtl] = result.map(Number);
      return {
        totalHits,
        timeToExpire: Math.max(0, Math.ceil(windowTtl / 1000)),
        isBlocked: blocked === 1,
        timeToBlockExpire: blocked === 1 ? Math.max(1, Math.ceil(blockTtl / 1000)) : 0,
      };
    } catch {
      throw new ServiceUnavailableException({ code: "RATE_LIMITER_UNAVAILABLE", message: "درخواست در حال حاضر قابل انجام نیست." });
    }
  }
  async onApplicationShutdown(): Promise<void> {
    if (this.client.isOpen) await this.client.quit();
  }
}
