import { Module } from "@nestjs/common";
import { OtpModule } from "./auth/otp/otp.module";

@Module({ imports: [OtpModule] })
export class AppModule {}
