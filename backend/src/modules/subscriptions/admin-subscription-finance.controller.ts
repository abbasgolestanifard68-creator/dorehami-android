import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  Post,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import { IsInt, IsString, Max, MaxLength, Min } from "class-validator";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { CapabilitiesGuard } from "../authorization/capabilities.guard";
import { RequireCapabilities } from "../authorization/require-capabilities.decorator";
import { SubscriptionReportQueryDto } from "./dto/subscription-report-query.dto";
import { SubscriptionService } from "./subscription.service";

class VerifyFullRefundDto {
  @IsString()
  @MaxLength(48)
  provider!: string;

  @IsString()
  @MaxLength(160)
  providerRefundId!: string;

  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  amountIrr!: number;

  @IsString()
  @MaxLength(500)
  reason!: string;
}

@Controller("admin/finance/subscriptions")
@UseGuards(AccessTokenGuard, CapabilitiesGuard)
export class AdminSubscriptionFinanceController {
  constructor(private readonly subscriptions: SubscriptionService) {}

  @Post(":orderId/refunds/verify")
  @RequireCapabilities("finance.subscription.refund.verify")
  verifyFullRefund(
    @Req() request: AuthenticatedRequest,
    @Param("orderId", new ParseUUIDPipe()) orderId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: VerifyFullRefundDto,
  ) {
    return this.subscriptions.recordVerifiedFullRefund(request.auth!.userId, { orderId, ...body });
  }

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
