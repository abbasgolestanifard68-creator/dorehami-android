import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AuthorizationModule } from "../../common/security/authorization.module";
import { ModerationController } from "./moderation.controller";
import { UserModerationController } from "./user-moderation.controller";
import { ModerationService } from "./moderation.service";

@Module({
  imports: [AuthModule, AuthorizationModule],
  controllers: [ModerationController, UserModerationController],
  providers: [ModerationService],
  exports: [ModerationService],
})
export class ModerationModule {}
