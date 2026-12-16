import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AuthorizationModule } from "../authorization/authorization.module";
import { DatabaseModule } from "../database/database.module";
import { AcquisitionWalletController, AdminAcquisitionWithdrawalsController } from "./acquisition-wallet.controller";
import { AcquisitionWalletService } from "./acquisition-wallet.service";

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule],
  controllers: [AcquisitionWalletController, AdminAcquisitionWithdrawalsController],
  providers: [AcquisitionWalletService],
})
export class AcquisitionWalletModule {}
