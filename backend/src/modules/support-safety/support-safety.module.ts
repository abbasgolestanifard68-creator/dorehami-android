import { Module } from "@nestjs/common";
import { SupportSafetyController } from "./support-safety.controller";
import { SupportSafetyService } from "./support-safety.service";
import { AuthModule } from "../auth/auth.module";

@Module({
  imports: [AuthModule],
  controllers: [SupportSafetyController],
  providers: [SupportSafetyService],
})
export class SupportSafetyModule {}
