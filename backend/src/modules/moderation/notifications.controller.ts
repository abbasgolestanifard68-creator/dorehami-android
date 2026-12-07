import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { ModerationService } from "../moderation/moderation.service";

@ApiTags("Notifications")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller("notifications")
export class NotificationsController {
  constructor(private readonly moderation: ModerationService) {}

  @Get()
  list(@Req() request: AuthenticatedRequest) {
    return this.moderation.listNotifications(request.auth!.userId);
  }

  @Post("read-all")
  markAllRead(@Req() request: AuthenticatedRequest) {
    return this.moderation.markAllNotificationsRead(request.auth!.userId);
  }

  @Post(":notificationId/read")
  markRead(
    @Req() request: AuthenticatedRequest,
    @Param("notificationId", new ParseUUIDPipe()) notificationId: string,
  ) {
    return this.moderation.markNotificationRead(request.auth!.userId, notificationId);
  }
}
