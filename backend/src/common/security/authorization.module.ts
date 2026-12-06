import { Module } from "@nestjs/common";
import { CapabilityGuard } from "./capability.guard";

@Module({
  providers: [CapabilityGuard],
  exports: [CapabilityGuard],
})
export class AuthorizationModule {}
