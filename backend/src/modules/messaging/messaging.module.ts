import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { MessagingController } from "./messaging.controller";
import { MessagingService } from "./messaging.service";
import { ChatAttachmentExpiryWorker } from "./chat-attachment-expiry.worker";
import { AuthModule } from "../auth/auth.module";
import { ReportEvidenceStorageService } from "../support-safety/report-evidence-storage.service";
@Module({imports:[AuthModule,ConfigModule],controllers:[MessagingController],providers:[MessagingService,ReportEvidenceStorageService,ChatAttachmentExpiryWorker]})
export class MessagingModule {}
