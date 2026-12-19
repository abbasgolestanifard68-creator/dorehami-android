import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AuthorizationModule } from "../authorization/authorization.module";
import { DatabaseModule } from "../database/database.module";
import { AcquisitionWalletController, AdminAcquisitionWalletPolicyController, AdminAcquisitionWithdrawalsController } from "./acquisition-wallet.controller";
import { AcquisitionWalletService } from "./acquisition-wallet.service";
import { PayoutDestinationService } from "./payout-destination.service";
import { AcquisitionReferralService } from "./acquisition-referral.service";
import { AdminAcquisitionLinksController, ManagerAcquisitionLinksController, ReferralAttributionController } from "./acquisition-referral.controller";

@Module({
  imports: [DatabaseModule, AuthModule, AuthorizationModule],
  controllers: [AcquisitionWalletController, AdminAcquisitionWithdrawalsController, AdminAcquisitionWalletPolicyController, ReferralAttributionController, ManagerAcquisitionLinksController, AdminAcquisitionLinksController],
  providers: [AcquisitionWalletService, PayoutDestinationService, AcquisitionReferralService],
})
export class AcquisitionWalletModule {}
