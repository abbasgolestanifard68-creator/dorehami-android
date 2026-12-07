import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { SubmitAppealDto } from "./dto/submit-appeal.dto";
import { ModerationService } from "./moderation.service";

@ApiTags("User moderation")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller("moderation/reports")
export class UserModerationController {
  constructor(private readonly moderation: ModerationService) {}

  @Get("against-me")
  listReportsAgainstMe(@Req() request: AuthenticatedRequest) {
    return this.moderation.listReportsAgainstMe(request.auth!.userId);
  }

  @Get("mine")
  listMyAppeals(@Req() request: AuthenticatedRequest) {
    return this.moderation.listMyAppeals(request.auth!.userId);
  }

  @Post(":reportId/appeal")
  submitAppeal(
    @Req() request: AuthenticatedRequest,
    @Param("reportId", new ParseUUIDPipe()) reportId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: SubmitAppealDto,
  ) {
    return this.moderation.submitAppeal(request.auth!.userId, reportId, body.reason);
  }
}
