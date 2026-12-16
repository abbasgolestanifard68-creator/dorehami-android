import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { CapabilitiesGuard } from "../authorization/capabilities.guard";
import { RequireCapabilities } from "../authorization/require-capabilities.decorator";
import { SubscriptionService } from "./subscription.service";
import { UpdateSubscriptionPlanDto, UpsertSubscriptionPlanDto } from "./dto/upsert-subscription-plan.dto";

@Controller("admin/subscription-plans")
@UseGuards(AccessTokenGuard, CapabilitiesGuard)
export class AdminSubscriptionPlansController {
  constructor(private readonly subscriptions: SubscriptionService) {}

  @Post()
  @RequireCapabilities("subscription.plan.manage")
  create(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: UpsertSubscriptionPlanDto,
  ) {
    return this.subscriptions.createPlan(body, request.auth!.userId);
  }

  @Patch(":planId")
  @RequireCapabilities("subscription.plan.manage")
  update(
    @Req() request: AuthenticatedRequest,
    @Param("planId", new ParseUUIDPipe()) planId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: UpdateSubscriptionPlanDto,
  ) {
    return this.subscriptions.updatePlan(planId, body, request.auth!.userId);
  }
}
