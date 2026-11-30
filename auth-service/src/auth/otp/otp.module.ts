import { Module } from "@nestjs/common";
import { Pool } from "pg";
import { OtpController } from "./otp.controller";
import { OtpService } from "./otp.service";
import { PostgresOtpChallengeRepository } from "./otp.postgres.repository";
import { OTP_DELIVERY_PROVIDER, OTP_REPOSITORY, OtpDeliveryProvider } from "./otp.types";

class DisabledOtpDeliveryProvider implements OtpDeliveryProvider {
  async send(): Promise<void> {
    throw new Error("No OTP delivery provider is configured");
  }
}

@Module({
  controllers: [OtpController],
  providers: [
    OtpService,
    {
      provide: OTP_REPOSITORY,
      useFactory: () => {
        const pool = new Pool({ connectionString: process.env.DATABASE_URL });
        return new PostgresOtpChallengeRepository(pool);
      },
    },
    { provide: OTP_DELIVERY_PROVIDER, useClass: DisabledOtpDeliveryProvider },
  ],
  exports: [OtpService],
})
export class OtpModule {}
