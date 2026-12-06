import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { AuthenticatedRequest } from "../../modules/auth/access-token.guard";
import { AccessTokenGuard } from "../../modules/auth/access-token.guard";
import { CapabilityGuard } from "./capability.guard";
import { RequireCapabilities } from "./require-capabilities.decorator";
import {
  AssignManagedRoleDto,
  RevokeManagedRoleDto,
} from "./dto/role-management.dto";
import { RoleManagementService } from "./role-management.service";

@ApiTags("Role Management")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard, CapabilityGuard)
@RequireCapabilities("access.roles.assign")
@Controller("admin/access/role-assignments")
export class RoleManagementController {
  constructor(private readonly roles: RoleManagementService) {}

  @Post()
  assign(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: AssignManagedRoleDto,
  ) {
    return this.roles.assign(
      request.auth!.userId,
      body.userId,
      body.roleKey,
      body.reason,
    );
  }

  @Post(":assignmentId/revoke")
  revoke(
    @Req() request: AuthenticatedRequest,
    @Param("assignmentId", new ParseUUIDPipe()) assignmentId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: RevokeManagedRoleDto,
  ) {
    return this.roles.revoke(
      request.auth!.userId,
      assignmentId,
      body.reason,
    );
  }
}
