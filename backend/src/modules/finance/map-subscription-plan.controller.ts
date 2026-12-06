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
import { CapabilityGuard } from "../../common/security/capability.guard";
import { RequireCapabilities } from "../../common/security/require-capabilities.decorator";
import { CreateMapSubscriptionPlanDto } from "./dto/create-map-subscription-plan.dto";
import { DisableMapSubscriptionPlanDto } from "./dto/create-map-subscription-plan.dto";
import { MapSubscriptionPlanService } from "./map-subscription-plan.service";

@ApiTags("Map Subscription Plan Management")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard, CapabilityGuard)
@RequireCapabilities("finance.policy.manage")
@Controller("admin/finance/map-subscription-plans")
export class MapSubscriptionPlanController {
  constructor(private readonly plans: MapSubscriptionPlanService) {}

  @Get()
  list() {
    return this.plans.list();
  }

  @Post()
  createVersion(
    @Req() request: AuthenticatedRequest,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: CreateMapSubscriptionPlanDto,
  ) {
    return this.plans.createVersion(request.auth!.userId, body);
  }

  @Post(":planId/disable")
  disable(
    @Req() request: AuthenticatedRequest,
    @Param("planId", new ParseUUIDPipe()) planId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: DisableMapSubscriptionPlanDto,
  ) {
    return this.plans.disable(request.auth!.userId, planId, body.reason);
  }
}
