import {
  Body,
  Controller,
  Get,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { CapabilityGuard } from "../../common/security/capability.guard";
import { RequireCapabilities } from "../../common/security/require-capabilities.decorator";
import { DecideReportDto } from "./dto/decide-report.dto";
import { DecideAppealDto } from "./dto/decide-appeal.dto";
import { ListAppealsQueryDto } from "./dto/list-appeals-query.dto";
import { ListReportsQueryDto } from "./dto/list-reports-query.dto";
import { ModerationService } from "./moderation.service";

@ApiTags("Moderation")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard, CapabilityGuard)
@Controller("admin/moderation/reports")
export class ModerationController {
  constructor(private readonly moderation: ModerationService) {}

  @Get("capabilities")
  capabilities(@Req() request: AuthenticatedRequest) {
    return this.moderation.listCapabilities(request.auth!.userId);
  }
  @Get()
  @RequireCapabilities("moderation.reports.read")
  list(
    @Query(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    query: ListReportsQueryDto,
  ) {
    return this.moderation.listReports(query.status);
  }

  @Get("appeals")
  @RequireCapabilities("moderation.appeals.read")
  listAppeals(
    @Query(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    query: ListAppealsQueryDto,
  ) {
    return this.moderation.listAppeals(query.status);
  }

  @Post("appeals/:appealId/decision")
  @RequireCapabilities("moderation.appeals.decide")
  decideAppeal(
    @Req() request: AuthenticatedRequest,
    @Param("appealId", new ParseUUIDPipe()) appealId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: DecideAppealDto,
  ) {
    return this.moderation.decideAppeal(
      request.auth!.userId,
      appealId,
      body.status,
      body.reason,
    );
  }

  @Post(":reportId/decision")
  @RequireCapabilities("moderation.reports.decide")
  decide(
    @Req() request: AuthenticatedRequest,
    @Param("reportId", new ParseUUIDPipe()) reportId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: DecideReportDto,
  ) {
    return this.moderation.decideReport(
      request.auth!.userId,
      reportId,
      body.status,
      body.reason,
      body.restrictionDurationMinutes,
    );
  }
}
