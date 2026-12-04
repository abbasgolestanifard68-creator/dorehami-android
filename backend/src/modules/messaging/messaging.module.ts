import { Module } from "@nestjs/common";
import { MessagingController } from "./messaging.controller";
import { MessagingService } from "./messaging.service";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { SupportSafetyModule } from "../support-safety/support-safety.module";
@Module({imports:[SupportSafetyModule],controllers:[MessagingController],providers:[MessagingService,AccessTokenGuard]})
export class MessagingModule {}
