import { Module } from "@nestjs/common";
import { AuthModule } from "../../modules/auth/auth.module";
import { CapabilityGuard } from "./capability.guard";
import { RoleManagementController } from "./role-management.controller";
import { RoleManagementService } from "./role-management.service";

@Module({
  imports: [AuthModule],
  controllers: [RoleManagementController],
  providers: [CapabilityGuard, RoleManagementService],
  exports: [CapabilityGuard, RoleManagementService],
})
export class AuthorizationModule {}
