import {
  Controller,
  Get,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { CapabilitiesGuard } from "../authorization/capabilities.guard";
import { RequireCapabilities } from "../authorization/require-capabilities.decorator";
import { SubscriptionReportQueryDto } from "./dto/subscription-report-query.dto";
import { SubscriptionService } from "./subscription.service";

@Controller("admin/finance/subscriptions")
@UseGuards(AccessTokenGuard, CapabilitiesGuard)
export class AdminSubscriptionFinanceController {
  constructor(private readonly subscriptions: SubscriptionService) {}

  @Get()
  @RequireCapabilities("finance.read", "subscription.report.read")
  report(
    @Req() _request: AuthenticatedRequest,
    @Query(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    query: SubscriptionReportQueryDto,
  ) {
    return this.subscriptions.getFinanceReport(query.from, query.to);
  }
}
