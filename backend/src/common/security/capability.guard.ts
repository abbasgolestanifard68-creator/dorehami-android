import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { AuthenticatedRequest } from "../../modules/auth/access-token.guard";
import { DatabaseService } from "../../modules/database/database.service";
import { REQUIRED_CAPABILITIES } from "./require-capabilities.decorator";

@Injectable()
export class CapabilityGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly database: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<string[]>(
      REQUIRED_CAPABILITIES,
      [context.getHandler(), context.getClass()],
    ) ?? [];

    if (required.length === 0) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const userId = request.auth?.userId;
    if (!userId) {
      throw new UnauthorizedException({
        code: "UNAUTHENTICATED",
        message: "A valid authenticated session is required.",
      });
    }

    const result = await this.database.transaction((client) =>
      client.query<{ capability_key: string }>(
        `SELECT DISTINCT rc.capability_key
         FROM user_role_assignments ura
         JOIN role_capabilities rc ON rc.role_key = ura.role_key
         WHERE ura.user_id = $1
           AND ura.revoked_at IS NULL`,
        [userId],
      ),
    );

    const available = new Set(result.rows.map((row) => row.capability_key));
    const authorized = required.every((capability) => available.has(capability));
    if (!authorized) {
      throw new ForbiddenException({
        code: "INSUFFICIENT_PERMISSIONS",
        message: "This account does not have permission to perform this action.",
      });
    }

    return true;
  }
}
