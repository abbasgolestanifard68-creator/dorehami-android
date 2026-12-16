import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AuthorizationModule } from "../authorization/authorization.module";
import { DatabaseModule } from "../database/database.module";
import { StaffSupportController } from "./staff-support.controller";
import { SupportController } from "./support.controller";
import { SupportService } from "./support.service";

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule],
  controllers: [SupportController, StaffSupportController],
  providers: [SupportService],
  exports: [SupportService],
})
export class SupportModule {}
