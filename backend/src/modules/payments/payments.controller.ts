import { BadRequestException, Body, Controller, Headers, Param, Post } from "@nestjs/common";
import { SubscriptionService } from "../subscriptions/subscription.service";

@Controller("payments")
export class PaymentsController {
  constructor(private readonly subscriptions: SubscriptionService) {}

  @Post(":provider/callback")
  callback(
    @Param("provider") provider: string,
    @Headers("x-provider-signature") signature: string | undefined,
    @Body() payload: Record<string, unknown>,
  ) {
    if (!signature) {
      throw new BadRequestException({
        code: "PAYMENT_SIGNATURE_REQUIRED",
        message: "The payment provider signature header is required.",
      });
    }
    return this.subscriptions.handlePaymentCallback(provider, payload, signature);
  }
}
