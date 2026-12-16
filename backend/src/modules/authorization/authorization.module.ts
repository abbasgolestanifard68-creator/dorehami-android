import { Global, Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { AuthorizationService } from "./authorization.service";
import { CapabilitiesGuard } from "./capabilities.guard";

@Global()
@Module({
  imports: [DatabaseModule],
  providers: [AuthorizationService, CapabilitiesGuard],
  exports: [AuthorizationService, CapabilitiesGuard],
})
export class AuthorizationModule {}
