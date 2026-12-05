import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { SupportSafetyController } from "./support-safety.controller";
import { SupportSafetyService } from "./support-safety.service";
import { AuthModule } from "../auth/auth.module";
import { ReportEvidenceStorageService } from "./report-evidence-storage.service";
import { ClamAvScannerService } from "./clamav-scanner.service";
import { ReportEvidenceScanWorker } from "./report-evidence-scan.worker";
import { GroupWordFilterService } from "./group-word-filter.service";

@Module({
  imports: [AuthModule, ConfigModule],
  controllers: [SupportSafetyController],
  providers: [SupportSafetyService, ReportEvidenceStorageService, ClamAvScannerService, ReportEvidenceScanWorker, GroupWordFilterService],
  exports: [ReportEvidenceStorageService, GroupWordFilterService],
})
export class SupportSafetyModule {}
