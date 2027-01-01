import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import type { Request } from "express";
import { SessionService } from "../auth/session.service";

export type StoriesAuthenticatedRequest = Request & {
  auth?: { userId: string; sessionId: string };
};

/**
 * Validates the session token without folding account eligibility into 401.
 * StoriesService performs the authoritative active/18+ check and returns 403.
 */
@Injectable()
export class StoriesAccessTokenGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<StoriesAuthenticatedRequest>();
    const authorization = request.header("authorization") ?? "";
    const match = authorization.match(/^Bearer ([A-Za-z0-9_-]{40,64})$/);
    if (!match) {
      throw new UnauthorizedException({ code: "UNAUTHENTICATED", message: "A valid access token is required." });
    }
    const identity = await this.sessions.authenticateForStories(match[1]);
    if (!identity) {
      throw new UnauthorizedException({ code: "UNAUTHENTICATED", message: "A valid access token is required." });
    }
    request.auth = identity;
    return true;
  }
}
