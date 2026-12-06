import {
  BadRequestException,
  Controller,
  Headers,
  Post,
  RawBodyRequest,
  Req,
  UseGuards,
  ValidationPipe,
  Body,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { Request } from "express";
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { AuthenticatedRequest } from "../auth/access-token.guard";
import { AccessTokenGuard } from "../auth/access-token.guard";
import { MapSubscriptionCheckoutDto } from "./dto/map-subscription-checkout.dto";
import { MapSubscriptionPaymentService } from "./map-subscription-payment.service";
import { ConfigService } from "@nestjs/config";

@ApiTags("Map Subscription Payments")
@ApiBearerAuth()
@UseGuards(AccessTokenGuard)
@Controller("map-subscriptions")
export class MapSubscriptionCheckoutController {
  constructor(private readonly payments: MapSubscriptionPaymentService) {}

  @Post("checkout")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiHeader({
    name: "Idempotency-Key",
    required: true,
    description: "Stable client-generated key for retry-safe checkout creation",
  })
  @ApiOperation({
    summary: "Create a map subscription checkout in the non-production sandbox",
    description: "Requires an enabled server-side subscription plan. Sandbox checkouts do not collect real money.",
  })
  createCheckout(
    @Req() request: AuthenticatedRequest,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
    body: MapSubscriptionCheckoutDto,
  ) {
    return this.payments.createMapSubscriptionCheckout(
      request.auth!.userId,
      body,
      idempotencyKey ?? "",
    );
  }
}

@ApiTags("Payment Provider Webhooks")
@Controller("payments/webhooks")
export class SandboxPaymentWebhookController {
  constructor(
    private readonly payments: MapSubscriptionPaymentService,
    private readonly config: ConfigService,
  ) {}

  @Post("sandbox")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiHeader({ name: "X-Payment-Signature", required: true })
  @ApiOperation({
    summary: "Process a signed sandbox payment event",
    description: "Public provider callback. The exact raw body is HMAC-verified; this route is unavailable in production.",
  })
  async receive(
    @Req() request: RawBodyRequest<Request>,
    @Headers("x-payment-signature") signature: string | undefined,
  ) {
    if (
      this.config.get<string>("NODE_ENV") === "production" ||
      this.config.get<string>("PAYMENTS_MODE", "disabled") !== "sandbox"
    ) {
      throw new ServiceUnavailableException({
        code: "SANDBOX_PAYMENT_WEBHOOK_DISABLED",
        message: "Sandbox payment webhooks are disabled.",
      });
    }
    if (!request.rawBody) {
      throw new BadRequestException({
        code: "RAW_WEBHOOK_BODY_REQUIRED",
        message: "Raw request body capture is required for signature verification.",
      });
    }
    return this.payments.processSandboxWebhook(request.rawBody, signature);
  }
}
