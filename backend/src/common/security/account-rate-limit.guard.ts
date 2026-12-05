import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Reflector } from "@nestjs/core";
import { getStorageToken } from "@nestjs/throttler";
import type { ThrottlerStorage } from "@nestjs/throttler";
import { getAccountRateLimitTracker } from "./identity-rate-limit-tracker";

const ACCOUNT_RATE_LIMIT_POLICY = "dorehami:account-rate-limit-policy";

export interface AccountRateLimitPolicy {
  limit: number;
  ttl: number;
}

export const AccountThrottle = (policy: AccountRateLimitPolicy) =>
  SetMetadata(ACCOUNT_RATE_LIMIT_POLICY, policy);

type AuthenticatedAccountRequest = {
  auth?: { userId: string; sessionId: string };
};

@Injectable()
export class AccountRateLimitGuard implements CanActivate {
  constructor(
    @Inject(getStorageToken()) private readonly storage: ThrottlerStorage,
    private readonly config: ConfigService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const policy = this.reflector.getAllAndOverride<AccountRateLimitPolicy>(
      ACCOUNT_RATE_LIMIT_POLICY,
      [context.getHandler(), context.getClass()],
    );
    if (!policy) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedAccountRequest>();
    const userId = request.auth?.userId;
    if (!userId) {
      throw new UnauthorizedException({ code: "UNAUTHENTICATED", message: "A valid access token is required." });
    }

    const tracker = getAccountRateLimitTracker(
      userId,
      this.config.getOrThrow<string>("RATE_LIMIT_KEY_SECRET"),
    );
    const key = context.getClass().name + "-" + context.getHandler().name + "-" + tracker;
    const result = await this.storage.increment(key, policy.ttl, policy.limit, policy.ttl, "account");

    if (result.isBlocked) {
      const retryAfter = Math.max(1, result.timeToBlockExpire);
      const response = context.switchToHttp().getResponse<{ setHeader?: (name: string, value: string) => void }>();
      response.setHeader?.("Retry-After", String(retryAfter));
      throw new HttpException(
        { code: "ACCOUNT_RATE_LIMITED", message: "تعداد درخواست‌های این حساب از حد مجاز بیشتر شده است." },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }
}
