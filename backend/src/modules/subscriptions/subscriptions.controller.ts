import {
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Req,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { CreateSubscriptionOrderDto } from "./dto/create-subscription-order.dto";
import { SubscriptionService } from "./subscription.service";

@Controller("subscriptions")
@UseGuards(AccessTokenGuard)
export class SubscriptionsController {
  constructor(private readonly subscriptions: SubscriptionService) {}

  @Get("availability")
  availability(@Req() request: AuthenticatedRequest) {
    return this.subscriptions.getAvailability(request.auth!.userId);
  }

  @Get("plans")
  plans(@Req() request: AuthenticatedRequest) {
    return this.subscriptions.listPlans(request.auth!.userId);
  }

  @Get("me")
  mine(@Req() request: AuthenticatedRequest) {
    return this.subscriptions.getMySubscriptions(request.auth!.userId);
  }

  @Post("orders")
  createOrder(
    @Req() request: AuthenticatedRequest,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: CreateSubscriptionOrderDto,
  ) {
    return this.subscriptions.createOrder(request.auth!.userId, body.planId, idempotencyKey ?? "");
  }
}
