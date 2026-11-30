import { Body, Controller, HttpCode, HttpStatus, Post, Req } from "@nestjs/common";
import { OtpService } from "./otp.service";

@Controller("auth/otp")
export class OtpController {
  constructor(private readonly otp: OtpService) {}

  @Post("request")
  @HttpCode(HttpStatus.ACCEPTED)
  async request(
    @Body() body: { phone?: unknown },
    @Req() request: { ip?: string },
  ): Promise<{ message: string }> {
    if (typeof body?.phone !== "string") {
      return { message: "If the number is eligible, a verification code will be sent." };
    }
    await this.otp.requestCode(body.phone, request.ip ?? "");
    return { message: "If the number is eligible, a verification code will be sent." };
  }

  @Post("verify")
  @HttpCode(HttpStatus.OK)
  async verify(
    @Body() body: { phone?: unknown; code?: unknown },
    @Req() request: { ip?: string },
  ): Promise<{ verified: boolean; onboardingToken?: string }> {
    if (typeof body?.phone !== "string" || typeof body?.code !== "string") {
      return { verified: false };
    }
    const onboardingToken = await this.otp.verifyCode(body.phone, body.code, request.ip ?? "");
    return onboardingToken
      ? { verified: true, onboardingToken }
      : { verified: false };
  }
}
