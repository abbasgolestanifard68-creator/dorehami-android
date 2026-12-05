import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { MessagingController } from "./messaging.controller";
import { MessagingService } from "./messaging.service";
import { ChatAttachmentExpiryWorker } from "./chat-attachment-expiry.worker";
import { GroupMessageRetentionWorker } from "./group-message-retention.worker";
import { AuthModule } from "../auth/auth.module";
import { SupportSafetyModule } from "../support-safety/support-safety.module";
import { GroupWordFilterService } from "../support-safety/group-word-filter.service";
@Module({imports:[AuthModule,ConfigModule,SupportSafetyModule],controllers:[MessagingController],providers:[MessagingService,ChatAttachmentExpiryWorker,GroupMessageRetentionWorker]})
export class MessagingModule {}
