import { Module } from "@nestjs/common";
import { SupportSafetyController } from "./support-safety.controller";
import { SupportSafetyService } from "./support-safety.service";
import { AuthModule } from "../auth/auth.module";
import { ReportEvidenceStorageService } from "./report-evidence-storage.service";

@Module({
  imports: [AuthModule],
  controllers: [SupportSafetyController],
  providers: [SupportSafetyService, ReportEvidenceStorageService],
})
export class SupportSafetyModule {}
