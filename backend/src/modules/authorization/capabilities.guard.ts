import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { AuthorizationService } from "./authorization.service";
import { REQUIRED_CAPABILITIES } from "./require-capabilities.decorator";

type AuthorizationRequest = Request & {
  auth?: { userId: string; sessionId: string };
};

@Injectable()
export class CapabilitiesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authorization: AuthorizationService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<string[]>(
      REQUIRED_CAPABILITIES,
      [context.getHandler(), context.getClass()],
    );
    if (!required || required.length === 0) return true;

    const request = context.switchToHttp().getRequest<AuthorizationRequest>();
    const userId = request.auth?.userId;
    if (!userId) {
      throw new UnauthorizedException({
        code: "UNAUTHENTICATED",
        message: "A valid authenticated session is required.",
      });
    }

    let allowed = false;
    try {
      allowed = await this.authorization.hasAllCapabilities(userId, required);
    } catch {
      // Authorization storage failures must fail closed, never silently allow access.
      throw new ServiceUnavailableException({
        code: "AUTHORIZATION_UNAVAILABLE",
        message: "Authorization could not be verified. Retry later.",
      });
    }

    if (!allowed) {
      throw new ForbiddenException({
        code: "INSUFFICIENT_CAPABILITY",
        message: "The authenticated account is not authorized for this operation.",
      });
    }
    return true;
  }
}
