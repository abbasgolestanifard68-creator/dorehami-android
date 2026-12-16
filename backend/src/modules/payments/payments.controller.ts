import { BadRequestException, Body, Controller, Headers, Param, Post, Req } from "@nestjs/common";
import type { RawBodyRequest } from "@nestjs/common";
import type { Request } from "express";
import { SubscriptionService } from "../subscriptions/subscription.service";

@Controller("payments")
export class PaymentsController {
  constructor(private readonly subscriptions: SubscriptionService) {}

  @Post(":provider/callback")
  callback(
    @Param("provider") provider: string,
    @Headers("x-provider-signature") signature: string | undefined,
    @Body() payload: Record<string, unknown>,
    @Req() request: RawBodyRequest<Request>,
  ) {
    if (!signature) {
      throw new BadRequestException({
        code: "PAYMENT_SIGNATURE_REQUIRED",
        message: "The payment provider signature header is required.",
      });
    }
    if (!request.rawBody) {
      throw new BadRequestException({ code: "PAYMENT_RAW_BODY_REQUIRED", message: "Raw callback bytes are required for signature verification." });
    }
    return this.subscriptions.handlePaymentCallback(provider, payload, signature, request.rawBody);
  }
}
