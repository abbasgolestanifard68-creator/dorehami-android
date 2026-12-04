import { Module } from "@nestjs/common";
import { SupportSafetyController } from "./support-safety.controller";
import { SupportSafetyService } from "./support-safety.service";
import { AccessTokenGuard } from "../auth/access-token.guard";

@Module({
  controllers: [SupportSafetyController],
  providers: [SupportSafetyService, AccessTokenGuard],
})
export class SupportSafetyModule {}
