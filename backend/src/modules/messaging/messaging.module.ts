import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { MessagingController } from "./messaging.controller";
import { MessagingService } from "./messaging.service";
import { GroupManagementService } from "./group-management.service";

@Module({
  imports: [AuthModule],
  controllers: [MessagingController],
  providers: [MessagingService, GroupManagementService],
  exports: [MessagingService, GroupManagementService],
})
export class MessagingModule {}
