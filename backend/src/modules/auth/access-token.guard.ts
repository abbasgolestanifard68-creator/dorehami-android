import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import type { Request } from "express";
import { SessionService } from "./session.service";

export type AuthenticatedRequest = Request & {
  auth?: { userId: string; sessionId: string };
};

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.header("authorization") ?? "";
    const match = authorization.match(/^Bearer ([A-Za-z0-9_-]{40,64})$/);
    if (!match) throw new UnauthorizedException({ code: "UNAUTHENTICATED", message: "A valid access token is required." });

    const identity = await this.sessions.authenticate(match[1], request.ip ?? null);
    if (!identity) throw new UnauthorizedException({ code: "UNAUTHENTICATED", message: "A valid access token is required." });
    request.auth = identity;
    return true;
  }
}
